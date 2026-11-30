import { useState, useEffect, useRef } from 'react'
import { api } from '../utils/api'

// 💱 Exchange: a customer sends QR and takes the same amount in cash from the drawer.
// Staff check the QR has arrived, then record it here. It lowers today's expected cash
// and raises expected QR by that amount; it is not a sale or an expense. An admin can
// undo a mistake.

const rs = (n) => `Rs. ${(n || 0).toLocaleString()}`
const fmtTime = (ts) => new Date(ts).toLocaleTimeString('en-NP', { hour: '2-digit', minute: '2-digit' })

function ExchangeView({ user, onBack, dayActive }) {
  const isAdmin = user.role === 'admin'
  const [amount, setAmount] = useState('')
  const [note, setNote] = useState('')
  const [list, setList] = useState([])
  const [message, setMessage] = useState('')
  const [confirming, setConfirming] = useState(false)
  const [saving, setSaving] = useState(false)
  const savingRef = useRef(false)
  const [confirmUndo, setConfirmUndo] = useState(null)

  const load = async () => setList((await api.getExchanges()).exchanges || [])
  useEffect(() => {
    let cancelled = false
    api.getExchanges().then(r => { if (!cancelled) setList(r.exchanges || []) })
    return () => { cancelled = true }
  }, [])

  const flash = (t) => { setMessage(t); setTimeout(() => setMessage(''), 3500) }
  const amountNum = Number(amount)
  const valid = Number.isInteger(amountNum) && amountNum > 0

  const save = async () => {
    if (!valid || savingRef.current) return
    savingRef.current = true
    setSaving(true)
    const res = await api.addExchange(amountNum, note, user.name)
    savingRef.current = false
    setSaving(false)
    setConfirming(false)
    if (!res.success) { flash(res.message || 'Could not record'); return }
    flash(`✔ ${rs(amountNum)} exchanged: give the customer ${rs(amountNum)} cash`)
    setAmount(''); setNote('')
    load()
  }

  const undo = async (x) => {
    const res = await api.voidExchange(x.id, user.id)
    setConfirmUndo(null)
    if (!res.success) { flash(res.message || 'Could not undo'); return }
    flash(`✔ ${rs(x.amount)} exchange undone`)
    load()
  }

  const total = list.filter(x => !x.voidedAt).reduce((s, x) => s + x.amount, 0)

  return (
    <div style={S.container}>
      <header style={S.header}>
        <button onClick={onBack} style={S.backButton}>← Back</button>
        <h1>💱 Exchange</h1>
      </header>

      <div style={S.content}>
        {message && <div style={{ ...S.message, color: message.startsWith('✔') ? '#4ade80' : '#f87171' }}>{message}</div>}

        <div style={S.card}>
          <h3 style={{ marginTop: 0 }}>Customer pays by QR, takes cash</h3>
          <p style={S.muted}>Check the QR payment has arrived before handing over cash.</p>
          {!dayActive ? (
            <p style={S.warn}>Start the day first, so this is counted in the drawer.</p>
          ) : (
            <>
              <label style={S.label}>Amount (Rs.)</label>
              <input type="number" inputMode="numeric" value={amount} onChange={e => { setAmount(e.target.value.replace(/[^\d]/g, '')); setConfirming(false) }} placeholder="e.g. 1000" style={S.input} autoFocus />
              <label style={S.label}>Who / note (optional)</label>
              <input value={note} onChange={e => setNote(e.target.value)} placeholder="e.g. Ram dai" style={S.input} />
              {confirming ? (
                <div style={S.confirmBox}>
                  <p style={{ margin: '0 0 10px' }}>QR of <strong>{rs(amountNum)}</strong> received? Give <strong>{rs(amountNum)}</strong> cash.</p>
                  <div style={{ display: 'flex', gap: 10 }}>
                    <button onClick={() => setConfirming(false)} style={S.cancelBtn} disabled={saving}>Back</button>
                    <button onClick={save} style={S.saveBtn} disabled={saving}>{saving ? 'Saving…' : 'Yes, record it'}</button>
                  </div>
                </div>
              ) : (
                <button onClick={() => setConfirming(true)} disabled={!valid} style={{ ...S.saveBtn, marginTop: 15, width: '100%', opacity: valid ? 1 : 0.5 }}>Record exchange</button>
              )}
            </>
          )}
        </div>

        <div style={S.card}>
          <div style={S.listHdr}><h3 style={{ margin: 0 }}>Today</h3><span style={S.muted}>{rs(total)} QR in · cash out</span></div>
          {list.length === 0 ? <p style={S.muted}>No exchanges today</p> : [...list].reverse().map(x => (
            <div key={x.id} style={{ ...S.row, opacity: x.voidedAt ? 0.5 : 1 }}>
              <div>
                <div style={{ textDecoration: x.voidedAt ? 'line-through' : 'none' }}><strong>{rs(x.amount)}</strong>{x.note ? ` · ${x.note}` : ''}</div>
                <div style={S.muted}>{fmtTime(x.at)} · {x.recordedBy}{x.voidedAt ? ` · undone by ${x.voidedBy}` : ''}</div>
              </div>
              {isAdmin && !x.voidedAt && (confirmUndo === x.id ? (
                <div style={{ display: 'flex', gap: 6 }}>
                  <button onClick={() => setConfirmUndo(null)} style={S.smallBtn}>Keep</button>
                  <button onClick={() => undo(x)} style={{ ...S.smallBtn, background: '#dc2626', border: 'none' }}>Undo it</button>
                </div>
              ) : <button onClick={() => setConfirmUndo(x.id)} style={S.undoBtn}>Undo</button>)}
            </div>
          ))}
        </div>
      </div>
    </div>
  )
}

const S = {
  container: { minHeight: '100vh', padding: '20px' },
  header: { textAlign: 'center', marginBottom: '20px', position: 'relative' },
  backButton: { position: 'absolute', left: 0, top: '50%', transform: 'translateY(-50%)', background: '#333', color: '#fff', border: 'none', padding: '10px 20px', borderRadius: '8px', cursor: 'pointer', fontSize: '16px' },
  content: { maxWidth: 480, margin: '0 auto', display: 'flex', flexDirection: 'column', gap: 15 },
  card: { background: '#2a2a2a', borderRadius: 12, padding: 20 },
  message: { textAlign: 'center', padding: 8 },
  muted: { color: '#888', fontSize: 13 },
  warn: { color: '#fbbf24', fontSize: 14 },
  label: { display: 'block', color: '#aaa', fontSize: 13, margin: '12px 0 6px' },
  input: { width: '100%', padding: 12, fontSize: 17, borderRadius: 8, border: '1px solid #555', background: '#333', color: '#fff', boxSizing: 'border-box' },
  confirmBox: { background: '#3d3420', border: '1px solid #8b7355', borderRadius: 8, padding: 12, marginTop: 15, color: '#fbbf24' },
  saveBtn: { flex: 1, padding: 14, fontSize: 16, fontWeight: 'bold', borderRadius: 8, border: 'none', background: '#2d5a2d', color: '#fff', cursor: 'pointer' },
  cancelBtn: { flex: 1, padding: 14, fontSize: 16, borderRadius: 8, border: '1px solid #555', background: 'transparent', color: '#fff', cursor: 'pointer' },
  listHdr: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 },
  row: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, padding: '10px 0', borderBottom: '1px solid #333' },
  undoBtn: { background: 'none', border: '1px solid #5a2d2d', color: '#f87171', borderRadius: 6, padding: '6px 12px', cursor: 'pointer', fontSize: 13 },
  smallBtn: { background: 'none', border: '1px solid #555', color: '#fff', borderRadius: 6, padding: '6px 10px', cursor: 'pointer', fontSize: 13 },
}

export default ExchangeView
