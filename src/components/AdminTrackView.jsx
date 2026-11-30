import { useState, useEffect } from 'react'
import { api } from '../utils/api'

// Admin → History → Track Sales & Inventory.
// Pick a date window, then any mix of menu items (sales) and inventory items (stock
// bought). The table shows one column per pick and one row per date with activity,
// plus totals and when each was last sold/bought, e.g. "when did I last buy Surya Red,
// and how many did we sell since?". The figures come from the server (server/track.js).

const rs = (n) => `Rs. ${(n || 0).toLocaleString()}`
const iso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
const daysAgo = (n) => { const d = new Date(); d.setDate(d.getDate() - n); return iso(d) }
const rowDate = (d) => new Date(`${d}T00:00:00`).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' })
const lastDate = (ts) => ts ? new Date(ts).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }) : 'never'
const fmtQty = (q) => Number.isInteger(q) ? q : Math.round(q * 100) / 100

const PRESETS = [
  ['Today', () => [iso(new Date()), iso(new Date())]],
  ['7 days', () => [daysAgo(6), iso(new Date())]],
  ['30 days', () => [daysAgo(29), iso(new Date())]],
  ['This month', () => { const d = new Date(); return [iso(new Date(d.getFullYear(), d.getMonth(), 1)), iso(d)] }],
]

// A searchable, collapsible picker grouped by category (like the bill screen's menu)
function Picker({ title, categories, items, isSelected, onToggle, itemKey, itemLabel }) {
  const [search, setSearch] = useState('')
  const [open, setOpen] = useState([])
  const terms = search.trim().toLowerCase().split(/\s+/).filter(Boolean)
  const matches = (i) => terms.every(t => i.name.toLowerCase().includes(t))
  const selectedCount = items.filter(i => isSelected(itemKey(i))).length

  const ItemButton = ({ i }) => {
    const on = isSelected(itemKey(i))
    return (
      <button onClick={() => onToggle(itemKey(i))} style={{ ...S.pickItem, ...(on ? S.pickItemOn : {}) }}>
        {on ? '✓ ' : ''}{itemLabel(i)}
      </button>
    )
  }

  return (
    <div style={S.section}>
      <div style={S.sectionHdr}>
        <strong>{title}</strong>
        <span style={S.muted}>{selectedCount ? `${selectedCount} selected` : 'none selected'}</span>
      </div>
      <input type="search" value={search} onChange={e => setSearch(e.target.value)} placeholder="🔍 Search..." style={S.input} aria-label={`Search ${title}`} />
      {terms.length > 0 ? (
        <div style={S.pickGrid}>
          {items.filter(matches).map(i => <ItemButton key={itemKey(i)} i={i} />)}
          {items.filter(matches).length === 0 && <span style={S.muted}>Nothing matches</span>}
        </div>
      ) : categories.map(c => {
        const inCat = items.filter(i => i.categoryKey === c.id)
        if (!inCat.length) return null
        const isOpen = open.includes(c.id)
        const picked = inCat.filter(i => isSelected(itemKey(i))).length
        return (
          <div key={c.id}>
            <button onClick={() => setOpen(o => isOpen ? o.filter(x => x !== c.id) : [...o, c.id])} style={S.catHdr}>
              <span>{c.icon ? `${c.icon} ` : ''}{c.name} <span style={S.muted}>({inCat.length}){picked ? ` · ${picked} selected` : ''}</span></span>
              <span style={S.muted}>{isOpen ? '▼' : '▶'}</span>
            </button>
            {isOpen && <div style={S.pickGrid}>{inCat.map(i => <ItemButton key={itemKey(i)} i={i} />)}</div>}
          </div>
        )
      })}
    </div>
  )
}

function AdminTrackView({ onBack }) {
  const [from, setFrom] = useState(daysAgo(29))
  const [to, setTo] = useState(iso(new Date()))
  const [menu, setMenu] = useState({ items: [], categories: [] })
  const [catalog, setCatalog] = useState({ items: [], categories: [] })
  const [menuSel, setMenuSel] = useState([])     // menu item names
  const [stockSel, setStockSel] = useState([])   // inventory catalog ids
  const [report, setReport] = useState(null)
  const [error, setError] = useState('')

  useEffect(() => {
    let cancelled = false
    Promise.all([api.getMenu(), api.getInventoryCatalog()]).then(([m, c]) => {
      if (!cancelled) { setMenu({ items: m.items || [], categories: m.categories || [] }); setCatalog(c) }
    })
    return () => { cancelled = true }
  }, [])

  // Refresh the table whenever the window or the selection changes
  useEffect(() => {
    if (!menuSel.length && !stockSel.length) return
    let cancelled = false
    api.getTrackReport({ from, to, menuNames: menuSel, inventoryIds: stockSel }).then(r => {
      if (cancelled) return
      if (r.success) { setReport(r); setError('') } else setError(r.message || 'Could not load')
    })
    return () => { cancelled = true }
  }, [from, to, menuSel, stockSel])

  const toggle = (setter) => (key) => setter(sel => sel.includes(key) ? sel.filter(k => k !== key) : [...sel, key])
  const nothingSelected = !menuSel.length && !stockSel.length
  const columns = nothingSelected ? [] : (report?.columns || [])

  return (
    <div>
      <button onClick={onBack} style={S.backLink}>← Back</button>
      <h4 style={{ marginBottom: 12 }}>🔎 Track Sales & Inventory</h4>

      <div style={S.section}>
        <div style={S.dateRow}>
          <label style={S.dateLbl}>From<input type="date" value={from} max={to} onChange={e => setFrom(e.target.value)} style={S.input} /></label>
          <label style={S.dateLbl}>To<input type="date" value={to} min={from} max={iso(new Date())} onChange={e => setTo(e.target.value)} style={S.input} /></label>
        </div>
        <div style={S.presets}>
          {PRESETS.map(([label, range]) => (
            <button key={label} onClick={() => { const [f, t] = range(); setFrom(f); setTo(t) }} style={S.preset}>{label}</button>
          ))}
        </div>
      </div>

      <Picker
        title="🍽️ Sales: menu items"
        categories={menu.categories}
        items={menu.items.map(i => ({ ...i, categoryKey: i.category }))}
        itemKey={i => i.name}
        itemLabel={i => i.name}
        isSelected={k => menuSel.includes(k)}
        onToggle={toggle(setMenuSel)}
      />
      <Picker
        title="📦 Inventory: items bought"
        categories={catalog.categories}
        items={catalog.items.map(i => ({ ...i, categoryKey: i.categoryId }))}
        itemKey={i => i.id}
        itemLabel={i => `${i.name} · ${i.unit}`}
        isSelected={k => stockSel.includes(k)}
        onToggle={toggle(setStockSel)}
      />

      {!nothingSelected && (
        <div style={S.chips}>
          {menuSel.map(n => <button key={n} onClick={() => toggle(setMenuSel)(n)} style={S.chip}>🍽️ {n} ✕</button>)}
          {stockSel.map(id => <button key={id} onClick={() => toggle(setStockSel)(id)} style={S.chip}>📦 {catalog.items.find(i => i.id === id)?.name} ✕</button>)}
          <button onClick={() => { setMenuSel([]); setStockSel([]); setReport(null) }} style={S.clearBtn}>Clear all</button>
        </div>
      )}

      {error && <p style={{ color: '#f87171' }}>{error}</p>}
      {nothingSelected ? (
        <p style={S.empty}>Pick menu items and/or inventory items above to see them side by side.</p>
      ) : columns.length > 0 && (
        <div style={S.tableWrap}>
          <table style={S.table}>
            <thead>
              <tr>
                <th style={{ ...S.th, textAlign: 'left' }}>Date</th>
                {columns.map(c => (
                  <th key={c.key} style={S.th}>
                    <div>{c.label}</div>
                    <div style={{ ...S.colKind, color: c.kind === 'sale' ? '#4ade80' : '#60a5fa' }}>{c.kind === 'sale' ? 'sold' : `bought${c.unit ? ` (${c.unit})` : ''}`}</div>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {report.dates.length === 0 && (
                <tr><td colSpan={columns.length + 1} style={{ ...S.td, ...S.muted, textAlign: 'center' }}>No sales or purchases of these in this window</td></tr>
              )}
              {report.dates.map(d => (
                <tr key={d}>
                  <td style={S.td}>{rowDate(d)}</td>
                  {columns.map(c => {
                    const v = c.byDate[d]
                    return (
                      <td key={c.key} style={{ ...S.td, ...S.num }}>
                        {v ? <><div style={{ fontWeight: 'bold' }}>{fmtQty(v.qty)}</div><div style={S.cellRs}>{rs(v.amount)}</div></> : <span style={{ color: '#444' }}>—</span>}
                      </td>
                    )
                  })}
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr style={S.totalRow}>
                <td style={S.td}>Total</td>
                {columns.map(c => (
                  <td key={c.key} style={{ ...S.td, ...S.num }}>
                    <div>{fmtQty(c.totals.qty)}{c.unit ? ` ${c.unit}` : ''}</div>
                    <div style={{ ...S.cellRs, color: c.kind === 'sale' ? '#4ade80' : '#f87171' }}>{rs(c.totals.amount)}</div>
                  </td>
                ))}
              </tr>
              <tr>
                <td style={{ ...S.td, ...S.muted }}>Last {columns.every(c => c.kind === 'stock') ? 'bought' : columns.every(c => c.kind === 'sale') ? 'sold' : 'sold / bought'}</td>
                {columns.map(c => <td key={c.key} style={{ ...S.td, ...S.num, ...S.muted }}>{lastDate(c.lastAt)}</td>)}
              </tr>
            </tfoot>
          </table>
        </div>
      )}
    </div>
  )
}

const S = {
  backLink: { background: 'none', border: 'none', color: '#60a5fa', cursor: 'pointer', marginBottom: 15, padding: 0, fontSize: 14 },
  muted: { color: '#888', fontSize: 12 },
  empty: { color: '#888', textAlign: 'center', padding: 20 },
  section: { background: '#1e1e1e', borderRadius: 8, padding: 12, marginBottom: 12 },
  sectionHdr: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 },
  input: { width: '100%', padding: 10, fontSize: 15, borderRadius: 8, border: '1px solid #555', background: '#2d2d2d', color: '#fff', boxSizing: 'border-box', marginTop: 4 },
  dateRow: { display: 'flex', gap: 10 },
  dateLbl: { flex: 1, color: '#aaa', fontSize: 13 },
  presets: { display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 10 },
  preset: { background: '#333', border: '1px solid #555', color: '#fff', borderRadius: 16, padding: '5px 12px', cursor: 'pointer', fontSize: 13 },
  catHdr: { width: '100%', display: 'flex', justifyContent: 'space-between', alignItems: 'center', background: '#2a2a2a', border: '1px solid #333', borderRadius: 8, padding: '10px 12px', color: '#fff', cursor: 'pointer', marginTop: 8, fontSize: 14 },
  pickGrid: { display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(140px, 1fr))', gap: 6, marginTop: 8 },
  pickItem: { background: '#333', border: '1px solid #444', borderRadius: 8, padding: '8px 10px', color: '#fff', cursor: 'pointer', textAlign: 'left', fontSize: 13 },
  pickItemOn: { background: '#1e3a5f', borderColor: '#60a5fa' },
  chips: { display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 12 },
  chip: { background: '#1e3a5f', border: 'none', color: '#fff', borderRadius: 16, padding: '5px 12px', cursor: 'pointer', fontSize: 13 },
  clearBtn: { background: 'none', border: '1px solid #5a2d2d', color: '#f87171', borderRadius: 16, padding: '5px 12px', cursor: 'pointer', fontSize: 13 },
  tableWrap: { overflowX: 'auto', background: '#1e1e1e', borderRadius: 8 },
  table: { borderCollapse: 'collapse', fontSize: 14, minWidth: '100%' },
  th: { padding: '10px 12px', textAlign: 'right', borderBottom: '2px solid #444', whiteSpace: 'nowrap', verticalAlign: 'bottom' },
  colKind: { fontSize: 11, fontWeight: 'normal', textTransform: 'uppercase' },
  td: { padding: '8px 12px', borderBottom: '1px solid #2e2e2e', whiteSpace: 'nowrap' },
  num: { textAlign: 'right', fontVariantNumeric: 'tabular-nums' },
  cellRs: { color: '#888', fontSize: 11 },
  totalRow: { fontWeight: 'bold', borderTop: '2px solid #444' },
}

export default AdminTrackView
