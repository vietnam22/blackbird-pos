// Full item lists for bills, everywhere a bill is shown. Never cut a list short.
// Items are stored one entry per unit, so identical items are grouped with a count.

export const groupItems = (items = []) => {
  const groups = []
  for (const item of items) {
    const qty = item.qty || item.quantity || 1
    const g = groups.find(x => x.name === item.name && x.price === item.price)
    if (g) { g.qty += qty; g.total += (item.price || 0) * qty }
    else groups.push({ name: item.name, price: item.price || 0, qty, total: (item.price || 0) * qty })
  }
  return groups
}

// "Latte ×2, Cappuccino, Milk Tea (M)"
export const formatItems = (items = []) =>
  groupItems(items).map(g => (g.qty > 1 ? `${g.name} ×${g.qty}` : g.name)).join(', ')
