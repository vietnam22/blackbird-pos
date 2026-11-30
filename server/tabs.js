// Open-tab money rules, shared by the server and the screens.
//
// A tab is { items: [{ uid, name, price, ... }], customerName, prepaid?: [...] }.
// Each item entry is one unit. `prepaid` holds money already paid towards the table
// by a split ("sub") bill beyond its own items, e.g. someone whose items came to
// Rs 250 who paid Rs 300; the Rs 50 is taken off what the table still owes.

export const itemsTotal = (items = []) => items.reduce((s, i) => s + (i.price || 0), 0)

export const prepaidTotal = (tab) => (tab?.prepaid || []).reduce((s, p) => s + (p.amount || 0), 0)

// What the table still owes
export const tabDue = (tab) => itemsTotal(tab?.items) - prepaidTotal(tab)

export const newItemUid = () => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`

// What a split ("sub") bill costs: its items plus any extra towards the table.
// If it takes the last items on the table, anything already prepaid comes off it
// instead (it is then effectively the final bill), and no extra is allowed.
// Returns { total, remainingItems, closesTable, error }.
export const splitBill = (tab, itemIds = [], extra = 0) => {
  const ids = new Set(itemIds)
  const chosen = (tab?.items || []).filter(i => ids.has(i.uid))
  const remainingItems = (tab?.items || []).filter(i => !ids.has(i.uid))
  const closesTable = remainingItems.length === 0
  if (chosen.length === 0 && !extra) return { error: 'Pick items or enter an amount' }
  if (closesTable) {
    if (extra > 0) return { error: 'This takes everything left on the table, so there is nothing to add extra towards' }
    return { chosen, remainingItems, closesTable, total: itemsTotal(chosen) - prepaidTotal(tab) }
  }
  const remainingDue = itemsTotal(remainingItems) - prepaidTotal(tab) - extra
  if (remainingDue < 0) return { error: `The extra can be at most Rs. ${itemsTotal(remainingItems) - prepaidTotal(tab)}` }
  return { chosen, remainingItems, closesTable, total: itemsTotal(chosen) + extra, remainingDue }
}
