// Monthly summary: one row per calendar date (shop time) with Total In and Total Out.
//
// It does no calculating of its own: each row is copied straight from that date's
// daily summary (the same Total In / Total Out shown in Admin → History → Daily
// Summary and in the day-end email), so the two always match.
// - A date the shop didn't open has no daily summary; its row is In 0, Out = that
//   date's fixed cost (rent + utilities are paid anyway).
// - Rows run from the 1st (or the first day the shop ever used the system, if later)
//   up to the last day of the month, or up to today for the current month.
//
// Rent comes from settings.rentHistory ([{ from: 'YYYY-MM-DD', amount }]), so changing
// the rent only affects dates from the change onwards.

export const localDate = (ts, offsetMinutes) =>
  new Date(new Date(ts).getTime() + offsetMinutes * 60000).toISOString().slice(0, 10)

export const todayLocal = (offsetMinutes, now = Date.now()) => localDate(now, offsetMinutes)

// Daily fixed costs, each with its own change history so a change only affects dates
// from then on: rent (settings.dailyRent + rentHistory) and internet
// (settings.dailyInternet + internetHistory).
export const FIXED_COSTS = [
  { kind: 'rent', label: 'Rent', base: 'dailyRent', history: 'rentHistory' },
  { kind: 'internet', label: 'Internet', base: 'dailyInternet', history: 'internetHistory' },
]

export const costFor = (kind, date, settings) => {
  const def = FIXED_COSTS.find(f => f.kind === kind)
  const history = [...(settings[def.history] || [])].sort((a, b) => a.from.localeCompare(b.from))
  let amount = settings[def.base] ?? 0
  for (const r of history) if (r.from <= date) amount = r.amount
  return amount
}

export const rentFor = (date, settings) => costFor('rent', date, settings)

// { rent, internet, total } for one calendar date
export const dailyFixedFor = (date, settings) => {
  const rent = costFor('rent', date, settings)
  const internet = costFor('internet', date, settings)
  return { rent, internet, total: rent + internet }
}

// Electricity is entered once a month (units × price per unit) and counts on the
// month's last date. electricity: { 'YYYY-MM': { units, rate, amount, ... } }
export const electricityOn = (date, electricity = {}) =>
  isLastDayOfMonth(date) ? electricity[date.slice(0, 7)] || null : null

const daysInMonth = (ym) => {
  const [y, m] = ym.split('-').map(Number)
  return new Date(Date.UTC(y, m, 0)).getUTCDate()
}

export const isLastDayOfMonth = (date) => Number(date.slice(8)) === daysInMonth(date.slice(0, 7))

export const previousMonth = (ym) => {
  const [y, m] = ym.split('-').map(Number)
  return m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, '0')}`
}

// Months that have any data, oldest first, up to the current month
// The first date the books cover: settings.startDate (the day the shop started using
// the system, so closed days before the first opening still count fixed costs), or the
// first day ever recorded if that's earlier.
export const firstDate = (allDays, offsetMinutes, startDate) => {
  const dates = allDays.map(d => localDate(d.startedAt, offsetMinutes))
  if (startDate) dates.push(startDate)
  return dates.sort()[0] || null
}

export const availableMonths = (allDays, offsetMinutes, startDate) => {
  const firstEver = firstDate(allDays, offsetMinutes, startDate)
  if (!firstEver || firstEver > todayLocal(offsetMinutes)) return []
  const first = firstEver.slice(0, 7)
  const last = todayLocal(offsetMinutes).slice(0, 7)
  const months = []
  for (let ym = last; ym >= first; ym = previousMonth(ym)) months.unshift(ym)
  return months
}

// allDays: every day record (closed + open). summaryOf(day) returns that day's summary
// (the saved snapshot for a closed day, a live one for the open day).
export const monthSummary = (ym, { allDays, summaryOf, settings, electricity = {} }) => {
  const offset = settings.utcOffsetMinutes
  const today = todayLocal(offset)
  const firstEver = firstDate(allDays, offset, settings.startDate) || today
  const lastDate = ym === today.slice(0, 7) ? today : `${ym}-${String(daysInMonth(ym)).padStart(2, '0')}`

  const byDate = new Map()
  for (const d of allDays) {
    const date = localDate(d.startedAt, offset)
    if (date.startsWith(ym)) byDate.set(date, [...(byDate.get(date) || []), d])
  }

  const rows = []
  for (let n = 1; n <= daysInMonth(ym); n++) {
    const date = `${ym}-${String(n).padStart(2, '0')}`
    if (date > lastDate) break
    if (date < firstEver) continue
    const sessions = byDate.get(date) || []
    const summaries = sessions.map(summaryOf)
    if (summaries.length) {
      // Normally one day per date; older data may have several, which are simply added
      rows.push({
        date,
        opened: true,
        stillOpen: sessions.some(d => !d.endedAt),
        totalIn: summaries.reduce((t, x) => t + (x.totalIn ?? x.totalSales ?? 0), 0),
        totalOut: summaries.reduce((t, x) => t + (x.totalOut || 0), 0),
      })
    } else {
      // Shop closed: fixed costs are paid anyway, plus the month's electricity on its last date
      const fixed = dailyFixedFor(date, settings).total
      const power = electricityOn(date, electricity)?.amount || 0
      rows.push({ date, opened: false, stillOpen: false, totalIn: 0, totalOut: fixed + power })
    }
  }

  const totalIn = rows.reduce((s, r) => s + r.totalIn, 0)
  const totalOut = rows.reduce((s, r) => s + r.totalOut, 0)
  return {
    month: ym,
    rows,
    totals: { totalIn, totalOut, net: totalIn - totalOut },
    complete: lastDate !== today || isLastDayOfMonth(today),
  }
}

export const monthLabel = (ym) => {
  const [y, m] = ym.split('-').map(Number)
  return new Date(Date.UTC(y, m - 1, 1)).toLocaleDateString('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' })
}
