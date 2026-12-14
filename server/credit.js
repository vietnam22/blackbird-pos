// Creditor accounts.
//
// A creditor has one running balance: the credit part of every bill put on their
// account, minus every repayment. A repayment is recorded once ("Rs 600 cash") and is
// applied to their unpaid bills oldest first. A bill that becomes fully paid moves to
// history; a bill that is only partly paid stays open with its remaining amount.
//
// The money is stored on the bills themselves (bill.creditPayments), each piece tagged
// with the repayment's id and the day it was received. That keeps a repayment to a
// single write of bills.json, and summary.js counts it in that day's cash or QR.

export const creditOwedOn = (bill) =>
  bill.paymentMode === 'partial' && bill.partialPayment ? bill.partialPayment.creditAmount || 0
    : bill.paymentMode === 'credit' ? bill.total || 0
    : 0

export const paidOn = (bill) => (bill.creditPayments || []).reduce((s, p) => s + (p.amount || 0), 0)

export const remainingOn = (bill) => Math.max(0, creditOwedOn(bill) - paidOn(bill))

const isCreditBill = (b) => b.paymentMode === 'credit' || b.paymentMode === 'partial'

export const creditorBills = (bills, creditorId) =>
  bills.filter(b => isCreditBill(b) && b.creditorId === creditorId)
    .sort((a, b) => new Date(a.timestamp) - new Date(b.timestamp))

export const balanceOf = (bills, creditorId) =>
  creditorBills(bills, creditorId).reduce((s, b) => s + remainingOn(b), 0)

// When this creditor last put something on credit or paid something back (ISO), or null
export const lastActivityOf = (bills, creditorId) => {
  let last = null
  for (const b of creditorBills(bills, creditorId)) {
    if (b.timestamp && (!last || b.timestamp > last)) last = b.timestamp
    for (const p of b.creditPayments || []) if (p.paidAt && (!last || p.paidAt > last)) last = p.paidAt
  }
  return last
}

// Full account view for one creditor
export const accountOf = (bills, creditorId) => {
  const all = creditorBills(bills, creditorId).map(b => ({
    ...b, creditOwed: creditOwedOn(b), paid: paidOn(b), remaining: remainingOn(b),
  }))
  // Repayments, rebuilt from the pieces stored on each bill
  const byPayment = new Map()
  for (const b of all) {
    for (const p of b.creditPayments || []) {
      const key = p.paymentId ?? `${b.id}-${p.paidAt}`
      const pay = byPayment.get(key) || { id: key, method: p.method, paidAt: p.paidAt, recordedBy: p.recordedBy, amount: 0, bills: [] }
      pay.amount += p.amount || 0
      pay.bills.push({ billId: b.id, table: b.table, amount: p.amount, settledBill: remainingOn(b) === 0 })
      byPayment.set(key, pay)
    }
  }
  return {
    balance: all.reduce((s, b) => s + b.remaining, 0),
    openBills: all.filter(b => b.remaining > 0),
    settledBills: all.filter(b => b.remaining === 0).reverse(),
    payments: [...byPayment.values()].sort((a, b) => new Date(b.paidAt) - new Date(a.paidAt)),
  }
}

// Split a repayment across a creditor's unpaid bills, oldest first.
// Returns [{ bill, amount }] for the bills it touches.
export const allocate = (bills, creditorId, amount) => {
  let left = amount
  const parts = []
  for (const bill of creditorBills(bills, creditorId)) {
    if (left <= 0) break
    const owed = remainingOn(bill)
    if (owed <= 0) continue
    const take = Math.min(owed, left)
    parts.push({ bill, amount: take })
    left -= take
  }
  return parts
}
