import { useState, useEffect } from 'react'
import { api } from '../utils/api'

// All figures come from the server's /api/summary: the same calculation the End Day
// screen and the day-end email use. It shows the open business day, or the last
// closed one when the shop is closed, so it matches End Day exactly. (Monthly figures
// are in Admin → History → Monthly Summary.)

const PAYMENT_MODES = [
  { id: 'cash', label: '💵 Cash', color: '#2d5a2d' },
  { id: 'qr', label: '📱 QR', color: '#2d4a6d' },
  { id: 'cash_qr', label: '💵+📱 Split', color: '#4a4a6d' },
  { id: 'credit', label: '📝 Credit', color: '#6d4a2d' },
  { id: 'partial', label: 'Partial Payment', color: '#8b4a6d' },
]

const rs = (n) => `Rs. ${(n || 0).toLocaleString()}`
const fmt = (ts) => new Date(ts).toLocaleString('en-NP', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })

function SalesView({ onBack }) {
  const [data, setData] = useState(null)
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    let cancelled = false
    const load = async () => {
      setLoading(true)
      const res = await api.getSummary({ dayId: 'latest' })
      if (!cancelled) { setData(res); setLoading(false) }
    }
    load()
    return () => { cancelled = true }
  }, [])

  const s = data?.summary
  const day = data?.day

  return (
    <div style={styles.container}>
      <header style={styles.header}>
        <button onClick={onBack} style={styles.backButton}>← Back</button>
        <h1>📊 Sales</h1>
      </header>

      {loading ? (
        <p style={styles.empty}>Loading...</p>
      ) : !s ? (
        <p style={styles.empty}>{data?.success === false ? 'Could not reach the server' : 'No day has been started yet'}</p>
      ) : (
        <div style={styles.content}>
          {day && (
            <div style={styles.dayLabel}>
              {day.endedAt ? '🔴 Last day' : '🟢 Open day'} · {fmt(day.startedAt)}{day.endedAt ? ` → ${fmt(day.endedAt)}` : ' → now'}
            </div>
          )}

          <div style={styles.card}>
            <h3>Total Sales</h3>
            <div style={styles.bigNumber}>{rs(s.totalSales)}</div>
            <div style={styles.subText}>{s.billCount} bills</div>
          </div>

          <div style={styles.card}>
            <h3>Money Received</h3>
            <div style={styles.modeList}>
              <div style={styles.modeRow}>
                <span>💵 Cash</span>
                <span style={styles.modeTotal}>{rs(s.cashReceived)}</span>
              </div>
              <div style={styles.modeRow}>
                <span>📱 QR</span>
                <span style={styles.modeTotal}>{rs(s.qrReceived)}</span>
              </div>
              <div style={styles.modeRow}>
                <span>📝 Given on credit</span>
                <span style={{ ...styles.modeTotal, color: '#fbbf24' }}>{rs(s.creditGiven)}</span>
              </div>
              {s.exchangeTotal > 0 && (
                <div style={styles.modeRow}>
                  <span>💱 Exchanged (QR in, cash out)</span>
                  <span style={styles.modeTotal}>{rs(s.exchangeTotal)}</span>
                </div>
              )}
              <div style={styles.modeRow}>
                <span>📦 Inventory (Cash)</span>
                <span style={{ ...styles.modeTotal, color: '#f87171' }}>{rs(s.inventoryCash)}</span>
              </div>
              <div style={styles.modeRow}>
                <span>📦 Inventory (QR)</span>
                <span style={{ ...styles.modeTotal, color: '#f87171' }}>{rs(s.inventoryQR)}</span>
              </div>
              <div style={styles.expectedRow}>
                <div style={styles.expectedBox}><span style={styles.expectedLabel}>💵 Expected Cash</span><span style={styles.expectedValue}>{rs(s.expectedCash)}</span></div>
                <div style={styles.expectedBox}><span style={styles.expectedLabel}>📱 Expected QR</span><span style={styles.expectedValue}>{rs(s.expectedQR)}</span></div>
              </div>
            </div>
          </div>

          <div style={styles.card}>
            <h3>Bills by Payment Type</h3>
            <div style={styles.modeList}>
              {PAYMENT_MODES.map(mode => (
                <div key={mode.id} style={styles.modeRow}>
                  <div style={styles.modeLabel}>
                    <span style={{ ...styles.modeDot, background: mode.color }}></span>
                    {mode.label}
                  </div>
                  <div style={styles.modeStats}>
                    <span style={styles.modeCount}>{s.byMode[mode.id]?.count || 0} bills</span>
                    <span style={styles.modeTotal}>{rs(s.byMode[mode.id]?.total)}</span>
                  </div>
                </div>
              ))}
            </div>
          </div>

          {data.outstanding?.total > 0 && (
            <div style={styles.creditCard}>
              <div style={styles.creditHeader}>
                <span>💳 Outstanding Credits</span>
                <span style={styles.creditTotal}>{rs(data.outstanding.total)}</span>
              </div>
              <p style={styles.creditNote}>
                {data.outstanding.count} pending bill{data.outstanding.count > 1 ? 's' : ''} • Manage in Creditors section
              </p>
            </div>
          )}
        </div>
      )}
    </div>
  )
}

const styles = {
  container: { minHeight: '100vh', padding: '20px' },
  header: { textAlign: 'center', marginBottom: '20px', position: 'relative' },
  backButton: { position: 'absolute', left: 0, top: '50%', transform: 'translateY(-50%)', background: '#333', color: '#fff', border: 'none', padding: '10px 20px', borderRadius: '8px', cursor: 'pointer', fontSize: '16px' },
  content: { maxWidth: '600px', margin: '0 auto', display: 'flex', flexDirection: 'column', gap: '20px' },
  dayLabel: { textAlign: 'center', color: '#aaa', fontSize: '14px' },
  empty: { color: '#888', textAlign: 'center', padding: '30px' },
  card: { background: '#2a2a2a', borderRadius: '12px', padding: '20px' },
  bigNumber: { fontSize: '36px', fontWeight: 'bold', marginTop: '10px' },
  subText: { color: '#888', marginTop: '5px' },
  modeList: { marginTop: '15px' },
  modeRow: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '12px 0', borderBottom: '1px solid #333', gap: '10px' },
  modeLabel: { display: 'flex', alignItems: 'center', gap: '10px' },
  modeDot: { width: '12px', height: '12px', borderRadius: '50%' },
  modeStats: { display: 'flex', gap: '20px', alignItems: 'center' },
  modeCount: { color: '#888', fontSize: '14px' },
  modeTotal: { fontWeight: 'bold', minWidth: '100px', textAlign: 'right' },
  expectedRow: { display: 'flex', gap: '10px', marginTop: '15px' },
  expectedBox: { flex: 1, background: '#1e3d1e', borderRadius: '8px', padding: '12px', textAlign: 'center' },
  expectedLabel: { display: 'block', color: '#888', fontSize: '12px', marginBottom: '4px' },
  expectedValue: { fontSize: '20px', fontWeight: 'bold', color: '#4ade80' },
  creditCard: { background: '#3d1e1e', border: '1px solid #5a2d2d', borderRadius: '12px', padding: '20px' },
  creditHeader: { display: 'flex', justifyContent: 'space-between', alignItems: 'center' },
  creditTotal: { color: '#f87171', fontSize: '20px', fontWeight: 'bold' },
  creditNote: { color: '#888', fontSize: '13px', marginTop: '10px', marginBottom: 0 },
}

export default SalesView
