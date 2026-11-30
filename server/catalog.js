// Fixed lists that admins manage: menu categories and the inventory catalog.
//
// Inventory can only be recorded against an item in the catalog, so the same thing is
// always called the same name ("Surya Light", never "surya light" or "SuryaLight").
// Names are compared ignoring case, spaces and punctuation to catch near-duplicates.

export const nameKey = (name) => String(name || '').toLowerCase().replace(/[^a-z0-9]/g, '')

export const cleanName = (name) => String(name || '').trim().replace(/\s+/g, ' ')

// "Chilled Drinks" → "chilled-drinks"; made unique against existing ids
export const slugId = (name, existingIds) => {
  const base = nameKey(cleanName(name).replace(/\s+/g, '-')) ? cleanName(name).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') : 'category'
  let id = base, n = 2
  while (existingIds.includes(id)) id = `${base}-${n++}`
  return id
}

// Units an inventory item can be measured in. Chosen once when the item is added to
// the catalog and never changed, so quantities stay comparable over time.
export const INVENTORY_UNITS = [
  { id: 'kg', label: 'kg' },
  { id: 'g', label: 'g' },
  { id: 'L', label: 'L' },
  { id: 'mL', label: 'mL' },
  { id: 'pcs', label: 'pcs' },
  { id: 'box', label: 'box' },
  { id: 'packet', label: 'packet' },
  { id: 'bag', label: 'bag' },
  { id: 'bottle', label: 'bottle' },
  { id: 'can', label: 'can' },
  { id: 'dozen', label: 'dozen' },
]
