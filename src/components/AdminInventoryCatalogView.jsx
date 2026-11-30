import { useState, useEffect } from 'react'
import { api } from '../utils/api'
import { INVENTORY_UNITS } from '../data/menu'

// Admin → Update Inventory Items.
// The fixed list of what can be restocked, by category. Staff and admins can only
// record inventory (or request it) by picking from this list, so every item always has
// the same name and unit. Near-duplicate names ("SuryaLight" vs "Surya Light") are refused.

function AdminInventoryCatalogView({ user }) {
  const [catalog, setCatalog] = useState({ categories: [], items: [] })
  const [loading, setLoading] = useState(true)
  const [message, setMessage] = useState('')
  const [newCategory, setNewCategory] = useState('')
  // Per-category "add item" form: { [categoryId]: { name, unit } }
  const [drafts, setDrafts] = useState({})
  const [confirmRemove, setConfirmRemove] = useState(null) // { kind, id, name }

  const load = async () => setCatalog(await api.getInventoryCatalog())

  useEffect(() => {
    let cancelled = false
    api.getInventoryCatalog().then(c => { if (!cancelled) { setCatalog(c); setLoading(false) } })
    return () => { cancelled = true }
  }, [])

  const flash = (text) => { setMessage(text); setTimeout(() => setMessage(''), 3500) }

  const addCategory = async () => {
    const res = await api.addCatalogEntry('categories', { name: newCategory }, user.id)
    if (!res.success) { flash(res.message || 'Could not add category'); return }
    setNewCategory('')
    flash(`✔ ${res.category.name} added`)
    load()
  }

  const addItem = async (categoryId) => {
    const d = drafts[categoryId] || {}
    const res = await api.addCatalogEntry('items', { name: d.name, unit: d.unit || null, categoryId }, user.id)
    if (!res.success) { flash(res.message || 'Could not add item'); return }
    setDrafts({ ...drafts, [categoryId]: { name: '', unit: '' } })
    flash(`✔ ${res.item.name} added`)
    load()
  }

  const remove = async () => {
    const { kind, id } = confirmRemove
    const res = await api.removeCatalogEntry(kind, id, user.id)
    setConfirmRemove(null)
    if (!res.success) { flash(res.message || 'Could not remove'); return }
    load()
  }

  if (loading) return <p style={S.empty}>Loading…</p>

  return (
    <div style={S.card}>
      <h3>📦 Inventory Items</h3>
      <p style={S.muted}>Only items on this list can be restocked or requested. Add the item once here with the unit it's counted in; the name and unit are then fixed and everyone picks it from the list.</p>
      {message && <p style={{ ...S.muted, color: message.startsWith('✔') ? '#4ade80' : '#f87171' }}>{message}</p>}

      {catalog.categories.length === 0 && <p style={S.empty}>No categories yet. Add one below, e.g. "Dairy", "Coffee Beans", "Cigarettes".</p>}

      {catalog.categories.map(cat => {
        const items = catalog.items.filter(i => i.categoryId === cat.id)
        const d = drafts[cat.id] || { name: '', unit: '' }
        return (
          <div key={cat.id} style={S.category}>
            <div style={S.catHdr}>
              <strong>{cat.name}</strong>
              <span style={S.muted}>{items.length} item{items.length === 1 ? '' : 's'}</span>
              <button
                onClick={() => setConfirmRemove({ kind: 'categories', id: cat.id, name: cat.name })}
                disabled={items.length > 0}
                title={items.length ? 'Remove its items first' : 'Delete category'}
                style={{ ...S.delBtn, ...(items.length ? S.disabled : {}) }}
              >Delete</button>
            </div>
            {items.map(i => (
              <div key={i.id} style={S.itemRow}>
                <span>{i.name}{i.unit && <span style={S.muted}> · {i.unit}</span>}</span>
                <button onClick={() => setConfirmRemove({ kind: 'items', id: i.id, name: i.name })} style={S.xBtn} aria-label={`Remove ${i.name}`}>✕</button>
              </div>
            ))}
            <div style={S.addRow}>
              <input value={d.name} onChange={e => setDrafts({ ...drafts, [cat.id]: { ...d, name: e.target.value } })} placeholder={`New item in ${cat.name}`} style={S.input} />
              <select value={d.unit} onChange={e => setDrafts({ ...drafts, [cat.id]: { ...d, unit: e.target.value } })} style={{ ...S.select, ...(d.name.trim() && !d.unit ? S.needUnit : {}) }} aria-label="Unit">
                <option value="">Unit *</option>
                {INVENTORY_UNITS.map(u => <option key={u.id} value={u.id}>{u.label}</option>)}
              </select>
              <button onClick={() => addItem(cat.id)} disabled={!d.name.trim() || !d.unit} style={{ ...S.addBtn, ...(d.name.trim() && d.unit ? {} : S.disabled) }}>Add</button>
            </div>
            {d.name.trim() && <p style={{ ...S.muted, marginTop: 4 }}>{d.unit ? `${d.name.trim()} will always be counted in ${d.unit}. This can't be changed later.` : 'Pick the unit it is counted in. It is fixed once the item is added.'}</p>}
          </div>
        )
      })}

      <div style={{ ...S.addRow, marginTop: 15 }}>
        <input value={newCategory} onChange={e => setNewCategory(e.target.value)} placeholder="New category name" style={S.input} />
        <button onClick={addCategory} disabled={!newCategory.trim()} style={{ ...S.addBtn, ...(newCategory.trim() ? {} : S.disabled) }}>+ Category</button>
      </div>

      {confirmRemove && (
        <div style={S.overlay}>
          <div style={S.modal}>
            <p>Remove <strong>{confirmRemove.name}</strong>{confirmRemove.kind === 'items' ? ' from the list? Past inventory records keep it.' : '?'}</p>
            <div style={{ display: 'flex', gap: 10, marginTop: 15 }}>
              <button onClick={() => setConfirmRemove(null)} style={S.cancelBtn}>Keep</button>
              <button onClick={remove} style={S.dangerBtn}>Remove</button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

const S = {
  card: { background: '#2d2d2d', borderRadius: 12, padding: 20 },
  muted: { color: '#888', fontSize: 13 },
  empty: { color: '#888', textAlign: 'center', padding: 15 },
  category: { background: '#1e1e1e', borderRadius: 8, padding: 12, marginTop: 12 },
  catHdr: { display: 'flex', alignItems: 'center', gap: 10, marginBottom: 6 },
  itemRow: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '6px 0', borderBottom: '1px solid #2e2e2e' },
  addRow: { display: 'flex', gap: 8, marginTop: 8, flexWrap: 'wrap' },
  input: { flex: 1, minWidth: 140, padding: 10, fontSize: 15, borderRadius: 8, border: '1px solid #555', background: '#333', color: '#fff' },
  select: { padding: 10, fontSize: 15, borderRadius: 8, border: '1px solid #555', background: '#333', color: '#fff' },
  addBtn: { background: '#2d5a2d', border: 'none', color: '#fff', borderRadius: 8, padding: '0 16px', cursor: 'pointer', fontWeight: 'bold' },
  delBtn: { marginLeft: 'auto', background: 'none', border: '1px solid #5a2d2d', color: '#f87171', borderRadius: 6, padding: '4px 10px', cursor: 'pointer', fontSize: 12 },
  xBtn: { background: 'none', border: 'none', color: '#f87171', cursor: 'pointer', fontSize: 16 },
  needUnit: { borderColor: '#fbbf24' },
  disabled: { opacity: 0.35, cursor: 'not-allowed' },
  overlay: { position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.8)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1000, padding: 16 },
  modal: { background: '#1e1e1e', padding: 22, borderRadius: 12, width: '100%', maxWidth: 380 },
  cancelBtn: { flex: 1, padding: 12, background: 'transparent', color: '#fff', border: '1px solid #444', borderRadius: 8, cursor: 'pointer' },
  dangerBtn: { flex: 1, padding: 12, background: '#dc2626', color: '#fff', border: 'none', borderRadius: 8, cursor: 'pointer', fontWeight: 'bold' },
}

export default AdminInventoryCatalogView
