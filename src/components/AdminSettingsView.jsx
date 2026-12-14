import { useState } from 'react'
import AdminMenuView from './AdminMenuView'
import AdminInventoryCatalogView from './AdminInventoryCatalogView'
import AdminFixedCostsView from './AdminFixedCostsView'
import AdminCreditLimitView from './AdminCreditLimitView'
import AdminEmailsView from './AdminEmailsView'
import AdminFavoritesView from './AdminFavoritesView'

// Admin → Settings: everything the admin sets up once and changes now and then,
// gathered in one list so the Admin tabs stay short.
const SECTIONS = [
  { id: 'menu', icon: '🍽️', title: 'Menu', desc: 'Dishes, prices and menu categories' },
  { id: 'inventory', icon: '📦', title: 'Inventory Items', desc: 'What can be restocked, with fixed names and units' },
  { id: 'favorites', icon: '⭐', title: 'Tracking Favorites', desc: 'Groups of items counted together in the daily summary' },
  { id: 'fixedCosts', icon: '💡', title: 'Fixed Costs', desc: 'Rent, internet and monthly electricity' },
  { id: 'creditLimit', icon: '💳', title: 'Credit Limit', desc: 'The most one person can owe' },
  { id: 'emails', icon: '✉️', title: 'Summary Emails', desc: 'Who gets the day-end and monthly emails' },
]

function AdminSettingsView({ user }) {
  const [open, setOpen] = useState(null)
  const section = SECTIONS.find(s => s.id === open)

  if (section) {
    return (
      <div>
        <button onClick={() => setOpen(null)} style={S.backLink}>← Settings</button>
        <div style={open === 'menu' || open === 'inventory' || open === 'fixedCosts' || open === 'favorites' ? undefined : S.card}>
          {open === 'menu' && <AdminMenuView user={user} />}
          {open === 'inventory' && <AdminInventoryCatalogView user={user} />}
          {open === 'fixedCosts' && <AdminFixedCostsView user={user} />}
          {open === 'favorites' && <AdminFavoritesView user={user} />}
          {open === 'creditLimit' && <AdminCreditLimitView user={user} />}
          {open === 'emails' && <AdminEmailsView />}
        </div>
      </div>
    )
  }

  return (
    <div style={S.card}>
      <h3 style={{ marginTop: 0 }}>⚙️ Settings</h3>
      <div style={S.list}>
        {SECTIONS.map(s => (
          <button key={s.id} onClick={() => setOpen(s.id)} style={S.item}>
            <span style={S.icon}>{s.icon}</span>
            <span style={{ flex: 1, textAlign: 'left' }}>
              <span style={S.title}>{s.title}</span>
              <span style={S.desc}>{s.desc}</span>
            </span>
            <span style={S.chev}>›</span>
          </button>
        ))}
      </div>
    </div>
  )
}

const S = {
  card: { background: '#2d2d2d', borderRadius: 12, padding: 20 },
  backLink: { background: 'none', border: 'none', color: '#60a5fa', cursor: 'pointer', marginBottom: 12, padding: 0, fontSize: 14 },
  list: { display: 'flex', flexDirection: 'column', gap: 8 },
  item: { display: 'flex', alignItems: 'center', gap: 14, background: '#3d3d3d', border: '1px solid #555', borderRadius: 10, padding: '14px 16px', color: '#fff', cursor: 'pointer' },
  icon: { fontSize: 22 },
  title: { display: 'block', fontSize: 16, fontWeight: 'bold' },
  desc: { display: 'block', fontSize: 12, color: '#aaa', marginTop: 2 },
  chev: { fontSize: 22, color: '#888' },
}

export default AdminSettingsView
