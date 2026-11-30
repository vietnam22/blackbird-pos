import { useState, useEffect } from 'react'
import { api } from '../utils/api'

// Admin → History → Monthly Summary.
// Pick a month, see one row per date: Total In (sales) and Total Out (inventory + staff
// wages + fixed costs). Days the shop was closed show Rs. 0 in and the fixed cost out.
// The figures come from the server (server/monthly.js), the same as the monthly email.
// The fixed cost itself is set in Admin → Update Fixed Costs.

const rs = (n) => `Rs. ${(n || 0).toLocaleString()}`
const monthName = (ym) => {
  const [y, m] = ym.split('-').map(Number)
  return new Date(Date.UTC(y, m - 1, 1)).toLocaleDateString('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' })
}
const rowDate = (d) => new Date(`${d}T00:00:00Z`).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC' })

function AdminMonthlyView({ onBack }) {
  const [months, setMonths] = useState([])
  const [selected, setSelected] = useState('')
  const [month, setMonth] = useState(null)
  const [loading, setLoading] = useState(true)

  const [rent, setRent] = useState(null)

  useEffect(() => {
    let cancelled = false
    Promise.all([api.getMonths(), api.getSettings()]).then(([m, st]) => {
      if (cancelled) return
      const list = m.months || []
      setMonths(list)
      setSelected(list[list.length - 1] || '')
      setRent(st.dailyFixedTotal)
      if (!list.length) setLoading(false)
    })
    return () => { cancelled = true }
  }, [])

  useEffect(() => {
    if (!selected) return
    let cancelled = false
    api.getMonth(selected).then(r => {
      if (!cancelled) { setMonth(r.success ? r : null); setLoading(false) }
    })
    return () => { cancelled = true }
  }, [selected])

  return (
    <div>
      <button onClick={onBack} style={S.backLink}>← Back</button>
      <h4 style={{ marginBottom: 12 }}>📆 Monthly Summary</h4>

      <p style={{ ...S.muted, marginBottom: 12 }}>Fixed costs: {rent == null ? '…' : rs(rent)} a day (rent + internet), counted every day, plus each month's electricity on its last day. Change them in Admin → Settings → Fixed Costs.</p>

      {months.length === 0 ? (
        <p style={S.empty}>{loading ? 'Loading…' : 'No days recorded yet'}</p>
      ) : (
        <>
          <select value={selected} onChange={e => setSelected(e.target.value)} style={S.select} aria-label="Month">
            {[...months].reverse().map(m => <option key={m} value={m}>{monthName(m)}</option>)}
          </select>

          {!month ? <p style={S.empty}>Loading…</p> : (
            <>
              {!month.complete && <p style={S.muted}>Month in progress: showing up to today.</p>}
              <div style={S.tableWrap}>
                <table style={S.table}>
                  <thead>
                    <tr>
                      <th style={{ ...S.th, textAlign: 'left' }}>Date</th>
                      <th style={S.th}>Total In</th>
                      <th style={S.th}>Total Out</th>
                    </tr>
                  </thead>
                  <tbody>
                    {month.rows.map(r => (
                      <tr key={r.date} style={r.opened ? undefined : S.closedRow}>
                        <td style={S.td}>
                          {rowDate(r.date)}
                          {!r.opened && <span style={S.tag}>closed</span>}
                          {r.stillOpen && <span style={{ ...S.tag, color: '#4ade80' }}>open now</span>}
                        </td>
                        <td style={{ ...S.td, ...S.num, color: r.totalIn ? '#4ade80' : '#666' }}>{rs(r.totalIn)}</td>
                        <td style={{ ...S.td, ...S.num, color: '#f87171' }}>{rs(r.totalOut)}</td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot>
                    <tr style={S.totalRow}>
                      <td style={S.td}>Total</td>
                      <td style={{ ...S.td, ...S.num, color: '#4ade80' }}>{rs(month.totals.totalIn)}</td>
                      <td style={{ ...S.td, ...S.num, color: '#f87171' }}>{rs(month.totals.totalOut)}</td>
                    </tr>
                  </tfoot>
                </table>
              </div>
              {/* Total In − Total Out; "so far" while the month is still running */}
              <div style={{ ...S.netBan, background: month.totals.net >= 0 ? '#1e3d1e' : '#3d1e1e', borderColor: month.totals.net >= 0 ? '#2d5a2d' : '#5a2d2d' }}>
                <span style={{ display: 'block', marginBottom: 4 }}>{month.totals.net >= 0 ? '📈 Profit' : '📉 Loss'}{month.complete ? '' : ' so far'} <span style={{ color: '#888', fontSize: 12 }}>(In − Out)</span></span>
                <span style={{ fontSize: 28, fontWeight: 'bold', color: month.totals.net >= 0 ? '#4ade80' : '#f87171' }}>{rs(Math.abs(month.totals.net))}</span>
              </div>
              <p style={S.muted}>Total Out = inventory + staff wages + fixed costs.</p>
            </>
          )}
        </>
      )}
    </div>
  )
}

const S = {
  backLink: { background: 'none', border: 'none', color: '#60a5fa', cursor: 'pointer', marginBottom: 15, padding: 0, fontSize: 14 },
  empty: { color: '#888', textAlign: 'center', padding: 20 },
  muted: { color: '#888', fontSize: 12 },
  select: { width: '100%', padding: 10, fontSize: 16, borderRadius: 8, border: '1px solid #555', background: '#1e1e1e', color: '#fff', marginBottom: 12 },
  tableWrap: { overflowX: 'auto', background: '#1e1e1e', borderRadius: 8 },
  table: { width: '100%', borderCollapse: 'collapse', fontSize: 14 },
  th: { padding: '10px 12px', color: '#888', fontSize: 12, textTransform: 'uppercase', textAlign: 'right', borderBottom: '2px solid #444', whiteSpace: 'nowrap' },
  td: { padding: '8px 12px', borderBottom: '1px solid #2e2e2e', whiteSpace: 'nowrap' },
  num: { textAlign: 'right', fontVariantNumeric: 'tabular-nums' },
  closedRow: { background: '#191919' },
  tag: { color: '#888', fontSize: 11, marginLeft: 8 },
  totalRow: { fontWeight: 'bold', borderTop: '2px solid #444' },
  netBan: { padding: 16, borderRadius: 8, border: '1px solid', textAlign: 'center', margin: '15px 0 8px' },
}

export default AdminMonthlyView
