import { useState, useEffect } from 'react'
import { api } from '../utils/api'

// Admin → Settings → Tracking Favorites.
// Groups of menu items counted together in each day's summary and the day-end email,
// e.g. "Cigarettes" in "pcs" = Surya Red + Surya Light + …, "Coffee" in "cups" =
// Americano + Cappucino + …. Every item sold counts as one unit of its group.

function AdminFavoritesView({ user }) {
  const [groups, setGroups] = useState([])
  const [menu, setMenu] = useState({ items: [], categories: [] })
  const [loading, setLoading] = useState(true)
  const [editing, setEditing] = useState(null) // { index | null (new), name, unit, items: Set }
  const [search, setSearch] = useState('')
  const [message, setMessage] = useState('')
  const [confirmDelete, setConfirmDelete] = useState(null)

  useEffect(() => {
    let cancelled = false
    Promise.all([api.getFavorites(), api.getMenu()]).then(([f, m]) => {
      if (cancelled) return
      setGroups(f.groups || [])
      setMenu({ items: m.items || [], categories: m.categories || [] })
      setLoading(false)
    })
    return () => { cancelled = true }
  }, [])

  const flash = (t) => { setMessage(t); setTimeout(() => setMessage(''), 3500) }

  const save = async (next, done) => {
    const res = await api.saveFavorites(next.map(({ id, name, unit, items }) => ({ id, name, unit, items })), user.id)
    if (!res.success) { flash(res.message || 'Could not save'); return false }
    setGroups(res.groups)
    flash(`✔ ${done}`)
    return true
  }

  const startNew = () => { setEditing({ index: null, name: '', unit: '', items: new Set() }); setSearch('') }
  const startEdit = (i) => { const g = groups[i]; setEditing({ index: i, name: g.name, unit: g.unit, items: new Set(g.items) }); setSearch('') }
  const toggleItem = (name) => setEditing(e => {
    const items = new Set(e.items)
    if (items.has(name)) items.delete(name); else items.add(name)
    return { ...e, items }
  })

  const saveEditing = async () => {
    const group = { ...(editing.index != null ? groups[editing.index] : {}), name: editing.name, unit: editing.unit, items: [...editing.items] }
    const next = editing.index != null ? groups.map((g, i) => (i === editing.index ? group : g)) : [...groups, group]
    if (await save(next, `${editing.name.trim()} saved`)) setEditing(null)
  }

  const remove = async (i) => {
    setConfirmDelete(null)
    await save(groups.filter((_, j) => j !== i), `${groups[i].name} removed`)
  }

  if (loading) return <div style={S.card}><p style={S.muted}>Loading…</p></div>

  // ---- Create / edit a favorite ----
  if (editing) {
    const terms = search.trim().toLowerCase().split(/\s+/).filter(Boolean)
    const shown = menu.items.filter(i => terms.every(t => i.name.toLowerCase().includes(t)))
    const canSave = editing.name.trim() && editing.items.size > 0
    return (
      <div style={S.card}>
        <h3 style={{ marginTop: 0 }}>{editing.index != null ? 'Edit favorite' : 'New favorite'}</h3>
        <div style={S.row}>
          <label style={S.field}>Name<input value={editing.name} onChange={e => setEditing({ ...editing, name: e.target.value })} placeholder="e.g. Cigarettes" style={S.input} autoFocus /></label>
          <label style={{ ...S.field, flex: '0 0 140px' }}>Unit<input value={editing.unit} onChange={e => setEditing({ ...editing, unit: e.target.value })} placeholder="e.g. pcs, cups" style={S.input} /></label>
        </div>
        <p style={S.muted}>Tick the menu items it covers ({editing.items.size} picked). Each one sold counts as 1 {editing.unit || 'unit'}.</p>
        {editing.items.size > 0 && (
          <div style={S.chips}>
            {[...editing.items].map(n => <button key={n} onClick={() => toggleItem(n)} style={S.chip}>{n} ✕</button>)}
          </div>
        )}
        <input type="search" value={search} onChange={e => setSearch(e.target.value)} placeholder="🔍 Search menu items" style={{ ...S.input, marginTop: 10 }} aria-label="Search menu items" />
        <div style={S.pickList}>
          {(terms.length ? [{ id: 'results', name: 'Matches', icon: '' }] : menu.categories).map(c => {
            const items = terms.length ? shown : menu.items.filter(i => i.category === c.id)
            if (!items.length) return null
            return (
              <div key={c.id}>
                <div style={S.catName}>{c.icon ? `${c.icon} ` : ''}{c.name}</div>
                <div style={S.pickGrid}>
                  {items.map(i => {
                    const on = editing.items.has(i.name)
                    return <button key={i.name} onClick={() => toggleItem(i.name)} style={{ ...S.pickItem, ...(on ? S.pickOn : {}) }}>{on ? '✓ ' : ''}{i.name}</button>
                  })}
                </div>
              </div>
            )
          })}
        </div>
        {message && <p style={{ ...S.muted, color: message.startsWith('✔') ? '#4ade80' : '#f87171' }}>{message}</p>}
        <div style={{ display: 'flex', gap: 10, marginTop: 15 }}>
          <button onClick={() => setEditing(null)} style={S.cancelBtn}>Cancel</button>
          <button onClick={saveEditing} disabled={!canSave} style={{ ...S.saveBtn, opacity: canSave ? 1 : 0.4 }}>Save favorite</button>
        </div>
      </div>
    )
  }

  // ---- List ----
  return (
    <div style={S.card}>
      <h3 style={{ marginTop: 0 }}>⭐ Tracking Favorites</h3>
      <p style={S.muted}>Group menu items you want counted together, e.g. all cigarettes in "pcs", all coffees in "cups". Each day's summary and the day-end email show how many were sold and what they brought in.</p>
      {message && <p style={{ ...S.muted, color: message.startsWith('✔') ? '#4ade80' : '#f87171' }}>{message}</p>}
      {groups.length === 0 && <p style={S.empty}>No favorites yet</p>}
      {groups.map((g, i) => (
        <div key={g.id} style={S.group}>
          <div style={S.groupHdr}>
            <span><strong>{g.name}</strong>{g.unit && <span style={S.muted}> · counted in {g.unit}</span>}</span>
            <span style={{ display: 'flex', gap: 6 }}>
              <button onClick={() => startEdit(i)} style={S.smallBtn}>Edit</button>
              {confirmDelete === i
                ? <button onClick={() => remove(i)} style={{ ...S.smallBtn, background: '#dc2626', border: 'none' }}>Yes, remove</button>
                : <button onClick={() => setConfirmDelete(i)} style={{ ...S.smallBtn, color: '#f87171', borderColor: '#5a2d2d' }}>Remove</button>}
            </span>
          </div>
          <div style={S.muted}>{g.items.join(', ')}</div>
        </div>
      ))}
      <button onClick={startNew} style={{ ...S.saveBtn, marginTop: 15, width: '100%' }}>+ New favorite</button>
    </div>
  )
}

const S = {
  card: { background: '#2d2d2d', borderRadius: 12, padding: 20 },
  muted: { color: '#888', fontSize: 13 },
  empty: { color: '#888', textAlign: 'center', padding: 15 },
  row: { display: 'flex', gap: 10, flexWrap: 'wrap' },
  field: { flex: 1, minWidth: 140, color: '#aaa', fontSize: 13 },
  input: { width: '100%', padding: 10, fontSize: 15, borderRadius: 8, border: '1px solid #555', background: '#1e1e1e', color: '#fff', boxSizing: 'border-box', marginTop: 4 },
  chips: { display: 'flex', gap: 6, flexWrap: 'wrap' },
  chip: { background: '#3d3420', border: '1px solid #8b7355', color: '#fbbf24', borderRadius: 14, padding: '4px 10px', cursor: 'pointer', fontSize: 13 },
  pickList: { maxHeight: 360, overflowY: 'auto', marginTop: 10, background: '#1e1e1e', borderRadius: 8, padding: 10 },
  catName: { color: '#aaa', fontSize: 13, margin: '8px 0 6px' },
  pickGrid: { display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(150px, 1fr))', gap: 6 },
  pickItem: { background: '#333', border: '1px solid #444', borderRadius: 8, padding: '8px 10px', color: '#fff', cursor: 'pointer', textAlign: 'left', fontSize: 13 },
  pickOn: { background: '#3d3420', borderColor: '#fbbf24' },
  group: { background: '#1e1e1e', borderRadius: 8, padding: 12, marginTop: 10 },
  groupHdr: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, marginBottom: 6 },
  smallBtn: { background: 'none', border: '1px solid #555', color: '#fff', borderRadius: 6, padding: '4px 10px', cursor: 'pointer', fontSize: 13 },
  saveBtn: { flex: 1, padding: 12, background: '#2d5a2d', color: '#fff', border: 'none', borderRadius: 8, cursor: 'pointer', fontWeight: 'bold', fontSize: 15 },
  cancelBtn: { flex: 1, padding: 12, background: 'transparent', color: '#fff', border: '1px solid #444', borderRadius: 8, cursor: 'pointer' },
}

export default AdminFavoritesView
