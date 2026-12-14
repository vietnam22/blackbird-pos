// VITE_API_URL lets the browser tests point the app at their own test server
const API_URL = import.meta.env.VITE_API_URL || 'http://localhost:3001/api'

export const api = {
  // ============ BILLS ============
  getData: async () => {
    try {
      const res = await fetch(`${API_URL}/data?_t=${Date.now()}`)
      return await res.json()
    } catch (error) {
      console.error('Failed to fetch data:', error)
      return { completedBills: [], openTabs: {} }
    }
  },

  transferTable: async (fromTable, toTable) => {
  try {
    const res = await fetch(`${API_URL}/tabs/${encodeURIComponent(fromTable)}/transfer`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ targetTable: toTable }),
    })
    return await res.json()
  } catch (error) {
    console.error('Failed to transfer table:', error)
    return { success: false }
  }
},

  saveData: async (completedBills, openTabs) => {
    try {
      await fetch(`${API_URL}/data`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ completedBills, openTabs }),
      })
    } catch (error) {
      console.error('Failed to save data:', error)
    }
  },

  addBill: async (bill) => {
    try {
      const res = await fetch(`${API_URL}/bills`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(bill),
      })
      return await res.json()
    } catch (error) {
      console.error('Failed to add bill:', error)
      return { success: false, error: error.message }
    }
  },

  updateBill: async (id, updates) => {
    try {
      await fetch(`${API_URL}/bills/${id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(updates),
      })
    } catch (error) {
      console.error('Failed to update bill:', error)
    }
  },

  createTab: async (table, customerName) => {
    try {
      const res = await fetch(`${API_URL}/tabs/${encodeURIComponent(table)}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ customerName }),
      })
      return await res.json()
    } catch (error) {
      console.error('Failed to create tab:', error)
      return { success: false }
    }
  },

  addToTab: async (table, item, user, customerName) => {
    try {
      const res = await fetch(`${API_URL}/tabs/${encodeURIComponent(table)}/add`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ item, user, customerName }),
      })
      return await res.json()
    } catch (error) {
      console.error('Failed to add to tab:', error)
      return { success: false }
    }
  },

  removeFromTab: async (table, index) => {
    try {
      const res = await fetch(`${API_URL}/tabs/${encodeURIComponent(table)}/remove`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ index }),
      })
      return await res.json()
    } catch (error) {
      console.error('Failed to remove from tab:', error)
      return { success: false }
    }
  },

  updateCustomerName: async (table, customerName) => {
    try {
      const res = await fetch(`${API_URL}/tabs/${encodeURIComponent(table)}/customer`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ customerName }),
      })
      return await res.json()
    } catch (error) {
      console.error('Failed to update customer name:', error)
      return { success: false }
    }
  },

  completeBill: async (table, paymentMode, user, creditName, cashAmount, qrAmount) => {
    try {
      const res = await fetch(`${API_URL}/tabs/${encodeURIComponent(table)}/complete`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ paymentMode, user, creditName, cashAmount, qrAmount }),
      })
      return await res.json()
    } catch (error) {
      console.error('Failed to complete bill:', error)
      return { success: false }
    }
  },

  cancelBill: async (table) => {
    try {
      const res = await fetch(`${API_URL}/tabs/${encodeURIComponent(table)}/cancel`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
      })
      return await res.json()
    } catch (error) {
      console.error('Failed to cancel bill:', error)
      return { success: false }
    }
  },

  // ============ USERS ============
  getUsers: async () => {
    try {
      const res = await fetch(`${API_URL}/users`)
      return await res.json()
    } catch (error) {
      console.error('Failed to fetch users:', error)
      return []
    }
  },

  addUser: async (user) => {
    try {
      const res = await fetch(`${API_URL}/users`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(user),
      })
      return await res.json()
    } catch (error) {
      console.error('Failed to add user:', error)
    }
  },

  updateUser: async (id, updates) => {
    try {
      await fetch(`${API_URL}/users/${id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(updates),
      })
    } catch (error) {
      console.error('Failed to update user:', error)
    }
  },

  deleteUser: async (id) => {
    try {
      await fetch(`${API_URL}/users/${id}`, { method: 'DELETE' })
    } catch (error) {
      console.error('Failed to delete user:', error)
    }
  },

  // secret: a staff PIN or an admin password
  login: async (secret) => {
    try {
      const res = await fetch(`${API_URL}/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ secret }),
      })
      return await res.json()
    } catch (error) {
      console.error('Failed to login:', error)
      return { success: false }
    }
  },

  // Admins: set or change password. current = existing password, or PIN if none yet
  setPassword: async (userId, current, next) => {
    try {
      const res = await fetch(`${API_URL}/users/${userId}/password`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ current, next }),
      })
      return await res.json()
    } catch (error) {
      console.error('Failed to set password:', error)
      return { success: false, message: 'Could not reach the server' }
    }
  },

  changePin: async (userId, currentPin, newPin) => {
    try {
      const res = await fetch(`${API_URL}/users/${userId}/change-pin`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ currentPin, newPin }),
      })
      return await res.json()
    } catch (error) {
      console.error('Failed to change PIN:', error)
      return { success: false, message: 'Network error' }
    }
  },


  

  // ============ SUMMARY (single source for all sales/cash/profit figures) ============
  // getSummary({ dayId: 'current' | 'latest' | id }) or getSummary({ period: 'today' | 'week' | 'month' | 'all' })
  getSummary: async (params) => {
    try {
      const qs = new URLSearchParams({ ...params, _t: Date.now() })
      const res = await fetch(`${API_URL}/summary?${qs}`)
      return await res.json()
    } catch (error) {
      console.error('Failed to fetch summary:', error)
      return { success: false, summary: null }
    }
  },

  // ============ MONTHLY SUMMARY & SETTINGS ============
  getMonths: async () => {
    try {
      const res = await fetch(`${API_URL}/months?_t=${Date.now()}`)
      return await res.json()
    } catch (error) {
      console.error('Failed to fetch months:', error)
      return { months: [] }
    }
  },

  // { month, rows: [{ date, opened, totalIn, totalOut, ... }], totals: { totalIn, totalOut, net }, complete }
  getMonth: async (ym) => {
    try {
      const res = await fetch(`${API_URL}/months/${ym}?_t=${Date.now()}`)
      return await res.json()
    } catch (error) {
      console.error('Failed to fetch month:', error)
      return { success: false }
    }
  },

  getSettings: async () => {
    try {
      const res = await fetch(`${API_URL}/settings?_t=${Date.now()}`)
      return await res.json()
    } catch (error) {
      console.error('Failed to fetch settings:', error)
      return { dailyRent: null, rentHistory: [] }
    }
  },

  // Admin only; applies from today onwards
  // Admin only; the most any one creditor may owe
  setCreditLimit: async (amount, editorId) => {
    try {
      const res = await fetch(`${API_URL}/settings/credit-limit`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ amount, editorId }),
      })
      return await res.json()
    } catch (error) {
      console.error('Failed to set credit limit:', error)
      return { success: false, message: 'Could not reach the server' }
    }
  },

  // Admin only: kind 'rent' or 'internet' (daily fixed costs); applies from today onwards
  setFixedCost: async (kind, amount, editorId) => {
    try {
      const res = await fetch(`${API_URL}/settings/${kind}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ amount, editorId }),
      })
      return await res.json()
    } catch (error) {
      console.error('Failed to set fixed cost:', error)
      return { success: false, message: 'Could not reach the server' }
    }
  },

  // { months: { 'YYYY-MM': { units, rate, amount } }, due: { month, label } | null }
  getElectricity: async () => {
    try {
      const res = await fetch(`${API_URL}/electricity?_t=${Date.now()}`)
      return await res.json()
    } catch (error) {
      console.error('Failed to fetch electricity:', error)
      return { months: {}, due: null }
    }
  },

  addElectricity: async (month, units, rate, enteredBy) => {
    try {
      const res = await fetch(`${API_URL}/electricity`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ month, units, rate, enteredBy }),
      })
      return await res.json()
    } catch (error) {
      console.error('Failed to save electricity:', error)
      return { success: false, message: 'Could not reach the server' }
    }
  },


  // Track Sales & Inventory: { from, to, menuNames: [...], inventoryIds: [...] }
  getTrackReport: async ({ from, to, menuNames, inventoryIds }) => {
    try {
      const qs = new URLSearchParams({ from, to, _t: Date.now() })
      menuNames.forEach(n => qs.append('menu', n))
      inventoryIds.forEach(id => qs.append('inventory', id))
      const res = await fetch(`${API_URL}/track?${qs}`)
      return await res.json()
    } catch (error) {
      console.error('Failed to fetch track report:', error)
      return { success: false, message: 'Could not reach the server' }
    }
  },

  // ============ DAY MANAGEMENT ============
  getDayStatus: async () => {
    console.log('[API] Fetching day status...')
    try {
      const res = await fetch(`${API_URL}/days/current?_t=${Date.now()}`)
      const data = await res.json()
      console.log('[API] Day status response:', data)
      return data
    } catch (error) {
      console.error('[API] Failed to fetch day status:', error)
      return { currentDay: null, history: [] }
    }
  },

  startDay: async (userId, userName, startingCash) => {
    console.log('[API] Starting day...', { userId, userName, startingCash })
    try {
      const res = await fetch(`${API_URL}/days/start`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ userId, userName, startingCash }),
      })
      const data = await res.json()
      console.log('[API] Start day response:', data)
      return data
    } catch (error) {
      console.error('[API] Failed to start day:', error)
      return { success: false }
    }
  },

  // The server computes the final summary, saves it on the day and emails it
  // countedCash / countedQR: what the staff counted at close, entered blind
  endDay: async (userId, userName, countedCash, countedQR) => {
    try {
      const res = await fetch(`${API_URL}/days/end`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ userId, userName, countedCash, countedQR }),
      })
      return await res.json()
    } catch (error) {
      console.error('[API] Failed to end day:', error)
      return { success: false }
    }
  },

  // entries: [{ userId, hours }]. dayId 'current' for the open day, or a closed day's id (admin only)
  saveDayWages: async (dayId, entries, editorId) => {
    try {
      const res = await fetch(`${API_URL}/days/${dayId}/wages`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ entries, editorId }),
      })
      return await res.json()
    } catch (error) {
      console.error('Failed to save hours:', error)
      return { success: false, message: 'Could not reach the server' }
    }
  },

  // ============ INVENTORY ============
  getInventory: async () => {
    try {
      const res = await fetch(`${API_URL}/inventory?_t=${Date.now()}`)
      return await res.json()
    } catch (error) {
      console.error('Failed to fetch inventory:', error)
      return { entries: [], requests: [] }
    }
  },

  // Only items from the inventory catalog; the server fills in name and unit
  addInventoryEntry: async (itemId, quantity, totalPrice, paidVia, entryUser) => {
    try {
      const res = await fetch(`${API_URL}/inventory/entries`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ itemId, quantity, totalPrice, paidVia, entryUser }),
      })
      return await res.json()
    } catch (error) {
      console.error('Failed to add inventory entry:', error)
      return { success: false, message: 'Could not reach the server' }
    }
  },

  // ============ INVENTORY CATALOG (admin-managed list of what can be restocked) ============
  getInventoryCatalog: async () => {
    try {
      const res = await fetch(`${API_URL}/inventory/catalog?_t=${Date.now()}`)
      return await res.json()
    } catch (error) {
      console.error('Failed to fetch inventory catalog:', error)
      return { categories: [], items: [] }
    }
  },

  // kind: 'categories' | 'items'. Admin only.
  addCatalogEntry: async (kind, body, editorId) => {
    try {
      const res = await fetch(`${API_URL}/inventory/catalog/${kind}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...body, editorId }),
      })
      return await res.json()
    } catch (error) {
      console.error('Failed to add to catalog:', error)
      return { success: false, message: 'Could not reach the server' }
    }
  },

  removeCatalogEntry: async (kind, id, editorId) => {
    try {
      const res = await fetch(`${API_URL}/inventory/catalog/${kind}/${encodeURIComponent(id)}?editorId=${editorId}`, { method: 'DELETE' })
      return await res.json()
    } catch (error) {
      console.error('Failed to remove from catalog:', error)
      return { success: false, message: 'Could not reach the server' }
    }
  },

  // ============ TRACKING FAVORITES ============
  getFavorites: async () => {
    try {
      const res = await fetch(`${API_URL}/favorites?_t=${Date.now()}`)
      return await res.json()
    } catch (error) {
      console.error('Failed to fetch favorites:', error)
      return { groups: [] }
    }
  },

  // Admin only: saves the whole list of favorite groups
  saveFavorites: async (groups, editorId) => {
    try {
      const res = await fetch(`${API_URL}/favorites`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ groups, editorId }),
      })
      return await res.json()
    } catch (error) {
      console.error('Failed to save favorites:', error)
      return { success: false, message: 'Could not reach the server' }
    }
  },

  // ============ MENU CATEGORIES (admin) ============
  addMenuCategory: async (name, icon, editorId) => {
    try {
      const res = await fetch(`${API_URL}/menu/categories`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name, icon, editorId }),
      })
      return await res.json()
    } catch (error) {
      console.error('Failed to add menu category:', error)
      return { success: false, message: 'Could not reach the server' }
    }
  },

  deleteMenuCategory: async (id, editorId) => {
    try {
      const res = await fetch(`${API_URL}/menu/categories/${encodeURIComponent(id)}?editorId=${editorId}`, { method: 'DELETE' })
      return await res.json()
    } catch (error) {
      console.error('Failed to delete menu category:', error)
      return { success: false, message: 'Could not reach the server' }
    }
  },

  // Admin only: undo an inventory entry made by mistake
  voidInventoryEntry: async (id, editorId) => {
    try {
      const res = await fetch(`${API_URL}/inventory/entries/${id}/void`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ editorId }),
      })
      return await res.json()
    } catch (error) {
      console.error('Failed to undo inventory entry:', error)
      return { success: false, message: 'Could not reach the server' }
    }
  },

  // ============ WAGES ============
  getWages: async () => {
    try {
      const res = await fetch(`${API_URL}/wages`)
      return await res.json()
    } catch (error) {
      console.error('Failed to fetch wages:', error)
      return { payments: [] }
    }
  },

  getWageBalances: async () => {
    try {
      const res = await fetch(`${API_URL}/wages/balances?_t=${Date.now()}`)
      return await res.json()
    } catch (error) {
      console.error('Failed to fetch wage balances:', error)
      return { success: false, balances: [] }
    }
  },

  payWages: async (userId, userName, amount, paidBy) => {
    try {
      const res = await fetch(`${API_URL}/wages/pay`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ userId, userName, amount, paidBy }),
      })
      return await res.json()
    } catch (error) {
      console.error('Failed to record wage payment:', error)
      return { success: false }
    }
  },

  // ============ QR → CASH EXCHANGES ============
  getExchanges: async () => {
    try {
      const res = await fetch(`${API_URL}/exchanges?_t=${Date.now()}`)
      return await res.json()
    } catch (error) {
      console.error('Failed to fetch exchanges:', error)
      return { exchanges: [] }
    }
  },

  addExchange: async (amount, note, recordedBy) => {
    try {
      const res = await fetch(`${API_URL}/exchanges`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ amount, note, recordedBy }),
      })
      return await res.json()
    } catch (error) {
      console.error('Failed to record exchange:', error)
      return { success: false, message: 'Could not reach the server' }
    }
  },

  voidExchange: async (id, editorId) => {
    try {
      const res = await fetch(`${API_URL}/exchanges/${id}/void`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ editorId }),
      })
      return await res.json()
    } catch (error) {
      console.error('Failed to undo exchange:', error)
      return { success: false, message: 'Could not reach the server' }
    }
  },

  // ============ CREDITORS ============
  // Each creditor comes with their current `balance`
  getCreditors: async () => {
    try {
      const res = await fetch(`${API_URL}/creditors?_t=${Date.now()}`)
      return await res.json()
    } catch (error) {
      console.error('Failed to fetch creditors:', error)
      return { creditors: [] }
    }
  },

  // { creditor, balance, openBills, settledBills, payments }
  getCreditorAccount: async (id) => {
    try {
      const res = await fetch(`${API_URL}/creditors/${id}/account?_t=${Date.now()}`)
      return await res.json()
    } catch (error) {
      console.error('Failed to fetch creditor account:', error)
      return { success: false, message: 'Could not reach the server' }
    }
  },

  addCreditor: async (name, phone, notes, createdBy) => {
    try {
      const res = await fetch(`${API_URL}/creditors`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name, phone, notes, createdBy }),
      })
      return await res.json()
    } catch (error) {
      console.error('Failed to add creditor:', error)
      return { success: false, message: 'Could not reach the server' }
    }
  },

  updateCreditor: async (id, updates) => {
    try {
      const res = await fetch(`${API_URL}/creditors/${id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(updates),
      })
      return await res.json()
    } catch (error) {
      console.error('Failed to update creditor:', error)
      return { success: false, message: 'Could not reach the server' }
    }
  },

  // Admin only; the server refuses while the creditor still owes money
  removeCreditor: async (id, editorId) => {
    try {
      const res = await fetch(`${API_URL}/creditors/${id}?editorId=${editorId}`, { method: 'DELETE' })
      return await res.json()
    } catch (error) {
      console.error('Failed to remove creditor:', error)
      return { success: false, message: 'Could not reach the server' }
    }
  },

  // One repayment ("Rs 600 cash"), applied to the oldest unpaid bills first
  addCreditorPayment: async (creditorId, amount, method, recordedBy) => {
    try {
      const res = await fetch(`${API_URL}/creditors/${creditorId}/payments`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ amount, method, recordedBy }),
      })
      return await res.json()
    } catch (error) {
      console.error('Failed to record payment:', error)
      return { success: false, message: 'Could not reach the server' }
    }
  },

  // ============ CREDIT LOGS ============
  getCreditLogs: async () => {
    try {
      // Get recent logs (today + yesterday)
      const res = await fetch(`${API_URL}/credit-logs/recent?_t=${Date.now()}`)
      return await res.json()
    } catch (error) {
      console.error('Failed to fetch credit logs:', error)
      return { logs: [] }
    }
  },

  // Admin notifications: { count, since } of creditor activity by others since this user last looked
  getUnseenCreditActivity: async (userId) => {
    try {
      const res = await fetch(`${API_URL}/credit-logs/unseen?userId=${userId}&_t=${Date.now()}`)
      return await res.json()
    } catch (error) {
      console.error('Failed to fetch unseen credit activity:', error)
      return { count: 0, since: null }
    }
  },

  markCreditActivitySeen: async (userId) => {
    try {
      await fetch(`${API_URL}/credit-logs/seen`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ userId }),
      })
    } catch (error) {
      console.error('Failed to mark credit activity seen:', error)
    }
  },

  getAllCreditLogs: async (days) => {
    try {
      const url = days 
        ? `${API_URL}/credit-logs?days=${days}&_t=${Date.now()}`
        : `${API_URL}/credit-logs?_t=${Date.now()}`
      const res = await fetch(url)
      return await res.json()
    } catch (error) {
      console.error('Failed to fetch all credit logs:', error)
      return { logs: [] }
    }
  },

  // ============ EMAIL OUTBOX ============
  // Day-end / monthly emails not sent yet: { pending: [{ id, kind, label, lastError, ... }] }
  getPendingEmails: async () => {
    try {
      const res = await fetch(`${API_URL}/emails/pending?_t=${Date.now()}`)
      return await res.json()
    } catch (error) {
      console.error('Failed to fetch pending emails:', error)
      return { pending: [] }
    }
  },

  // Try to send them now. The server waits up to 20 seconds; this gives up a little later
  // in case the server itself can't be reached. { success, pending }
  sendPendingEmails: async () => {
    const abort = new AbortController()
    const timer = setTimeout(() => abort.abort(), 30_000)
    try {
      const res = await fetch(`${API_URL}/emails/send`, { method: 'POST', signal: abort.signal })
      return await res.json()
    } catch (error) {
      console.error('Failed to send pending emails:', error)
      return { success: false, pending: null, message: 'Could not reach the POS server' }
    } finally {
      clearTimeout(timer)
    }
  },

  // ============ EMAIL RECIPIENTS ============
  getEmailRecipients: async () => {
    try {
      const res = await fetch(`${API_URL}/email-recipients`)
      return await res.json()
    } catch (error) {
      console.error('Failed to fetch email recipients:', error)
      return { recipients: [] }
    }
  },

  addEmailRecipient: async (email) => {
    try {
      const res = await fetch(`${API_URL}/email-recipients`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email }),
      })
      return await res.json()
    } catch (error) {
      console.error('Failed to add email recipient:', error)
      return { success: false }
    }
  },

  deleteEmailRecipient: async (email) => {
    try {
      const res = await fetch(`${API_URL}/email-recipients/${encodeURIComponent(email)}`, {
        method: 'DELETE',
      })
      return await res.json()
    } catch (error) {
      console.error('Failed to delete email recipient:', error)
      return { success: false }
    }
  },
  getMenu: async () => {
  try {
    const res = await fetch(`${API_URL}/menu`)
    return await res.json()
  } catch (error) {
    console.error('Failed to fetch menu:', error)
    return { items: [] }
  }
},

addMenuItem: async (item) => {
  try {
    const res = await fetch(`${API_URL}/menu`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(item),
    })
    return await res.json()
  } catch (error) {
    console.error('Failed to add menu item:', error)
    return { success: false }
  }
},

updateMenuItem: async (originalName, updates) => {
  try {
    const res = await fetch(`${API_URL}/menu/${encodeURIComponent(originalName)}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(updates),
    })
    return await res.json()
  } catch (error) {
    console.error('Failed to update menu item:', error)
    return { success: false }
  }
},

deleteMenuItem: async (itemName) => {
  try {
    const res = await fetch(`${API_URL}/menu/${encodeURIComponent(itemName)}`, {
      method: 'DELETE',
    })
    return await res.json()
  } catch (error) {
    console.error('Failed to delete menu item:', error)
    return { success: false }
  }
},
}