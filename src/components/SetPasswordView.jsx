import { useState } from 'react'
import { api } from '../utils/api'

// Shown to an admin who logged in with their old PIN: they must set a password
// (letters and numbers) before going any further. After this the PIN stops working.
function SetPasswordView({ user, currentSecret, onDone, onLogout }) {
  const [next, setNext] = useState('')
  const [confirm, setConfirm] = useState('')
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)

  const save = async () => {
    if (next !== confirm) { setError('The two passwords don\'t match'); return }
    setSaving(true)
    const res = await api.setPassword(user.id, currentSecret, next)
    setSaving(false)
    if (!res.success) { setError(res.message || 'Could not save'); return }
    onDone()
  }

  return (
    <div style={S.overlay}>
      <div style={S.modal}>
        <h2>🔒 Set your admin password</h2>
        <p style={S.muted}>
          Admins now log in with a password instead of the keypad, so nobody can see it over your shoulder.
          Use at least 6 characters with letters and numbers. Your PIN stops working after this.
        </p>
        <input type="password" value={next} onChange={e => { setNext(e.target.value); setError('') }} placeholder="New password" autoComplete="new-password" style={S.input} autoFocus aria-label="New password" />
        <input type="password" value={confirm} onChange={e => { setConfirm(e.target.value); setError('') }} onKeyDown={e => { if (e.key === 'Enter') save() }} placeholder="Type it again" autoComplete="new-password" style={S.input} aria-label="Confirm new password" />
        {error && <p style={S.error}>{error}</p>}
        <button onClick={save} disabled={!next || !confirm || saving} style={{ ...S.saveBtn, opacity: next && confirm && !saving ? 1 : 0.5 }}>{saving ? 'Saving…' : 'Save password'}</button>
        <button onClick={onLogout} style={S.link}>Log out</button>
      </div>
    </div>
  )
}

const S = {
  overlay: { position: 'fixed', inset: 0, background: '#1a1a1a', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16, zIndex: 2000 },
  modal: { background: '#2a2a2a', borderRadius: 12, padding: 25, width: '100%', maxWidth: 400, display: 'flex', flexDirection: 'column', gap: 12 },
  muted: { color: '#888', fontSize: 14, margin: 0 },
  input: { padding: 14, fontSize: 17, borderRadius: 8, border: '1px solid #555', background: '#333', color: '#fff' },
  error: { color: '#f87171', fontSize: 14, margin: 0 },
  saveBtn: { padding: 14, fontSize: 16, fontWeight: 'bold', borderRadius: 8, border: 'none', background: '#2d5a2d', color: '#fff', cursor: 'pointer' },
  link: { background: 'none', border: 'none', color: '#888', cursor: 'pointer', fontSize: 13 },
}

export default SetPasswordView
