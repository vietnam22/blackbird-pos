// Shifts are { start: 'HH:MM', end: 'HH:MM' } in 24-hour shop time, on the half hour.
// Staff enter shifts at End Day. Hours are always calculated from them, never typed in.
// A person can have several shifts in a day (e.g. 07:00–12:00 and 17:00–21:00).

// The shop opens around 7 AM–9 PM, so shifts run from 5:00 AM to midnight at the latest.
// Midnight is written '24:00' and is only valid as an end time.
export const EARLIEST = '05:00'
export const LATEST = '24:00'
const TIME_RE = /^([01]\d|2[0-3]):(00|30)$|^24:00$/

export const toMinutes = (t) => {
  const [h, m] = t.split(':').map(Number)
  return h * 60 + m
}

export const formatTime = (t) => {
  const [h, m] = t.split(':').map(Number)
  const suffix = h < 12 || h === 24 ? 'AM' : 'PM'
  return `${h % 12 || 12}:${String(m).padStart(2, '0')} ${suffix}`
}

export const formatShifts = (shifts = []) =>
  shifts.map(s => `${formatTime(s.start)}–${formatTime(s.end)}`).join(', ')

// Returns an error message, or null if the shifts are valid
export const shiftsError = (shifts) => {
  if (!Array.isArray(shifts)) return 'Shifts must be a list'
  for (const s of shifts) {
    if (!TIME_RE.test(s?.start || '') || !TIME_RE.test(s?.end || '')) {
      return 'Times must be on the hour or half hour (e.g. 7:00 or 7:30)'
    }
    if (s.start < EARLIEST || s.start >= LATEST || s.end > LATEST) return 'Shifts can run from 5:00 AM to 12:00 AM (midnight)'
    if (toMinutes(s.end) <= toMinutes(s.start)) return `Shift ${formatTime(s.start)}–${formatTime(s.end)} ends before it starts`
  }
  const sorted = [...shifts].sort((a, b) => toMinutes(a.start) - toMinutes(b.start))
  for (let i = 1; i < sorted.length; i++) {
    if (toMinutes(sorted[i].start) < toMinutes(sorted[i - 1].end)) {
      return `Shifts ${formatShifts([sorted[i - 1]])} and ${formatShifts([sorted[i]])} overlap`
    }
  }
  return null
}

export const sortShifts = (shifts) => [...shifts].sort((a, b) => toMinutes(a.start) - toMinutes(b.start))

export const shiftsHours = (shifts = []) =>
  shifts.reduce((sum, s) => sum + (toMinutes(s.end) - toMinutes(s.start)), 0) / 60
