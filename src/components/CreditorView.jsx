import { useState, useEffect, useRef } from 'react'
import { api } from '../utils/api'
import { groupItems } from '../utils/items'
import { checkPhone, formatPhone } from '../../server/phone.js'
import { allocate } from '../../server/credit.js'

// Creditors: one running balance per person.
// - Main view of a creditor shows only bills that still have money owing.
// - "Add Payment" takes one amount (cash or QR). The server applies it to the oldest
//   unpaid bills first; fully paid bills move to History, a partly paid bill stays
//   open with what's left. The money counts in that day's expected cash/QR.
// - Anyone can add a creditor (phone required). Only an admin can remove one, and only
//   when their balance is zero.

const rs = (n) => `Rs. ${(n || 0).toLocaleString()}`
const fmtDate = (ts) => new Date(ts).toLocaleString('en-NP', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })
// "today", "yesterday", "28 days ago": by calendar day on this computer's clock
const daysAgo = (ts) => {
  const day = (d) => { const x = new Date(d); return Date.UTC(x.getFullYear(), x.getMonth(), x.getDate()) }
  const n = Math.round((day(Date.now()) - day(ts)) / 86400000)
  return n <= 0 ? 'today' : n === 1 ? 'yesterday' : `${n} days ago`
}
const capitalize = (str) => str.split(' ').map(w => w.charAt(0).toUpperCase() + w.slice(1)).join(' ')

function BillCard({ bill, showRemaining }) {
  return (
    <div style={styles.bill}>
      <div style={styles.billHdr}>
        <span style={{ fontWeight: 'bold' }}>{bill.table}{bill.customerName ? ` · ${bill.customerName}` : ''}</span>
        <span style={styles.muted}>{fmtDate(bill.timestamp)}</span>
      </div>
      <div style={styles.itemList}>
        {groupItems(bill.items).map((g, i) => (
          <div key={i} style={styles.itemRow}>
            <span>{g.name}{g.qty > 1 && <span style={styles.qty}> ×{g.qty}</span>}</span>
            <span style={styles.muted}>{rs(g.total)}</span>
          </div>
        ))}
      </div>
      <div style={styles.billFoot}>
        <span style={styles.muted}>
          {bill.paymentMode === 'partial' ? `Bill ${rs(bill.total)}, paid ${[bill.partialPayment?.cashAmount && `${rs(bill.partialPayment.cashAmount)} cash`, bill.partialPayment?.qrAmount && `${rs(bill.partialPayment.qrAmount)} QR`].filter(Boolean).join(' + ') || rs(bill.partialPayment?.paidAmount)} at the time · ` : ''}
          On credit {rs(bill.creditOwed)}{bill.paid > 0 ? ` · repaid ${rs(bill.paid)}` : ''}
        </span>
        {showRemaining && <span style={styles.owing}>Owes {rs(bill.remaining)}</span>}
      </div>
    </div>
  )
}

function CreditorView({ user, onBack }) {
  const isAdmin = user.role === 'admin'
  const [tab, setTab] = useState('creditors')
  const [creditors, setCreditors] = useState([])
  const [logs, setLogs] = useState([])
  const [loading, setLoading] = useState(true)
  const [search, setSearch] = useState('')
  const [message, setMessage] = useState('')

  const [account, setAccount] = useState(null) // selected creditor's account
  const [showHistory, setShowHistory] = useState(false)
  const [confirmRemove, setConfirmRemove] = useState(false)

  const [showAdd, setShowAdd] = useState(false)
  const [newCreditor, setNewCreditor] = useState({ name: '', phone: '', notes: '' })
  const [addError, setAddError] = useState('')
  const [adding, setAdding] = useState(false)

  const [showPay, setShowPay] = useState(false)
  const [payMethod, setPayMethod] = useState('cash')
  const [payAmount, setPayAmount] = useState('')
  const [payError, setPayError] = useState('')
  const [paying, setPaying] = useState(false)
  const payingRef = useRef(false)

  // Admin notifications: entries after `seenSince` are new. Opening the Activity Log
  // marks them seen (on the server, so every device agrees); they stay highlighted
  // for the rest of this visit.
  const [seenSince, setSeenSince] = useState(null)
  const [unseenCount, setUnseenCount] = useState(0)
  const [markedSeen, setMarkedSeen] = useState(false)

  const flash = (text) => { setMessage(text); setTimeout(() => setMessage(''), 3000) }

  const fetchAll = async () => {
    const [c, l] = await Promise.all([api.getCreditors(), api.getAllCreditLogs(30)])
    return { creditors: c.creditors || [], logs: (l.logs || []).sort((a, b) => new Date(b.timestamp) - new Date(a.timestamp)) }
  }
  const reload = async () => {
    const d = await fetchAll()
    setCreditors(d.creditors); setLogs(d.logs)
  }

  useEffect(() => {
    let cancelled = false
    fetchAll().then(d => { if (!cancelled) { setCreditors(d.creditors); setLogs(d.logs); setLoading(false) } })
    if (isAdmin) {
      api.getUnseenCreditActivity(user.id).then(r => {
        if (!cancelled) { setSeenSince(r.since); setUnseenCount(r.count || 0) }
      })
    }
    return () => { cancelled = true }
  }, [isAdmin, user.id])

  const openTab = (id) => {
    setTab(id)
    if (id === 'activity' && isAdmin && !markedSeen) {
      setMarkedSeen(true)
      api.markCreditActivitySeen(user.id)
    }
  }
  const isNew = (log) => isAdmin && (log.createdBy || log.recordedBy) !== user.name &&
    (!seenSince || new Date(log.timestamp) > new Date(seenSince))

  const openAccount = async (id) => {
    const res = await api.getCreditorAccount(id)
    if (res.success) { setAccount(res); setShowHistory(false); setConfirmRemove(false) }
    else flash(res.message || 'Could not load creditor')
  }

  const handleBack = () => {
    if (account) { setAccount(null); return }
    onBack()
  }

  // ---- Add creditor ----
  const phoneCheck = newCreditor.phone ? checkPhone(newCreditor.phone) : null
  const handleAddCreditor = async () => {
    if (!newCreditor.name.trim()) { setAddError('Enter a name'); return }
    const checked = checkPhone(newCreditor.phone)
    if (checked.error) { setAddError(checked.error); return }
    setAdding(true)
    const res = await api.addCreditor(newCreditor.name.trim(), checked.phone, newCreditor.notes.trim(), user.name)
    setAdding(false)
    if (!res.success) { setAddError(res.message || 'Could not add creditor'); return }
    setShowAdd(false)
    setNewCreditor({ name: '', phone: '', notes: '' })
    flash(`${res.creditor.name} added`)
    reload()
  }

  // ---- Add payment ----
  const amountNum = Number(payAmount)
  const amountValid = Number.isInteger(amountNum) && amountNum > 0 && amountNum <= (account?.balance || 0)
  const preview = account && amountValid ? allocate(account.openBills, account.creditor.id, amountNum) : []

  const openPay = () => { setPayMethod('cash'); setPayAmount(''); setPayError(''); setShowPay(true) }
  const handlePay = async () => {
    if (!amountValid || payingRef.current) return
    payingRef.current = true
    setPaying(true)
    setPayError('')
    const res = await api.addCreditorPayment(account.creditor.id, amountNum, payMethod, user.name)
    payingRef.current = false
    setPaying(false)
    if (!res.success) { setPayError(res.message || 'Could not record payment'); return }
    setShowPay(false)
    flash(`${rs(amountNum)} ${payMethod === 'cash' ? 'cash' : 'QR'} received${res.settled.length ? ` · ${res.settled.length} bill${res.settled.length > 1 ? 's' : ''} settled` : ''}`)
    await Promise.all([openAccount(account.creditor.id), reload()])
  }

  // ---- Remove creditor (admin, zero balance) ----
  const handleRemove = async () => {
    const res = await api.removeCreditor(account.creditor.id, user.id)
    if (!res.success) { flash(res.message || 'Could not remove'); setConfirmRemove(false); return }
    flash(`${account.creditor.name} removed`)
    setAccount(null)
    reload()
  }

  if (loading) return <div style={{ padding: 40, textAlign: 'center' }}>Loading...</div>

  const totalOutstanding = creditors.reduce((s, c) => s + c.balance, 0)
  const q = search.trim().toLowerCase()
  const listed = creditors
    .filter(c => !q || c.name.toLowerCase().includes(q) || (c.phone || '').includes(q.replace(/\D/g, '') || '~'))
    .sort((a, b) => b.balance - a.balance || a.name.localeCompare(b.name))

  const describeLog = (log) => {
    switch (log.type) {
      case 'credit_given': return `${log.creditName || 'Someone'} took ${rs(log.amount)} on credit${log.table ? ` (${log.table})` : ''}`
      case 'payment_received': return `${log.creditName || 'Someone'} paid ${rs(log.amount)} ${log.method === 'qr' ? 'by QR' : 'cash'}`
      case 'creditor_added': return `New creditor: ${log.creditorName}`
      case 'creditor_removed': return `Removed creditor: ${log.creditorName}`
      default: return null
    }
  }

  // Admin: creditors with movement by someone else since the Activity Log was last
  // opened glow in the list (newest activity first), with the latest movement shown
  const newActivity = new Map()
  for (const l of logs) {
    if (l.creditorId == null || !isNew(l) || !describeLog(l)) continue
    const entry = newActivity.get(l.creditorId) || { latest: l, count: 0 }
    entry.count++
    newActivity.set(l.creditorId, entry)
  }
  const listedWithActivity = [...listed].sort((a, b) => {
    const ta = newActivity.get(a.id)?.latest.timestamp, tb = newActivity.get(b.id)?.latest.timestamp
    if (ta && tb) return new Date(tb) - new Date(ta)
    return ta ? -1 : tb ? 1 : 0
  })

  return (
    <div style={styles.container}>
      <style>{`@keyframes creditorGlow { 0%, 100% { box-shadow: 0 0 0 2px #fbbf24, 0 0 8px rgba(251,191,36,0.35); } 50% { box-shadow: 0 0 0 2px #fbbf24, 0 0 18px rgba(251,191,36,0.75); } }`}</style>
      <header style={styles.header}>
        <button onClick={handleBack} style={styles.backButton}>← Back</button>
        <h1>💳 Creditors</h1>
      </header>

      {message && <div style={styles.message}>{message}</div>}

      {/* ---------- One creditor's account ---------- */}
      {account ? (
        <div style={styles.content}>
          <div style={styles.accountHdr}>
            <div>
              <div style={styles.accountName}>{account.creditor.name}</div>
              <div style={styles.muted}>📞 {formatPhone(account.creditor.phone)}</div>
            </div>
            <div style={{ textAlign: 'right' }}>
              <div style={styles.muted}>Balance</div>
              <div style={{ ...styles.balance, color: account.balance > 0 ? '#f87171' : '#4ade80' }}>
                {account.balance > 0 ? rs(account.balance) : '✔ Settled'}
              </div>
            </div>
          </div>

          <button onClick={openPay} disabled={account.balance === 0} style={{ ...styles.payButton, opacity: account.balance === 0 ? 0.4 : 1 }}>
            + Add Payment
          </button>

          <h3 style={styles.sectionTitle}>Unpaid bills ({account.openBills.length})</h3>
          {account.openBills.length === 0
            ? <p style={styles.emptyText}>Nothing owing</p>
            : account.openBills.map(b => <BillCard key={b.id} bill={b} showRemaining />)}

          <button onClick={() => setShowHistory(h => !h)} style={styles.historyToggle}>
            {showHistory ? '▼' : '▶'} History · {account.payments.length} payments, {account.settledBills.length} settled bills
          </button>
          {showHistory && (
            <>
              <h4 style={styles.subTitle}>Payments</h4>
              {account.payments.length === 0 ? <p style={styles.emptyText}>No payments yet</p> : account.payments.map(p => (
                <div key={p.id} style={styles.paymentRow}>
                  <div>
                    <div><strong>{rs(p.amount)}</strong> {p.method === 'qr' ? '📱 QR' : '💵 Cash'}</div>
                    <div style={styles.muted}>
                      {p.bills.map(x => `${x.table} ${rs(x.amount)}`).join(' · ')}
                    </div>
                  </div>
                  <div style={{ textAlign: 'right', ...styles.muted }}>
                    <div>{fmtDate(p.paidAt)}</div>
                    <div>{p.recordedBy}</div>
                  </div>
                </div>
              ))}
              <h4 style={styles.subTitle}>Settled bills</h4>
              {account.settledBills.length === 0 ? <p style={styles.emptyText}>None yet</p>
                : account.settledBills.map(b => <BillCard key={b.id} bill={b} />)}
            </>
          )}

          {isAdmin && (
            <div style={styles.removeBox}>
              {account.balance > 0 ? (
                <p style={styles.muted}>A creditor can be removed once their balance is Rs. 0.</p>
              ) : confirmRemove ? (
                <>
                  <p>Remove {account.creditor.name}? Their history is kept.</p>
                  <div style={styles.modalButtons}>
                    <button onClick={() => setConfirmRemove(false)} style={styles.cancelButton}>Keep</button>
                    <button onClick={handleRemove} style={styles.dangerButton}>Yes, remove</button>
                  </div>
                </>
              ) : (
                <button onClick={() => setConfirmRemove(true)} style={styles.removeButton}>Remove creditor</button>
              )}
            </div>
          )}
        </div>
      ) : (
        <>
          <div style={styles.tabs}>
            {[['creditors', 'Creditors'], ['activity', 'Activity Log']].map(([id, label]) => (
              <button key={id} onClick={() => openTab(id)} style={{ ...styles.tab, background: tab === id ? '#444' : 'transparent', position: 'relative' }}>
                {label}
                {id === 'activity' && isAdmin && unseenCount > 0 && !markedSeen && <span style={styles.badge}>{unseenCount}</span>}
              </button>
            ))}
          </div>

          {/* ---------- Creditor list ---------- */}
          {tab === 'creditors' && (
            <div style={styles.content}>
              {isAdmin && unseenCount > 0 && !markedSeen && (
                <button onClick={() => openTab('activity')} style={styles.newBanner}>
                  🔔 {unseenCount} new creditor {unseenCount === 1 ? 'movement' : 'movements'} since you last looked. Tap to see.
                </button>
              )}
              {totalOutstanding > 0 && (
                <div style={styles.summaryCard}>
                  <div style={styles.muted}>Total Outstanding</div>
                  <div style={styles.summaryAmount}>{rs(totalOutstanding)}</div>
                </div>
              )}
              <div style={styles.listTools}>
                <input type="search" value={search} onChange={e => setSearch(e.target.value)} placeholder="🔍 Search name or phone" style={styles.input} />
                <button onClick={() => { setShowAdd(true); setAddError('') }} style={styles.addButton}>+ Add Creditor</button>
              </div>
              {listedWithActivity.length === 0 ? <p style={styles.emptyText}>{creditors.length ? 'No match' : 'No creditors yet'}</p> : listedWithActivity.map(c => {
                const activity = newActivity.get(c.id)
                return (
                <button key={c.id} onClick={() => openAccount(c.id)} style={{ ...styles.creditorRow, ...(activity ? styles.glowRow : {}) }}>
                  <div style={{ textAlign: 'left', minWidth: 0 }}>
                    <div style={{ fontWeight: 'bold' }}>{c.name}</div>
                    <div style={styles.muted}>📞 {formatPhone(c.phone)}</div>
                    <div style={styles.lastActivity}>{c.lastActivityAt ? `Last activity: ${daysAgo(c.lastActivityAt)}` : 'No activity yet'}</div>
                    {activity && (
                      <div style={styles.glowNote}>
                        🔔 {describeLog(activity.latest)} · {activity.latest.createdBy || activity.latest.recordedBy} · {fmtDate(activity.latest.timestamp)}
                        {activity.count > 1 && ` · ${activity.count} new movements`}
                      </div>
                    )}
                  </div>
                  <div style={{ fontWeight: 'bold', color: c.balance > 0 ? '#f87171' : '#4ade80' }}>
                    {c.balance > 0 ? rs(c.balance) : '✔ Settled'}
                  </div>
                </button>
                )
              })}
            </div>
          )}

          {/* ---------- Activity ---------- */}
          {tab === 'activity' && (
            <div style={styles.content}>
              <p style={styles.muted}>Last 30 days</p>
              {logs.filter(describeLog).length === 0 ? <p style={styles.emptyText}>No activity</p> : logs.filter(describeLog).map(l => (
                <div key={l.id} style={{ ...styles.paymentRow, ...(isNew(l) ? styles.newRow : {}) }}>
                  <span>{isNew(l) && <span style={styles.newTag}>NEW</span>}{describeLog(l)}</span>
                  <span style={{ ...styles.muted, textAlign: 'right' }}>{fmtDate(l.timestamp)}<br />{l.createdBy || l.recordedBy}</span>
                </div>
              ))}
            </div>
          )}
        </>
      )}

      {/* ---------- Add creditor modal ---------- */}
      {showAdd && (
        <div style={styles.modalOverlay}>
          <div style={styles.modal}>
            <h3>Add Creditor</h3>
            <label style={styles.label}>Name *</label>
            <input value={newCreditor.name} onChange={e => { setNewCreditor({ ...newCreditor, name: capitalize(e.target.value) }); setAddError('') }} style={styles.input} placeholder="Customer name" autoFocus />
            <label style={styles.label}>Phone *</label>
            <input type="tel" inputMode="tel" value={newCreditor.phone} onChange={e => { setNewCreditor({ ...newCreditor, phone: e.target.value }); setAddError('') }} style={styles.input} placeholder="98XXXXXXXX" />
            {phoneCheck?.error && <p style={styles.hint}>{phoneCheck.error}</p>}
            <label style={styles.label}>Notes</label>
            <input value={newCreditor.notes} onChange={e => setNewCreditor({ ...newCreditor, notes: e.target.value })} style={styles.input} placeholder="Optional" />
            {addError && <p style={styles.error}>{addError}</p>}
            <div style={styles.modalButtons}>
              <button onClick={() => setShowAdd(false)} style={styles.cancelButton} disabled={adding}>Cancel</button>
              <button onClick={handleAddCreditor} style={styles.confirmButton} disabled={adding || !newCreditor.name.trim() || !phoneCheck || !!phoneCheck.error}>
                {adding ? 'Adding…' : 'Add'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ---------- Add payment modal ---------- */}
      {showPay && account && (
        <div style={styles.modalOverlay}>
          <div style={styles.modal}>
            <h3>Payment from {account.creditor.name}</h3>
            <p style={styles.muted}>Owes {rs(account.balance)}</p>

            <div style={styles.methodRow}>
              {[['cash', '💵 Cash'], ['qr', '📱 QR']].map(([id, label]) => (
                <button key={id} onClick={() => setPayMethod(id)} style={{ ...styles.methodButton, background: payMethod === id ? '#2d5a2d' : '#333', borderColor: payMethod === id ? '#4ade80' : '#555' }}>{label}</button>
              ))}
            </div>
            <p style={styles.hint}>Paid with both? Record the cash and the QR as two payments.</p>

            <label style={styles.label}>Amount (Rs.)</label>
            <div style={{ display: 'flex', gap: 8 }}>
              <input type="number" inputMode="numeric" value={payAmount} onChange={e => { setPayAmount(e.target.value.replace(/[^\d]/g, '')); setPayError('') }} style={{ ...styles.input, flex: 1 }} placeholder="e.g. 600" autoFocus />
              <button onClick={() => setPayAmount(String(account.balance))} style={styles.fullButton}>Full {rs(account.balance)}</button>
            </div>
            {payAmount && !amountValid && <p style={styles.hint}>{amountNum > account.balance ? `Can't be more than ${rs(account.balance)}` : 'Enter an amount in rupees'}</p>}

            {preview.length > 0 && (
              <div style={styles.preview}>
                {preview.map(({ bill, amount }) => (
                  <div key={bill.id} style={styles.itemRow}>
                    <span>{bill.table} · {fmtDate(bill.timestamp)}</span>
                    <span>{amount === bill.remaining ? `✔ settles (${rs(amount)})` : `${rs(amount)} of ${rs(bill.remaining)}`}</span>
                  </div>
                ))}
                <div style={{ ...styles.itemRow, fontWeight: 'bold', borderTop: '1px solid #444', paddingTop: 6, marginTop: 4 }}>
                  <span>Balance after</span><span>{rs(account.balance - amountNum)}</span>
                </div>
              </div>
            )}

            {payError && <p style={styles.error}>{payError}</p>}
            <div style={styles.modalButtons}>
              <button onClick={() => setShowPay(false)} style={styles.cancelButton} disabled={paying}>Cancel</button>
              <button onClick={handlePay} style={{ ...styles.confirmButton, opacity: amountValid && !paying ? 1 : 0.5 }} disabled={!amountValid || paying}>
                {paying ? 'Saving…' : 'Confirm Payment'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

const styles = {
  container: { minHeight: '100vh', padding: '20px' },
  header: { textAlign: 'center', marginBottom: '20px', position: 'relative' },
  backButton: { position: 'absolute', left: 0, top: '50%', transform: 'translateY(-50%)', background: '#333', color: '#fff', border: 'none', padding: '10px 20px', borderRadius: '8px', cursor: 'pointer', fontSize: '16px' },
  message: { maxWidth: 600, margin: '0 auto 15px', background: '#1e3d1e', color: '#4ade80', padding: '10px', borderRadius: '8px', textAlign: 'center' },
  tabs: { display: 'flex', justifyContent: 'center', gap: '10px', marginBottom: '20px' },
  badge: { position: 'absolute', top: '-8px', right: '-8px', background: '#ef4444', color: '#fff', fontSize: '11px', fontWeight: 'bold', minWidth: '20px', height: '20px', borderRadius: '10px', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '0 5px' },
  newBanner: { background: '#3d3420', border: '1px solid #8b7355', color: '#fbbf24', borderRadius: '10px', padding: '12px', cursor: 'pointer', textAlign: 'left', fontSize: '14px' },
  newRow: { border: '1px solid #8b7355', background: '#332b1c' },
  newTag: { background: '#ef4444', color: '#fff', fontSize: '10px', fontWeight: 'bold', padding: '2px 6px', borderRadius: '4px', marginRight: '8px' },
  tab: { padding: '8px 20px', border: '1px solid #444', borderRadius: '20px', color: '#fff', cursor: 'pointer', fontSize: '14px' },
  content: { maxWidth: '600px', margin: '0 auto', display: 'flex', flexDirection: 'column', gap: '10px' },
  lastActivity: { color: '#777', fontSize: '11px', marginTop: '2px' },
  muted: { color: '#888', fontSize: '13px' },
  emptyText: { color: '#666', textAlign: 'center', padding: '15px' },
  summaryCard: { background: '#3d1e1e', border: '1px solid #5a2d2d', borderRadius: '12px', padding: '15px', textAlign: 'center' },
  summaryAmount: { fontSize: '28px', fontWeight: 'bold', color: '#f87171' },
  listTools: { display: 'flex', gap: '10px', flexWrap: 'wrap' },
  input: { flex: 1, minWidth: 0, width: '100%', padding: '12px', fontSize: '16px', border: '1px solid #555', borderRadius: '8px', background: '#333', color: '#fff', boxSizing: 'border-box' },
  addButton: { background: '#2d5a2d', color: '#fff', border: 'none', padding: '12px 16px', borderRadius: '8px', cursor: 'pointer', fontSize: '14px', fontWeight: 'bold' },
  glowRow: { border: '1px solid #fbbf24', animation: 'creditorGlow 2s ease-in-out infinite' },
  glowNote: { color: '#fbbf24', fontSize: '12px', marginTop: '4px' },
  creditorRow: { width: '100%', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, background: '#2a2a2a', border: '1px solid #3a3a3a', borderRadius: '10px', padding: '14px', color: '#fff', cursor: 'pointer' },
  accountHdr: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, background: '#2a2a2a', borderRadius: '12px', padding: '16px' },
  accountName: { fontSize: '20px', fontWeight: 'bold' },
  balance: { fontSize: '24px', fontWeight: 'bold' },
  payButton: { width: '100%', padding: '15px', background: '#2d5a2d', color: '#fff', border: 'none', borderRadius: '10px', cursor: 'pointer', fontSize: '17px', fontWeight: 'bold' },
  sectionTitle: { marginTop: '10px' },
  subTitle: { color: '#aaa', marginTop: '10px' },
  bill: { background: '#2a2a2a', borderRadius: '10px', padding: '12px', display: 'flex', flexDirection: 'column', gap: '8px' },
  billHdr: { display: 'flex', justifyContent: 'space-between', gap: 10 },
  itemList: { display: 'flex', flexDirection: 'column', gap: '2px' },
  itemRow: { display: 'flex', justifyContent: 'space-between', gap: 10, fontSize: '14px' },
  qty: { color: '#4ade80', fontWeight: 'bold' },
  billFoot: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap', borderTop: '1px solid #3a3a3a', paddingTop: '8px' },
  owing: { color: '#f87171', fontWeight: 'bold' },
  historyToggle: { background: 'transparent', border: '1px solid #444', color: '#ccc', borderRadius: '8px', padding: '10px', cursor: 'pointer', textAlign: 'left', marginTop: '10px' },
  paymentRow: { display: 'flex', justifyContent: 'space-between', gap: 10, background: '#2a2a2a', borderRadius: '8px', padding: '10px 12px' },
  removeBox: { marginTop: '20px', padding: '12px', border: '1px dashed #5a2d2d', borderRadius: '8px', textAlign: 'center' },
  removeButton: { background: 'transparent', color: '#f87171', border: '1px solid #5a2d2d', borderRadius: '8px', padding: '10px 16px', cursor: 'pointer' },
  dangerButton: { flex: 1, padding: '12px', background: '#dc2626', color: '#fff', border: 'none', borderRadius: '8px', cursor: 'pointer', fontWeight: 'bold' },
  modalOverlay: { position: 'fixed', top: 0, left: 0, right: 0, bottom: 0, background: 'rgba(0,0,0,0.8)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1000, padding: '16px' },
  modal: { background: '#1e1e1e', padding: '22px', borderRadius: '12px', width: '100%', maxWidth: '420px', maxHeight: '90vh', overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '8px' },
  label: { color: '#aaa', fontSize: '13px', marginTop: '6px' },
  hint: { color: '#fbbf24', fontSize: '12px', margin: 0 },
  error: { color: '#f87171', fontSize: '14px', margin: '4px 0' },
  methodRow: { display: 'flex', gap: '10px', marginTop: '6px' },
  methodButton: { flex: 1, padding: '14px', color: '#fff', border: '2px solid', borderRadius: '8px', cursor: 'pointer', fontSize: '16px', fontWeight: 'bold' },
  fullButton: { background: '#333', color: '#fff', border: '1px solid #555', borderRadius: '8px', padding: '0 12px', cursor: 'pointer', fontSize: '13px', whiteSpace: 'nowrap' },
  preview: { background: '#2a2a2a', borderRadius: '8px', padding: '10px', display: 'flex', flexDirection: 'column', gap: '4px', marginTop: '6px' },
  modalButtons: { display: 'flex', gap: '10px', marginTop: '10px' },
  cancelButton: { flex: 1, padding: '12px', background: 'transparent', color: '#fff', border: '1px solid #444', borderRadius: '8px', cursor: 'pointer' },
  confirmButton: { flex: 1, padding: '12px', background: '#2d5a2d', color: '#fff', border: 'none', borderRadius: '8px', cursor: 'pointer', fontWeight: 'bold' },
}

export default CreditorView
