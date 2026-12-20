import { useState, useEffect } from 'react'
import { api } from '../utils/api'
import StaffHoursForm from './StaffHoursForm'
import { formatItems } from '../utils/items'
import { staffForHours, shiftsMapFrom, entriesFrom, shiftsFormError, formatShifts } from '../utils/staffHours'

// Admin → History → Daily Summary. Days show Total In and Total Out only; profit and
// loss is a month-end figure (Monthly Summary).
// One row per business day (Start Day → End Day). The figures are the saved snapshot
// from day close (the same numbers that were emailed). Admins can correct staff hours
// here; that recalculates the day's wages and profit.

const rs = (n) => `Rs. ${(n || 0).toLocaleString()}`
const payLabel = (b) => {
  if (b.paymentMode === 'cash') return 'Cash'
  if (b.paymentMode === 'qr') return b.qrPayments?.length > 1 ? `QR in ${b.qrPayments.length} payments: ${b.qrPayments.map(rs).join(' + ')}` : 'QR'
  if (b.paymentMode === 'cash_qr') return `Cash ${rs(b.cashAmount)} + QR ${rs(b.qrAmount)}`
  if (b.paymentMode === 'credit') return `Credit · ${b.creditName}`
  if (b.paymentMode === 'partial') {
    const p = b.partialPayment || {}
    return [p.cashAmount && `Cash ${rs(p.cashAmount)}`, p.qrAmount && `QR ${rs(p.qrAmount)}`, `Credit ${rs(p.creditAmount)} · ${b.creditName}`].filter(Boolean).join(' + ')
  }
  return b.paymentMode
}
const fmtDay = (ts) => new Date(ts).toLocaleDateString('en-NP', { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' })
const fmtTime = (ts) => new Date(ts).toLocaleTimeString('en-NP', { hour: '2-digit', minute: '2-digit' })

function AdminDaysView({ user, onBack }) {
  const [days, setDays] = useState([])
  const [loading, setLoading] = useState(true)
  const [selected, setSelected] = useState(null) // day id
  const [detail, setDetail] = useState(null)
  const [tab, setTab] = useState('summary')
  const [users, setUsers] = useState([])
  const [shifts, setShifts] = useState({})
  const [saving, setSaving] = useState(false)
  const [message, setMessage] = useState('')
  // Bills tab: every bill, or the cash / QR lines that make up the expected figures
  const [billsView, setBillsView] = useState('all')
  const [ticked, setTicked] = useState(() => new Set()) // lines the admin has checked off (screen only)

  const fetchDays = async () => {
    const [status, u] = await Promise.all([api.getDayStatus(), api.getUsers()])
    const list = [...(status.history || [])].reverse()
    if (status.currentDay) list.unshift(status.currentDay)
    return { list, users: u || [] }
  }
  const loadDays = async () => {
    const { list, users: u } = await fetchDays()
    setDays(list); setUsers(u); setLoading(false)
  }

  useEffect(() => {
    let cancelled = false
    fetchDays().then(({ list, users: u }) => {
      if (!cancelled) { setDays(list); setUsers(u); setLoading(false) }
    })
    return () => { cancelled = true }
  }, [])

  // keepTab: stay on the same tab (Summary/Bills/…) when stepping to the previous/next day
  const openDay = async (day, keepTab = false) => {
    setSelected(day.id)
    if (!keepTab) setTab('summary')
    setMessage('')
    setDetail(null)
    setTicked(new Set())
    const res = await api.getSummary({ dayId: day.id })
    setDetail(res)
    setShifts(shiftsMapFrom(res.day?.wages))
  }

  const rows = detail?.day ? staffForHours(users, detail.day.wages || []) : []

  const saveHours = async () => {
    const problem = shiftsFormError(rows, shifts)
    if (problem) { setMessage(problem); return }
    setSaving(true)
    const isOpen = !detail.day.endedAt
    const res = await api.saveDayWages(isOpen ? 'current' : detail.day.id, entriesFrom(rows, shifts), user.id)
    setSaving(false)
    if (!res.success) { setMessage(res.message || 'Could not save'); return }
    setMessage('✔ Shifts saved. Wages and profit for this day have been updated.')
    const refreshed = await api.getSummary({ dayId: detail.day.id })
    setDetail(refreshed)
    setShifts(shiftsMapFrom(refreshed.day?.wages))
    loadDays()
  }

  if (loading) return <p style={S.empty}>Loading...</p>

  // ---- Day detail ----
  if (selected) {
    const s = detail?.summary
    const day = detail?.day
    return (
      <div>
        {(() => {
          // `days` is newest first: the previous (older) day is the next index
          const i = days.findIndex(d => d.id === selected)
          const older = days[i + 1], newer = days[i - 1]
          return (
            <div style={S.navRow}>
              <button onClick={() => { setSelected(null); setDetail(null) }} style={{ ...S.backLink, marginBottom: 0 }}>← All days</button>
              <div style={S.stepBtns}>
                <button onClick={() => older && openDay(older, true)} disabled={!older} style={{ ...S.stepBtn, ...(older ? {} : S.stepDisabled) }}>‹ Previous day</button>
                <button onClick={() => newer && openDay(newer, true)} disabled={!newer} style={{ ...S.stepBtn, ...(newer ? {} : S.stepDisabled) }}>Next day ›</button>
              </div>
            </div>
          )
        })()}
        {!detail ? <p style={S.empty}>Loading...</p> : !s ? <p style={S.empty}>Day not found</p> : (
          <>
            <h4 style={{ marginBottom: 4 }}>{fmtDay(day.startedAt)}</h4>
            <p style={S.muted}>
              {fmtTime(day.startedAt)} → {day.endedAt ? `${fmtTime(day.endedAt)}${new Date(day.endedAt).toDateString() !== new Date(day.startedAt).toDateString() ? ` (${fmtDay(day.endedAt)})` : ''}` : 'still open'}
              {' · '}opened by {day.startedBy?.userName}{day.endedBy ? `, closed by ${day.endedBy.userName}` : ''}
            </p>
            {day.closes?.length > 0 && (
              <p style={S.note}>
                Closed and reopened {day.closes.length === 1 ? 'once' : `${day.closes.length} times`} ({day.closes.map(c => `${fmtTime(c.endedAt)} by ${c.endedBy?.userName}${c.countedCash != null ? `, counted Rs. ${c.countedCash.toLocaleString()} cash / Rs. ${(c.countedQR || 0).toLocaleString()} QR` : ''}`).join('; ')}). Figures cover the whole day.
              </p>
            )}
            {!detail.isSnapshot && day.endedAt && <p style={S.note}>This day was closed before summaries were saved, so these figures are recalculated.</p>}

            <div style={S.tabs}>
              {[['summary', '📊 Summary'], ['bills', `🧾 Bills (${detail.bills.length})`], ['inventory', `📦 Inventory (${s.inventoryItems?.length || 0})`], ['hours', '👥 Staff Shifts']].map(([id, label]) => (
                <button key={id} onClick={() => { setTab(id); setMessage('') }} style={{ ...S.tab, background: tab === id ? '#444' : 'transparent' }}>{label}</button>
              ))}
            </div>

            {tab === 'summary' && (
              <>
                <div style={S.inOut}>
                  <div style={{ ...S.inOutBox, background: '#1e3d1e' }}><span style={S.boxLbl}>TOTAL IN</span><span style={{ ...S.inOutVal, color: '#4ade80' }}>{rs(s.totalSales)}</span><span style={S.boxSub}>{s.billCount} {s.billCount === 1 ? 'bill' : 'bills'}</span></div>
                  <div style={{ ...S.inOutBox, background: '#3d1e1e' }}><span style={S.boxLbl}>TOTAL OUT</span><span style={{ ...S.inOutVal, color: '#f87171' }}>{rs(s.totalOut)}</span></div>
                </div>
                <div style={S.grid}>
                  <Box label="🧾 Total Sales" value={rs(s.totalSales)} sub={`${s.billCount} bills`} />
                  <Box label="📝 Credit Given" value={rs(s.creditGiven)} />
                  <CountBox label="💵 Cash in counter" expected={s.expectedCash} counted={s.countedCash} diff={s.cashDifference} />
                  <CountBox label="📱 QR received" expected={s.expectedQR} counted={s.countedQR} diff={s.qrDifference} />
                  {s.exchangeTotal > 0 && <Box label="💱 Exchanged" value={rs(s.exchangeTotal)} sub={`${s.exchangeCount} × QR in, cash out`} />}
                </div>
                {/* How the expected cash was reached, from the same saved summary */}
                <div style={S.section}>
                  <div style={S.secTitle}>💵 Cash breakdown</div>
                  <Row label="Opening cash" value={rs(s.startingCash)} />
                  <Row label="+ Sales in cash (incl. cash part of split and credit + cash bills)" value={rs(s.cashFromSales)} />
                  <Row label="+ Credit repaid in cash" value={rs(s.cashFromCredit)} />
                  <Row label="− Inventory bought with cash" value={rs(s.inventoryCash)} />
                  <Row label="− Exchanges (QR in, cash given out)" value={rs(s.exchangeTotal || 0)} />
                  <Row bold label="= Expected cash" value={rs(s.expectedCash)} />
                  {s.countedCash != null && <>
                    <Row label="Counted at close" value={rs(s.countedCash)} />
                    <Row bold label={s.cashDifference === 0 ? 'Matches' : s.cashDifference > 0 ? 'Over' : 'Short'} value={s.cashDifference === 0 ? '✔' : rs(Math.abs(s.cashDifference))} />
                  </>}
                </div>
                <div style={S.section}>
                  <div style={S.secTitle}>📱 QR breakdown</div>
                  <Row label="+ Sales by QR (incl. QR part of split and credit + QR bills)" value={rs(s.qrFromSales)} />
                  <Row label="+ Credit repaid by QR" value={rs(s.qrFromCredit)} />
                  <Row label="+ Exchanges (QR in, cash given out)" value={rs(s.exchangeTotal || 0)} />
                  <Row bold label="= Expected QR" value={rs(s.expectedQR)} />
                  {s.countedQR != null && <>
                    <Row label="Counted at close" value={rs(s.countedQR)} />
                    <Row bold label={s.qrDifference === 0 ? 'Matches' : s.qrDifference > 0 ? 'Over' : 'Short'} value={s.qrDifference === 0 ? '✔' : rs(Math.abs(s.qrDifference))} />
                  </>}
                  <div style={{ ...S.muted, marginTop: 6 }}>Inventory paid by QR isn't taken off here (you track that on the phone).</div>
                </div>
                <div style={S.section}>
                  <div style={S.secTitle}>Money out</div>
                  <Row label="Inventory" value={rs(s.inventoryTotal)} />
                  <Row label="Staff wages" value={rs(s.totalWages)} />
                  {(s.staffWages || []).map(w => <Row key={w.userId} indent label={`${w.name} · ${formatShifts(w.shifts)} · ${w.hours}h × Rs.${w.hourlyRate}${w.originalHours != null ? ` (was ${w.originalHours}h)` : ''}`} value={rs(w.amount)} />)}
                  {s.fixedCostCountedEarlier ? <Row label="Rent + internet" value="counted in today's earlier close" />
                    : s.fixedCosts ? <>
                      <Row label="🏠 Rent" value={rs(s.fixedCosts.rent)} />
                      <Row label="🌐 Internet" value={rs(s.fixedCosts.internet)} />
                    </> : <Row label="Fixed costs" value={rs(s.rent)} />}
                  {s.electricity && <Row label={`⚡ Electricity for the month · ${s.electricity.units} units × Rs. ${s.electricity.rate}`} value={rs(s.electricity.amount)} />}
                  <Row bold label="Total out" value={rs(s.totalOut)} />
                </div>
                <div style={S.section}>
                  <div style={S.secTitle}>Money in · sales by item</div>
                  {(s.soldItemsList || []).length === 0 ? <p style={S.muted}>No sales</p>
                    : s.soldItemsList.map(i => <Row key={i.name} label={`${i.name} ×${i.quantity}`} value={rs(i.total)} />)}
                </div>
                <div style={S.section}>
                  <div style={S.secTitle}>Money in · sales by category</div>
                  {(s.soldItemsList || []).length === 0 ? <p style={S.muted}>No sales</p>
                    : (s.soldByCategory?.length ? s.soldByCategory : [{ id: 'all', name: 'Items', items: s.soldItemsList, total: s.soldItemsList.reduce((t, i) => t + i.total, 0) }]).map(g => (
                      <div key={g.id} style={S.catBlock}>
                        <Row bold label={`${g.icon ? g.icon + ' ' : ''}${g.name}`} value={rs(g.total)} />
                      </div>
                    ))}
                </div>
                {s.favorites?.length > 0 && (
                  <div style={S.section}>
                    <div style={S.secTitle}>⭐ Favorites</div>
                    {s.favorites.map(f => (
                      <Row key={f.id} label={`${f.name} · ${f.quantity.toLocaleString()}${f.unit ? ` ${f.unit}` : ''}`} value={rs(f.revenue)} />
                    ))}
                  </div>
                )}
              </>
            )}

            {tab === 'bills' && detail.trail && (
              <div style={S.viewRow}>
                {[['all', `All bills (${detail.bills.length})`], ['cash', `💵 Cash (${detail.trail.cash.length})`], ['qr', `📱 QR (${detail.trail.qr.length})`]].map(([id, label]) => (
                  <button key={id} onClick={() => setBillsView(id)} style={{ ...S.viewBtn, ...(billsView === id ? S.viewOn : {}) }}>{label}</button>
                ))}
              </div>
            )}

            {tab === 'bills' && billsView !== 'all' && detail.trail && (() => {
              const isCash = billsView === 'cash'
              const lines = detail.trail[billsView]
              const sum = lines.reduce((t, l) => t + l.amount, 0)
              const expected = isCash ? s.expectedCash : s.expectedQR
              const counted = isCash ? s.countedCash : s.countedQR
              const diff = isCash ? s.cashDifference : s.qrDifference
              const key = (l, i) => `${billsView}-${i}-${l.at}`
              const toggle = (k) => setTicked(t => { const n = new Set(t); if (n.has(k)) n.delete(k); else n.add(k); return n })
              const tickedCount = lines.filter((l, i) => ticked.has(key(l, i))).length
              return (
                <div>
                  <p style={S.muted}>
                    {isCash ? 'Everything that went into or out of the drawer today, in time order.' : 'Every QR payment the shop should have received today, in time order. Check each one against the QR app and tap it to tick it off.'}
                    {' '}They add up to the expected {isCash ? 'cash' : 'QR'}.
                  </p>
                  {lines.length === 0 && <p style={S.empty}>Nothing {isCash ? 'in cash' : 'by QR'} today</p>}
                  {lines.map((l, i) => {
                    const k = key(l, i), on = ticked.has(k)
                    return (
                      <button key={k} onClick={() => toggle(k)} style={{ ...S.lineRow, ...(on ? S.lineOn : {}) }} aria-pressed={on}>
                        <span style={S.lineNo}>{on ? '✓' : i + 1}</span>
                        <span style={S.lineTime}>{fmtTime(l.at)}</span>
                        <span style={{ flex: 1, textAlign: 'left' }}>
                          <span style={{ display: 'block' }}>{l.label}</span>
                          <span style={S.muted}>{[l.payment && `QR payment ${l.payment}`, l.kind === 'bill' && l.partOf != null && `part of a ${rs(l.partOf)} bill`, l.by && `by ${l.by}`].filter(Boolean).join(' · ')}</span>
                        </span>
                        <span style={{ fontWeight: 'bold', color: l.amount < 0 ? '#f87171' : '#fff' }}>{l.amount < 0 ? '− ' : ''}{rs(Math.abs(l.amount))}</span>
                      </button>
                    )
                  })}
                  <div style={S.section}>
                    {ticked.size > 0 && <Row label="Ticked off" value={`${tickedCount} of ${lines.length}`} />}
                    <Row bold label={`= Expected ${isCash ? 'cash' : 'QR'}`} value={rs(expected)} />
                    {sum !== expected && <div style={{ ...S.muted, color: '#fbbf24' }}>These lines add up to {rs(sum)}: the saved figure was corrected or recorded differently.</div>}
                    {counted != null && <>
                      <Row label="Counted at close" value={rs(counted)} />
                      <Row bold label={diff === 0 ? 'Matches' : diff > 0 ? 'Over' : 'Short'} value={diff === 0 ? '✔' : rs(Math.abs(diff))} />
                    </>}
                  </div>
                </div>
              )
            })()}

            {tab === 'bills' && (billsView === 'all' || !detail.trail) && (
              detail.bills.length === 0 ? <p style={S.empty}>No bills</p> : detail.bills.map(b => (
                <div key={b.id} style={S.item}>
                  <div style={S.itemHdr}><strong>{b.table}{b.customerName ? `, ${b.customerName}` : ''}</strong><span style={S.muted}>{fmtTime(b.timestamp)}</span></div>
                  <div style={S.muted}>{formatItems(b.items)}</div>
                  {b.splitFrom && <div style={S.muted}>✂️ Split bill{b.extraTowardTable ? ` · includes ${rs(b.extraTowardTable)} extra towards the table` : ''}</div>}
                  {b.prepaid?.length > 0 && <div style={S.muted}>Less {rs(b.prepaid.reduce((t, p) => t + p.amount, 0))} already paid by split bills</div>}
                  <div style={S.itemHdr}><span style={S.muted}>{payLabel(b)}</span><strong>{rs(b.total)}</strong></div>
                </div>
              ))
            )}

            {tab === 'inventory' && (
              (s.inventoryItems || []).length === 0 ? <p style={S.empty}>No inventory</p> : s.inventoryItems.map((e, i) => (
                <div key={i} style={S.item}>
                  <div style={S.itemHdr}><span><strong>{e.item}</strong> <span style={S.muted}>×{e.quantity}{e.unit ? ` ${e.unit}` : ''}</span></span><strong>{rs(e.totalPrice)}</strong></div>
                  <div style={S.muted}>{e.paidVia === 'qr' ? 'QR' : 'Cash'} · {e.addedBy}</div>
                </div>
              ))
            )}

            {tab === 'hours' && (
              <div style={S.section}>
                <p style={S.muted}>Correct shifts if someone overstated them. The original shifts are kept and shown. The email already sent is not resent.</p>
                <StaffHoursForm rows={rows} shifts={shifts} onChange={v => { setShifts(v); setMessage('') }} wages={day.wages || []} showPay disabled={saving} />
                {message && <p style={{ color: message.startsWith('✔') ? '#4ade80' : '#f87171', marginTop: 10 }}>{message}</p>}
                <button onClick={saveHours} disabled={saving} style={S.saveBtn}>{saving ? 'Saving…' : 'Save shifts'}</button>
              </div>
            )}
          </>
        )}
      </div>
    )
  }

  // ---- Day list ----
  return (
    <div>
      <button onClick={onBack} style={S.backLink}>← Back</button>
      <h4 style={{ marginBottom: 10 }}>📊 Days</h4>
      {days.length === 0 ? <p style={S.empty}>No days yet</p> : days.map(d => {
        const s = d.summary
        const edited = (d.wages || []).some(w => w.originalShifts)
        return (
          <button key={d.id} onClick={() => openDay(d)} style={S.dayRow}>
            <div>
              <div style={{ fontWeight: 'bold' }}>{fmtDay(d.startedAt)} {!d.endedAt && <span style={S.openBadge}>OPEN</span>}</div>
              <div style={S.muted}>{fmtTime(d.startedAt)} → {d.endedAt ? fmtTime(d.endedAt) : 'now'}{edited ? ' · shifts edited' : ''}</div>
            </div>
            <div style={{ textAlign: 'right' }}>
              {s ? <>
                <div style={{ color: '#4ade80' }}>in {rs(s.totalSales)}</div>
                <div style={{ fontSize: 12, color: '#f87171' }}>out {rs(s.totalOut)}</div>
              </> : <div style={S.muted}>{d.endedAt ? 'view' : 'in progress'}</div>}
            </div>
          </button>
        )
      })}
    </div>
  )
}

const Box = ({ label, value, sub }) => (
  <div style={S.box}><span style={S.boxLbl}>{label}</span><span style={S.boxVal}>{value}</span>{sub && <span style={S.boxSub}>{sub}</span>}</div>
)
// Expected vs what the staff counted at close (days closed before counting existed
// only have the expected figure)
const CountBox = ({ label, expected, counted, diff }) => (
  <div style={S.box}>
    <span style={S.boxLbl}>{label}</span>
    {counted == null ? (
      <><span style={S.boxVal}>{rs(expected)}</span><span style={S.boxSub}>expected</span></>
    ) : (
      <>
        <span style={S.boxVal}>{rs(counted)}</span>
        <span style={S.boxSub}>counted · expected {rs(expected)}</span>
        <span style={{ ...S.boxSub, fontWeight: 'bold', color: diff === 0 ? '#4ade80' : diff > 0 ? '#fbbf24' : '#f87171' }}>
          {diff === 0 ? '✔ matches' : `${diff > 0 ? 'over' : 'short'} ${rs(Math.abs(diff))}`}
        </span>
      </>
    )}
  </div>
)
const Row = ({ label, value, bold, indent }) => (
  <div style={{ ...S.row, fontWeight: bold ? 'bold' : 'normal', color: indent ? '#999' : undefined, paddingLeft: indent ? 12 : 0, borderTop: bold ? '1px solid #444' : undefined }}><span>{label}</span><span>{value}</span></div>
)

const S = {
  viewRow: { display: 'flex', gap: 8, marginBottom: 12, flexWrap: 'wrap' },
  viewBtn: { background: 'transparent', border: '1px solid #555', color: '#ccc', borderRadius: 18, padding: '6px 14px', cursor: 'pointer', fontSize: 14 },
  viewOn: { background: '#2563eb', borderColor: '#2563eb', color: '#fff', fontWeight: 'bold' },
  lineRow: { display: 'flex', alignItems: 'center', gap: 12, width: '100%', background: '#2a2a2a', border: '1px solid #3a3a3a', borderRadius: 8, padding: '10px 12px', marginBottom: 6, color: '#fff', cursor: 'pointer', fontSize: 14 },
  lineOn: { background: '#1e3d1e', borderColor: '#2d5a2d' },
  lineNo: { width: 26, height: 26, borderRadius: 13, background: '#444', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 12, flexShrink: 0 },
  lineTime: { color: '#aaa', fontSize: 13, width: 70, flexShrink: 0, textAlign: 'left' },
  navRow: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap', marginBottom: 15 },
  stepBtns: { display: 'flex', gap: 8 },
  stepBtn: { background: '#3d3d3d', border: '1px solid #555', color: '#fff', borderRadius: 8, padding: '8px 12px', cursor: 'pointer', fontSize: 14 },
  stepDisabled: { opacity: 0.35, cursor: 'not-allowed' },
  backLink: { background: 'none', border: 'none', color: '#60a5fa', cursor: 'pointer', marginBottom: 15, padding: 0, fontSize: 14 },
  empty: { color: '#888', textAlign: 'center', padding: 20 },
  muted: { color: '#888', fontSize: 13 },
  note: { color: '#fbbf24', fontSize: 12, marginTop: 6 },
  dayRow: { width: '100%', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, background: '#3d3d3d', border: '1px solid #555', borderRadius: 8, padding: 12, color: '#fff', cursor: 'pointer', textAlign: 'left', marginBottom: 8 },
  openBadge: { background: '#2d5a2d', color: '#4ade80', fontSize: 10, padding: '2px 6px', borderRadius: 4, marginLeft: 6 },
  tabs: { display: 'flex', gap: 8, flexWrap: 'wrap', margin: '15px 0' },
  tab: { padding: '8px 12px', border: '1px solid #444', borderRadius: 8, color: '#fff', cursor: 'pointer', fontSize: 13 },
  inOut: { display: 'flex', gap: 10, marginBottom: 15 },
  inOutBox: { flex: 1, borderRadius: 8, padding: 14, textAlign: 'center' },
  inOutVal: { display: 'block', fontSize: 22, fontWeight: 'bold' },
  grid: { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(140px, 1fr))', gap: 10, marginBottom: 15 },
  box: { background: '#1e1e1e', borderRadius: 8, padding: 12, textAlign: 'center' },
  boxLbl: { display: 'block', color: '#888', fontSize: 12, marginBottom: 4 },
  boxVal: { display: 'block', fontSize: 18, fontWeight: 'bold' },
  boxSub: { display: 'block', color: '#777', fontSize: 11, marginTop: 2 },
  catBlock: { paddingBottom: 6, marginBottom: 6, borderBottom: '1px solid #2e2e2e' },
  section: { background: '#1e1e1e', borderRadius: 8, padding: 12, marginBottom: 12 },
  secTitle: { color: '#888', fontSize: 12, marginBottom: 6, textTransform: 'uppercase' },
  row: { display: 'flex', justifyContent: 'space-between', gap: 10, padding: '5px 0', fontSize: 13 },
  item: { background: '#1e1e1e', borderRadius: 8, padding: 12, marginBottom: 8, display: 'flex', flexDirection: 'column', gap: 6 },
  itemHdr: { display: 'flex', justifyContent: 'space-between', gap: 10 },
  saveBtn: { width: '100%', marginTop: 15, padding: 12, borderRadius: 8, border: 'none', background: '#2d5a2d', color: '#fff', fontSize: 16, cursor: 'pointer', fontWeight: 'bold' },
}

export default AdminDaysView
