import { useState, useEffect, useCallback, useRef } from 'react'
import { api } from './utils/api'
import { tabDue, prepaidTotal, splitBill } from '../server/tabs.js'
import LoginView from './components/LoginView'
import FloorView from './components/FloorView'
import BillView from './components/BillView'
import SettleView from './components/SettleView'
import SalesView from './components/SalesView'
import StaffView from './components/StaffView'
import AdminView from './components/AdminView'
import InventoryView from './components/InventoryView'
import CreditorView from './components/CreditorView'
import DayManagement from './components/DayManagement'
import ExchangeView from './components/ExchangeView'
import SetPasswordView from './components/SetPasswordView'

function App() {
  const [user, setUser] = useState(null)
  const [currentView, setCurrentView] = useState('floor')
  const [selectedTable, setSelectedTable] = useState(null)
  const [openTabs, setOpenTabs] = useState({})
  const [completedBills, setCompletedBills] = useState([])
  const [isLoaded, setIsLoaded] = useState(false)
  const [dayStatus, setDayStatus] = useState({ currentDay: null, history: [] })
  const [showDayManagement, setShowDayManagement] = useState(false)
  // Split ("sub") bill being paid: { itemIds, extra }. null = paying the whole table.
  const [splitPlan, setSplitPlan] = useState(null)
  const [loginSecret, setLoginSecret] = useState(null)

  // ── Admin auto-logout ──
  // An admin who forgets to log out is logged out after 10 minutes with no taps, clicks,
  // keys or scrolling. Any activity resets it, so working in Admin never gets cut off.
  // A bar warns during the last minute. Uses the real clock, so a sleeping laptop counts.
  // Staff are never logged out automatically.
  const ADMIN_IDLE_MS = 10 * 60 * 1000
  const IDLE_WARNING_MS = 60 * 1000
  const lastActivityRef = useRef(0) // set when an admin logs in
  const [idleLeftMs, setIdleLeftMs] = useState(null) // set only during the warning minute
  const [loggedOutForIdle, setLoggedOutForIdle] = useState(false)
  useEffect(() => {
    if (user?.role !== 'admin') return
    lastActivityRef.current = Date.now()
    const bump = () => { lastActivityRef.current = Date.now() }
    const events = ['pointerdown', 'pointermove', 'keydown', 'wheel', 'touchstart']
    events.forEach(e => window.addEventListener(e, bump, { passive: true }))
    const timer = setInterval(() => {
      const left = ADMIN_IDLE_MS - (Date.now() - lastActivityRef.current)
      if (left <= 0) {
        setUser(null)
        setCurrentView('floor')
        setSelectedTable(null)
        setSplitPlan(null)
        setShowDayManagement(false)
        setIdleLeftMs(null)
        setLoggedOutForIdle(true)
      } else {
        setIdleLeftMs(left <= IDLE_WARNING_MS ? left : null)
      }
    }, 1000)
    return () => {
      events.forEach(e => window.removeEventListener(e, bump))
      clearInterval(timer)
      setIdleLeftMs(null)
    }
  }, [user?.id, user?.role, ADMIN_IDLE_MS, IDLE_WARNING_MS])

  const loadDayStatus = useCallback(async () => {
    console.log('[App] Loading day status...')
    try {
      const status = await api.getDayStatus()
      console.log('[App] Day status received:', status)
      setDayStatus(status || { currentDay: null, history: [] })
    } catch (err) {
      console.error('[App] Failed to load day status:', err)
    }
  }, [])

  const handleTableTransfer = async (newTable) => {
    await refreshTabData()
    setSelectedTable(null)
    setCurrentView('floor')
  }

  const loadData = useCallback(async () => {
    console.log('[App] Loading data...')
    try {
      const data = await api.getData()
      console.log('[App] Data received:', data?.completedBills?.length, 'bills,', Object.keys(data?.openTabs || {}).length, 'tabs')
      setOpenTabs(data.openTabs || {})
      setCompletedBills(data.completedBills || [])
    } catch (err) {
      console.error('[App] Failed to load data:', err)
    }
  }, [])

  useEffect(() => {
    const init = async () => {
      await loadData()
      await loadDayStatus()
      setIsLoaded(true)
    }
    init()
  }, [loadData, loadDayStatus])

  const refreshTabData = async () => {
    await loadData()
  }

  const handleLogin = async (secret) => {
    const result = await api.login(secret)
    if (result.success && result.user) {
      setLoggedOutForIdle(false)
      // An admin still on a PIN must set a password next; their PIN proves who they are
      setLoginSecret(result.user.mustSetPassword ? secret : null)
      setUser(result.user)
      await loadDayStatus()
      return true
    }
    return false
  }

  const handleLogout = () => {
    setUser(null)
    setCurrentView('floor')
    setSelectedTable(null)
  }

  const handleTableClick = (tableName) => {
    setSelectedTable(tableName)
    setCurrentView('bill')
  }

  const handleStartDay = async (userId, userName, startingCash) => {
    console.log('[App] handleStartDay called:', { userId, userName, startingCash })
    try {
      const result = await api.startDay(userId, userName, startingCash)
      console.log('[App] Start day API result:', result)
      if (result.success) {
        console.log('[App] Reloading day status after start...')
        await loadDayStatus()
      }
      return result
    } catch (err) {
      console.error('[App] Start day error:', err)
      return { success: false, error: err.message }
    }
  }

  const handleEndDay = async (userId, userName, countedCash, countedQR) => {
    const result = await api.endDay(userId, userName, countedCash, countedQR)
    if (result.success) {
      setDayStatus(prev => ({ ...prev, currentDay: null }))
      await loadDayStatus()
      await loadData()
    }
    return result
  }

  const handleVerifyPin = async (pin) => {
    console.log('[App] Verifying PIN for user:', user?.name)
    const result = await api.login(pin)
    console.log('[App] PIN verify result:', result)
    // Check if PIN matches the currently logged-in user
    if (result.success && result.user?.id === user?.id) {
      return { success: true, user: result.user }
    }
    return { success: false }
  }

  const handleCloseDayManagement = async () => {
    console.log('[App] Closing day management modal')
    await loadDayStatus()
    setShowDayManagement(false)
  }

  const getTabKey = (table) => table

  const handleBack = () => {
    if (currentView === 'settle') {
      setSplitPlan(null)
      setCurrentView('bill')
    } else {
      setCurrentView('floor')
      setSelectedTable(null)
    }
  }

  const handleSettle = () => {
    setSplitPlan(null)
    setCurrentView('settle')
  }

  const handleSplitPay = (plan) => {
    setSplitPlan(plan)
    setCurrentView('settle')
  }

  // Pays either the whole table or, with splitPlan, a sub bill. The server works out
  // the items and total from the open tab; clientTotal lets it refuse if the order
  // changed while this screen was open.
  const handleConfirmSettle = async (paymentDetails) => {
    const tab = openTabs[getTabKey(selectedTable)]
    const split = splitPlan ? splitBill(tab, splitPlan.itemIds, splitPlan.extra) : null

    const bill = {
      id: Date.now(),
      table: selectedTable,
      clientTotal: split ? split.total : tabDue(tab),
      ...(splitPlan ? { split: splitPlan } : {}),
      customerName: tab?.customerName || null,
      paymentMode: paymentDetails.mode,
      creditName: paymentDetails.creditName,
      creditorId: paymentDetails.creditorId || null,
      creditPaid: paymentDetails.mode !== 'credit' && paymentDetails.mode !== 'partial',
      cashAmount: paymentDetails.cashAmount,
      qrAmount: paymentDetails.qrAmount,
      partialPayment: paymentDetails.partialPayment,
      ...(paymentDetails.qrPayments ? { qrPayments: paymentDetails.qrPayments } : {}),
      timestamp: new Date().toISOString(),
      createdBy: user.name,
    }

    // The server records the bill and updates or closes the table's tab in one step,
    // and rejects a repeat with alreadySettled. Either way this payment is done.
    const result = await api.addBill(bill)
    if (!result?.success && !result?.alreadySettled) {
      return { success: false, error: result?.error || 'Could not save the bill' }
    }
    await refreshTabData()
    setSplitPlan(null)
    if (splitPlan && result.tab) {
      // Sub bill paid; the rest of the table is still open
      setCurrentView('bill')
    } else {
      setCurrentView('floor')
      setSelectedTable(null)
    }
    return { success: true }
  }

  // Debug log current state
  console.log('[App] Current dayStatus:', dayStatus?.currentDay ? 'ACTIVE' : 'CLOSED')

  if (!isLoaded) {
    return <div style={{ padding: 40, textAlign: 'center' }}>Loading...</div>
  }

  if (!user) {
    return <LoginView onLogin={handleLogin} dayStatus={dayStatus} notice={loggedOutForIdle ? 'Admin was logged out after 10 minutes of no activity.' : null} />
  }

  if (user.mustSetPassword) {
    return (
      <SetPasswordView
        user={user}
        currentSecret={loginSecret}
        onDone={() => { setLoginSecret(null); setUser({ ...user, mustSetPassword: false }) }}
        onLogout={handleLogout}
      />
    )
  }

  const idleWarning = idleLeftMs != null && (
    <div style={{ position: 'fixed', left: 0, right: 0, bottom: 0, zIndex: 3000, background: '#5a4a2d', color: '#fff', padding: '12px 16px', display: 'flex', justifyContent: 'center', alignItems: 'center', gap: 16, flexWrap: 'wrap', paddingBottom: 'calc(12px + env(safe-area-inset-bottom, 0px))' }}>
      <span>⏱️ No activity: logging out of admin in {Math.ceil(idleLeftMs / 1000)}s</span>
      <button onClick={() => { lastActivityRef.current = Date.now(); setIdleLeftMs(null) }} style={{ background: '#2d5a2d', color: '#fff', border: 'none', borderRadius: 8, padding: '8px 16px', fontWeight: 'bold', cursor: 'pointer' }}>Stay logged in</button>
    </div>
  )

  const dayManagementModal = showDayManagement && (
    <DayManagement
      dayStatus={dayStatus}
      user={user}
      onStartDay={handleStartDay}
      onEndDay={handleEndDay}
      onClose={handleCloseDayManagement}
      onVerifyPin={handleVerifyPin}
      openTabs={openTabs}
    />
  )

  if (currentView === 'exchange') {
    return (
      <>
        <ExchangeView user={user} onBack={() => setCurrentView('floor')} dayActive={!!dayStatus?.currentDay} />
        {dayManagementModal}
        {idleWarning}
      </>
    )
  }

  if (currentView === 'inventory') {
    return (
      <>
        <InventoryView user={user} onBack={() => setCurrentView('floor')} />
        {dayManagementModal}
        {idleWarning}
      </>
    )
  }

  if (currentView === 'creditors') {
    return (
      <>
        <CreditorView user={user} onBack={() => setCurrentView('floor')} />
        {dayManagementModal}
        {idleWarning}
      </>
    )
  }

  if (currentView === 'staff') {
    return (
      <>
        <StaffView user={user} onBack={() => setCurrentView('floor')} />
        {dayManagementModal}
        {idleWarning}
      </>
    )
  }

  if (currentView === 'admin') {
    return (
      <>
        <AdminView
          user={user}
          onBack={() => setCurrentView('floor')}
        />
        {dayManagementModal}
        {idleWarning}
      </>
    )
  }

  // Sales (with expected cash/QR) is admin only, so staff count the drawer blind
  if (currentView === 'sales' && user.role === 'admin') {
    return (
      <>
        <SalesView onBack={handleBack} />
        {dayManagementModal}
        {idleWarning}
      </>
    )
  }

  if (currentView === 'settle') {
    const tabKey = getTabKey(selectedTable)
    const tab = openTabs[tabKey]
    // Whole table, or just the split bill being paid
    let settleProps = { items: tab?.items || [], total: tabDue(tab), prepaidAmount: prepaidTotal(tab) }
    if (splitPlan) {
      const split = splitBill(tab, splitPlan.itemIds, splitPlan.extra)
      settleProps = {
        isSplit: true,
        items: split.chosen || [],
        total: split.total || 0,
        extraTowardTable: splitPlan.extra,
        prepaidAmount: split.closesTable ? prepaidTotal(tab) : 0,
      }
    }
    return (
      <>
        <SettleView
          table={selectedTable}
          {...settleProps}
          customerName={tab?.customerName}
          onBack={handleBack}
          onConfirm={handleConfirmSettle}
          user={user}
        />
        {dayManagementModal}
        {idleWarning}
      </>
    )
  }

  if (currentView === 'bill') {
  const tabKey = getTabKey(selectedTable)
  return (
    <>
      <BillView
        table={selectedTable}
        tab={openTabs[tabKey]}
        onBack={handleBack}
        onUpdate={refreshTabData}
        onSettle={handleSettle}
        user={user}
        openTabs={openTabs}
        onTransfer={handleTableTransfer}
        onSplitPay={handleSplitPay}
      />
      {dayManagementModal}
        {idleWarning}
    </>
  )
}

  return (
    <>
      <FloorView
        openTabs={openTabs}
        completedBills={completedBills}
        onTableClick={handleTableClick}
        onSalesClick={() => setCurrentView('sales')}
        onStaffClick={() => setCurrentView('staff')}
        onAdminClick={() => setCurrentView('admin')}
        onInventoryClick={() => setCurrentView('inventory')}
        onExchangeClick={() => setCurrentView('exchange')}
        onCreditorsClick={() => setCurrentView('creditors')}
        onDayClick={() => setShowDayManagement(true)}
        onLogout={handleLogout}
        user={user}
        dayStatus={dayStatus}
      />
      {dayManagementModal}
        {idleWarning}
    </>
  )
}

export default App