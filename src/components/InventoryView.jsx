import { useState, useEffect, useRef } from 'react'
import { api } from '../utils/api'

// Inventory: staff and admins record restocks directly, picking the item from the
// admin-managed list (Admin → Update Inventory Items) so names and units never vary.
// There is no request/approve step. If something was entered by mistake, an admin can
// undo the entry from History; undoing it also corrects that day's figures if the day
// is already closed.

const rs = (n) => `Rs. ${(n || 0).toLocaleString()}`
const fmtDate = (ts) => new Date(ts).toLocaleString('en-NP', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })

function InventoryView({ user, onBack }) {
  const isAdmin = user.role === 'admin'
  const [tab, setTab] = useState('add')
  const [entries, setEntries] = useState([])
  const [catalog, setCatalog] = useState({ categories: [], items: [] })
  const [loading, setLoading] = useState(true)
  const [message, setMessage] = useState('')

  const [pickCategory, setPickCategory] = useState('')
  const [search, setSearch] = useState('')
  const [itemId, setItemId] = useState(null)
  const [quantity, setQuantity] = useState('')
  const [totalPrice, setTotalPrice] = useState('')
  const [paidVia, setPaidVia] = useState('cash')
  const [submitting, setSubmitting] = useState(false)
  const submittingRef = useRef(false)

  const [confirmUndo, setConfirmUndo] = useState(null) // entry id

  const fetchAll = async () => {
    const [data, cat] = await Promise.all([api.getInventory(), api.getInventoryCatalog()])
    return { entries: data.entries || [], catalog: cat }
  }
  const reload = async () => {
    const d = await fetchAll()
    setEntries(d.entries); setCatalog(d.catalog)
  }

  useEffect(() => {
    let cancelled = false
    fetchAll().then(d => {
      if (cancelled) return
      setEntries(d.entries)
      setCatalog(d.catalog)
      setPickCategory(d.catalog.categories[0]?.id || '')
      setLoading(false)
    })
    return () => { cancelled = true }
  }, [])

  const flash = (text) => { setMessage(text); setTimeout(() => setMessage(''), 3500) }

  const selectedItem = catalog.items.find(i => i.id === itemId) || null
  const canSubmit = selectedItem && Number(quantity) > 0 && totalPrice !== '' && Number(totalPrice) >= 0

  const handleAdd = async () => {
    if (!canSubmit || submittingRef.current) return
    submittingRef.current = true
    setSubmitting(true)
    const res = await api.addInventoryEntry(selectedItem.id, Number(quantity), Number(totalPrice), paidVia, user.name)
    submittingRef.current = false
    setSubmitting(false)
    if (!res.success) { flash(res.message || 'Could not add inventory'); return }
    flash(`✔ ${selectedItem.name} added`)
    setItemId(null); setQuantity(''); setTotalPrice(''); setPaidVia('cash')
    reload()
  }

  const handleUndo = async (entry) => {
    const res = await api.voidInventoryEntry(entry.id, user.id)
    setConfirmUndo(null)
    if (!res.success) { flash(res.message || 'Could not undo'); return }
    flash(`✔ ${entry.item} entry undone`)
    reload()
  }

  if (loading) return <div style={{ padding: 40, textAlign: 'center' }}>Loading...</div>

  const recent = [...entries].reverse().slice(0, 50)
  // Search across every category: each typed word must appear in the name ("sur li" → Surya Light)
  const terms = search.trim().toLowerCase().split(/\s+/).filter(Boolean)
  const searching = terms.length > 0
  const shownItems = searching
    ? catalog.items.filter(i => terms.every(t => i.name.toLowerCase().includes(t)))
    : catalog.items.filter(i => i.categoryId === pickCategory)
  const categoryName = (id) => catalog.categories.find(c => c.id === id)?.name || ''
  const pickItem = (i) => {
    setItemId(i.id)
    setPickCategory(i.categoryId)
    setSearch('')
  }

  return (
    <div style={styles.container}>
      <header style={styles.header}>
        <button onClick={onBack} style={styles.backButton}>← Back</button>
        <h1>📦 Inventory</h1>
      </header>

      <div style={styles.tabs}>
        {[['add', 'Add Inventory'], ['history', 'History']].map(([id, label]) => (
          <button key={id} onClick={() => setTab(id)} style={{ ...styles.tab, background: tab === id ? '#444' : 'transparent' }}>{label}</button>
        ))}
      </div>

      {message && <div style={{ ...styles.message, color: message.startsWith('✔') ? '#4ade80' : '#f87171' }}>{message}</div>}

      <div style={styles.content}>
        {tab === 'add' && (
          <div style={styles.card}>
            {catalog.items.length === 0 ? (
              <p style={styles.pickerEmpty}>
                No inventory items set up yet. {isAdmin ? 'Add them in Admin → 📦 Update Inventory Items.' : 'Ask an admin to add them.'}
              </p>
            ) : (
              <>
                <label style={styles.label}>Item</label>
                <input
                  type="search"
                  value={search}
                  onChange={e => setSearch(e.target.value)}
                  onKeyDown={e => {
                    if (e.key === 'Escape') setSearch('')
                    if (e.key === 'Enter' && shownItems.length === 1) pickItem(shownItems[0])
                  }}
                  placeholder="🔍 Search items..."
                  style={{ ...styles.input, marginBottom: '10px' }}
                  aria-label="Search inventory items"
                />
                {!searching && <div style={styles.pickerTabs}>
                  {catalog.categories.map(c => (
                    <button key={c.id} type="button" onClick={() => setPickCategory(c.id)}
                      style={{ ...styles.pickerTab, background: pickCategory === c.id ? '#444' : 'transparent' }}>{c.name}</button>
                  ))}
                </div>}
                <div style={styles.pickerGrid}>
                  {shownItems.map(i => (
                    <button key={i.id} type="button" onClick={() => pickItem(i)}
                      style={{ ...styles.pickerItem, ...(itemId === i.id ? styles.pickerItemOn : {}) }}>
                      {i.name}<span style={styles.pickerUnit}> · {i.unit}</span>
                      {searching && <span style={styles.pickerCat}>{categoryName(i.categoryId)}</span>}
                    </button>
                  ))}
                  {shownItems.length === 0 && <span style={styles.pickerUnit}>{searching ? `Nothing matches "${search.trim()}"` : 'No items in this category'}</span>}
                </div>

                {selectedItem && (
                  <>
                    <label style={styles.label}>Quantity ({selectedItem.unit}) of {selectedItem.name}</label>
                    <input type="number" inputMode="decimal" min="0" step="any" value={quantity} onChange={e => setQuantity(e.target.value)} placeholder="e.g., 10" style={styles.input} />
                    <label style={styles.label}>Total Price (Rs.)</label>
                    <input type="number" inputMode="numeric" min="0" value={totalPrice} onChange={e => setTotalPrice(e.target.value)} placeholder="e.g., 5000" style={styles.input} />
                    <label style={styles.label}>Paid Via</label>
                    <div style={styles.methodButtons}>
                      <button type="button" onClick={() => setPaidVia('cash')} style={{ ...styles.methodButton, background: paidVia === 'cash' ? '#2d5a2d' : '#3d3d3d' }}>💵 Cash</button>
                      <button type="button" onClick={() => setPaidVia('qr')} style={{ ...styles.methodButton, background: paidVia === 'qr' ? '#2d4a6d' : '#3d3d3d' }}>📱 QR</button>
                    </div>
                    <button onClick={handleAdd} disabled={!canSubmit || submitting} style={{ ...styles.submitButton, opacity: canSubmit && !submitting ? 1 : 0.5 }}>
                      {submitting ? 'Saving…' : 'Add to Inventory'}
                    </button>
                  </>
                )}
              </>
            )}
          </div>
        )}

        {tab === 'history' && (
          <div style={styles.card}>
            <h3>Recent Entries</h3>
            {isAdmin && <p style={styles.hint}>Entered by mistake? Tap Undo. It's removed from that day's expenses and cash.</p>}
            {recent.length === 0 ? <p style={styles.emptyText}>No entries yet</p> : recent.map(e => (
              <div key={e.id} style={{ ...styles.entry, ...(e.voidedAt ? styles.entryVoid : {}) }}>
                <div style={{ minWidth: 0 }}>
                  <div style={{ textDecoration: e.voidedAt ? 'line-through' : 'none' }}>
                    <strong>{e.item}</strong> <span style={styles.muted}>× {e.quantity}{e.unit ? ` ${e.unit}` : ''}</span>
                  </div>
                  <div style={styles.muted}>
                    {rs(e.totalPrice)} {e.paidVia === 'qr' ? '📱 QR' : '💵 Cash'} · {e.addedBy || e.entryUser} · {fmtDate(e.addedAt || e.timestamp)}
                  </div>
                  {e.voidedAt && <div style={styles.voidNote}>Undone by {e.voidedBy} · {fmtDate(e.voidedAt)}</div>}
                </div>
                {isAdmin && !e.voidedAt && (
                  confirmUndo === e.id ? (
                    <div style={{ display: 'flex', gap: 6 }}>
                      <button onClick={() => setConfirmUndo(null)} style={styles.keepBtn}>Keep</button>
                      <button onClick={() => handleUndo(e)} style={styles.undoConfirmBtn}>Undo it</button>
                    </div>
                  ) : (
                    <button onClick={() => setConfirmUndo(e.id)} style={styles.undoBtn}>Undo</button>
                  )
                )}
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  )
}

const styles = {
  container: { minHeight: '100vh', padding: '20px' },
  header: { textAlign: 'center', marginBottom: '20px', position: 'relative' },
  backButton: { position: 'absolute', left: 0, top: '50%', transform: 'translateY(-50%)', background: '#333', color: '#fff', border: 'none', padding: '10px 20px', borderRadius: '8px', cursor: 'pointer', fontSize: '16px' },
  tabs: { display: 'flex', justifyContent: 'center', gap: '10px', marginBottom: '20px' },
  tab: { padding: '10px 20px', border: '1px solid #444', borderRadius: '8px', color: '#fff', cursor: 'pointer', fontSize: '14px' },
  message: { textAlign: 'center', padding: '10px', marginBottom: '15px' },
  content: { maxWidth: '560px', margin: '0 auto' },
  card: { background: '#2a2a2a', borderRadius: '12px', padding: '20px' },
  label: { display: 'block', color: '#aaa', fontSize: '13px', margin: '14px 0 6px' },
  input: { width: '100%', padding: '12px', borderRadius: '8px', border: '1px solid #555', background: '#333', color: '#fff', fontSize: '16px', boxSizing: 'border-box' },
  methodButtons: { display: 'flex', gap: '10px' },
  methodButton: { flex: 1, padding: '12px', border: 'none', borderRadius: '8px', color: '#fff', cursor: 'pointer', fontSize: '15px' },
  submitButton: { width: '100%', padding: '15px', marginTop: '18px', background: '#2d5a2d', border: 'none', borderRadius: '8px', color: '#fff', fontSize: '16px', fontWeight: 'bold', cursor: 'pointer' },
  pickerEmpty: { color: '#fbbf24', fontSize: '14px' },
  pickerTabs: { display: 'flex', gap: '6px', flexWrap: 'wrap', marginBottom: '10px' },
  pickerTab: { padding: '6px 12px', border: '1px solid #444', borderRadius: '16px', color: '#fff', cursor: 'pointer', fontSize: '13px' },
  pickerGrid: { display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(140px, 1fr))', gap: '8px' },
  pickerItem: { background: '#333', border: '1px solid #444', borderRadius: '8px', padding: '10px', color: '#fff', cursor: 'pointer', textAlign: 'left', fontSize: '14px' },
  pickerItemOn: { background: '#2d5a2d', borderColor: '#4ade80' },
  pickerUnit: { color: '#888', fontSize: '12px' },
  pickerCat: { display: 'block', color: '#666', fontSize: '11px', marginTop: '2px' },
  hint: { color: '#888', fontSize: '13px', marginTop: 0 },
  emptyText: { color: '#666', textAlign: 'center', padding: '20px' },
  muted: { color: '#888', fontSize: '13px' },
  entry: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '10px', padding: '10px 0', borderBottom: '1px solid #333' },
  entryVoid: { opacity: 0.55 },
  voidNote: { color: '#f87171', fontSize: '12px', marginTop: '2px' },
  undoBtn: { background: 'none', border: '1px solid #5a2d2d', color: '#f87171', borderRadius: '6px', padding: '6px 12px', cursor: 'pointer', fontSize: '13px' },
  keepBtn: { background: 'none', border: '1px solid #555', color: '#fff', borderRadius: '6px', padding: '6px 10px', cursor: 'pointer', fontSize: '13px' },
  undoConfirmBtn: { background: '#dc2626', border: 'none', color: '#fff', borderRadius: '6px', padding: '6px 10px', cursor: 'pointer', fontSize: '13px', fontWeight: 'bold' },
}

export default InventoryView
