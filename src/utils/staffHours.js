// Helpers for the shifts form. The shift rules themselves (half-hour times, no
// overlaps, hours from shifts) are imported from the server so both sides agree.
import { shiftsError, shiftsHours, formatTime, formatShifts } from '../../server/shifts.js'

export { formatTime, formatShifts }

// Half-hour steps from 5:00 AM to midnight ('24:00', end times only)
export const TIME_OPTIONS = Array.from({ length: (24 - 5) * 2 + 1 }, (_, i) => {
  const mins = 5 * 60 + i * 30
  const value = `${String(Math.floor(mins / 60)).padStart(2, '0')}:${mins % 60 ? '30' : '00'}`
  return { value, label: formatTime(value) }
})

// Who should appear: staff, anyone with an hourly rate, and anyone already on the day's
// wage list (so a deleted or changed user's past shifts stay visible)
export const staffForHours = (users, wages = []) => {
  const rows = users
    .filter(u => u.role === 'staff' || (u.hourlyRate || 0) > 0 || wages.some(w => w.userId === u.id))
    .map(u => {
      const w = wages.find(x => x.userId === u.id)
      return { userId: u.id, name: w?.name ?? u.name, hourlyRate: w?.hourlyRate ?? u.hourlyRate ?? 0 }
    })
  for (const w of wages) {
    if (!rows.some(r => r.userId === w.userId)) rows.push({ userId: w.userId, name: w.name, hourlyRate: w.hourlyRate })
  }
  return rows
}

// { [userId]: [{ start, end }] }, where start/end may be '' while being filled in
export const shiftsMapFrom = (wages = []) =>
  Object.fromEntries(wages.map(w => [w.userId, (w.shifts || []).map(s => ({ ...s }))]))

const complete = (shifts = []) => shifts.filter(s => s.start && s.end)

export const hoursOf = (shifts) => shiftsHours(complete(shifts))

export const entriesFrom = (rows, map) =>
  rows.map(r => ({ userId: r.userId, shifts: complete(map[r.userId]) }))

export const shiftsFormError = (rows, map) => {
  for (const r of rows) {
    const shifts = map[r.userId] || []
    if (shifts.some(s => !s.start !== !s.end)) return `${r.name}: pick both a start and an end time`
    const problem = shiftsError(complete(shifts))
    if (problem) return `${r.name}: ${problem}`
  }
  return null
}

export const wageFor = (hours, rate) => Math.round((Number(hours) || 0) * (rate || 0))
