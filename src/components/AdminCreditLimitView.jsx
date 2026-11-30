import { useState, useEffect } from 'react'
import { api } from '../utils/api'

// Admin → Settings → Credit Limit: the most any one creditor may owe at once.
// The pay screen and the server both refuse credit that would take someone over it.
// Lowering it doesn't touch existing balances; people above it just can't take more.

const rs = (n) => `Rs. ${(n || 0).toLocaleString()}`

function AdminCreditLimitView({ user }) {
  const [current, setCurrent] = useState(null)
  const [input, setInput] = useState('')
  const [message, setMessage] = useState('')
  const [over, setOver] = useState([])

  useEffect(() => {
    let cancelled = false
    Promise.all([api.getSettings(), api.getCreditors()]).then(([st, cr]) => {
      if (cancelled) return
      setCurrent(st.creditLimit)
      setInput(String(st.creditLimit ?? ''))
      setOver((cr.creditors || []).filter(c => c.balance > st.creditLimit))
    })
    return () => { cancelled = true }
  }, [])

  const save = async () => {
    const amount = Number(input)
    if (input === '' || !Number.isInteger(amount) || amount < 0) { setMessage('Enter the limit in whole rupees'); return }
    const res = await api.setCreditLimit(amount, user.id)
    if (!res.success) { setMessage(res.message || 'Could not save'); return }
    setCurrent(res.creditLimit)
    const cr = await api.getCreditors()
    setOver((cr.creditors || []).filter(c => c.balance > res.creditLimit))
    setMessage(`✔ Credit limit is now ${rs(res.creditLimit)} per person.`)
  }

  return (
    <div>
      <h3 style={{ marginTop: 0 }}>💳 Credit Limit</h3>
      <p style={S.muted}>The most any one person can owe. A bill that would take them over it can't go on credit; the rest has to be paid in cash or QR.</p>
      <div style={S.currentBox}>
        <span style={S.muted}>Current limit per person</span>
        <span style={S.currentVal}>{current == null ? '…' : rs(current)}</span>
      </div>
      <label style={S.label}>New limit (Rs.)</label>
      <div style={S.row}>
        <input type="number" inputMode="numeric" value={input} onChange={e => { setInput(e.target.value.replace(/[^\d]/g, '')); setMessage('') }} style={S.input} aria-label="Credit limit" />
        <button onClick={save} style={S.saveBtn}>Save</button>
      </div>
      {message && <p style={{ ...S.muted, color: message.startsWith('✔') ? '#4ade80' : '#f87171' }}>{message}</p>}
      {over.length > 0 && (
        <div style={S.overBox}>
          <strong>Already over the limit</strong>
          <p style={S.muted}>They keep what they owe but can't take more on credit until they pay it down.</p>
          {over.map(c => <div key={c.id} style={S.overRow}><span>{c.name}</span><span>{rs(c.balance)}</span></div>)}
        </div>
      )}
    </div>
  )
}

const S = {
  muted: { color: '#888', fontSize: 13 },
  currentBox: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', background: '#1e1e1e', borderRadius: 8, padding: 15, margin: '15px 0' },
  currentVal: { fontSize: 24, fontWeight: 'bold' },
  label: { display: 'block', color: '#aaa', fontSize: 13, marginBottom: 6 },
  row: { display: 'flex', gap: 10 },
  input: { flex: 1, minWidth: 0, padding: 12, fontSize: 16, borderRadius: 8, border: '1px solid #555', background: '#1e1e1e', color: '#fff' },
  saveBtn: { background: '#2d5a2d', border: 'none', color: '#fff', borderRadius: 8, padding: '0 20px', cursor: 'pointer', fontWeight: 'bold', fontSize: 15 },
  overBox: { background: '#3d1e1e', border: '1px solid #5a2d2d', borderRadius: 8, padding: 12, marginTop: 15 },
  overRow: { display: 'flex', justifyContent: 'space-between', padding: '4px 0', fontSize: 14 },
}

export default AdminCreditLimitView
