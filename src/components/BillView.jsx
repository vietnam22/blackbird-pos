import { useState, useEffect, useRef } from 'react'
import { api } from '../utils/api'
import { itemsTotal, prepaidTotal, tabDue, splitBill } from '../../server/tabs.js'


const TABLES = [
  'Table 1', 'Table 2', 'Table 3', 'Table 4',
  'Table 5', 'Table 6', 'Table 7', 'Table 8', 'Counter'
]

function BillView({ table, tab, onBack, onUpdate, onSettle, user, openTabs, onTransfer, onSplitPay }) {
  const [showCancelConfirm, setShowCancelConfirm] = useState(false)
  const [showSuccessModal, setShowSuccessModal] = useState(false)
  const [showTransferModal, setShowTransferModal] = useState(false)
  const [menuItems, setMenuItems] = useState([])
  // Categories come from the live menu (server/data/menu.json), the only list of them
  const [categories, setCategories] = useState([])
  const [menuLoading, setMenuLoading] = useState(true)
  const [expandedCategories, setExpandedCategories] = useState([])
  const [customerName, setCustomerName] = useState(tab?.customerName || '')
  const [editingCustomer, setEditingCustomer] = useState(false)
  const [searchQuery, setSearchQuery] = useState('')
  const [orderError, setOrderError] = useState('')
  // Split bill: how many of each item group go on the sub bill, plus any extra amount
  const [showSplit, setShowSplit] = useState(false)
  const [splitCounts, setSplitCounts] = useState({})
  const [splitExtra, setSplitExtra] = useState('')
  const searchInputRef = useRef(null)

  useEffect(() => { loadMenu() }, [])
  
  const loadMenu = async () => {
    setMenuLoading(true)
    const data = await api.getMenu()
    setMenuItems(data.items || [])
    setCategories(data.categories || [])
    setMenuLoading(false)
  }

  useEffect(() => {
    setCustomerName(tab?.customerName || '')
  }, [tab?.customerName])

  const items = tab?.items || []
  const itemsSum = itemsTotal(items)
  const prepaid = prepaidTotal(tab)
  const due = tabDue(tab)

  const toggleCategory = (categoryId) => {
    setExpandedCategories(prev => 
      prev.includes(categoryId) ? prev.filter(id => id !== categoryId) : [...prev, categoryId]
    )
  }

  const menuByCategory = categories.map(category => ({
    ...category,
    items: menuItems.filter(item => item.category === category.id)
  }))

  // Every word typed must appear somewhere in the name, so "ame d" finds "Americano (D)".
  const searchTerms = searchQuery.trim().toLowerCase().split(/\s+/).filter(Boolean)
  const searchResults = searchTerms.length === 0 ? [] : menuItems.filter(item => {
    const name = item.name.toLowerCase()
    return searchTerms.every(term => name.includes(term))
  })

  const clearSearch = () => {
    setSearchQuery('')
    searchInputRef.current?.focus()
  }

  const handleSearchKeyDown = (e) => {
    if (e.key === 'Escape') {
      clearSearch()
    } else if (e.key === 'Enter') {
      // Only add on Enter when there is exactly one match, so it can't add the wrong item
      const addable = searchResults.filter(item => !item.priceOnRequest)
      if (addable.length === 1) handleAddFromSearch(addable[0])
    }
  }

  const handleAddFromSearch = async (item) => {
    await handleAddItem(item)
    clearSearch()
  }

  const renderMenuItem = (item, onAdd) => (
    <button
      key={item.name}
      onClick={() => !item.priceOnRequest && onAdd(item)}
      style={{ ...styles.menuItem, ...(item.priceOnRequest ? styles.menuItemDisabled : {}) }}
      disabled={item.priceOnRequest}
    >
      <span style={styles.menuItemName}>{item.name}</span>
      <span style={styles.menuItemPrice}>{item.priceOnRequest ? '—' : `Rs. ${item.price}`}</span>
    </button>
  )

  const getVacantTables = () => {
    return TABLES.filter(t => {
      if (t === table) return false
      const tableTab = openTabs?.[t]
      return !tableTab || !tableTab.items || tableTab.items.length === 0
    })
  }

  const handleTransfer = async (targetTable) => {
    const result = await api.transferTable(table, targetTable)
    if (result.success) {
      setShowTransferModal(false)
      onTransfer?.(targetTable)
    }
  }

  const handleAddItem = async (item) => {
    const result = await api.addToTab(table, item, user.name, customerName)
    if (result.success) onUpdate?.(result.tab)
  }

  const handleRemoveItem = async (index) => {
    const result = await api.removeFromTab(table, index)
    if (result.success) { setOrderError(''); onUpdate?.(result.tab) }
    else setOrderError(result.error || 'Could not remove item')
  }

  const groupedItems = items.reduce((acc, item, index) => {
    const existing = acc.find(g => g.name === item.name && g.price === item.price)
    if (existing) {
      existing.quantity++
      existing.indices.push(index)
      existing.uids.push(item.uid)
    } else {
      acc.push({ ...item, quantity: 1, indices: [index], uids: [item.uid] })
    }
    return acc
  }, [])

  const handleRemoveFromGroup = async (group) => {
    const lastIndex = group.indices[group.indices.length - 1]
    await handleRemoveItem(lastIndex)
  }

  // Re-add one more of a line already on the order. Strip per-entry metadata
  // (addedBy/addedAt/quantity/indices) so the new entry matches a fresh menu add.
  const handleAddToGroup = async (group) => {
    const { quantity: _q, indices: _i, uids: _u, uid: _id, addedBy: _b, addedAt: _a, ...item } = group
    await handleAddItem(item)
  }

  // ---- Split bill ----
  const groupKey = (g) => `${g.name}|${g.price}`
  const splitItemIds = groupedItems.flatMap(g => g.uids.slice(g.uids.length - (splitCounts[groupKey(g)] || 0)))
  const splitExtraNum = Number(splitExtra) || 0
  const splitPreview = splitBill(tab, splitItemIds, splitExtraNum)
  const openSplit = () => { setSplitCounts({}); setSplitExtra(''); setShowSplit(true) }
  const changeSplitCount = (g, delta) => setSplitCounts(c => {
    const n = Math.min(g.quantity, Math.max(0, (c[groupKey(g)] || 0) + delta))
    return { ...c, [groupKey(g)]: n }
  })
  const handleSplitPay = () => {
    if (splitPreview.error) return
    setShowSplit(false)
    onSplitPay?.({ itemIds: splitItemIds, extra: splitExtraNum })
  }

  const handleCustomerNameChange = (e) => {
    let value = e.target.value
    value = value.split(' ').map(word => word.charAt(0).toUpperCase() + word.slice(1)).join(' ')
    setCustomerName(value)
  }

  const handleUpdateCustomerName = async () => {
    const result = await api.updateCustomerName(table, customerName)
    if (result.success) {
      setEditingCustomer(false)
      onUpdate?.(result.tab)
    }
  }

  // In BillView.jsx - UPDATE this function:
  const handleCancelBill = async () => {
  const result = await api.cancelBill(table)
  if (result.success) {
    setShowCancelConfirm(false)
    await onUpdate?.()  // ✅ Refresh the data first
    onBack?.()          // Then go back to floor view
  }
}

  return (
    <div style={styles.container}>
      <header style={styles.header}>
        <button onClick={onBack} style={styles.backButton}>← Back</button>
        <h2 style={styles.title}>{table}</h2>
        <div style={styles.headerActions}>
          {items.length > 0 && (
            <button onClick={() => setShowTransferModal(true)} style={styles.transferButton}>↔ Transfer</button>
          )}
        </div>
      </header>

      <div style={styles.customerSection}>
        {editingCustomer ? (
          <div style={styles.customerEditRow}>
            <input
              type="text"
              value={customerName}
              onChange={handleCustomerNameChange}
              onKeyDown={(e) => {
                if (e.key === 'Enter') handleUpdateCustomerName()
                else if (e.key === 'Escape') { setEditingCustomer(false); setCustomerName(tab?.customerName || '') }
              }}
              placeholder="Customer name"
              style={styles.customerInput}
              autoFocus
            />
            <button onClick={handleUpdateCustomerName} style={styles.customerSaveButton}>✓</button>
            <button onClick={() => { setEditingCustomer(false); setCustomerName(tab?.customerName || '') }} style={styles.customerCancelButton}>✕</button>
          </div>
        ) : (
          <div style={styles.customerDisplayRow} onClick={() => setEditingCustomer(true)}>
            <span style={styles.customerLabel}>
              {customerName ? <>👤 {customerName}</> : <span style={styles.noCustomer}>+ Add customer name</span>}
            </span>
          </div>
        )}
      </div>

      <div style={styles.content}>
        <div style={styles.menuSection}>
          <h3>Menu</h3>
          <div style={styles.searchRow}>
            <input
              ref={searchInputRef}
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              onKeyDown={handleSearchKeyDown}
              placeholder="🔍 Search menu..."
              style={styles.searchInput}
              aria-label="Search menu items"
            />
            {searchQuery && (
              <button onClick={clearSearch} style={styles.searchClearButton} aria-label="Clear search">✕</button>
            )}
          </div>
          {menuLoading ? (
            <p style={styles.emptyText}>Loading menu...</p>
          ) : searchTerms.length > 0 ? (
            searchResults.length === 0 ? (
              <p style={styles.emptyText}>No items match "{searchQuery.trim()}"</p>
            ) : (
              <div style={styles.menuGrid}>
                {searchResults.map(item => renderMenuItem(item, handleAddFromSearch))}
              </div>
            )
          ) : (
            <div style={styles.categoryList}>
              {menuByCategory.map((category) => (
                <div key={category.id} style={styles.categoryContainer}>
                  <button onClick={() => toggleCategory(category.id)} style={styles.categoryHeader}>
                    <span style={styles.categoryTitle}>
                      <span style={styles.categoryIcon}>{category.icon}</span>
                      {category.name}
                      <span style={styles.categoryCount}>({category.items.length})</span>
                    </span>
                    <span style={styles.expandIcon}>{expandedCategories.includes(category.id) ? '▼' : '▶'}</span>
                  </button>
                  {expandedCategories.includes(category.id) && (
                    <div style={styles.menuGrid}>
                      {category.items.map(item => renderMenuItem(item, handleAddItem))}
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>

        <div style={styles.orderSection}>
          <h3>Current Order</h3>
          {items.length === 0 ? (
            <p style={styles.emptyText}>No items yet</p>
          ) : (
            <>
              <div style={styles.orderList}>
                {groupedItems.map((group, idx) => (
                  <div key={idx} style={styles.orderItem}>
                    <span>{group.name}{group.quantity > 1 && <span style={styles.quantityBadge}> x{group.quantity}</span>}</span>
                    <div style={styles.orderItemRight}>
                      <span>Rs. {group.price * group.quantity}</span>
                      <button onClick={() => handleRemoveFromGroup(group)} style={styles.removeButton} aria-label={`Remove one ${group.name}`}>−</button>
                      <button onClick={() => handleAddToGroup(group)} style={styles.addButton} aria-label={`Add one more ${group.name}`}>+</button>
                    </div>
                  </div>
                ))}
              </div>
              {orderError && <p style={styles.orderError}>{orderError}</p>}
              {prepaid > 0 && (
                <>
                  <div style={styles.subTotalRow}><span>Items</span><span>Rs. {itemsSum}</span></div>
                  {(tab?.prepaid || []).map((p, i) => (
                    <div key={i} style={styles.subTotalRow}><span>Paid by split bill</span><span style={{ color: '#4ade80' }}>− Rs. {p.amount}</span></div>
                  ))}
                </>
              )}
              <div style={styles.totalRow}>
                <span>{prepaid > 0 ? 'Still to pay' : 'Total'}</span>
                <span style={styles.totalAmount}>Rs. {due}</span>
              </div>
              <button onClick={() => onSettle?.()} style={styles.payButton}>Pay Now{prepaid > 0 ? ` (Rs. ${due})` : ''}</button>
              <button onClick={openSplit} style={styles.splitButton}>✂️ Split Bill</button>
              {prepaid > 0
                ? <p style={styles.cancelNote}>Part of this table is already paid, so it can't be cancelled.</p>
                : <button onClick={() => setShowCancelConfirm(true)} style={styles.cancelButton}>Cancel Order</button>}
            </>
          )}
        </div>
      </div>

      {showCancelConfirm && (
        <div style={styles.modalOverlay} onClick={() => setShowCancelConfirm(false)}>
          <div style={styles.modal} onClick={e => e.stopPropagation()}>
            <h3>Cancel Order?</h3>
            <p style={styles.modalText}>This will remove all items from the tab.</p>
            <div style={styles.modalActions}>
              <button onClick={() => setShowCancelConfirm(false)} style={styles.modalCancelBtn}>Keep Order</button>
              <button onClick={handleCancelBill} style={styles.modalConfirmBtn}>Yes, Cancel</button>
            </div>
          </div>
        </div>
      )}

      {showSplit && (
        <div style={styles.modalOverlay}>
          <div style={{ ...styles.modal, maxWidth: '460px', maxHeight: '90vh', overflowY: 'auto' }}>
            <h3>✂️ Split Bill</h3>
            <p style={styles.modalText}>Pick what this person is paying for. The rest stays on {table}.</p>
            {groupedItems.map(g => {
              const n = splitCounts[groupKey(g)] || 0
              return (
                <div key={groupKey(g)} style={styles.splitRow}>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div>{g.name}</div>
                    <div style={styles.splitSub}>Rs. {g.price} · {n === g.quantity ? <span style={{ color: '#4ade80' }}>all {g.quantity} on this bill</span> : `${g.quantity} on table`}</div>
                  </div>
                  <button onClick={() => changeSplitCount(g, -1)} style={{ ...styles.removeButton, ...(n === 0 ? styles.limitButton : {}) }} disabled={n === 0} aria-label={`One less ${g.name}`}>−</button>
                  <span style={{ ...styles.splitCount, color: n ? '#4ade80' : '#666' }}>{n}</span>
                  <button onClick={() => changeSplitCount(g, 1)} style={{ ...styles.addButton, ...(n === g.quantity ? styles.limitButton : {}) }} disabled={n === g.quantity} aria-label={`One more ${g.name}`}>+</button>
                </div>
              )
            })}
            <label style={styles.splitLabel}>Extra towards the rest of the table (optional)</label>
            <input type="number" inputMode="numeric" value={splitExtra} onChange={e => setSplitExtra(e.target.value.replace(/[^\d]/g, ''))} placeholder="e.g. 50" style={styles.customerInput} />
            <div style={styles.splitSummary}>
              <div style={styles.subTotalRow}><span>Items</span><span>Rs. {itemsTotal(splitPreview.chosen || [])}</span></div>
              {splitExtraNum > 0 && <div style={styles.subTotalRow}><span>Extra</span><span>+ Rs. {splitExtraNum}</span></div>}
              {splitPreview.closesTable && prepaid > 0 && <div style={styles.subTotalRow}><span>Already paid by split bills</span><span>− Rs. {prepaid}</span></div>}
              <div style={{ ...styles.subTotalRow, fontWeight: 'bold', color: '#fff' }}><span>This bill</span><span>Rs. {splitPreview.total ?? 0}</span></div>
              {!splitPreview.error && !splitPreview.closesTable && <div style={styles.subTotalRow}><span>Left on {table}</span><span>Rs. {splitPreview.remainingDue}</span></div>}
              {splitPreview.closesTable && !splitPreview.error && <div style={styles.splitSub}>This takes everything left, so it closes the table.</div>}
            </div>
            {splitPreview.error && (splitItemIds.length > 0 || splitExtraNum > 0) && <p style={styles.orderError}>{splitPreview.error}</p>}
            <div style={styles.modalActions}>
              <button onClick={() => setShowSplit(false)} style={styles.modalCancelBtn}>Cancel</button>
              <button onClick={handleSplitPay} disabled={!!splitPreview.error} style={{ ...styles.splitPayBtn, opacity: splitPreview.error ? 0.5 : 1 }}>
                Pay Rs. {splitPreview.error ? 0 : splitPreview.total}
              </button>
            </div>
          </div>
        </div>
      )}

      {showTransferModal && (
        <div style={styles.modalOverlay} onClick={() => setShowTransferModal(false)}>
          <div style={styles.modal} onClick={e => e.stopPropagation()}>
            <h3>Transfer to Table</h3>
            <div style={styles.transferGrid}>
              {getVacantTables().length === 0 ? (
                <p style={styles.emptyText}>No vacant tables available</p>
              ) : (
                getVacantTables().map(t => (
                  <button key={t} onClick={() => handleTransfer(t)} style={styles.transferTableBtn}>{t}</button>
                ))
              )}
            </div>
            <button onClick={() => setShowTransferModal(false)} style={styles.modalCancelBtn}>Cancel</button>
          </div>
        </div>
      )}
    </div>
  )
}

const styles = {
  container: { minHeight: '100vh', padding: '20px' },
  header: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '20px' },
  backButton: { background: '#333', color: '#fff', border: 'none', padding: '10px 20px', borderRadius: '8px', cursor: 'pointer', fontSize: '14px' },
  title: { margin: 0 },
  headerActions: { display: 'flex', gap: '10px' },
  transferButton: { background: '#3d4a5a', color: '#fff', border: 'none', padding: '10px 20px', borderRadius: '8px', cursor: 'pointer', fontSize: '14px' },
  customerSection: { background: '#2a2a2a', borderRadius: '12px', padding: '15px', marginBottom: '20px' },
  customerEditRow: { display: 'flex', gap: '10px' },
  customerInput: { flex: 1, padding: '10px', border: '1px solid #555', borderRadius: '8px', background: '#333', color: '#fff', fontSize: '16px' },
  customerSaveButton: { background: '#2d5a2d', color: '#fff', border: 'none', padding: '10px 15px', borderRadius: '8px', cursor: 'pointer', fontSize: '16px' },
  customerCancelButton: { background: '#5a2d2d', color: '#fff', border: 'none', padding: '10px 15px', borderRadius: '8px', cursor: 'pointer', fontSize: '16px' },
  customerDisplayRow: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', cursor: 'pointer', padding: '5px 0' },
  customerLabel: { fontSize: '16px' },
  noCustomer: { color: '#666' },
  content: { display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '20px' },
  menuSection: { background: '#2a2a2a', borderRadius: '12px', padding: '15px', maxHeight: 'calc(100vh - 220px)', overflowY: 'auto' },
  searchRow: { display: 'flex', gap: '8px', marginTop: '10px', marginBottom: '10px', position: 'sticky', top: 0, background: '#2a2a2a', paddingBlock: '5px', zIndex: 1 },
  searchInput: { flex: 1, padding: '10px', border: '1px solid #555', borderRadius: '8px', background: '#333', color: '#fff', fontSize: '16px' },
  searchClearButton: { background: '#333', color: '#fff', border: '1px solid #555', padding: '0 14px', borderRadius: '8px', cursor: 'pointer', fontSize: '14px' },
  categoryList: { marginTop: '10px' },
  categoryContainer: { marginBottom: '8px' },
  categoryHeader: { width: '100%', display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '12px 15px', background: '#1a1a1a', border: '1px solid #333', borderRadius: '8px', cursor: 'pointer', color: '#fff', fontSize: '15px', fontWeight: '600', transition: 'background 0.2s' },
  categoryTitle: { display: 'flex', alignItems: 'center', gap: '10px' },
  categoryIcon: { fontSize: '18px' },
  categoryCount: { color: '#666', fontWeight: 'normal', fontSize: '13px' },
  expandIcon: { color: '#666', fontSize: '12px' },
  menuGrid: { display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: '8px', marginTop: '8px', padding: '0 5px' },
  menuItem: { background: '#333', border: '1px solid #444', borderRadius: '8px', padding: '10px', cursor: 'pointer', textAlign: 'left', color: '#fff', transition: 'background 0.2s, transform 0.1s' },
  menuItemDisabled: { opacity: 0.5, cursor: 'not-allowed' },
  menuItemName: { display: 'block', fontWeight: 'bold', marginBottom: '4px', fontSize: '13px' },
  menuItemPrice: { color: '#888', fontSize: '12px' },
  orderSection: { background: '#2a2a2a', borderRadius: '12px', padding: '15px', height: 'fit-content' },
  emptyText: { color: '#666', textAlign: 'center', padding: '30px' },
  orderList: { marginTop: '10px' },
  orderItem: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '10px 0', borderBottom: '1px solid #333' },
  quantityBadge: { color: '#4ade80', fontWeight: 'bold' },
  orderItemRight: { display: 'flex', alignItems: 'center', gap: '10px' },
  removeButton: { background: '#5a2d2d', color: '#fff', border: 'none', width: '28px', height: '28px', borderRadius: '6px', cursor: 'pointer', fontSize: '18px' },
  addButton: { background: '#2d5a2d', color: '#fff', border: 'none', width: '28px', height: '28px', borderRadius: '6px', cursor: 'pointer', fontSize: '18px' },
  subTotalRow: { display: 'flex', justifyContent: 'space-between', color: '#aaa', fontSize: '14px', padding: '4px 0' },
  orderError: { color: '#f87171', fontSize: '13px', margin: '8px 0' },
  splitButton: { width: '100%', marginTop: '10px', padding: '12px', background: '#3d4a5a', color: '#fff', border: 'none', borderRadius: '8px', cursor: 'pointer', fontSize: '15px', fontWeight: 'bold' },
  cancelNote: { color: '#888', fontSize: '12px', textAlign: 'center', marginTop: '10px' },
  // A −/+ button that can't go further (none picked / all picked)
  limitButton: { background: '#333', color: '#666', cursor: 'not-allowed', opacity: 0.5 },
  splitRow: { display: 'flex', alignItems: 'center', gap: '8px', padding: '8px 0', borderBottom: '1px solid #333' },
  splitSub: { color: '#888', fontSize: '12px' },
  splitCount: { width: '24px', textAlign: 'center', fontWeight: 'bold', fontSize: '16px' },
  splitLabel: { display: 'block', color: '#aaa', fontSize: '13px', margin: '14px 0 6px' },
  splitSummary: { background: '#2a2a2a', borderRadius: '8px', padding: '10px', marginTop: '12px' },
  splitPayBtn: { flex: 1, padding: '12px', background: '#2d5a2d', color: '#fff', border: 'none', borderRadius: '8px', cursor: 'pointer', fontWeight: 'bold' },
  totalRow: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: '15px', paddingTop: '15px', borderTop: '2px solid #444' },
  totalAmount: { fontSize: '24px', fontWeight: 'bold', color: '#4ade80' },
  payButton: { width: '100%', marginTop: '15px', padding: '15px', background: '#2d5a2d', color: '#fff', border: 'none', borderRadius: '8px', cursor: 'pointer', fontSize: '16px', fontWeight: 'bold' },
  cancelButton: { width: '100%', marginTop: '10px', padding: '12px', background: 'transparent', color: '#f87171', border: '1px solid #5a2d2d', borderRadius: '8px', cursor: 'pointer', fontSize: '14px' },
  modalOverlay: { position: 'fixed', top: 0, left: 0, right: 0, bottom: 0, background: 'rgba(0,0,0,0.8)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1000 },
  modal: { background: '#1e1e1e', padding: '25px', borderRadius: '12px', width: '90%', maxWidth: '400px' },
  modalText: { color: '#888', marginBottom: '20px' },
  modalActions: { display: 'flex', gap: '10px' },
  modalCancelBtn: { flex: 1, padding: '12px', background: 'transparent', color: '#fff', border: '1px solid #444', borderRadius: '8px', cursor: 'pointer' },
  modalConfirmBtn: { flex: 1, padding: '12px', background: '#dc2626', color: '#fff', border: 'none', borderRadius: '8px', cursor: 'pointer', fontWeight: 'bold' },
  transferGrid: { display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '10px', marginBottom: '15px' },
  transferTableBtn: { padding: '15px', background: '#333', color: '#fff', border: '1px solid #444', borderRadius: '8px', cursor: 'pointer', fontSize: '14px' },
}

export default BillView