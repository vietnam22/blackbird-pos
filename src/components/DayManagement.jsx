import { useState, useEffect } from 'react'
import { api } from '../utils/api'
import StaffHoursForm from './StaffHoursForm'
import { EmailSendDialog } from './EmailStatus'
import { staffForHours, shiftsMapFrom, entriesFrom, shiftsFormError } from '../utils/staffHours'

// Start Day: count cash → PIN.
// End Day:   enter staff shifts → count cash and QR (without seeing what's expected)
//             → PIN → closed, and only then the summary is shown and emailed.
// Every figure shown here comes from the server's /api/summary, the same source the
// Sales screen, admin history and the day-end email use.
function DayManagement({ dayStatus, user, onStartDay, onEndDay, onClose, onVerifyPin, openTabs }) {
  // 'main' | 'cash' | 'hours' | 'electricity' | 'count' | 'pin' | 'done'
  const [step, setStep] = useState('main')
  const [action, setAction] = useState(null)
  const [pin, setPin] = useState('')
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)
  const [processing, setProcessing] = useState(false)

  const [startingCash, setStartingCash] = useState('')
  const [staffRows, setStaffRows] = useState([])
  const [shifts, setShifts] = useState({})
  const [daySummary, setDaySummary] = useState(null)
  // What the staff actually counted at close; entered before any expected figure is shown
  const [countedCash, setCountedCash] = useState('')
  const [countedQR, setCountedQR] = useState('')
  // Monthly electricity reading, asked for at the month's last close
  const [powerDue, setPowerDue] = useState(null) // { month, label }
  const [units, setUnits] = useState('')
  const [unitRate, setUnitRate] = useState('')
  // Day-end email after the close: 'sending' (dialog up) | 'sent' | 'skipped'
  const [emailStatus, setEmailStatus] = useState(null)

  const isActive = dayStatus?.currentDay != null

  const openTablesList = Object.keys(openTabs || {}).filter(key => {
    if (key === '_counter') return false
    const tab = openTabs[key]
    return tab && tab.items && tab.items.length > 0
  })
  const hasOpenTabs = openTablesList.length > 0
  const canEndDay = !hasOpenTabs

  useEffect(() => { setError('') }, [step])

  const handleStartClick = () => {
    setAction('start')
    setStartingCash('')
    setStep('cash')
  }

  // Today was already closed: reopen the same day (no new starting cash)
  const reopenable = !isActive && dayStatus?.reopenable
  const handleReopenClick = () => {
    setAction('reopen')
    setPin('')
    setStep('pin')
  }

  const handleCashInputNext = () => {
    if (startingCash === '' || isNaN(Number(startingCash))) {
      setError('Enter valid starting cash amount')
      return
    }
    setPin('')
    setStep('pin')
  }

  // Step 1 of End Day: load staff, pre-filled with any shifts already saved for today
  const handleEndClick = async () => {
    if (!canEndDay) return
    setLoading(true)
    // Read fresh: shifts may have been saved since the app last loaded the day
    const [users, status] = await Promise.all([api.getUsers(), api.getDayStatus()])
    const wages = status.currentDay?.wages || []
    setStaffRows(staffForHours(users || [], wages))
    setShifts(shiftsMapFrom(wages))
    setAction('end')
    setLoading(false)
    setStep('hours')
  }

  // Step 2: save the shifts on the open day, then count the drawer
  const handleHoursNext = async () => {
    const problem = shiftsFormError(staffRows, shifts)
    if (problem) { setError(problem); return }
    setLoading(true)
    const saved = await api.saveDayWages('current', entriesFrom(staffRows, shifts), user.id)
    if (!saved.success) {
      setLoading(false)
      setError(saved.message || 'Could not save shifts')
      return
    }
    // Last day of the month (or a missed one): electricity before the count
    const { due } = await api.getElectricity()
    setLoading(false)
    setCountedCash('')
    setCountedQR('')
    if (due) {
      setPowerDue(due)
      setUnits(''); setUnitRate('')
      setStep('electricity')
    } else {
      setStep('count')
    }
  }

  const powerTotal = Math.round((Number(units) || 0) * (Number(unitRate) || 0))
  const handleElectricityNext = async () => {
    if (units === '' || !(Number(units) >= 0)) { setError('Enter the units used'); return }
    if (!(Number(unitRate) > 0)) { setError('Enter the price per unit'); return }
    setLoading(true)
    const res = await api.addElectricity(powerDue.month, Number(units), Number(unitRate), user.name)
    setLoading(false)
    if (!res.success) { setError(res.message || 'Could not save'); return }
    setPowerDue(null)
    setStep('count')
  }

  // Step 3: blind count. Both figures are required (0 is fine).
  const handleCountNext = () => {
    if (countedCash === '' || countedQR === '') { setError('Enter both amounts (0 if none)'); return }
    setPin('')
    setStep('pin')
  }

  // Staff confirm with their 4-digit PIN, admins with their password
  const usesPassword = user.role === 'admin'
  const handlePinSubmit = async () => {
    if (usesPassword ? !pin : pin.length !== 4) {
      setError(usesPassword ? 'Enter your password' : 'Enter 4-digit PIN')
      return
    }
    setProcessing(true)
    setError('')
    try {
      const result = await onVerifyPin(pin)
      if (!result.success) {
        setError(usesPassword ? 'Wrong password' : 'Invalid PIN')
        setPin('')
        return
      }
      if (action === 'start' || action === 'reopen') {
        const startResult = await onStartDay(result.user.id, result.user.name, action === 'reopen' ? null : Number(startingCash))
        if (startResult.success) onClose()
        else setError(startResult.message || 'Failed to start day')
      } else {
        const endResult = await onEndDay(result.user.id, result.user.name, Number(countedCash), Number(countedQR))
        if (endResult.success) {
          // Show exactly what was saved and emailed
          setDaySummary(endResult.day.summary)
          setEmailStatus('sending')
          setStep('done')
        } else {
          setError(endResult.message || 'Failed to end day')
        }
      }
    } catch (err) {
      console.error('[DayMgmt] Error in PIN submit:', err)
      setError('An error occurred: ' + err.message)
    } finally {
      setProcessing(false)
    }
  }

  const cancelFlow = () => { setStep('main'); setPin('') }

  const handleKeyDown = (e) => {
    if (e.key === 'Enter') {
      if (step === 'cash') handleCashInputNext()
      else if (step === 'count') handleCountNext()
      else if (step === 'pin' && !processing) handlePinSubmit()
    } else if (e.key === 'Escape') {
      cancelFlow()
    }
  }

  const formatDateTime = (timestamp) => {
    if (!timestamp) return 'N/A'
    return new Date(timestamp).toLocaleString('en-NP', {
      month: 'short', day: 'numeric', year: 'numeric', hour: '2-digit', minute: '2-digit',
    })
  }
  const rs = (n) => `Rs. ${(n || 0).toLocaleString()}`

  if (loading) {
    return (
      <div style={styles.overlay}>
        <div style={styles.modal}><p>Loading...</p></div>
      </div>
    )
  }

  // Day closed: show the saved snapshot
  if (step === 'done' && daySummary) {
    return (
      <div style={styles.overlay}>
        <div style={styles.modal}>
          <h2>✅ Day Closed Successfully</h2>
          {[
            ['💵 Cash in counter', daySummary.expectedCash, daySummary.countedCash, daySummary.cashDifference],
            ['📱 QR received', daySummary.expectedQR, daySummary.countedQR, daySummary.qrDifference],
          ].map(([label, expected, counted, diff]) => (
            <div key={label} style={styles.countResult}>
              <div style={styles.countResultLabel}>{label}</div>
              <div style={styles.breakdownRow}><span>Expected</span><span>{rs(expected)}</span></div>
              <div style={styles.breakdownRow}><span>Counted</span><span style={{ fontWeight: 'bold' }}>{rs(counted)}</span></div>
              <div style={{ ...styles.breakdownRow, fontWeight: 'bold', color: diff === 0 ? '#4ade80' : diff > 0 ? '#fbbf24' : '#f87171' }}>
                <span>{diff === 0 ? 'Matches' : diff > 0 ? 'Over' : 'Short'}</span>
                <span>{diff === 0 ? '✔' : rs(Math.abs(diff))}</span>
              </div>
            </div>
          ))}
          {daySummary.exchangeTotal > 0 && (
            <p style={styles.helperText}>💱 Includes {rs(daySummary.exchangeTotal)} exchanged today (QR in, cash out)</p>
          )}
          <div style={styles.summaryGrid}>
            <div style={styles.summaryBox}>
              <span style={styles.summaryLabel}>🧾 Total Sales</span>
              <span style={styles.summaryValue}>{rs(daySummary.totalSales)}</span>
              <span style={{ display: 'block', color: '#888', fontSize: '12px', marginTop: '2px' }}>{daySummary.billCount} {daySummary.billCount === 1 ? 'bill' : 'bills'}</span>
            </div>
            <div style={styles.summaryBox}>
              <span style={styles.summaryLabel}>📦 Inventory Spent</span>
              <span style={{ ...styles.summaryValue, color: '#f87171' }}>{rs(daySummary.inventoryTotal)}</span>
            </div>
          </div>
          {emailStatus === 'sent' && <p style={styles.emailNote}>📧 Summary email sent</p>}
          {emailStatus === 'skipped' && <p style={{ ...styles.emailNote, color: '#f87171' }}>📧 Email not sent yet. It will go out by itself when the internet is back.</p>}
          <button onClick={onClose} style={styles.closeButton}>Close</button>
        </div>
        {emailStatus === 'sending' && <EmailSendDialog onDone={setEmailStatus} />}
      </div>
    )
  }

  // End Day step 1: shifts worked (no pay shown here)
  if (step === 'hours') {
    return (
      <div style={styles.overlay}>
        <div style={{ ...styles.modal, maxWidth: '480px' }}>
          <h2>🔴 End Day</h2>
          <p style={styles.subtitle}>When did each person work today? Add a shift for each stretch they worked.</p>
          <StaffHoursForm rows={staffRows} shifts={shifts} onChange={setShifts} />
          <p style={styles.helperText}>Times are in half hours. An admin can correct them later.</p>
          {error && <p style={styles.error}>{error}</p>}
          <div style={styles.buttonRow}>
            <button onClick={cancelFlow} style={styles.cancelButton}>Cancel</button>
            <button onClick={handleHoursNext} style={styles.confirmButton}>Next</button>
          </div>
        </div>
      </div>
    )
  }

  // End Day, last day of the month: electricity units × price per unit
  if (step === 'electricity' && powerDue) {
    return (
      <div style={styles.overlay}>
        <div style={styles.modal}>
          <h2>⚡ Electricity</h2>
          <p style={styles.subtitle}>End of {powerDue.label}: read the electricity meter</p>
          <div style={styles.inputGroup}>
            <label>Units used this month</label>
            <input type="number" inputMode="decimal" min="0" step="any" value={units} onChange={e => { setUnits(e.target.value); setError('') }} placeholder="e.g. 320" style={styles.cashInput} autoFocus />
          </div>
          <div style={styles.inputGroup}>
            <label>Price per unit (Rs.)</label>
            <input type="number" inputMode="decimal" min="0" step="any" value={unitRate} onChange={e => { setUnitRate(e.target.value); setError('') }} placeholder="e.g. 12" style={styles.cashInput} />
          </div>
          {powerTotal > 0 && <p style={styles.helperText}>Electricity for {powerDue.label}: Rs. {powerTotal.toLocaleString()}</p>}
          {error && <p style={styles.error}>{error}</p>}
          <div style={styles.buttonRow}>
            <button onClick={() => setStep('hours')} style={styles.cancelButton}>← Shifts</button>
            <button onClick={handleElectricityNext} style={styles.endButtonSmall}>Next</button>
          </div>
        </div>
      </div>
    )
  }

  // End Day step 2: count the drawer and the QR received. Nothing expected is shown,
  // so the figures are entered as they are.
  if (step === 'count') {
    return (
      <div style={styles.overlay}>
        <div style={styles.modal}>
          <h2>🔴 End Day</h2>
          <p style={styles.subtitle}>Count the money and enter exactly what you have</p>
          <div style={styles.inputGroup}>
            <label>💵 Cash in counter (Rs.)</label>
            <input type="number" inputMode="numeric" value={countedCash} onChange={e => { setCountedCash(e.target.value.replace(/[^\d]/g, '')); setError('') }} onKeyDown={handleKeyDown} placeholder="Count the drawer" style={styles.cashInput} autoFocus />
          </div>
          <div style={styles.inputGroup}>
            <label>📱 QR received today (Rs.)</label>
            <input type="number" inputMode="numeric" value={countedQR} onChange={e => { setCountedQR(e.target.value.replace(/[^\d]/g, '')); setError('') }} onKeyDown={handleKeyDown} placeholder="Check the QR app" style={styles.cashInput} />
          </div>
          <p style={styles.helperText}>These can't be changed after the day is closed.</p>
          {error && <p style={styles.error}>{error}</p>}
          <div style={styles.buttonRow}>
            <button onClick={() => setStep('hours')} style={styles.cancelButton}>← Shifts</button>
            <button onClick={handleCountNext} style={styles.endButtonSmall}>Next</button>
          </div>
        </div>
      </div>
    )
  }

  // Start Day: cash count
  if (step === 'cash') {
    return (
      <div style={styles.overlay}>
        <div style={styles.modal}>
          <h2>🟢 Start Day</h2>
          <p style={styles.subtitle}>Count and enter cash in register</p>
          <div style={styles.inputGroup}>
            <label>Starting Cash (Rs.)</label>
            <input
              type="number"
              value={startingCash}
              onChange={(e) => { setStartingCash(e.target.value); setError('') }}
              onKeyDown={handleKeyDown}
              placeholder="e.g., 5000"
              style={styles.cashInput}
              autoFocus
            />
          </div>
          {error && <p style={styles.error}>{error}</p>}
          <div style={styles.buttonRow}>
            <button onClick={cancelFlow} style={styles.cancelButton}>Cancel</button>
            <button onClick={handleCashInputNext} style={styles.confirmButton}>Next</button>
          </div>
        </div>
      </div>
    )
  }

  // PIN confirmation (start or end)
  if (step === 'pin') {
    return (
      <div style={styles.overlay}>
        <div style={styles.modal}>
          <h2>{action === 'start' ? '🟢 Start Day' : action === 'reopen' ? '🟢 Reopen Today' : '🔴 End Day'}</h2>
          <p style={styles.subtitle}>Enter your {usesPassword ? 'password' : 'PIN'} to confirm</p>
          <input
            type="password"
            value={pin}
            onChange={(e) => { setPin(usesPassword ? e.target.value : e.target.value.replace(/[^0-9]/g, '').slice(0, 4)); setError('') }}
            onKeyDown={handleKeyDown}
            placeholder={usesPassword ? 'Enter password' : 'Enter PIN'}
            autoComplete="off"
            style={usesPassword ? { ...styles.pinInput, letterSpacing: 'normal', fontSize: '18px' } : styles.pinInput}
            autoFocus
            maxLength={usesPassword ? undefined : 4}
            disabled={processing}
          />
          {error && <p style={styles.error}>{error}</p>}
          <div style={styles.buttonRow}>
            <button onClick={() => setStep(action === 'end' ? 'count' : action === 'reopen' ? 'main' : 'cash')} style={styles.cancelButton} disabled={processing}>Back</button>
            <button onClick={handlePinSubmit} style={styles.confirmButton} disabled={processing}>
              {processing ? 'Processing...' : 'Confirm'}
            </button>
          </div>
        </div>
      </div>
    )
  }

  // Main Day Management screen
  return (
    <div style={styles.overlay}>
      <div style={styles.modal}>
        <h2>Day Management</h2>

        {error && <p style={styles.error}>{error}</p>}

        {isActive ? (
          <div style={styles.section}>
            <div style={styles.statusActive}>🟢 Shop is OPEN</div>
            <div style={styles.info}>Opened: {formatDateTime(dayStatus.currentDay.startedAt)}</div>
            <div style={styles.info}>By: {dayStatus.currentDay.startedBy?.userName || 'Unknown'}</div>
            {dayStatus.currentDay.startingCash !== undefined && (
              <div style={styles.info}>Starting Cash: Rs. {dayStatus.currentDay.startingCash.toLocaleString()}</div>
            )}

            {hasOpenTabs && (
              <div style={styles.blockersSection}>
                <h4 style={styles.blockersTitle}>⚠️ Cannot close yet:</h4>
                <div style={styles.blockerItem}>
                  <span style={styles.blockerIcon}>🍽️</span>
                  <span>Open tabs: {openTablesList.join(', ')}</span>
                </div>
              </div>
            )}

            <button
              onClick={handleEndClick}
              style={{ ...styles.endButton, opacity: canEndDay ? 1 : 0.5, cursor: canEndDay ? 'pointer' : 'not-allowed' }}
              disabled={!canEndDay}
            >
              End Day & Close Shop
            </button>
            {!canEndDay && <p style={styles.helperText}>Settle all tables first</p>}
          </div>
        ) : (
          <div style={styles.section}>
            <div style={styles.statusInactive}>🔴 Shop is CLOSED</div>
            {dayStatus?.history?.length > 0 && (
              <div style={styles.lastDayInfo}>
                <p style={styles.lastDayTitle}>Last Session:</p>
                <p style={styles.lastDayDetail}>
                  {formatDateTime(dayStatus.history[dayStatus.history.length - 1]?.startedAt)} -{' '}
                  {formatDateTime(dayStatus.history[dayStatus.history.length - 1]?.endedAt)}
                </p>
              </div>
            )}
            {reopenable ? (
              <>
                <p style={styles.reopenNote}>
                  Today was closed at {formatDateTime(dayStatus.reopenable.endedAt)}. Reopening continues the same day:
                  its sales, shifts and starting cash are kept, and the next close covers the whole day.
                </p>
                <button onClick={handleReopenClick} style={styles.startButton}>Reopen Today</button>
              </>
            ) : (
              <button onClick={handleStartClick} style={styles.startButton}>Start Day & Open Shop</button>
            )}
          </div>
        )}

        <button onClick={onClose} style={styles.closeButton}>Close</button>
      </div>
    </div>
  )
}

const styles = {
  overlay: { position: 'fixed', top: 0, left: 0, right: 0, bottom: 0, background: 'rgba(0,0,0,0.8)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1000 },
  modal: { background: '#2a2a2a', padding: '30px', borderRadius: '12px', minWidth: '350px', maxWidth: '450px', textAlign: 'center', maxHeight: '90vh', overflowY: 'auto' },
  subtitle: { color: '#888', marginBottom: '20px' },
  section: { margin: '25px 0' },
  statusActive: { fontSize: '20px', color: '#4ade80', marginBottom: '15px' },
  statusInactive: { fontSize: '20px', color: '#f87171', marginBottom: '15px' },
  info: { color: '#888', marginBottom: '5px' },
  lastDayInfo: { background: '#333', padding: '15px', borderRadius: '8px', marginBottom: '20px' },
  lastDayTitle: { color: '#888', fontSize: '12px', marginBottom: '5px' },
  lastDayDetail: { color: '#aaa', fontSize: '14px' },
  blockersSection: { background: '#3d2a2a', border: '1px solid #5a3d3d', borderRadius: '8px', padding: '15px', marginTop: '20px', marginBottom: '15px', textAlign: 'left' },
  blockersTitle: { color: '#f87171', marginBottom: '10px', fontSize: '14px' },
  blockerItem: { display: 'flex', alignItems: 'center', gap: '10px', padding: '8px 0', color: '#fca5a5', fontSize: '14px' },
  blockerIcon: { fontSize: '16px' },
  helperText: { color: '#888', fontSize: '12px', marginTop: '10px' },
  inputGroup: { marginBottom: '15px', textAlign: 'left' },
  cashInput: { width: '100%', padding: '15px', fontSize: '18px', border: '1px solid #555', borderRadius: '8px', background: '#333', color: '#fff', marginTop: '8px', boxSizing: 'border-box' },
  pinInput: { width: '100%', padding: '15px', fontSize: '24px', textAlign: 'center', letterSpacing: '10px', border: '1px solid #555', borderRadius: '8px', background: '#333', color: '#fff', marginBottom: '15px', boxSizing: 'border-box' },
  error: { color: '#f87171', marginBottom: '15px', fontSize: '14px' },
  buttonRow: { display: 'flex', gap: '10px' },
  cancelButton: { flex: 1, background: '#444', color: '#fff', border: 'none', padding: '12px', borderRadius: '8px', cursor: 'pointer', fontSize: '16px' },
  confirmButton: { flex: 1, background: '#2d5a2d', color: '#fff', border: 'none', padding: '12px', borderRadius: '8px', cursor: 'pointer', fontSize: '16px', fontWeight: 'bold' },
  startButton: { background: '#2d5a2d', color: '#fff', border: 'none', padding: '15px 30px', borderRadius: '8px', fontSize: '16px', fontWeight: 'bold', cursor: 'pointer', marginTop: '15px' },
  endButton: { background: '#5a2d2d', color: '#fff', border: 'none', padding: '15px 30px', borderRadius: '8px', fontSize: '16px', fontWeight: 'bold', marginTop: '15px', width: '100%' },
  endButtonSmall: { flex: 1, background: '#5a2d2d', color: '#fff', border: 'none', padding: '12px', borderRadius: '8px', cursor: 'pointer', fontSize: '16px', fontWeight: 'bold' },
  closeButton: { background: '#444', color: '#fff', border: 'none', padding: '10px 30px', borderRadius: '8px', cursor: 'pointer', marginTop: '10px' },
  summaryGrid: { display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px', marginBottom: '20px' },
  summaryBox: { background: '#333', padding: '15px', borderRadius: '8px', textAlign: 'center' },
  summaryLabel: { display: 'block', color: '#888', fontSize: '12px', marginBottom: '5px' },
  summaryValue: { fontSize: '18px', fontWeight: 'bold' },
  emailNote: { color: '#888', fontSize: '13px', marginBottom: '15px' },
  expectedSection: { background: '#1e3d1e', borderRadius: '8px', padding: '15px', marginBottom: '15px' },
  expectedRow: { display: 'flex', gap: '15px' },
  expectedItem: { flex: 1, textAlign: 'center' },
  expectedLabel: { display: 'block', color: '#888', fontSize: '12px', marginBottom: '5px' },
  expectedValue: { fontSize: '22px', fontWeight: 'bold', color: '#4ade80' },
  breakdownSection: { background: '#333', borderRadius: '8px', padding: '12px 15px', marginBottom: '10px', textAlign: 'left' },
  breakdownTitle: { color: '#888', fontSize: '12px', marginBottom: '8px', textTransform: 'uppercase' },
  breakdownRow: { display: 'flex', justifyContent: 'space-between', padding: '4px 0', fontSize: '13px' },
  reopenNote: { color: '#fbbf24', fontSize: '13px', margin: '0 0 10px', lineHeight: 1.4 },
  countResult: { background: '#333', borderRadius: '8px', padding: '12px 15px', marginBottom: '10px', textAlign: 'left' },
  countResultLabel: { color: '#aaa', fontSize: '13px', marginBottom: '6px' },
  creditNote: { background: '#5a4a2d', border: '1px solid #8b7355', borderRadius: '8px', padding: '10px', marginBottom: '15px', color: '#fbbf24', fontSize: '13px' },
}

export default DayManagement
