import express from 'express'
import cors from 'cors'
import fs from 'fs'
import path from 'path'
import { fileURLToPath } from 'url'
import { sendDayStartEmail, buildDayEndEmail, buildMonthlyEmail } from './emailService.js'
import { writeBackup } from './backup.js'
import { initOutbox, queueEmail, pendingEmails, sendPending, startAutoRetry } from './outbox.js'
import { readJSON, writeJSON } from './storage.js'
import { shiftsError, shiftsHours, sortShifts } from './shifts.js'
import { checkPhone } from './phone.js'
import { nameKey, cleanName, slugId, INVENTORY_UNITS } from './catalog.js'
import { trackReport } from './track.js'
import { hashPassword, verifyPassword, passwordError, publicUser, findLogin } from './auth.js'
import { accountOf, balanceOf, allocate, remainingOn, lastActivityOf } from './credit.js'
import { itemsTotal, prepaidTotal, tabDue, newItemUid, splitBill } from './tabs.js'
import { monthSummary, availableMonths, dailyFixedFor, electricityOn, FIXED_COSTS, localDate, todayLocal, isLastDayOfMonth, previousMonth, monthLabel } from './monthly.js'
import { billParts, daySummary, rangeSummary, periodBounds, outstandingCredits, applyWages, wageAmount, withoutInventoryEntry, withoutExchange, belongsToDay } from './summary.js'

const __filename = fileURLToPath(import.meta.url)
const __dirname = path.dirname(__filename)

// The app needs Node 20.19+ (Vite 7, and the server's use of newer JavaScript)
const [nodeMajor, nodeMinor] = process.versions.node.split('.').map(Number)
if (nodeMajor < 20 || (nodeMajor === 20 && nodeMinor < 19)) {
  console.warn(`\n⚠️  Node ${process.versions.node} is too old. Install Node 20.19 or newer (https://nodejs.org).\n`)
}

const app = express()
app.use(cors())
app.use(express.json())

// POS_DATA_DIR lets the browser tests run against a throwaway copy instead of the real data
const DATA_DIR = process.env.POS_DATA_DIR ? path.resolve(process.env.POS_DATA_DIR) : path.join(__dirname, 'data')
if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true })

// First run on a new machine: any data file that doesn't exist yet is created from
// server/seed/ (the menu, settings, a starting admin login and empty records).
// Existing files are never touched, and server/data/ is not in git, so updating the
// code can't overwrite the shop's data.
const SEED_DIR = path.join(__dirname, 'seed')
if (fs.existsSync(SEED_DIR)) {
  for (const file of fs.readdirSync(SEED_DIR)) {
    const target = path.join(DATA_DIR, file)
    if (file.endsWith('.json') && !fs.existsSync(target)) {
      fs.copyFileSync(path.join(SEED_DIR, file), target)
      console.log(`[setup] created ${file} from server/seed`)
    }
  }
}

const BILLS_FILE = path.join(DATA_DIR, 'bills.json')
const USERS_FILE = path.join(DATA_DIR, 'users.json')
const WAGES_FILE = path.join(DATA_DIR, 'wages.json')
const DAYS_FILE = path.join(DATA_DIR, 'days.json')
const INVENTORY_FILE = path.join(DATA_DIR, 'inventory.json')
// QR→cash exchanges: { exchanges: [{ id, amount, note, recordedBy, at, dayId, voidedAt? }] }
const EXCHANGES_FILE = path.join(DATA_DIR, 'exchanges.json')
// Monthly electricity: { months: { 'YYYY-MM': { units, rate, amount, enteredBy, enteredAt } } }
const ELECTRICITY_FILE = path.join(DATA_DIR, 'electricity.json')
// Tracking Favorites: { groups: [{ id, name, unit, items: [menu item names] }] }
const FAVORITES_FILE = path.join(DATA_DIR, 'favorites.json')
const readFavorites = () => readJSON(FAVORITES_FILE, { groups: [] }).groups || []
const readElectricity = () => readJSON(ELECTRICITY_FILE, { months: {} }).months || {}
// Admin-managed list of what can be restocked: { categories: [{ id, name }], items: [{ id, name, categoryId, unit, removedAt? }] }
const INVENTORY_CATALOG_FILE = path.join(DATA_DIR, 'inventory_catalog.json')
const CREDITORS_FILE = path.join(DATA_DIR, 'creditors.json')
const CREDIT_LOGS_FILE = path.join(DATA_DIR, 'credit_logs.json')
const EMAIL_RECIPIENTS_FILE = path.join(DATA_DIR, 'email_recipients.json')
const MENU_FILE = path.join(DATA_DIR, 'menu.json')
const SETTINGS_FILE = path.join(DATA_DIR, 'settings.json')
// Day-end and monthly emails waiting to go out (see server/outbox.js)
initOutbox(path.join(DATA_DIR, 'email_outbox.json'))

// dailyRent: the starting daily rent. Later changes are in rentHistory
// ([{ from: 'YYYY-MM-DD', amount }]) so past days keep the rent they had.
// utcOffsetMinutes: shop time zone (Nepal = +5:45 = 345), used for week/month periods.
// creditLimit: the most any one creditor may owe at once
// startDate: 'YYYY-MM-DD' the shop started using the system; the books (monthly table,
// closed days' fixed costs) begin here
// dailyInternet: Rs 12,000 a year ÷ 365, rounded to the nearest 10
const DEFAULT_SETTINGS = { dailyRent: 700, dailyInternet: 30, utcOffsetMinutes: 345, creditLimit: 3000 }
const readSettings = () => ({ ...DEFAULT_SETTINGS, ...readJSON(SETTINGS_FILE, {}) })

const readDays = () => readJSON(DAYS_FILE, { currentDay: null, history: [] })
const adminFrom = (id) => {
  const user = readJSON(USERS_FILE, { users: [] }).users.find(u => u.id === Number(id))
  return user?.role === 'admin' ? user : null
}
// Id of the open day, used to tag bills, inventory and credit payments so every
// figure can be assigned to exactly one day
const currentDayId = () => readDays().currentDay?.id ?? null

// ============ BILLS / TABS ENDPOINTS ============

app.post('/api/tabs/:table/transfer', (req, res) => {
  const { table } = req.params
  const { targetTable } = req.body
  const data = readJSON(BILLS_FILE, { completedBills: [], openTabs: {} })
  
  if (!data.openTabs[table] || !data.openTabs[table].items?.length) {
    return res.status(400).json({ success: false, error: 'Source table is empty' })
  }
  
  if (data.openTabs[targetTable] && data.openTabs[targetTable].items?.length > 0) {
    return res.status(400).json({ success: false, error: 'Target table is not vacant' })
  }
  
  data.openTabs[targetTable] = { ...data.openTabs[table] }
  delete data.openTabs[table]
  
  writeJSON(BILLS_FILE, data)
  res.json({ success: true, tab: data.openTabs[targetTable] })
})

app.get('/api/data', (req, res) => {
  const data = readJSON(BILLS_FILE, { completedBills: [], openTabs: {} })
  // Items added before uids existed get one, so they can be moved to a split bill
  let changed = false
  for (const tab of Object.values(data.openTabs)) {
    for (const item of tab.items || []) if (!item.uid) { item.uid = newItemUid(); changed = true }
  }
  if (changed) writeJSON(BILLS_FILE, data)
  res.json(data)
})

app.post('/api/data', (req, res) => {
  writeJSON(BILLS_FILE, req.body)
  res.json({ success: true })
})

app.post('/api/bills', (req, res) => {
  const bill = req.body
  const data = readJSON(BILLS_FILE, { completedBills: [], openTabs: {} })

  // Guard against duplicate settlements (e.g. OK tapped several times on a slow machine).
  // A bill can only be recorded while its table still has an open tab, and the tab is
  // closed in the same write. Handlers run synchronously, so a repeat request always
  // sees the tab already gone and is rejected.
  if (data.completedBills.some(b => b.id === bill.id)) {
    return res.status(409).json({ success: false, alreadySettled: true, error: 'Bill already recorded' })
  }
  const tab = bill.table ? data.openTabs[bill.table] : null
  if (bill.table && !tab?.items?.length) {
    return res.status(409).json({ success: false, alreadySettled: true, error: 'Table has no open order (already settled?)' })
  }

  // The server decides what is being paid for, from the open tab.
  // Main bill: every remaining item, minus anything prepaid by split bills.
  // Split bill ({ split: { itemIds, extra } }): just those items, plus an optional
  // extra amount towards the rest of the table.
  let remainingItems = []
  let newPrepaid = null
  if (tab && bill.split) {
    const ids = bill.split.itemIds || []
    const extra = Number(bill.split.extra) || 0
    if (!Number.isInteger(extra) || extra < 0) return res.status(400).json({ success: false, error: 'Extra amount must be whole rupees' })
    if (tab.items.filter(i => ids.includes(i.uid)).length !== ids.length) {
      return res.status(409).json({ success: false, alreadySettled: true, error: 'Some of these items are no longer on the table (already paid?)' })
    }
    const split = splitBill(tab, ids, extra)
    if (split.error) return res.status(400).json({ success: false, error: split.error })
    remainingItems = split.remainingItems
    bill.items = split.chosen
    bill.total = split.total
    bill.splitFrom = bill.table
    bill.extraTowardTable = extra
    if (split.closesTable) bill.prepaid = tab.prepaid || []
    delete bill.split
    if (extra > 0) newPrepaid = { billId: bill.id, amount: extra, paidAt: new Date().toISOString() }
  } else if (tab) {
    bill.items = tab.items
    bill.prepaid = tab.prepaid || []
    bill.total = tabDue(tab)
  }
  if (tab && bill.clientTotal != null && bill.clientTotal !== bill.total) {
    return res.status(409).json({ success: false, error: `The order changed (now Rs. ${bill.total}). Go back and check it.` })
  }
  delete bill.clientTotal

  // Payment amounts must add up to the bill
  if (bill.paymentMode === 'cash_qr' && (bill.cashAmount || 0) + (bill.qrAmount || 0) !== bill.total) {
    return res.status(400).json({ success: false, error: 'Cash + QR must equal the bill total' })
  }
  // Credit + cash/QR: the cash and QR paid now, the rest on the creditor's account
  if (bill.paymentMode === 'partial') {
    const pp = bill.partialPayment || {}
    const cash = pp.cashAmount ?? (pp.paidMethod === 'cash' ? pp.paidAmount : 0) ?? 0
    const qr = pp.qrAmount ?? (pp.paidMethod === 'qr' ? pp.paidAmount : 0) ?? 0
    if (![cash, qr].every(v => Number.isInteger(v) && v >= 0)) return res.status(400).json({ success: false, error: 'Amounts must be whole rupees' })
    const paid = cash + qr
    if (paid <= 0 || paid >= bill.total) return res.status(400).json({ success: false, error: 'Pay part now and put the rest on credit' })
    if (pp.creditAmount != null && cash + qr + pp.creditAmount !== bill.total) {
      return res.status(400).json({ success: false, error: 'Cash + QR + Credit must equal the bill total' })
    }
    bill.partialPayment = { cashAmount: cash, qrAmount: qr, paidAmount: paid, paidMethod: cash && qr ? 'cash_qr' : cash ? 'cash' : 'qr', creditAmount: bill.total - paid }
  }

  // One bill paid by several QR payments (e.g. two friends paying 100 + 130): each
  // amount is kept so the owner can match them one by one in the QR app
  if (bill.qrPayments != null) {
    const parts = bill.qrPayments
    if (!Array.isArray(parts) || !parts.every(v => Number.isInteger(v) && v > 0)) return res.status(400).json({ success: false, error: 'Each QR payment must be whole rupees' })
    if (parts.length < 2) delete bill.qrPayments
    else if (parts.reduce((t, v) => t + v, 0) !== billParts(bill).qr) return res.status(400).json({ success: false, error: 'The QR payments must add up to the QR amount' })
  }
  if (bill.paymentMode === 'credit' || bill.paymentMode === 'partial') {
    const creditor = readJSON(CREDITORS_FILE, { creditors: [] }).creditors.find(c => c.id === bill.creditorId && !c.removedAt)
    if (!creditor) return res.status(400).json({ success: false, error: 'Pick a creditor for a credit bill' })
    bill.creditName = creditor.name
    // Credit limit: what they already owe plus this bill's credit part
    const limit = readSettings().creditLimit
    const owes = balanceOf(data.completedBills, creditor.id)
    const newCredit = bill.paymentMode === 'partial' ? bill.partialPayment.creditAmount : bill.total
    if (owes + newCredit > limit) {
      const room = Math.max(0, limit - owes)
      return res.status(400).json({
        success: false,
        error: `${creditor.name} already owes Rs. ${owes.toLocaleString()}. The credit limit is Rs. ${limit.toLocaleString()}, so at most Rs. ${room.toLocaleString()} more can go on credit.`,
      })
    }
  }

  bill.dayId = currentDayId()
  // The server's clock decides when a bill was settled
  bill.timestamp = new Date().toISOString()
  data.completedBills.push(bill)
  if (bill.splitFrom) {
    // Sub bill: take its items off the table; it stays open with the rest
    tab.items = remainingItems
    if (newPrepaid) tab.prepaid = [...(tab.prepaid || []), newPrepaid]
    if (tab.items.length === 0) delete data.openTabs[bill.table]
  } else if (bill.table) {
    delete data.openTabs[bill.table]
  }
  writeJSON(BILLS_FILE, data)
  
  // Log credit if applicable
  if (bill.paymentMode === 'credit' || bill.paymentMode === 'partial') {
    const logsData = readJSON(CREDIT_LOGS_FILE, { logs: [] })
    const creditAmount = bill.partialPayment ? bill.partialPayment.creditAmount : bill.total
    logsData.logs.push({
      id: Date.now(),
      type: 'credit_given',
      timestamp: new Date().toISOString(),
      billId: bill.id,
      table: bill.table,
      creditName: bill.creditName,
      creditorId: bill.creditorId || null,
      amount: creditAmount,
      totalBillAmount: bill.total,
      createdBy: bill.createdBy,
      customerName: bill.customerName,
      paymentMode: bill.paymentMode,
      partialPayment: bill.partialPayment || null
    })
    writeJSON(CREDIT_LOGS_FILE, logsData)
  }

  res.json({ success: true, bill, tab: data.openTabs[bill.table] || null })
})

app.patch('/api/bills/:id', (req, res) => {
  const { id } = req.params
  const data = readJSON(BILLS_FILE, { completedBills: [], openTabs: {} })
  data.completedBills = data.completedBills.map(b => b.id === id ? { ...b, ...req.body } : b)
  writeJSON(BILLS_FILE, data)
  res.json({ success: true })
})

app.post('/api/tabs/:table', (req, res) => {
  const { table } = req.params
  const { customerName } = req.body
  const data = readJSON(BILLS_FILE, { completedBills: [], openTabs: {} })
  if (!data.openTabs[table]) {
    data.openTabs[table] = { items: [], customerName: customerName || '' }
    writeJSON(BILLS_FILE, data)
  }
  res.json({ success: true, tab: data.openTabs[table] })
})

app.post('/api/tabs/:table/add', (req, res) => {
  const { table } = req.params
  const { item, user, customerName } = req.body
  const data = readJSON(BILLS_FILE, { completedBills: [], openTabs: {} })
  if (!data.openTabs[table]) {
    data.openTabs[table] = { items: [], customerName: customerName || '' }
  }
  data.openTabs[table].items.push({ ...item, uid: newItemUid(), addedBy: user, addedAt: new Date().toISOString() })
  writeJSON(BILLS_FILE, data)
  res.json({ success: true, tab: data.openTabs[table] })
})

app.post('/api/tabs/:table/remove', (req, res) => {
  const { table } = req.params
  const { index } = req.body
  const data = readJSON(BILLS_FILE, { completedBills: [], openTabs: {} })
  const tab = data.openTabs[table]
  if (tab) {
    const remaining = tab.items.filter((_, i) => i !== index)
    if (itemsTotal(remaining) < prepaidTotal(tab)) {
      return res.status(400).json({ success: false, error: `Rs. ${prepaidTotal(tab)} has already been paid towards this table, so the order can't go below that` })
    }
    tab.items = remaining
    writeJSON(BILLS_FILE, data)
  }
  res.json({ success: true, tab })
})

app.patch('/api/tabs/:table/customer', (req, res) => {
  const { table } = req.params
  const { customerName } = req.body
  const data = readJSON(BILLS_FILE, { completedBills: [], openTabs: {} })
  if (data.openTabs[table]) {
    data.openTabs[table].customerName = customerName
    writeJSON(BILLS_FILE, data)
  }
  res.json({ success: true })
})

app.post('/api/tabs/:table/complete', (req, res) => {
  const { table } = req.params
  const { paymentMode, user, creditName, cashAmount, qrAmount } = req.body
  const data = readJSON(BILLS_FILE, { completedBills: [], openTabs: {} })
  const tab = data.openTabs[table]
  if (!tab) return res.status(404).json({ success: false })
  
  const total = tab.items.reduce((s, i) => s + (i.price * (i.qty || 1)), 0)
  const bill = {
    id: Date.now(),
    table,
    items: tab.items,
    total,
    paymentMode,
    cashAmount: cashAmount || (paymentMode === 'cash' ? total : 0),
    qrAmount: qrAmount || (paymentMode === 'qr' ? total : 0),
    creditName: creditName || null,
    creditPaid: paymentMode !== 'credit',
    creditCleared: paymentMode !== 'credit',
    clearRequested: false,
    clearRequestedBy: null,
    customerName: tab.customerName,
    completedBy: user,
    dayId: currentDayId(),
    timestamp: new Date().toISOString(),
    completedAt: new Date().toISOString()
  }
  data.completedBills.push(bill)
  delete data.openTabs[table]
  writeJSON(BILLS_FILE, data)
  res.json({ success: true, bill })
})

app.post('/api/tabs/:table/cancel', (req, res) => {
  const { table } = req.params
  const data = readJSON(BILLS_FILE, { completedBills: [], openTabs: {} })
  if (prepaidTotal(data.openTabs[table]) > 0) {
    return res.status(400).json({ success: false, error: 'Part of this table has already been paid, so the order can\'t be cancelled. Settle the rest instead.' })
  }
  delete data.openTabs[table]
  writeJSON(BILLS_FILE, data)
  res.json({ success: true })
})

// ============ USER ENDPOINTS ============

app.get('/api/users', (req, res) => {
  const data = readJSON(USERS_FILE, { users: [] })
  res.json(data.users.map(publicUser))
})

// New users start with a 4-digit PIN. A new admin is asked to set a password the first
// time they log in.
app.post('/api/users', (req, res) => {
  const data = readJSON(USERS_FILE, { users: [] })
  const { name, pin, role, hourlyRate } = req.body
  if (!/^\d{4}$/.test(pin || '')) return res.status(400).json({ success: false, message: 'PIN must be 4 digits' })
  if (data.users.some(u => u.pin === pin)) return res.status(400).json({ success: false, message: 'This PIN is already in use' })
  const user = { id: Date.now(), name, pin, role: role === 'admin' ? 'admin' : 'staff', hourlyRate: Number(hourlyRate) || 0 }
  data.users.push(user)
  writeJSON(USERS_FILE, data)
  res.json(publicUser(user))
})

app.patch('/api/users/:id', (req, res) => {
  const { id } = req.params
  const data = readJSON(USERS_FILE, { users: [] })
  // PINs and passwords only change through their own routes
  const { pin: _pin, passwordHash: _hash, hasPassword: _has, ...updates } = req.body
  const target = data.users.find(u => u.id === parseInt(id))
  if (target && updates.role === 'staff' && !target.pin) {
    return res.status(400).json({ success: false, message: 'This admin has no PIN, so they can\'t become staff' })
  }
  data.users = data.users.map(u => u.id === parseInt(id) ? { ...u, ...updates } : u)
  writeJSON(USERS_FILE, data)
  res.json({ success: true })
})

app.delete('/api/users/:id', (req, res) => {
  const { id } = req.params
  const data = readJSON(USERS_FILE, { users: [] })
  data.users = data.users.filter(u => u.id !== parseInt(id))
  writeJSON(USERS_FILE, data)
  res.json({ success: true })
})

// { secret }: a staff PIN or an admin password ({ pin } still accepted)
app.post('/api/login', (req, res) => {
  const secret = req.body.secret ?? req.body.pin
  const data = readJSON(USERS_FILE, { users: [] })
  const user = findLogin(data.users, secret)
  if (!user) return res.json({ success: false })
  res.json({
    success: true,
    user: { id: user.id, name: user.name, role: user.role, mustSetPassword: user.role === 'admin' && !user.passwordHash },
  })
})

// Admin sets or changes their password: { current, next }. "current" is the existing
// password, or their PIN if they haven't set one yet. The PIN stops working after this.
app.post('/api/users/:id/password', (req, res) => {
  const data = readJSON(USERS_FILE, { users: [] })
  const user = data.users.find(u => u.id === Number(req.params.id))
  if (!user || user.role !== 'admin') return res.status(400).json({ success: false, message: 'Only admins use a password' })
  const { current, next } = req.body
  const ok = user.passwordHash ? verifyPassword(current, user.passwordHash) : (user.pin && user.pin === current)
  if (!ok) return res.status(400).json({ success: false, message: user.passwordHash ? 'Current password is incorrect' : 'Current PIN is incorrect' })
  const problem = passwordError(next)
  if (problem) return res.status(400).json({ success: false, message: problem })
  if (/^\d+$/.test(next)) return res.status(400).json({ success: false, message: 'Use both letters and numbers' })
  user.passwordHash = hashPassword(next)
  delete user.pin
  writeJSON(USERS_FILE, data)
  res.json({ success: true })
})

app.post('/api/users/:id/change-pin', (req, res) => {
  const { id } = req.params
  const { currentPin, newPin } = req.body
  const data = readJSON(USERS_FILE, { users: [] })
  const user = data.users.find(u => u.id === parseInt(id))
  if (!user) {
    return res.json({ success: false, message: 'User not found' })
  }
  if (user.pin !== currentPin) {
    return res.json({ success: false, message: 'Current PIN is incorrect' })
  }
  if (!newPin || newPin.length !== 4 || !/^\d{4}$/.test(newPin)) {
    return res.json({ success: false, message: 'New PIN must be 4 digits' })
  }
  const pinExists = data.users.some(u => u.id !== parseInt(id) && u.pin === newPin)
  if (pinExists) {
    return res.json({ success: false, message: 'This PIN is already in use' })
  }
  user.pin = newPin
  writeJSON(USERS_FILE, data)
  res.json({ success: true, message: 'PIN changed successfully' })
})

// ============ WAGES ENDPOINTS ============

app.get('/api/wages', (req, res) => {
  const data = readJSON(WAGES_FILE, { payments: [] })
  res.json(data)
})

app.post('/api/wages/pay', (req, res) => {
  const { userId, userName, amount, paidBy } = req.body
  const data = readJSON(WAGES_FILE, { payments: [] })
  const payment = {
    id: Date.now(),
    userId,
    userName,
    amount,
    paidBy,
    paidAt: new Date().toISOString()
  }
  data.payments.push(payment)
  writeJSON(WAGES_FILE, data)
  res.json({ success: true, payment })
})

// Earned (from hours saved on each day) minus paid (wages.json), per user
app.get('/api/wages/balances', (req, res) => {
  const days = readDays()
  const allDays = [...days.history, ...(days.currentDay ? [days.currentDay] : [])]
  const payments = readJSON(WAGES_FILE, { payments: [] }).payments
  const users = readJSON(USERS_FILE, { users: [] }).users
  const balances = users.map(u => {
    const worked = allDays.flatMap(d => (d.wages || []).filter(w => w.userId === u.id).map(w => ({ ...w, dayId: d.id, dayStartedAt: d.startedAt })))
    const totalHours = worked.reduce((s, w) => s + w.hours, 0)
    const totalEarned = worked.reduce((s, w) => s + w.amount, 0)
    const totalPaid = payments.filter(p => p.userId === u.id).reduce((s, p) => s + p.amount, 0)
    return { userId: u.id, totalHours: Math.round(totalHours * 100) / 100, totalEarned, totalPaid, pending: totalEarned - totalPaid, days: worked }
  })
  res.json({ success: true, balances })
})

// ============ DAY MANAGEMENT ENDPOINTS ============
//
// A "day" is one Start Day → End Day session. It is saved in days.json the moment it
// starts, so a power cut or restart resumes the same day; nothing is ever started
// automatically. On close, the full summary is computed here, saved on the day record
// (day.summary) and emailed. Screens show that saved snapshot, so the email, End Day
// screen and history always agree.

const findDay = (days, dayId) => {
  if (dayId === 'current') return days.currentDay
  if (dayId === 'latest') return days.currentDay || days.history[days.history.length - 1] || null
  const id = Number(dayId)
  if (days.currentDay?.id === id) return days.currentDay
  return days.history.find(d => d.id === id) || null
}

// Creditor log entries that count as "activity" (notifications, day-end email)
const NOTIFY_TYPES = ['credit_given', 'payment_received', 'creditor_added', 'creditor_removed']
const actorOf = (log) => log.createdBy || log.recordedBy || null

// Everyone who still owes money right now, biggest balance first (for the day-end email)
const creditOutstandingNow = () => {
  const bills = readJSON(BILLS_FILE, { completedBills: [], openTabs: {} }).completedBills
  const creditors = readJSON(CREDITORS_FILE, { creditors: [] }).creditors
    .filter(c => !c.removedAt)
    .map(c => ({ name: c.name, balance: balanceOf(bills, c.id) }))
    .filter(c => c.balance > 0)
    .sort((a, b) => b.balance - a.balance)
  return { total: creditors.reduce((s, c) => s + c.balance, 0), creditors }
}

const creditActivityFor = (day) => {
  const start = new Date(day.startedAt).getTime()
  const end = day.endedAt ? new Date(day.endedAt).getTime() : Infinity
  return readJSON(CREDIT_LOGS_FILE, { logs: [] }).logs
    .filter(l => NOTIFY_TYPES.includes(l.type))
    .filter(l => { const t = new Date(l.timestamp).getTime(); return t >= start && t <= end })
    .map(l => ({ type: l.type, timestamp: l.timestamp, name: l.creditName || l.creditorName, amount: l.amount, method: l.method, table: l.table, by: actorOf(l) }))
}

// Fixed costs (rent + utilities) are charged once per calendar date, however many times
// the shop is opened and closed that day: on the first session of the date. A later
// session that day carries Rs 0 and is flagged so screens/emails can say it was
// already counted. The amount comes from Admin → Update Fixed Costs.
const fixedCostForDay = (day, settings) => {
  const days = readDays()
  const all = [...days.history, ...(days.currentDay ? [days.currentDay] : [])]
  const date = localDate(day.startedAt, settings.utcOffsetMinutes)
  const { rent, internet, total } = dailyFixedFor(date, settings)
  const countedEarlier = all.some(d => d.id !== day.id && localDate(d.startedAt, settings.utcOffsetMinutes) === date && new Date(d.startedAt) < new Date(day.startedAt))
  return {
    charged: countedEarlier ? 0 : total,
    amount: total,
    countedEarlier,
    breakdown: countedEarlier ? null : { rent, internet },
    electricity: countedEarlier ? null : electricityOn(date, readElectricity()),
  }
}

const computeDay = (day) => {
  const settings = readSettings()
  const fixed = fixedCostForDay(day, settings)
  const result = daySummary(day, {
    bills: readJSON(BILLS_FILE, { completedBills: [], openTabs: {} }).completedBills,
    inventory: readJSON(INVENTORY_FILE, { entries: [], requests: [] }),
    exchanges: readJSON(EXCHANGES_FILE, { exchanges: [] }).exchanges,
    settings: { ...settings, dailyRent: fixed.charged, fixedCosts: fixed.breakdown, electricity: fixed.electricity, categories: readJSON(MENU_FILE, { categories: [] }).categories || [], favorites: readFavorites() },
  })
  result.summary.fixedCostAmount = fixed.amount
  result.summary.fixedCostCountedEarlier = fixed.countedEarlier
  return result
}

// Month table for "YYYY-MM": closed days use their saved snapshot, the open day is live
const computeMonth = (ym) => {
  const days = readDays()
  const allDays = [...days.history, ...(days.currentDay ? [days.currentDay] : [])]
  return monthSummary(ym, { allDays, summaryOf: d => d.summary || computeDay(d).summary, settings: readSettings(), electricity: readElectricity() })
}

// One business day per calendar date. If today's day was already closed (by mistake,
// or to get through a power cut), Start Day reopens it rather than starting a new one,
// so every total keeps including the whole day.
const reopenableDay = (days) => {
  if (days.currentDay) return null
  const last = days.history[days.history.length - 1]
  const offset = readSettings().utcOffsetMinutes
  return last && localDate(last.startedAt, offset) === todayLocal(offset) ? last : null
}

app.get('/api/days/current', (req, res) => {
  const days = readDays()
  const r = reopenableDay(days)
  res.json({ ...days, reopenable: r ? { id: r.id, startedAt: r.startedAt, endedAt: r.endedAt } : null })
})

app.post('/api/days/start', (req, res) => {
  const { userId, userName, startingCash } = req.body
  const data = readDays()

  if (data.currentDay) {
    return res.status(400).json({ success: false, message: 'Day already started' })
  }

  // Today was already closed: reopen that same day. Starting cash stays as it was this
  // morning; the earlier close (with its counts) is kept in day.closes.
  const today = reopenableDay(data)
  if (today) {
    data.history = data.history.filter(d => d.id !== today.id)
    const s = today.summary || {}
    today.closes = [...(today.closes || []), {
      endedAt: today.endedAt, endedBy: today.endedBy,
      countedCash: s.countedCash ?? null, countedQR: s.countedQR ?? null,
      expectedCash: s.expectedCash ?? null, expectedQR: s.expectedQR ?? null,
    }]
    today.reopens = [...(today.reopens || []), { at: new Date().toISOString(), by: { userId, userName } }]
    delete today.summary
    today.endedAt = null
    today.endedBy = null
    delete today.closingCash
    delete today.closingQR
    data.currentDay = today
    writeJSON(DAYS_FILE, data)
    return res.json({ success: true, day: today, reopened: true })
  }

  const startedBy = { userId, userName }
  const startedAt = new Date().toISOString()

  data.currentDay = {
    id: Date.now(),
    startedAt,
    startedBy,
    startingCash: startingCash || 0,
    wages: [],
    endedAt: null,
    endedBy: null,
  }
  writeJSON(DAYS_FILE, data)

  sendDayStartEmail({ startedBy, startedAt })
    .then(r => console.log('Day start email result:', r))
    .catch(err => console.error('Day start email error:', err))

  res.json({ success: true, day: data.currentDay })
})

// Save staff shifts for a day. Hours are calculated from the shifts here.
// Anyone may enter shifts for the open day (done at End Day). Changing a closed day
// needs an admin; the original shifts and hours are kept on the entry, and the saved
// summary's wage and profit figures are recalculated.
// Body: { entries: [{ userId, shifts: [{ start: 'HH:MM', end: 'HH:MM' }] }], editorId }
app.put('/api/days/:dayId/wages', (req, res) => {
  const { entries = [], editorId } = req.body
  const data = readDays()
  const day = findDay(data, req.params.dayId)
  if (!day) return res.status(404).json({ success: false, message: 'Day not found' })

  const users = readJSON(USERS_FILE, { users: [] }).users
  const editor = users.find(u => u.id === editorId)
  if (!editor) return res.status(400).json({ success: false, message: 'Unknown user' })
  const isClosed = day.id !== data.currentDay?.id
  if (isClosed && editor.role !== 'admin') {
    return res.status(403).json({ success: false, message: 'Only an admin can change shifts after the day is closed' })
  }

  for (const e of entries) {
    const problem = shiftsError(e.shifts || [])
    if (problem) {
      const name = users.find(u => u.id === e.userId)?.name || 'Someone'
      return res.status(400).json({ success: false, message: `${name}: ${problem}` })
    }
  }

  const now = new Date().toISOString()
  const previous = new Map((day.wages || []).map(w => [w.userId, w]))
  const sameShifts = (a = [], b = []) => JSON.stringify(sortShifts(a)) === JSON.stringify(sortShifts(b))

  day.wages = entries
    .map(e => {
      const user = users.find(u => u.id === e.userId)
      const prev = previous.get(e.userId)
      const shifts = sortShifts((e.shifts || []).map(({ start, end }) => ({ start, end })))
      const hours = shiftsHours(shifts)
      // Name and rate are fixed when the shifts are first entered; later rate changes
      // don't rewrite past days
      const hourlyRate = prev?.hourlyRate ?? user?.hourlyRate ?? 0
      const entry = {
        userId: e.userId,
        name: prev?.name ?? user?.name ?? 'Unknown',
        hourlyRate,
        shifts,
        hours,
        amount: wageAmount(hours, hourlyRate),
        enteredBy: prev?.enteredBy ?? editor.name,
        enteredAt: prev?.enteredAt ?? now,
      }
      if (prev?.originalShifts) {
        // Already edited once: keep the very first figures
        Object.assign(entry, { originalShifts: prev.originalShifts, originalHours: prev.originalHours, editedBy: prev.editedBy, editedAt: prev.editedAt })
      }
      if (isClosed && !sameShifts(prev?.shifts, shifts)) {
        entry.originalShifts ??= prev?.shifts || []
        entry.originalHours ??= prev?.hours || 0
        entry.editedBy = editor.name
        entry.editedAt = now
      }
      return entry
    })
    .filter(w => w.shifts.length > 0 || w.originalShifts)

  if (isClosed && day.summary) day.summary = applyWages(day.summary, day.wages)
  writeJSON(DAYS_FILE, data)
  res.json({ success: true, day })
})

// Body: { userId, userName, countedCash, countedQR }. The staff count the drawer and
// check the QR received before they see what was expected ("blind count"). The counts
// are saved as entered and can't be changed afterwards.
app.post('/api/days/end', (req, res) => {
  const { userId, userName } = req.body
  const countedCash = Number(req.body.countedCash)
  const countedQR = Number(req.body.countedQR)
  const data = readDays()

  if (!data.currentDay) {
    return res.status(400).json({ success: false, message: 'No day to end' })
  }
  const powerDue = electricityDue()
  if (powerDue) return res.status(400).json({ success: false, message: `Enter ${powerDue.label}'s electricity first` })
  if (req.body.countedCash === '' || req.body.countedCash == null || !Number.isInteger(countedCash) || countedCash < 0 ||
      req.body.countedQR === '' || req.body.countedQR == null || !Number.isInteger(countedQR) || countedQR < 0) {
    return res.status(400).json({ success: false, message: 'Enter the cash in the counter and the QR received (whole rupees, 0 if none)' })
  }

  const endedDay = {
    ...data.currentDay,
    endedAt: new Date().toISOString(),
    endedBy: { userId, userName },
  }
  const { summary: computed } = computeDay(endedDay)
  const summary = {
    ...computed,
    creditActivity: creditActivityFor(endedDay),
    countedCash,
    countedQR,
    // Positive = more than expected, negative = short
    cashDifference: countedCash - computed.expectedCash,
    qrDifference: countedQR - computed.expectedQR,
  }
  endedDay.summary = summary
  endedDay.closingCash = countedCash
  endedDay.closingQR = countedQR

  data.history.push(endedDay)
  data.currentDay = null
  writeJSON(DAYS_FILE, data)

  // Day-end email, with this month so far. It is built now from the saved summary and
  // put in the outbox; the close screen then waits for it to be sent (POST /emails/send)
  const settings = readSettings()
  const ym = localDate(endedDay.startedAt, settings.utcOffsetMinutes).slice(0, 7)
  const dayLabel = new Date(`${localDate(endedDay.startedAt, settings.utcOffsetMinutes)}T00:00:00Z`).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC' })
  // Daily backup: a zip of all the shop's data, attached to the day-end email
  let backup = null
  try {
    backup = writeBackup(DATA_DIR, localDate(endedDay.startedAt, settings.utcOffsetMinutes))
  } catch (err) {
    console.error('Could not make the daily backup:', err)
  }
  try {
    const email = buildDayEndEmail({ ...summary, endedBy: endedDay.endedBy, endedAt: endedDay.endedAt, date: endedDay.startedAt, monthToDate: computeMonth(ym), earlierCloses: endedDay.closes || [], creditOutstanding: creditOutstandingNow(), backup })
    const attachments = backup ? [{ filename: backup.filename, file: path.relative(DATA_DIR, backup.path) }] : []
    queueEmail({ kind: 'day-end', key: endedDay.id, label: `Day-end summary for ${dayLabel}`, ...email, attachments })
  } catch (err) {
    console.error('Could not build the day-end email:', err)
  }

  // Full monthly email: for this month if today is its last day, and for last month if
  // it was never sent (e.g. the shop was closed on the 30th/31st)
  const toSend = []
  if (isLastDayOfMonth(todayLocal(settings.utcOffsetMinutes)) && ym === todayLocal(settings.utcOffsetMinutes).slice(0, 7)) toSend.push(ym)
  const prev = previousMonth(todayLocal(settings.utcOffsetMinutes).slice(0, 7))
  if (availableMonths([...data.history], settings.utcOffsetMinutes, settings.startDate).includes(prev)) toSend.push(prev)
  const sent = new Set(settings.monthlyEmailsSent || [])
  const pending = [...new Set(toSend)].filter(m => !sent.has(m))
  for (const m of pending) {
    try {
      queueEmail({ kind: 'monthly', key: m, label: `Monthly summary for ${monthLabel(m)}`, ...buildMonthlyEmail(computeMonth(m)) })
    } catch (err) {
      console.error(`Could not build the monthly email for ${m}:`, err)
    }
  }
  // monthlyEmailsSent = queued in the outbox (it is sent from there, however long it takes)
  if (pending.length) writeJSON(SETTINGS_FILE, { ...readJSON(SETTINGS_FILE, {}), monthlyEmailsSent: [...sent, ...pending] })

  // Start sending straight away, so it goes out even if the screen is closed now
  sendPending().catch(() => {})

  res.json({ success: true, day: endedDay })
})

// ============ EMAIL OUTBOX ============
// Day-end and monthly emails that haven't gone out yet (drives the home screen's red bar)
app.get('/api/emails/pending', (req, res) => {
  res.json({ pending: pendingEmails() })
})

// Try to send everything unsent now, waiting up to 20 seconds. The close dialog and the
// home screen's "Resend email" call this.
app.post('/api/emails/send', async (req, res) => {
  const { pending, stillTrying } = await sendPending()
  res.json({ success: pending.length === 0, pending, stillTrying })
})

// ============ MONTHLY SUMMARY ============

app.get('/api/months', (req, res) => {
  const days = readDays()
  const allDays = [...days.history, ...(days.currentDay ? [days.currentDay] : [])]
  res.json({ months: availableMonths(allDays, readSettings().utcOffsetMinutes, readSettings().startDate) })
})

app.get('/api/months/:ym', (req, res) => {
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(req.params.ym)) return res.status(400).json({ success: false, message: 'Month must be YYYY-MM' })
  res.json({ success: true, ...computeMonth(req.params.ym) })
})

// ============ TRACK SALES & INVENTORY ============
// ?from=YYYY-MM-DD&to=YYYY-MM-DD&menu=<name>&menu=<name>&inventory=<id>&inventory=<id>
app.get('/api/track', (req, res) => {
  const { from, to } = req.query
  if (!/^\d{4}-\d{2}-\d{2}$/.test(from || '') || !/^\d{4}-\d{2}-\d{2}$/.test(to || '') || from > to) {
    return res.status(400).json({ success: false, message: 'Pick a valid date window' })
  }
  const list = (v) => (v == null ? [] : Array.isArray(v) ? v : [v])
  const report = trackReport(
    { from, to, menuNames: list(req.query.menu), inventoryIds: list(req.query.inventory) },
    {
      bills: readJSON(BILLS_FILE, { completedBills: [], openTabs: {} }).completedBills,
      entries: readJSON(INVENTORY_FILE, { entries: [] }).entries,
      catalogItems: readJSON(INVENTORY_CATALOG_FILE, { categories: [], items: [] }).items,
      offset: readSettings().utcOffsetMinutes,
    },
  )
  res.json({ success: true, ...report })
})

// ============ TRACKING FAVORITES ============
app.get('/api/favorites', (req, res) => res.json({ groups: readFavorites() }))

// { groups: [{ id?, name, unit, items }], editorId }: admin only, replaces the whole list
app.put('/api/favorites', (req, res) => {
  if (!adminFrom(req.body.editorId)) return res.status(403).json({ success: false, message: 'Only an admin can change favorites' })
  const menuNames = new Set(readMenu().items.map(i => i.name))
  const groups = []
  for (const g of req.body.groups || []) {
    const name = cleanName(g.name)
    if (!name) return res.status(400).json({ success: false, message: 'Every favorite needs a name' })
    if (groups.some(x => nameKey(x.name) === nameKey(name))) return res.status(400).json({ success: false, message: `"${name}" is listed twice` })
    const items = [...new Set((g.items || []).filter(n => menuNames.has(n)))]
    if (!items.length) return res.status(400).json({ success: false, message: `Pick at least one menu item for "${name}"` })
    groups.push({ id: g.id || slugId(name, groups.map(x => x.id)), name, unit: cleanName(g.unit), items })
  }
  writeJSON(FAVORITES_FILE, { groups })
  res.json({ success: true, groups })
})

// ============ SETTINGS (rent) ============

app.get('/api/settings', (req, res) => {
  const settings = readSettings()
  const today = todayLocal(settings.utcOffsetMinutes)
  const fixed = dailyFixedFor(today, settings)
  res.json({
    dailyRent: fixed.rent,
    dailyInternet: fixed.internet,
    dailyFixedTotal: fixed.total,
    rentHistory: settings.rentHistory || [],
    internetHistory: settings.internetHistory || [],
    creditLimit: settings.creditLimit,
  })
})

// Credit limit: { amount, editorId }, admin only. Applies to new credit from now on;
// anyone already above it keeps their balance but can't take more on credit.
app.put('/api/settings/credit-limit', (req, res) => {
  if (!adminFrom(req.body.editorId)) return res.status(403).json({ success: false, message: 'Only an admin can change the credit limit' })
  const amount = Number(req.body.amount)
  if (!Number.isInteger(amount) || amount < 0) return res.status(400).json({ success: false, message: 'Credit limit must be whole rupees' })
  writeJSON(SETTINGS_FILE, { ...readJSON(SETTINGS_FILE, {}), creditLimit: amount })
  res.json({ success: true, creditLimit: amount })
})

// Daily fixed costs: PUT /api/settings/rent or /api/settings/internet, { amount, editorId }.
// Admin only; applies from today onwards, earlier days keep their amount.
for (const def of FIXED_COSTS) app.put(`/api/settings/${def.kind}`, (req, res) => {
  if (!adminFrom(req.body.editorId)) return res.status(403).json({ success: false, message: `Only an admin can change the ${def.label.toLowerCase()}` })
  const editor = adminFrom(req.body.editorId)
  const amount = Number(req.body.amount)
  if (!Number.isInteger(amount) || amount < 0) return res.status(400).json({ success: false, message: `${def.label} must be whole rupees` })
  const stored = readJSON(SETTINGS_FILE, {})
  const settings = { ...DEFAULT_SETTINGS, ...stored }
  const from = todayLocal(settings.utcOffsetMinutes)
  const history = (settings[def.history] || []).filter(r => r.from !== from)
  history.push({ from, amount, changedBy: editor.name, changedAt: new Date().toISOString() })
  writeJSON(SETTINGS_FILE, { ...stored, [def.history]: history })
  res.json({ success: true, kind: def.kind, amount, from })
})

// ============ ELECTRICITY (entered once a month, at the month's last close) ============
// Which month's electricity, if any, must be entered before the open day can close:
// this month's if today is its last day, or last month's if the shop was closed on
// its last day and it was never entered.
const electricityDue = () => {
  const days = readDays()
  if (!days.currentDay) return null
  const offset = readSettings().utcOffsetMinutes
  const date = localDate(days.currentDay.startedAt, offset)
  // Nothing before the books start (settings.startDate) is ever asked for
  const startDate = readSettings().startDate
  if (startDate && date < startDate) return null
  const recorded = readElectricity()
  const ym = date.slice(0, 7)
  if (isLastDayOfMonth(date) && !recorded[ym]) return { month: ym, label: monthLabel(ym) }
  const prev = previousMonth(ym)
  const allDays = [...days.history, days.currentDay]
  if (!recorded[prev] && availableMonths(allDays, offset, readSettings().startDate).includes(prev)) return { month: prev, label: monthLabel(prev) }
  return null
}

app.get('/api/electricity', (req, res) => res.json({ months: readElectricity(), due: electricityDue() }))

// { month, units, rate, enteredBy }: only the month that is due
app.post('/api/electricity', (req, res) => {
  const due = electricityDue()
  if (!due || due.month !== req.body.month) return res.status(400).json({ success: false, message: 'No electricity reading is due for that month' })
  const units = Number(req.body.units)
  const rate = Number(req.body.rate)
  if (!Number.isFinite(units) || units < 0) return res.status(400).json({ success: false, message: 'Enter the units used' })
  if (!Number.isFinite(rate) || rate <= 0) return res.status(400).json({ success: false, message: 'Enter the price per unit' })
  const data = readJSON(ELECTRICITY_FILE, { months: {} })
  data.months ||= {}
  data.months[due.month] = { units, rate, amount: Math.round(units * rate), enteredBy: req.body.enteredBy, enteredAt: new Date().toISOString() }
  writeJSON(ELECTRICITY_FILE, data)
  res.json({ success: true, electricity: data.months[due.month] })
})

// ============ SUMMARY ENDPOINT (the single source for all sales figures) ============
// ?dayId=current|latest|<id>  → one business day, including wages and profit
// ?period=today|week|month|all → shop-local calendar period, sales figures only
app.get('/api/summary', (req, res) => {
  const { dayId, period } = req.query
  const bills = readJSON(BILLS_FILE, { completedBills: [], openTabs: {} }).completedBills
  const outstanding = outstandingCredits(bills)

  if (dayId) {
    const day = findDay(readDays(), dayId)
    if (!day) return res.json({ success: true, day: null, summary: null, bills: [], outstanding })
    const live = computeDay(day)
    // A closed day shows its saved snapshot; the bill list is still read live
    const summary = day.summary || live.summary
    return res.json({ success: true, day, summary, bills: live.bills, trail: live.trail, outstanding, isSnapshot: !!day.summary })
  }

  const bounds = periodBounds(period || 'today', readSettings().utcOffsetMinutes)
  res.json({ success: true, period: period || 'today', summary: rangeSummary(bounds, { bills }), outstanding })
})

// ============ INVENTORY ENDPOINTS ============

app.get('/api/inventory', (req, res) => {
  const data = readJSON(INVENTORY_FILE, { entries: [], requests: [] })
  res.json(data)
})

// ---- Inventory catalog (admin) ----
const readCatalog = () => readJSON(INVENTORY_CATALOG_FILE, { categories: [], items: [] })
const catalogItem = (id) => readCatalog().items.find(i => i.id === Number(id) && !i.removedAt)

app.get('/api/inventory/catalog', (req, res) => {
  const cat = readCatalog()
  res.json({ categories: cat.categories, items: cat.items.filter(i => !i.removedAt) })
})

app.post('/api/inventory/catalog/categories', (req, res) => {
  if (!adminFrom(req.body.editorId)) return res.status(403).json({ success: false, message: 'Only an admin can change inventory categories' })
  const name = cleanName(req.body.name)
  if (!name) return res.status(400).json({ success: false, message: 'Enter a category name' })
  const cat = readCatalog()
  const dup = cat.categories.find(c => nameKey(c.name) === nameKey(name))
  if (dup) return res.status(400).json({ success: false, message: `"${dup.name}" already exists` })
  const category = { id: slugId(name, cat.categories.map(c => c.id)), name }
  cat.categories.push(category)
  writeJSON(INVENTORY_CATALOG_FILE, cat)
  res.json({ success: true, category })
})

app.delete('/api/inventory/catalog/categories/:id', (req, res) => {
  if (!adminFrom(req.query.editorId)) return res.status(403).json({ success: false, message: 'Only an admin can change inventory categories' })
  const cat = readCatalog()
  const category = cat.categories.find(c => c.id === req.params.id)
  if (!category) return res.status(404).json({ success: false, message: 'Category not found' })
  const count = cat.items.filter(i => i.categoryId === category.id && !i.removedAt).length
  if (count) return res.status(400).json({ success: false, message: `${category.name} still has ${count} item${count > 1 ? 's' : ''}. Remove ${count > 1 ? 'them' : 'it'} first.` })
  cat.categories = cat.categories.filter(c => c.id !== category.id)
  writeJSON(INVENTORY_CATALOG_FILE, cat)
  res.json({ success: true })
})

// { name, categoryId, unit, editorId }. The unit is required and can't be changed later.
app.post('/api/inventory/catalog/items', (req, res) => {
  if (!adminFrom(req.body.editorId)) return res.status(403).json({ success: false, message: 'Only an admin can add inventory items' })
  const name = cleanName(req.body.name)
  if (!name) return res.status(400).json({ success: false, message: 'Enter an item name' })
  const cat = readCatalog()
  if (!cat.categories.some(c => c.id === req.body.categoryId)) return res.status(400).json({ success: false, message: 'Pick a category' })
  const dup = cat.items.find(i => !i.removedAt && nameKey(i.name) === nameKey(name))
  if (dup) return res.status(400).json({ success: false, message: `"${dup.name}" already exists` })
  // The unit is required and fixed for good: there is no way to edit an item
  if (!INVENTORY_UNITS.some(u => u.id === req.body.unit)) return res.status(400).json({ success: false, message: 'Pick the unit this item is measured in' })
  const item = { id: Date.now(), name, categoryId: req.body.categoryId, unit: req.body.unit }
  cat.items.push(item)
  writeJSON(INVENTORY_CATALOG_FILE, cat)
  res.json({ success: true, item })
})

// Removing an item only takes it off the list; past entries keep their name
app.delete('/api/inventory/catalog/items/:id', (req, res) => {
  if (!adminFrom(req.query.editorId)) return res.status(403).json({ success: false, message: 'Only an admin can remove inventory items' })
  const cat = readCatalog()
  const item = cat.items.find(i => i.id === Number(req.params.id) && !i.removedAt)
  if (!item) return res.status(404).json({ success: false, message: 'Item not found' })
  item.removedAt = new Date().toISOString()
  writeJSON(INVENTORY_CATALOG_FILE, cat)
  res.json({ success: true })
})

// Quantity can be fractional (1.5 kg) but must be positive
const validQuantity = (q) => Number.isFinite(Number(q)) && Number(q) > 0

// { itemId, quantity, totalPrice, paidVia, entryUser }: name and unit come from the catalog
app.post('/api/inventory/entries', (req, res) => {
  const { itemId, quantity, totalPrice, paidVia, entryUser } = req.body
  const item = catalogItem(itemId)
  if (!item) return res.status(400).json({ success: false, message: 'Pick an item from the list' })
  if (!validQuantity(quantity)) return res.status(400).json({ success: false, message: 'Enter a quantity' })
  if (!Number.isFinite(Number(totalPrice)) || Number(totalPrice) < 0) return res.status(400).json({ success: false, message: 'Enter the total price' })
  const data = readJSON(INVENTORY_FILE, { entries: [], requests: [] })
  const now = new Date()
  const entry = {
    id: Date.now(),
    itemId: item.id,
    item: item.name,
    categoryId: item.categoryId,
    quantity: Number(quantity),
    unit: item.unit,
    totalPrice: Number(totalPrice),
    paidVia: paidVia === 'qr' ? 'qr' : 'cash',
    addedBy: entryUser,
    dayId: currentDayId(),
    addedAt: now.toISOString(),
    timestamp: now.toISOString(),
  }
  data.entries.push(entry)
  writeJSON(INVENTORY_FILE, data)
  res.json({ success: true, entry })
})

// Admin undoes an entry made by mistake: { editorId }. The entry is kept but marked
// voided, so it stops counting; if its day is already closed, that day's saved summary
// is corrected too.
app.post('/api/inventory/entries/:id/void', (req, res) => {
  const editor = adminFrom(req.body.editorId)
  if (!editor) return res.status(403).json({ success: false, message: 'Only an admin can undo an inventory entry' })
  const data = readJSON(INVENTORY_FILE, { entries: [], requests: [] })
  const entry = data.entries.find(e => e.id === Number(req.params.id))
  if (!entry) return res.status(404).json({ success: false, message: 'Entry not found' })
  if (entry.voidedAt) return res.status(400).json({ success: false, message: 'Already undone' })
  entry.voidedAt = new Date().toISOString()
  entry.voidedBy = editor.name
  writeJSON(INVENTORY_FILE, data)

  const days = readDays()
  const closed = days.history.find(d => d.summary && belongsToDay(entry, d, entry.addedAt || entry.timestamp))
  if (closed) {
    closed.summary = withoutInventoryEntry(closed.summary, entry)
    writeJSON(DAYS_FILE, days)
  }
  res.json({ success: true, correctedClosedDay: !!closed })
})

// ============ QR → CASH EXCHANGES ============
// A customer sends QR, staff check it arrived, and hand over the same amount in cash.
// Lowers expected cash and raises expected QR by that amount; not a sale or expense.

app.get('/api/exchanges', (req, res) => {
  const dayId = currentDayId()
  const list = readJSON(EXCHANGES_FILE, { exchanges: [] }).exchanges
  res.json({ exchanges: dayId == null ? [] : list.filter(x => x.dayId === dayId) })
})

// { amount, note, recordedBy }
app.post('/api/exchanges', (req, res) => {
  const amount = Number(req.body.amount)
  if (!Number.isInteger(amount) || amount <= 0) return res.status(400).json({ success: false, message: 'Enter the amount in whole rupees' })
  const dayId = currentDayId()
  if (dayId == null) return res.status(400).json({ success: false, message: 'Start the day first, so this is counted in the drawer' })
  const data = readJSON(EXCHANGES_FILE, { exchanges: [] })
  const exchange = {
    id: Date.now(),
    amount,
    note: String(req.body.note || '').trim() || null,
    recordedBy: req.body.recordedBy,
    at: new Date().toISOString(),
    dayId,
  }
  data.exchanges.push(exchange)
  writeJSON(EXCHANGES_FILE, data)
  res.json({ success: true, exchange })
})

// Admin undoes a mistaken exchange: { editorId }. Corrects a closed day's figures too.
app.post('/api/exchanges/:id/void', (req, res) => {
  const editor = adminFrom(req.body.editorId)
  if (!editor) return res.status(403).json({ success: false, message: 'Only an admin can undo an exchange' })
  const data = readJSON(EXCHANGES_FILE, { exchanges: [] })
  const ex = data.exchanges.find(x => x.id === Number(req.params.id))
  if (!ex) return res.status(404).json({ success: false, message: 'Exchange not found' })
  if (ex.voidedAt) return res.status(400).json({ success: false, message: 'Already undone' })
  ex.voidedAt = new Date().toISOString()
  ex.voidedBy = editor.name
  writeJSON(EXCHANGES_FILE, data)
  const days = readDays()
  const closed = days.history.find(d => d.summary && belongsToDay(ex, d, ex.at))
  if (closed) {
    closed.summary = withoutExchange(closed.summary, ex)
    writeJSON(DAYS_FILE, days)
  }
  res.json({ success: true })
})

// ============ CREDITORS ENDPOINTS ============
// Staff and admins can add creditors and record repayments; only an admin can remove a
// creditor, and only once their balance is zero. Removed creditors are kept (with
// removedAt) so their history stays intact.

const readBills = () => readJSON(BILLS_FILE, { completedBills: [], openTabs: {} })
const readCreditors = () => readJSON(CREDITORS_FILE, { creditors: [] })
const logCredit = (entry) => {
  const logsData = readJSON(CREDIT_LOGS_FILE, { logs: [] })
  logsData.logs.push({ id: Date.now() + Math.random(), timestamp: new Date().toISOString(), ...entry })
  writeJSON(CREDIT_LOGS_FILE, logsData)
}
const phoneTaken = (creditors, phone, exceptId) =>
  creditors.find(c => !c.removedAt && c.phone === phone && c.id !== exceptId)

app.get('/api/creditors', (req, res) => {
  const bills = readBills().completedBills
  const creditors = readCreditors().creditors
    .filter(c => !c.removedAt)
    .map(c => ({ ...c, balance: balanceOf(bills, c.id), lastActivityAt: lastActivityOf(bills, c.id) }))
  res.json({ creditors })
})

app.get('/api/creditors/:id/account', (req, res) => {
  const id = Number(req.params.id)
  const creditor = readCreditors().creditors.find(c => c.id === id)
  if (!creditor) return res.status(404).json({ success: false, message: 'Creditor not found' })
  res.json({ success: true, creditor, ...accountOf(readBills().completedBills, id) })
})

app.post('/api/creditors', (req, res) => {
  const { name, phone, notes, createdBy } = req.body
  const data = readCreditors()
  const cleanName = String(name || '').trim()
  if (!cleanName) return res.status(400).json({ success: false, message: 'Name is required' })
  const checked = checkPhone(phone)
  if (checked.error) return res.status(400).json({ success: false, message: checked.error })
  const existing = phoneTaken(data.creditors, checked.phone)
  if (existing) return res.status(400).json({ success: false, message: `That number already belongs to ${existing.name}` })

  const creditor = {
    id: Date.now(),
    name: cleanName,
    phone: checked.phone,
    notes: notes || null,
    createdBy,
    createdAt: new Date().toISOString(),
  }
  data.creditors.push(creditor)
  writeJSON(CREDITORS_FILE, data)
  logCredit({ type: 'creditor_added', creditorId: creditor.id, creditorName: creditor.name, phone: creditor.phone, createdBy })
  res.json({ success: true, creditor: { ...creditor, balance: 0 } })
})

app.patch('/api/creditors/:id', (req, res) => {
  const id = Number(req.params.id)
  const data = readCreditors()
  const creditor = data.creditors.find(c => c.id === id && !c.removedAt)
  if (!creditor) return res.status(404).json({ success: false, message: 'Creditor not found' })
  const { name, phone, notes } = req.body
  if (name !== undefined) {
    if (!String(name).trim()) return res.status(400).json({ success: false, message: 'Name is required' })
    creditor.name = String(name).trim()
  }
  if (phone !== undefined) {
    const checked = checkPhone(phone)
    if (checked.error) return res.status(400).json({ success: false, message: checked.error })
    const existing = phoneTaken(data.creditors, checked.phone, id)
    if (existing) return res.status(400).json({ success: false, message: `That number already belongs to ${existing.name}` })
    creditor.phone = checked.phone
  }
  if (notes !== undefined) creditor.notes = notes || null
  writeJSON(CREDITORS_FILE, data)
  res.json({ success: true, creditor })
})

// ?editorId=<user id>. Admin only, balance must be zero.
app.delete('/api/creditors/:id', (req, res) => {
  const id = Number(req.params.id)
  const editor = readJSON(USERS_FILE, { users: [] }).users.find(u => u.id === Number(req.query.editorId))
  if (editor?.role !== 'admin') return res.status(403).json({ success: false, message: 'Only an admin can remove a creditor' })
  const data = readCreditors()
  const creditor = data.creditors.find(c => c.id === id && !c.removedAt)
  if (!creditor) return res.status(404).json({ success: false, message: 'Creditor not found' })
  const balance = balanceOf(readBills().completedBills, id)
  if (balance > 0) return res.status(400).json({ success: false, message: `${creditor.name} still owes Rs. ${balance.toLocaleString()}` })
  creditor.removedAt = new Date().toISOString()
  creditor.removedBy = editor.name
  writeJSON(CREDITORS_FILE, data)
  logCredit({ type: 'creditor_removed', creditorId: id, creditorName: creditor.name, createdBy: editor.name })
  res.json({ success: true })
})

// Record a repayment: { amount, method: 'cash' | 'qr', recordedBy }.
// Applied to the creditor's unpaid bills oldest first. Needs an open day so the money
// lands in that day's expected cash/QR.
app.post('/api/creditors/:id/payments', (req, res) => {
  const id = Number(req.params.id)
  const { method, recordedBy } = req.body
  const amount = Number(req.body.amount)
  const creditor = readCreditors().creditors.find(c => c.id === id && !c.removedAt)
  if (!creditor) return res.status(404).json({ success: false, message: 'Creditor not found' })
  if (method !== 'cash' && method !== 'qr') return res.status(400).json({ success: false, message: 'Choose cash or QR' })
  if (!Number.isInteger(amount) || amount <= 0) return res.status(400).json({ success: false, message: 'Enter an amount in whole rupees' })
  const dayId = currentDayId()
  if (dayId == null) return res.status(400).json({ success: false, message: 'Start the day first, so this payment is counted in the drawer' })

  const data = readBills()
  const balance = balanceOf(data.completedBills, id)
  if (amount > balance) return res.status(400).json({ success: false, message: `${creditor.name} only owes Rs. ${balance.toLocaleString()}` })

  const paymentId = Date.now()
  const paidAt = new Date().toISOString()
  const parts = allocate(data.completedBills, id, amount)
  for (const { bill, amount: part } of parts) {
    bill.creditPayments = [...(bill.creditPayments || []), { paymentId, amount: part, method, recordedBy, paidAt, dayId }]
    if (remainingOn(bill) === 0) {
      bill.creditPaid = true
      bill.creditCleared = true
      bill.clearedAt = paidAt
    }
  }
  writeJSON(BILLS_FILE, data)
  logCredit({ type: 'payment_received', creditorId: id, creditName: creditor.name, amount, method, recordedBy, billIds: parts.map(p => p.bill.id) })
  res.json({ success: true, settled: parts.filter(p => remainingOn(p.bill) === 0).map(p => p.bill.id), balance: balance - amount })
})

// ============ CREDIT LOGS ENDPOINTS ============

app.get('/api/credit-logs', (req, res) => {
  const { days } = req.query
  const data = readJSON(CREDIT_LOGS_FILE, { logs: [] })
  
  if (days) {
    const cutoff = new Date()
    cutoff.setDate(cutoff.getDate() - parseInt(days))
    const filtered = data.logs.filter(log => new Date(log.timestamp) >= cutoff)
    return res.json({ logs: filtered })
  }
  
  res.json(data)
})

// Admin notifications for creditor activity.
// "Seen" is stored per user on the server, so it's the same on every device. An
// admin isn't notified about their own actions.

// ?userId= → { count, since }: activity since this user last looked
app.get('/api/credit-logs/unseen', (req, res) => {
  const user = readJSON(USERS_FILE, { users: [] }).users.find(u => u.id === Number(req.query.userId))
  if (!user) return res.json({ count: 0, since: null })
  const data = readJSON(CREDIT_LOGS_FILE, { logs: [] })
  const since = data.seen?.[user.id] || null
  const count = data.logs.filter(l =>
    NOTIFY_TYPES.includes(l.type) &&
    (!since || new Date(l.timestamp) > new Date(since)) &&
    actorOf(l) !== user.name
  ).length
  res.json({ count, since })
})

// { userId } → mark everything up to now as seen
app.post('/api/credit-logs/seen', (req, res) => {
  const data = readJSON(CREDIT_LOGS_FILE, { logs: [] })
  data.seen = { ...(data.seen || {}), [req.body.userId]: new Date().toISOString() }
  writeJSON(CREDIT_LOGS_FILE, data)
  res.json({ success: true })
})

app.get('/api/credit-logs/recent', (req, res) => {
  const data = readJSON(CREDIT_LOGS_FILE, { logs: [] })
  
  // Get today and yesterday
  const today = new Date()
  today.setHours(0, 0, 0, 0)
  const yesterday = new Date(today)
  yesterday.setDate(yesterday.getDate() - 1)
  
  const recentLogs = data.logs.filter(log => {
    const logDate = new Date(log.timestamp)
    return logDate >= yesterday
  })
  
  res.json({ logs: recentLogs })
})

// ============ EMAIL RECIPIENTS ENDPOINTS ============

app.get('/api/email-recipients', (req, res) => {
  const data = readJSON(EMAIL_RECIPIENTS_FILE, { recipients: ['arpanregmi@protonmail.com'] })
  res.json(data)
})

app.post('/api/email-recipients', (req, res) => {
  const { email } = req.body
  if (!email || !email.includes('@')) {
    return res.status(400).json({ success: false, message: 'Invalid email' })
  }
  const data = readJSON(EMAIL_RECIPIENTS_FILE, { recipients: [] })
  if (data.recipients.includes(email.toLowerCase())) {
    return res.status(400).json({ success: false, message: 'Email already exists' })
  }
  data.recipients.push(email.toLowerCase())
  writeJSON(EMAIL_RECIPIENTS_FILE, data)
  res.json({ success: true, recipients: data.recipients })
})

app.delete('/api/email-recipients/:email', (req, res) => {
  const { email } = req.params
  const data = readJSON(EMAIL_RECIPIENTS_FILE, { recipients: [] })
  data.recipients = data.recipients.filter(e => e !== decodeURIComponent(email))
  writeJSON(EMAIL_RECIPIENTS_FILE, data)
  res.json({ success: true, recipients: data.recipients })
})
const readMenu = () => readJSON(MENU_FILE, { items: [], categories: [] })
const writeMenu = (data) => writeJSON(MENU_FILE, data)

// ---- Menu categories (admin) ----
// { name, icon, editorId }
app.post('/api/menu/categories', (req, res) => {
  if (!adminFrom(req.body.editorId)) return res.status(403).json({ success: false, message: 'Only an admin can change menu categories' })
  const name = cleanName(req.body.name)
  if (!name) return res.status(400).json({ success: false, message: 'Enter a category name' })
  const menu = readMenu()
  menu.categories ||= []
  const dup = menu.categories.find(c => nameKey(c.name) === nameKey(name))
  if (dup) return res.status(400).json({ success: false, message: `"${dup.name}" already exists` })
  const category = { id: slugId(name, menu.categories.map(c => c.id)), name, icon: String(req.body.icon || '').trim().slice(0, 4) || '🍴' }
  menu.categories.push(category)
  writeMenu(menu)
  res.json({ success: true, category })
})

// Only an empty category can be deleted, so no dish is left without one
app.delete('/api/menu/categories/:id', (req, res) => {
  if (!adminFrom(req.query.editorId)) return res.status(403).json({ success: false, message: 'Only an admin can change menu categories' })
  const menu = readMenu()
  const category = (menu.categories || []).find(c => c.id === req.params.id)
  if (!category) return res.status(404).json({ success: false, message: 'Category not found' })
  const count = menu.items.filter(i => i.category === category.id).length
  if (count) return res.status(400).json({ success: false, message: `${category.name} still has ${count} item${count > 1 ? 's' : ''}. Move or delete ${count > 1 ? 'them' : 'it'} first.` })
  menu.categories = menu.categories.filter(c => c.id !== category.id)
  writeMenu(menu)
  res.json({ success: true })
})

// GET /api/menu - Get all menu items
app.get('/api/menu', (req, res) => {
  const menu = readMenu()
  res.json(menu)
})

// POST /api/menu - Add new menu item
app.post('/api/menu', (req, res) => {
  const { name, price, category, priceOnRequest } = req.body
  
  if (!name || !category) {
    return res.json({ success: false, message: 'Name and category are required' })
  }

  const menu = readMenu()
  if (!(menu.categories || []).some(c => c.id === category)) {
    return res.json({ success: false, message: 'Pick one of the menu categories' })
  }

  // Check if item already exists
  const exists = menu.items.find(item => item.name.toLowerCase() === name.toLowerCase())
  if (exists) {
    return res.json({ success: false, message: 'Item with this name already exists' })
  }

  const newItem = {
    name: name.trim(),
    price: priceOnRequest ? 0 : Number(price) || 0,
    category,
    priceOnRequest: priceOnRequest || false
  }

  menu.items.push(newItem)
  writeMenu(menu)
  
  res.json({ success: true, item: newItem })
})

// PATCH /api/menu/:name - Update menu item
app.patch('/api/menu/:name', (req, res) => {
  const originalName = decodeURIComponent(req.params.name)
  const { name, price, category, priceOnRequest } = req.body
  
  const menu = readMenu()
  const index = menu.items.findIndex(item => item.name === originalName)
  
  if (index === -1) {
    return res.json({ success: false, message: 'Item not found' })
  }

  if (category && !(menu.categories || []).some(c => c.id === category)) {
    return res.json({ success: false, message: 'Pick one of the menu categories' })
  }

  // If renaming, check if new name already exists
  if (name !== originalName) {
    const nameExists = menu.items.find(item => item.name.toLowerCase() === name.toLowerCase())
    if (nameExists) {
      return res.json({ success: false, message: 'An item with this name already exists' })
    }
  }

  menu.items[index] = {
    name: name?.trim() || menu.items[index].name,
    price: priceOnRequest ? 0 : (price !== undefined ? Number(price) : menu.items[index].price),
    category: category || menu.items[index].category,
    priceOnRequest: priceOnRequest || false
  }

  writeMenu(menu)
  res.json({ success: true, item: menu.items[index] })
})

// DELETE /api/menu/:name - Delete menu item
app.delete('/api/menu/:name', (req, res) => {
  const itemName = decodeURIComponent(req.params.name)
  
  const menu = readMenu()
  const index = menu.items.findIndex(item => item.name === itemName)
  
  if (index === -1) {
    return res.json({ success: false, message: 'Item not found' })
  }

  menu.items.splice(index, 1)
  writeMenu(menu)
  
  res.json({ success: true })
})

const PORT = Number(process.env.PORT) || 3001
app.listen(PORT, () => {
  console.log(`Server running on port ${PORT}`)
  // Anything left unsent (no internet, or the server was stopped) goes out now
  startAutoRetry()
  const open = readDays().currentDay
  // After a power cut the open day simply continues
  if (open) console.log(`Resuming open day started ${new Date(open.startedAt).toLocaleString('en-NP')} by ${open.startedBy?.userName}`)
})