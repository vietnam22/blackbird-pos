import { useState, useEffect } from 'react'
import { api } from '../utils/api'

// Admin → Settings → Fixed Costs.
// Rent and internet are fixed daily amounts, each changeable on its own (from today
// onwards; earlier days keep theirs). They count once per date, even on days the shop
// is closed. Electricity is entered once a month at the month's last close
// (units × price per unit); the readings so far are listed here.

const rs = (n) => `Rs. ${(n || 0).toLocaleString()}`
const fmtDate = (d) => new Date(`${d}T00:00:00Z`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' })
const monthName = (ym) => {
  const [y, m] = ym.split('-').map(Number)
  return new Date(Date.UTC(y, m - 1, 1)).toLocaleDateString('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' })
}

function CostCard({ kind, label, icon, hint, current, history, user, onSaved }) {
  const [input, setInput] = useState(current == null ? '' : String(current))
  const [message, setMessage] = useState('')

  const save = async () => {
    const amount = Number(input)
    if (input === '' || !Number.isInteger(amount) || amount < 0) { setMessage('Enter the amount in whole rupees'); return }
    if (amount === current) { setMessage('That is already the current amount'); return }
    const res = await api.setFixedCost(kind, amount, user.id)
    if (!res.success) { setMessage(res.message || 'Could not save'); return }
    setMessage(`✔ ${label} is now ${rs(amount)} a day, from today. Earlier days keep their amount.`)
    onSaved()
  }

  return (
    <div style={S.section}>
      <div style={S.currentRow}>
        <span><span style={{ fontSize: 18 }}>{icon}</span> <strong>{label}</strong> <span style={S.muted}>per day</span></span>
        <span style={S.currentVal}>{current == null ? '…' : rs(current)}</span>
      </div>
      {hint && <p style={S.muted}>{hint}</p>}
      <div style={S.row}>
        <input type="number" inputMode="numeric" value={input} onChange={e => { setInput(e.target.value.replace(/[^\d]/g, '')); setMessage('') }} style={S.input} aria-label={`${label} per day`} />
        <button onClick={save} style={S.saveBtn}>Save</button>
      </div>
      {message && <p style={{ ...S.muted, color: message.startsWith('✔') ? '#4ade80' : '#f87171' }}>{message}</p>}
      {history.length > 0 && (
        <div style={{ marginTop: 8 }}>
          {[...history].sort((a, b) => b.from.localeCompare(a.from)).map(h => (
            <div key={h.from} style={S.histRow}>
              <span>From {fmtDate(h.from)}</span>
              <span><strong>{rs(h.amount)}</strong> <span style={S.muted}>· {h.changedBy}</span></span>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

function AdminFixedCostsView({ user }) {
  const [settings, setSettings] = useState(null)
  const [electricity, setElectricity] = useState({ months: {}, due: null })

  const load = async () => {
    const [st, el] = await Promise.all([api.getSettings(), api.getElectricity()])
    setSettings(st); setElectricity(el)
  }
  useEffect(() => {
    let cancelled = false
    Promise.all([api.getSettings(), api.getElectricity()]).then(([st, el]) => {
      if (!cancelled) { setSettings(st); setElectricity(el) }
    })
    return () => { cancelled = true }
  }, [])

  if (!settings) return <div style={S.card}><p style={S.muted}>Loading…</p></div>

  const months = Object.entries(electricity.months || {}).sort((a, b) => b[0].localeCompare(a[0]))

  return (
    <div style={S.card}>
      <h3 style={{ marginTop: 0 }}>💡 Fixed Costs</h3>
      <p style={S.muted}>
        Counted in Total Out once a day, including days the shop is closed: {rs(settings.dailyFixedTotal)} a day right now.
      </p>

      <CostCard kind="rent" label="Rent" icon="🏠" current={settings.dailyRent} history={settings.rentHistory || []} user={user} onSaved={load} />
      <CostCard kind="internet" label="Internet" icon="🌐" hint="e.g. Rs 12,000 a year ÷ 365 ≈ Rs 30 a day" current={settings.dailyInternet} history={settings.internetHistory || []} user={user} onSaved={load} />

      <div style={S.section}>
        <div style={S.currentRow}><span><span style={{ fontSize: 18 }}>⚡</span> <strong>Electricity</strong> <span style={S.muted}>monthly</span></span></div>
        <p style={S.muted}>Whoever closes the shop on the month's last day enters the units used and the price per unit. It counts on that month's last date.</p>
        {electricity.due && <p style={{ ...S.muted, color: '#fbbf24' }}>{electricity.due.label}'s reading will be asked for at the next close.</p>}
        {months.length === 0 ? <p style={S.muted}>No readings yet</p> : months.map(([ym, e]) => (
          <div key={ym} style={S.histRow}>
            <span>{monthName(ym)}</span>
            <span><strong>{rs(e.amount)}</strong> <span style={S.muted}>· {e.units} units × Rs. {e.rate} · {e.enteredBy}</span></span>
          </div>
        ))}
      </div>
    </div>
  )
}

const S = {
  card: { background: '#2d2d2d', borderRadius: 12, padding: 20 },
  muted: { color: '#888', fontSize: 13 },
  section: { background: '#1e1e1e', borderRadius: 8, padding: 14, marginTop: 14 },
  currentRow: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 },
  currentVal: { fontSize: 22, fontWeight: 'bold' },
  row: { display: 'flex', gap: 10, marginTop: 8 },
  input: { flex: 1, minWidth: 0, padding: 12, fontSize: 16, borderRadius: 8, border: '1px solid #555', background: '#2d2d2d', color: '#fff' },
  saveBtn: { background: '#2d5a2d', border: 'none', color: '#fff', borderRadius: 8, padding: '0 20px', cursor: 'pointer', fontWeight: 'bold', fontSize: 15 },
  histRow: { display: 'flex', justifyContent: 'space-between', gap: 10, padding: '7px 0', borderBottom: '1px solid #2e2e2e', fontSize: 14 },
}

export default AdminFixedCostsView
