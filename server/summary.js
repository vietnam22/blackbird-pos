// The one place sales, cash/QR and profit figures are calculated.
// The End Day screen, the Sales screen, the home screen, admin history and the
// day-end email all read from here, so they can never disagree.

import { remainingOn } from './credit.js'

const MODES = ['cash', 'qr', 'cash_qr', 'credit', 'partial']

const toMs = (ts) => {
  const t = ts ? new Date(ts).getTime() : NaN
  return Number.isNaN(t) ? null : t
}

// A record belongs to a day if it carries that day's id. Bills, inventory entries and
// credit payments are tagged with dayId when they are saved, which makes this
// independent of the laptop's clock or the time zone. Older records with no dayId fall
// back to "timestamp between the day's start and end".
export const belongsToDay = (record, day, ts) => {
  if (record.dayId != null) return record.dayId === day.id
  const t = toMs(ts)
  if (t == null) return false
  const end = day.endedAt ? toMs(day.endedAt) : Infinity
  return t >= toMs(day.startedAt) && t <= end
}

const inRange = (ts, from, to) => {
  const t = toMs(ts)
  return t != null && (from == null || t >= from) && (to == null || t < to)
}

export const wageAmount = (hours, rate) => Math.round((Number(hours) || 0) * (Number(rate) || 0))

export const outstandingCredits = (allBills) => {
  const open = allBills.filter(b => remainingOn(b) > 0)
  return { count: open.length, total: open.reduce((s, b) => s + remainingOn(b), 0) }
}

// Core calculation over an already-selected set of records.
// Items sold grouped by menu category, in menu order: [{ id, name, quantity, total, items }].
// Items with no (or an unknown) category go under "Other". Removed categories map to
// where their items went: Herbal Tea → Tea, Breakfast → Kitchen.
const CATEGORY_ALIASES = { herbal: 'tea', breakfast: 'kitchen' }
// Tracking Favorites: admin-made groups of menu items counted together, e.g.
// "Cigarettes" (pcs) = Surya Red + Surya Light + … Each item sold counts as 1 unit of
// its group, whatever the item. Returns [{ id, name, unit, quantity, revenue }].
export const favoritesSummary = (soldItems, groups = []) =>
  groups.map(g => {
    const names = new Set(g.items || [])
    const sold = soldItems.filter(i => names.has(i.name))
    return {
      id: g.id,
      name: g.name,
      unit: g.unit || '',
      quantity: sold.reduce((t, i) => t + i.quantity, 0),
      revenue: sold.reduce((t, i) => t + i.total, 0),
    }
  })

export const soldByCategory = (soldItems, categories = []) => {
  const groups = new Map()
  for (const it of soldItems) {
    const raw = CATEGORY_ALIASES[it.category] || it.category
    const cat = categories.find(c => c.id === raw)
    const key = cat ? cat.id : 'other'
    const g = groups.get(key) || { id: key, name: cat ? cat.name : 'Other', icon: cat?.icon || '', quantity: 0, total: 0, items: [] }
    g.quantity += it.quantity
    g.total += it.total
    g.items.push(it)
    groups.set(key, g)
  }
  const order = [...categories.map(c => c.id), 'other']
  return [...groups.values()].sort((a, b) => order.indexOf(a.id) - order.indexOf(b.id))
}

// How much of one bill was paid in cash, by QR, and put on credit
export const billParts = (b) => {
  const total = b.total || 0
  if (b.paymentMode === 'cash') return { cash: total, qr: 0, credit: 0 }
  if (b.paymentMode === 'qr') return { cash: 0, qr: total, credit: 0 }
  if (b.paymentMode === 'cash_qr') return { cash: b.cashAmount || 0, qr: b.qrAmount || 0, credit: 0 }
  if (b.paymentMode === 'credit') return { cash: 0, qr: 0, credit: total }
  if (b.paymentMode === 'partial' && b.partialPayment) {
    const pp = b.partialPayment
    // cashAmount/qrAmount since "Credit + Cash/QR"; older bills had one paidMethod
    return {
      cash: pp.cashAmount ?? (pp.paidMethod === 'cash' ? pp.paidAmount || 0 : 0),
      qr: pp.qrAmount ?? (pp.paidMethod === 'cash' ? 0 : pp.paidAmount || 0),
      credit: pp.creditAmount || 0,
    }
  }
  return { cash: 0, qr: 0, credit: 0 }
}

// Every movement behind the day's expected cash and expected QR, one line each, in time
// order (Admin → History → Bills, Cash / QR views). Each list adds up to the expected
// figure, so the owner can check QR payments one by one against the phone.
// Line: { at, kind: 'opening'|'bill'|'credit'|'inventory'|'exchange', amount (signed),
//   label, by, billId?, partOf? (the bill's total when only part was paid this way),
//   payment? ('1 of 2' when a bill was paid by several QR payments) }
const moneyTrail = ({ day, bills, creditPayments, inventoryEntries, exchanges }) => {
  const cash = [{ at: day.startedAt, kind: 'opening', amount: day.startingCash || 0, label: 'Opening cash', by: day.startedBy?.userName || null }]
  const qr = []
  for (const b of bills) {
    const part = billParts(b)
    const label = `${b.table}${b.customerName ? `, ${b.customerName}` : ''}`
    const base = { at: b.timestamp, kind: 'bill', label, by: b.createdBy || null, billId: b.id }
    if (part.cash) cash.push({ ...base, amount: part.cash, ...(part.cash !== b.total ? { partOf: b.total } : {}) })
    if (part.qr && b.qrPayments?.length > 1) {
      // Several QR payments for one bill: one line each, as they appear in the QR app
      b.qrPayments.forEach((amount, i) => qr.push({ ...base, amount, partOf: b.total, payment: `${i + 1} of ${b.qrPayments.length}` }))
    } else if (part.qr) qr.push({ ...base, amount: part.qr, ...(part.qr !== b.total ? { partOf: b.total } : {}) })
  }
  // One repayment can be spread over several bills: show it once
  const repayments = new Map()
  for (const p of creditPayments) {
    const key = p.paymentId ?? `${p.billId}-${p.paidAt}`
    const r = repayments.get(key) || { at: p.paidAt, kind: 'credit', method: p.method, amount: 0, label: `Credit repaid · ${p.creditName || 'creditor'}`, by: p.recordedBy || null }
    r.amount += p.amount || 0
    repayments.set(key, r)
  }
  for (const { method, ...r } of repayments.values()) (method === 'cash' ? cash : qr).push(r)
  for (const e of inventoryEntries) {
    if (e.paidVia !== 'qr') cash.push({ at: e.addedAt || e.timestamp, kind: 'inventory', amount: -(e.totalPrice || 0), label: `Inventory · ${e.item}${e.quantity ? ` ×${e.quantity}${e.unit ? ` ${e.unit}` : ''}` : ''}`, by: e.addedBy || null })
  }
  for (const x of exchanges) {
    const line = { at: x.at, kind: 'exchange', label: `Exchange${x.note ? ` · ${x.note}` : ''}`, by: x.recordedBy || null }
    cash.push({ ...line, amount: -(x.amount || 0) })
    qr.push({ ...line, amount: x.amount || 0 })
  }
  const byTime = (a, b) => new Date(a.at) - new Date(b.at)
  return { cash: cash.sort(byTime), qr: qr.sort(byTime) }
}

const calculate = ({ bills, creditPayments, inventoryEntries }) => {
  const byMode = Object.fromEntries(MODES.map(m => [m, { count: 0, total: 0 }]))
  let cashFromSales = 0, qrFromSales = 0, creditGiven = 0

  for (const b of bills) {
    const total = b.total || 0
    if (byMode[b.paymentMode]) { byMode[b.paymentMode].count++; byMode[b.paymentMode].total += total }
    const part = billParts(b)
    cashFromSales += part.cash
    qrFromSales += part.qr
    creditGiven += part.credit
  }

  let cashFromCredit = 0, qrFromCredit = 0
  for (const p of creditPayments) {
    if (p.method === 'cash') cashFromCredit += p.amount || 0
    else qrFromCredit += p.amount || 0
  }

  let inventoryCash = 0, inventoryQR = 0
  for (const e of inventoryEntries) {
    if (e.paidVia === 'qr') inventoryQR += e.totalPrice || 0
    else inventoryCash += e.totalPrice || 0
  }

  // Each item on a bill is stored as its own entry; qty is honoured if present
  const itemTotals = {}
  for (const b of bills) {
    for (const item of b.items || []) {
      const qty = item.qty || item.quantity || 1
      const t = (itemTotals[item.name] ||= { name: item.name, category: item.category || null, quantity: 0, total: 0 })
      t.quantity += qty
      t.total += (item.price || 0) * qty
    }
  }

  const totalSales = bills.reduce((s, b) => s + (b.total || 0), 0)
  return {
    billCount: bills.length,
    totalSales,
    byMode,
    cashFromSales, qrFromSales, creditGiven,
    cashFromCredit, qrFromCredit,
    cashReceived: cashFromSales + cashFromCredit,
    qrReceived: qrFromSales + qrFromCredit,
    inventoryCash, inventoryQR, inventoryTotal: inventoryCash + inventoryQR,
    inventoryItems: inventoryEntries.map(e => ({ id: e.id, item: e.item, quantity: e.quantity, unit: e.unit, totalPrice: e.totalPrice, paidVia: e.paidVia, addedBy: e.addedBy })),
    soldItemsList: Object.values(itemTotals).sort((a, b) => b.total - a.total),
  }
}

const allCreditPayments = (bills) =>
  bills.flatMap(b => (b.creditPayments || []).map(p => ({ ...p, billId: b.id, creditName: b.creditName })))

// An admin undid an inventory entry on a day that's already closed: take it out of
// that day's saved summary (expenses, expected cash/QR and the count difference).
export const withoutInventoryEntry = (summary, entry) => {
  const amount = entry.totalPrice || 0
  const isQr = entry.paidVia === 'qr'
  const items = [...(summary.inventoryItems || [])]
  let i = items.findIndex(x => x.id === entry.id)
  if (i === -1) i = items.findIndex(x => x.id == null && x.item === entry.item && x.totalPrice === entry.totalPrice)
  if (i !== -1) items.splice(i, 1)
  const next = {
    ...summary,
    inventoryItems: items,
    inventoryCash: (summary.inventoryCash || 0) - (isQr ? 0 : amount),
    inventoryQR: (summary.inventoryQR || 0) - (isQr ? amount : 0),
    inventoryTotal: (summary.inventoryTotal || 0) - amount,
    totalOut: (summary.totalOut || 0) - amount,
  }
  // Cash spent on inventory came out of the drawer; QR spending isn't subtracted from expected QR
  if (!isQr) next.expectedCash = (summary.expectedCash || 0) + amount
  if (next.countedCash != null) next.cashDifference = next.countedCash - next.expectedCash
  next.netProfit = (next.totalIn ?? next.totalSales ?? 0) - next.totalOut
  return next
}

// An admin undid an exchange on a day that's already closed: put the cash back in the
// expected drawer and take it off the expected QR.
export const withoutExchange = (summary, exchange) => {
  const amount = exchange.amount || 0
  const next = {
    ...summary,
    exchangeTotal: (summary.exchangeTotal || 0) - amount,
    exchangeCount: Math.max(0, (summary.exchangeCount || 0) - 1),
    expectedCash: (summary.expectedCash || 0) + amount,
    expectedQR: (summary.expectedQR || 0) - amount,
  }
  if (next.countedCash != null) next.cashDifference = next.countedCash - next.expectedCash
  if (next.countedQR != null) next.qrDifference = next.countedQR - next.expectedQR
  return next
}

// Wages, rent and profit on top of the sales figures. Used at day close and again
// whenever an admin corrects the hours afterwards.
export const applyWages = (summary, wages) => {
  const staffWages = (wages || []).map(w => ({ ...w, amount: wageAmount(w.hours, w.hourlyRate) }))
  const totalWages = staffWages.reduce((s, w) => s + w.amount, 0)
  // rent = the day's fixed costs (rent + internet); electricity only on a month's last date
  const totalOut = summary.inventoryTotal + totalWages + summary.rent + (summary.electricity?.amount || 0)
  return { ...summary, staffWages, totalWages, totalIn: summary.totalSales, totalOut, netProfit: summary.totalSales - totalOut }
}

// Everything for one business day (one Start Day → End Day session).
export const daySummary = (day, { bills, inventory, settings, exchanges = [] }) => {
  const dayBills = bills.filter(b => belongsToDay(b, day, b.timestamp))
  const creditPayments = allCreditPayments(bills).filter(p => belongsToDay(p, day, p.paidAt))
  // Entries an admin undid (voidedAt) don't count
  const inventoryEntries = (inventory.entries || []).filter(e => !e.voidedAt && belongsToDay(e, day, e.addedAt || e.timestamp))

  const base = calculate({ bills: dayBills, creditPayments, inventoryEntries })
  const startingCash = day.startingCash || 0
  // QR→cash exchanges: a customer sent QR and took cash from the drawer. Not sales or
  // expenses; they just move money from the drawer to the QR account.
  const dayExchanges = exchanges.filter(x => !x.voidedAt && belongsToDay(x, day, x.at))
  const exchangeTotal = dayExchanges.reduce((s, x) => s + (x.amount || 0), 0)
  const summary = applyWages({
    ...base,
    soldByCategory: soldByCategory(base.soldItemsList, settings.categories),
    favorites: favoritesSummary(base.soldItemsList, settings.favorites),
    dayId: day.id,
    startedAt: day.startedAt,
    endedAt: day.endedAt || null,
    startingCash,
    exchangeTotal,
    exchangeCount: dayExchanges.length,
    expectedCash: startingCash + base.cashReceived - base.inventoryCash - exchangeTotal,
    // QR spending is tracked by the owner on the phone, so it is not taken off the
    // expected QR (it still counts as an expense in profit)
    expectedQR: base.qrReceived + exchangeTotal,
    // Fixed costs for the day: rent + internet (0 if an earlier session that date carried them)
    rent: settings.dailyRent || 0,
    fixedCosts: settings.fixedCosts || null,
    electricity: settings.electricity || null,
  }, day.wages)
  const trail = moneyTrail({ day, bills: dayBills, creditPayments, inventoryEntries, exchanges: dayExchanges })
  return { summary, bills: dayBills, trail }
}

// Shop-local calendar periods ('week' = last 7 days including today, 'month' = 30, 'all').
// Nepal has no daylight saving, so a fixed offset is exact.
export const periodBounds = (period, offsetMinutes, now = Date.now()) => {
  if (period === 'all') return { from: null, to: null }
  const offsetMs = offsetMinutes * 60000
  const local = new Date(now + offsetMs)
  const todayStartUtc = Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate()) - offsetMs
  const days = period === 'month' ? 30 : period === 'week' ? 7 : 1
  return { from: todayStartUtc - (days - 1) * 86400000, to: todayStartUtc + 86400000 }
}

// Sales figures over a calendar period. Profit is left out: wages and rent are
// per-day figures and live on each day's summary.
export const rangeSummary = ({ from, to }, { bills }) => {
  const rangeBills = bills.filter(b => inRange(b.timestamp, from, to))
  const creditPayments = allCreditPayments(bills).filter(p => inRange(p.paidAt, from, to))
  const { inventoryItems: _i, ...base } = calculate({ bills: rangeBills, creditPayments, inventoryEntries: [] })
  return { ...base, from, to }
}
