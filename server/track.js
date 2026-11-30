// "Track Sales & Inventory" report (Admin → History).
//
// For a date window (shop-local YYYY-MM-DD, inclusive) and any mix of menu items
// (by name) and inventory items (by catalog id), returns one column per selected thing
// and one row per date with activity:
//   sale columns  → quantity sold and money in, from settled bills
//   stock columns → quantity bought and cost, from inventory entries (undone ones excluded)
// Each column also carries when it was last sold/bought overall (even before the
// window), which answers "when did I last buy Surya Red?".

import { localDate } from './monthly.js'
import { nameKey } from './catalog.js'

export const trackReport = ({ from, to, menuNames = [], inventoryIds = [] }, { bills, entries, catalogItems, offset }) => {
  const inWindow = (date) => date >= from && date <= to
  const dates = new Set()

  const saleColumns = menuNames.map(name => {
    const col = { key: `sale:${name}`, kind: 'sale', label: name, unit: null, byDate: {}, totals: { qty: 0, amount: 0 }, lastAt: null }
    for (const b of bills) {
      const units = (b.items || []).filter(i => i.name === name)
      if (!units.length) continue
      if (!col.lastAt || b.timestamp > col.lastAt) col.lastAt = b.timestamp
      const date = localDate(b.timestamp, offset)
      if (!inWindow(date)) continue
      const qty = units.reduce((s, i) => s + (i.qty || i.quantity || 1), 0)
      const amount = units.reduce((s, i) => s + (i.price || 0) * (i.qty || i.quantity || 1), 0)
      const d = (col.byDate[date] ||= { qty: 0, amount: 0 })
      d.qty += qty; d.amount += amount
      col.totals.qty += qty; col.totals.amount += amount
      dates.add(date)
    }
    return col
  })

  const stockColumns = inventoryIds.map(id => {
    const item = catalogItems.find(i => i.id === Number(id))
    const label = item?.name || 'Unknown item'
    const col = { key: `stock:${id}`, kind: 'stock', label, unit: item?.unit || null, byDate: {}, totals: { qty: 0, amount: 0 }, lastAt: null }
    // Older entries without an itemId are matched by name
    const matches = (e) => e.itemId != null ? e.itemId === Number(id) : (item && nameKey(e.item) === nameKey(item.name))
    for (const e of entries) {
      if (e.voidedAt || !matches(e)) continue
      const ts = e.addedAt || e.timestamp
      if (!col.lastAt || ts > col.lastAt) col.lastAt = ts
      const date = localDate(ts, offset)
      if (!inWindow(date)) continue
      const d = (col.byDate[date] ||= { qty: 0, amount: 0 })
      d.qty += Number(e.quantity) || 0; d.amount += e.totalPrice || 0
      col.totals.qty += Number(e.quantity) || 0; col.totals.amount += e.totalPrice || 0
      dates.add(date)
    }
    return col
  })

  return { from, to, dates: [...dates].sort(), columns: [...saleColumns, ...stockColumns] }
}
