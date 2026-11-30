import { useState, useEffect } from 'react'
import { api } from '../utils/api'

// Admin → Settings → Summary Emails: who receives the day-end and monthly emails.
function AdminEmailsView() {
  const [recipients, setRecipients] = useState([])
  const [newEmail, setNewEmail] = useState('')

  useEffect(() => {
    let cancelled = false
    api.getEmailRecipients().then(d => { if (!cancelled) setRecipients(d.recipients || []) })
    return () => { cancelled = true }
  }, [])

  const add = async () => {
    if (!newEmail || !newEmail.includes('@')) return
    const result = await api.addEmailRecipient(newEmail)
    if (result.success !== false) { setRecipients(result.recipients || []); setNewEmail('') }
  }

  const remove = async (email) => {
    const result = await api.deleteEmailRecipient(email)
    if (result.success !== false) setRecipients(result.recipients || [])
  }

  return (
    <div>
      <h3 style={{ marginTop: 0 }}>✉️ Summary Emails</h3>
      <p style={{ color: '#888', fontSize: 13 }}>These addresses get the day-end summary and the monthly summary.</p>
      <div style={{ display: 'flex', gap: 10, marginBottom: 20 }}>
        <input type="email" value={newEmail} onChange={e => setNewEmail(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') add() }} placeholder="Add email address" style={S.input} />
        <button onClick={add} style={S.addBtn}>Add</button>
      </div>
      {recipients.length === 0 ? <p style={S.empty}>No email recipients configured</p> : recipients.map(email => (
        <div key={email} style={S.row}>
          <span>{email}</span>
          <button onClick={() => remove(email)} style={S.removeBtn}>Remove</button>
        </div>
      ))}
    </div>
  )
}

const S = {
  input: { flex: 1, padding: 10, borderRadius: 8, border: '1px solid #555', background: '#1e1e1e', color: '#fff', fontSize: 16 },
  addBtn: { padding: '10px 20px', borderRadius: 8, border: 'none', background: '#2d5a2d', color: '#fff', fontSize: 16, cursor: 'pointer' },
  empty: { color: '#888', textAlign: 'center', padding: 20 },
  row: { background: '#1e1e1e', borderRadius: 8, padding: 12, marginBottom: 10, display: 'flex', justifyContent: 'space-between', alignItems: 'center' },
  removeBtn: { background: '#5a2d2d', border: 'none', color: '#f87171', padding: '5px 10px', borderRadius: 5, cursor: 'pointer' },
}

export default AdminEmailsView
