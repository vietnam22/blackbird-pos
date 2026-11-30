import { useState } from 'react'
import AdminDaysView from './AdminDaysView'
import AdminMonthlyView from './AdminMonthlyView'
import AdminTrackView from './AdminTrackView'

// Admin → History: daily and monthly summaries, and the sales & inventory tracker.
// (Summary email recipients are under Admin → Settings.)
function AdminHistoryView({ user }) {
  const [historyView, setHistoryView] = useState(null)
  const back = () => setHistoryView(null)

  return (
    <div style={S.card}>
      <h3>📅 History</h3>

      {!historyView && (
        <div style={S.histTabs}>
          <button onClick={() => setHistoryView('days')} style={S.histTabBtn}>📊 Daily Summary</button>
          <button onClick={() => setHistoryView('monthly')} style={S.histTabBtn}>📆 Monthly Summary</button>
          <button onClick={() => setHistoryView('track')} style={S.histTabBtn}>🔎 Track Sales & Inventory</button>
        </div>
      )}

      {historyView === 'days' && <AdminDaysView user={user} onBack={back} />}
      {historyView === 'monthly' && <AdminMonthlyView onBack={back} />}
      {historyView === 'track' && <AdminTrackView onBack={back} />}

    </div>
  )
}

const S = {
  card: { background: '#2d2d2d', borderRadius: 12, padding: 20 },
  histTabs: { display: 'flex', flexDirection: 'column', gap: 10 },
  histTabBtn: { background: '#3d3d3d', border: '1px solid #555', borderRadius: 8, padding: 15, color: '#fff', fontSize: 16, cursor: 'pointer', textAlign: 'left' },
  backLink: { background: 'none', border: 'none', color: '#60a5fa', cursor: 'pointer', marginBottom: 15, padding: 0, fontSize: 14 },
}

export default AdminHistoryView
