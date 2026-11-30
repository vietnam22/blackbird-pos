import { useState, useEffect } from 'react'
import { api } from '../utils/api'
import { formatShifts } from '../utils/staffHours'

// "My Hours": the hours recorded for this person at each End Day, what they've earned,
// what's been paid, and any corrections an admin made. Hours are entered at End Day;
// there is no clock-in/out.
function StaffView({ user, onBack }) {
  const [balance, setBalance] = useState(null)
  const [loading, setLoading] = useState(true)

  const [showChangePinModal, setShowChangePinModal] = useState(false)
  const [currentPin, setCurrentPin] = useState('')
  const [newPin, setNewPin] = useState('')
  const [confirmPin, setConfirmPin] = useState('')
  const [changePinError, setChangePinError] = useState('')
  const [changePinSuccess, setChangePinSuccess] = useState('')
  const [changingPin, setChangingPin] = useState(false)

  useEffect(() => {
    const load = async () => {
      const res = await api.getWageBalances()
      setBalance((res.balances || []).find(b => b.userId === user.id) || null)
      setLoading(false)
    }
    load()
  }, [user.id])

  const handleChangePin = async () => {
    setChangePinError(''); setChangePinSuccess('')
    if (currentPin.length !== 4) { setChangePinError('Enter current 4-digit PIN'); return }
    if (newPin.length !== 4) { setChangePinError('New PIN must be 4 digits'); return }
    if (newPin !== confirmPin) { setChangePinError('New PINs do not match'); return }
    if (currentPin === newPin) { setChangePinError('New PIN must be different'); return }

    setChangingPin(true)
    const result = await api.changePin(user.id, currentPin, newPin)
    setChangingPin(false)
    if (result.success) {
      setChangePinSuccess('PIN changed successfully!')
      setTimeout(() => { setShowChangePinModal(false); setCurrentPin(''); setNewPin(''); setConfirmPin(''); setChangePinSuccess('') }, 1500)
    } else {
      setChangePinError(result.message || 'Failed to change PIN')
    }
  }

  const formatDate = (ts) => new Date(ts).toLocaleDateString('en-NP', { weekday: 'short', month: 'short', day: 'numeric' })
  const rs = (n) => `Rs. ${(n || 0).toLocaleString()}`

  if (loading) return <div style={{ padding: 40, textAlign: 'center' }}>Loading...</div>

  const days = [...(balance?.days || [])].sort((a, b) => new Date(b.dayStartedAt) - new Date(a.dayStartedAt)).slice(0, 30)

  return (
    <div style={styles.container}>
      <header style={styles.header}>
        <button onClick={onBack} style={styles.backButton}>← Back</button>
        <h1 style={styles.title}>👤 My Hours</h1>
        {/* Admins use a password, changed in Admin → Users */}
        {user.role === 'admin' ? <span style={{ width: 80 }} /> : <button onClick={() => setShowChangePinModal(true)} style={styles.changePinButton}>🔒 PIN</button>}
      </header>

      <div style={styles.greeting}>{user.name}</div>

      <div style={styles.content}>
        {balance && (
          <div style={styles.card}>
            <div style={styles.statsRow}>
              <div style={styles.stat}><span style={styles.statLabel}>Hours</span><span style={styles.statValue}>{balance.totalHours}h</span></div>
              <div style={styles.stat}><span style={styles.statLabel}>Earned</span><span style={styles.statValue}>{rs(balance.totalEarned)}</span></div>
              <div style={styles.stat}><span style={styles.statLabel}>Paid</span><span style={styles.statValue}>{rs(balance.totalPaid)}</span></div>
            </div>
            <div style={styles.pending}>
              {balance.pending > 0 ? <>Still to be paid: <strong>{rs(balance.pending)}</strong></>
                : balance.pending < 0 ? <>Paid in advance: <strong>{rs(-balance.pending)}</strong></>
                : <>✔ All paid</>}
            </div>
          </div>
        )}

        <div style={styles.card}>
          <h3>Recorded hours</h3>
          <p style={styles.hint}>Shifts are entered at End Day. Ask an admin if something looks wrong.</p>
          {days.length === 0 ? (
            <p style={styles.emptyText}>No hours recorded yet</p>
          ) : (
            <div style={styles.shiftList}>
              {days.map(d => (
                <div key={d.dayId} style={styles.shiftRow}>
                  <div style={styles.shiftDate}>{formatDate(d.dayStartedAt)}</div>
                  <div style={styles.shiftTimes}>
                    <div>{formatShifts(d.shifts)}</div>
                    <div style={styles.sub}>{d.hours}h × Rs.{d.hourlyRate}</div>
                    {d.originalShifts && <div style={styles.edited}>changed from {formatShifts(d.originalShifts) || 'no shifts'} ({d.originalHours}h) by {d.editedBy}</div>}
                  </div>
                  <div style={styles.shiftHours}>{rs(d.amount)}</div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {showChangePinModal && (
        <div style={styles.modalOverlay}>
          <div style={styles.modal}>
            <h3>🔒 Change PIN</h3>
            <div style={styles.inputGroup}>
              <label style={styles.inputLabel}>Current PIN</label>
              <input type="password" value={currentPin} onChange={e => setCurrentPin(e.target.value.replace(/\D/g, '').slice(0, 4))} style={styles.pinInput} placeholder="••••" maxLength={4} autoFocus />
            </div>
            <div style={styles.inputGroup}>
              <label style={styles.inputLabel}>New PIN</label>
              <input type="password" value={newPin} onChange={e => setNewPin(e.target.value.replace(/\D/g, '').slice(0, 4))} style={styles.pinInput} placeholder="••••" maxLength={4} />
            </div>
            <div style={styles.inputGroup}>
              <label style={styles.inputLabel}>Confirm New PIN</label>
              <input type="password" value={confirmPin} onChange={e => setConfirmPin(e.target.value.replace(/\D/g, '').slice(0, 4))} style={styles.pinInput} placeholder="••••" maxLength={4} />
            </div>
            {changePinError && <p style={styles.error}>{changePinError}</p>}
            {changePinSuccess && <p style={styles.success}>{changePinSuccess}</p>}
            <div style={styles.modalButtons}>
              <button onClick={() => { setShowChangePinModal(false); setCurrentPin(''); setNewPin(''); setConfirmPin(''); setChangePinError(''); setChangePinSuccess('') }} style={styles.cancelButton}>Cancel</button>
              <button onClick={handleChangePin} disabled={changingPin} style={styles.confirmButton}>{changingPin ? 'Changing...' : 'Change PIN'}</button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

const styles = {
  container: { minHeight: '100vh', padding: '20px' },
  header: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '10px' },
  backButton: { background: '#333', color: '#fff', border: 'none', padding: '10px 20px', borderRadius: '8px', cursor: 'pointer', fontSize: '16px' },
  title: { margin: 0, fontSize: '24px' },
  changePinButton: { background: '#1e3a5f', color: '#fff', border: 'none', padding: '10px 16px', borderRadius: '8px', cursor: 'pointer', fontSize: '14px' },
  greeting: { textAlign: 'center', fontSize: '16px', color: '#888', marginBottom: '20px' },
  content: { maxWidth: '500px', margin: '0 auto', display: 'flex', flexDirection: 'column', gap: '20px' },
  card: { background: '#2a2a2a', borderRadius: '12px', padding: '20px' },
  statsRow: { display: 'flex', gap: '10px' },
  stat: { flex: 1, background: '#1e1e1e', borderRadius: '8px', padding: '12px', textAlign: 'center' },
  statLabel: { display: 'block', color: '#888', fontSize: '12px', marginBottom: '4px' },
  statValue: { fontSize: '18px', fontWeight: 'bold' },
  pending: { textAlign: 'center', marginTop: '15px', color: '#ccc' },
  hint: { color: '#888', fontSize: '13px', marginTop: '5px' },
  sub: { color: '#888', fontSize: '12px' },
  edited: { color: '#fbbf24', fontSize: '11px', marginTop: '2px' },
  emptyText: { color: '#666', textAlign: 'center', padding: '20px' },
  shiftList: { marginTop: '15px' },
  shiftRow: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '12px 0', borderBottom: '1px solid #333', gap: '10px' },
  shiftDate: { color: '#888', minWidth: '90px' },
  shiftTimes: { flex: 1, textAlign: 'center' },
  shiftHours: { fontWeight: 'bold', minWidth: '70px', textAlign: 'right' },
  modalOverlay: { position: 'fixed', top: 0, left: 0, right: 0, bottom: 0, background: 'rgba(0,0,0,0.8)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1000 },
  modal: { background: '#2a2a2a', padding: '30px', borderRadius: '12px', minWidth: '300px', textAlign: 'center' },
  pinInput: { width: '100%', padding: '15px', fontSize: '24px', textAlign: 'center', letterSpacing: '10px', border: '1px solid #555', borderRadius: '8px', background: '#333', color: '#fff', marginBottom: '15px', boxSizing: 'border-box' },
  error: { color: '#f87171', marginBottom: '15px', fontSize: '14px' },
  success: { color: '#4ade80', marginBottom: '15px', fontSize: '14px' },
  modalButtons: { display: 'flex', gap: '10px' },
  cancelButton: { flex: 1, padding: '12px', background: '#444', color: '#fff', border: 'none', borderRadius: '8px', cursor: 'pointer', fontSize: '16px' },
  confirmButton: { flex: 1, padding: '12px', background: '#2d5a2d', color: '#fff', border: 'none', borderRadius: '8px', cursor: 'pointer', fontSize: '16px', fontWeight: 'bold' },
  inputGroup: { marginBottom: '15px' },
  inputLabel: { display: 'block', marginBottom: '5px', fontSize: '14px', color: '#aaa', textAlign: 'left' },
}

export default StaffView
