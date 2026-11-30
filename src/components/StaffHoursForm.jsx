// Shift entry: each person picks start and end times (half-hour steps) and can add
// several shifts. Hours are calculated, never typed in.
// Used at End Day (showPay=false: no rates or wages shown) and by an admin correcting
// a past day (showPay=true).
import { TIME_OPTIONS, hoursOf, wageFor, formatShifts } from '../utils/staffHours'

const fmtHours = (h) => `${h}h`

function StaffHoursForm({ rows, shifts, onChange, wages = [], showPay = false, disabled }) {
  if (rows.length === 0) return <p style={styles.empty}>No staff set up. Add staff in Admin → Users.</p>

  const setShifts = (userId, list) => onChange({ ...shifts, [userId]: list })
  const update = (userId, i, field, value) =>
    setShifts(userId, (shifts[userId] || []).map((s, j) => (j === i ? { ...s, [field]: value } : s)))
  const add = (userId) => setShifts(userId, [...(shifts[userId] || []), { start: '', end: '' }])
  const remove = (userId, i) => setShifts(userId, (shifts[userId] || []).filter((_, j) => j !== i))

  const totalHours = rows.reduce((s, r) => s + hoursOf(shifts[r.userId]), 0)
  const totalPay = rows.reduce((s, r) => s + wageFor(hoursOf(shifts[r.userId]), r.hourlyRate), 0)

  return (
    <div style={styles.wrap}>
      {rows.map(r => {
        const list = shifts[r.userId] || []
        const hours = hoursOf(list)
        const saved = wages.find(w => w.userId === r.userId)
        return (
          <div key={r.userId} style={styles.person}>
            <div style={styles.personHdr}>
              <div>
                <span style={styles.name}>{r.name}</span>
                {showPay && <span style={styles.rate}> · Rs. {r.hourlyRate}/hr</span>}
              </div>
              <span style={styles.hours}>
                {fmtHours(hours)}
                {showPay && <span style={styles.amount}> · Rs. {wageFor(hours, r.hourlyRate).toLocaleString()}</span>}
              </span>
            </div>

            {saved?.originalShifts && (
              <div style={styles.edited}>
                Originally {formatShifts(saved.originalShifts) || 'no shifts'} ({saved.originalHours}h) · edited by {saved.editedBy}
              </div>
            )}

            {list.length === 0 && <div style={styles.none}>Didn't work</div>}
            {list.map((s, i) => (
              <div key={i} style={styles.shiftRow}>
                <select value={s.start} onChange={e => update(r.userId, i, 'start', e.target.value)} style={styles.select} disabled={disabled} aria-label={`${r.name} shift ${i + 1} start`}>
                  <option value="">Start</option>
                  {TIME_OPTIONS.filter(t => t.value !== '24:00').map(t => <option key={t.value} value={t.value}>{t.label}</option>)}
                </select>
                <span style={styles.to}>to</span>
                <select value={s.end} onChange={e => update(r.userId, i, 'end', e.target.value)} style={styles.select} disabled={disabled} aria-label={`${r.name} shift ${i + 1} end`}>
                  <option value="">End</option>
                  {TIME_OPTIONS.filter(t => !s.start || t.value > s.start).map(t => <option key={t.value} value={t.value}>{t.label}</option>)}
                </select>
                <button onClick={() => remove(r.userId, i)} style={styles.removeBtn} disabled={disabled} aria-label={`Remove ${r.name} shift ${i + 1}`}>✕</button>
              </div>
            ))}
            <button onClick={() => add(r.userId)} style={styles.addBtn} disabled={disabled}>+ Add shift</button>
          </div>
        )
      })}
      <div style={styles.totalRow}>
        <span>Total</span>
        <span>{fmtHours(totalHours)}{showPay && <span style={styles.amount}> · Rs. {totalPay.toLocaleString()}</span>}</span>
      </div>
    </div>
  )
}

const styles = {
  wrap: { textAlign: 'left' },
  person: { padding: '12px 0', borderBottom: '1px solid #3a3a3a' },
  personHdr: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px' },
  name: { fontWeight: 'bold', fontSize: '15px' },
  rate: { color: '#888', fontSize: '12px' },
  hours: { fontWeight: 'bold' },
  amount: { color: '#f87171', fontWeight: 'normal', fontSize: '13px' },
  edited: { color: '#fbbf24', fontSize: '11px', marginBottom: '6px' },
  none: { color: '#666', fontSize: '13px', marginBottom: '6px' },
  shiftRow: { display: 'flex', alignItems: 'center', gap: '6px', marginBottom: '6px' },
  select: { flex: 1, minWidth: 0, padding: '10px 6px', fontSize: '15px', border: '1px solid #555', borderRadius: '8px', background: '#333', color: '#fff' },
  to: { color: '#888', fontSize: '13px' },
  removeBtn: { background: '#5a2d2d', color: '#fff', border: 'none', width: '34px', height: '38px', borderRadius: '8px', cursor: 'pointer' },
  addBtn: { background: 'transparent', color: '#60a5fa', border: '1px dashed #555', borderRadius: '8px', padding: '8px 12px', cursor: 'pointer', fontSize: '13px' },
  totalRow: { display: 'flex', justifyContent: 'space-between', paddingTop: '12px', fontWeight: 'bold' },
  empty: { color: '#888', padding: '15px', textAlign: 'center' },
}

export default StaffHoursForm
