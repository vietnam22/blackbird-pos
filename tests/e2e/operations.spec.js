import { test, expect } from '@playwright/test'
import { resetData, readData, login, enterPin, startDay, openTable, addItem, payWith, passElectricityIfAsked, endDayViaApi, PIN, confirmEmailSent } from './helpers.js'

const api = 'http://localhost:3199/api'

test.beforeEach(() => resetData())

// Close the open day through the screens (no shifts), counting what we're told
const closeDay = async (page, pin, cash, qr = '0') => {
  await page.getByRole('button', { name: /Day Active/ }).click()
  await page.getByRole('button', { name: 'End Day & Close Shop' }).click()
  await page.getByRole('button', { name: 'Next' }).click()
  await passElectricityIfAsked(page)
  await page.getByPlaceholder('Count the drawer').fill(cash)
  await page.getByPlaceholder('Check the QR app').fill(qr)
  await page.getByRole('button', { name: 'Next' }).click()
  await page.getByPlaceholder(/Enter (PIN|password)/).fill(pin)
  await page.getByRole('button', { name: 'Confirm' }).click()
  await expect(page.getByText('Day Closed Successfully')).toBeVisible()
}

test('close, reopen the same day, sell more, close again: the second close covers the whole day', async ({ page }) => {
  await login(page, PIN.sandhya)
  await startDay(page, PIN.sandhya, '1000')
  await openTable(page, 'Table 1')
  await addItem(page, 'Espresso') // 90
  await page.getByRole('button', { name: /^Pay Now/ }).click()
  await payWith(page, '💵 Cash')
  await closeDay(page, PIN.sandhya, '1090')
  await confirmEmailSent(page)
  await page.getByRole('button', { name: 'Close', exact: true }).click()

  // Same date: the button reopens today instead of starting a new day, no cash count
  await page.getByRole('button', { name: /Day Closed/ }).click()
  await expect(page.getByRole('button', { name: 'Start Day & Open Shop' })).toHaveCount(0)
  await page.getByRole('button', { name: 'Reopen Today' }).click()
  await page.getByPlaceholder('Enter PIN').fill(PIN.sandhya)
  await page.getByRole('button', { name: 'Confirm' }).click()
  await expect(page.getByRole('button', { name: /Day Active/ })).toBeVisible()

  await openTable(page, 'Table 2')
  await addItem(page, 'Doppio') // 130
  await page.getByRole('button', { name: /^Pay Now/ }).click()
  await payWith(page, '📱 QR')
  await closeDay(page, PIN.sandhya, '1090', '130')
  await expect(page.getByText('Rs. 220')).toBeVisible() // total sales for the whole day

  const days = readData('days.json')
  expect(days.history).toHaveLength(1) // still one day for the date
  expect(days.history[0].closes).toHaveLength(1)
  expect(days.history[0].summary).toMatchObject({ totalSales: 220, expectedCash: 1090, expectedQR: 130, billCount: 2 })
})

test('tables: remove one with −, transfer to another table, cancel an order', async ({ page }) => {
  await login(page, PIN.sandhya)
  await startDay(page, PIN.sandhya)
  await openTable(page, 'Table 5')
  await addItem(page, 'Espresso')
  await page.getByRole('button', { name: 'Add one more Espresso' }).click()
  await page.getByRole('button', { name: 'Remove one Espresso' }).click()
  await expect(page.getByText('x2')).toHaveCount(0)
  expect(readData('bills.json').openTabs['Table 5'].items).toHaveLength(1)

  // Move the order to Table 6
  await page.getByRole('button', { name: '↔ Transfer' }).click()
  await page.getByRole('button', { name: 'Table 6', exact: true }).click()
  let tabs = readData('bills.json').openTabs
  await expect.poll(() => Object.keys(readData('bills.json').openTabs)).toEqual(['Table 6'])
  tabs = readData('bills.json').openTabs
  expect(tabs['Table 6'].items[0].name).toBe('Espresso')

  // Cancel it
  await openTable(page, 'Table 6')
  await page.getByRole('button', { name: 'Cancel Order' }).click()
  await page.getByRole('button', { name: 'Yes, Cancel' }).click()
  await expect.poll(() => Object.keys(readData('bills.json').openTabs)).toEqual([])
  expect(readData('bills.json').completedBills).toHaveLength(0)
})

test('admin adds a menu category and item; staff can sell it straight away', async ({ page }) => {
  await login(page, PIN.admin)
  await page.getByRole('button', { name: '⚙️ Admin' }).click()
  await page.getByRole('button', { name: '⚙️ Settings' }).click()
  await page.getByRole('button', { name: /^🍽️\s*Menu/ }).click()
  await page.getByRole('button', { name: '🗂️ Categories' }).click()
  await page.getByPlaceholder('New category name').fill('Desserts')
  await page.getByPlaceholder('🥐').fill('🍰')
  await page.getByRole('button', { name: 'Add', exact: true }).click()
  await page.getByRole('button', { name: '+ Add Item' }).click()
  await page.getByPlaceholder('e.g., Caramel Latte').fill('Brownie')
  await page.locator('select').last().selectOption('desserts')
  await page.getByPlaceholder('0').last().fill('150')
  await page.getByRole('button', { name: 'Add Item', exact: true }).click()
  await expect.poll(() => readData('menu.json').items.some(i => i.name === 'Brownie' && i.category === 'desserts' && i.price === 150)).toBe(true)
  // A category with items can't be deleted
  await expect(page.getByRole('button', { name: 'Delete' }).last()).toBeDisabled()

  await page.getByRole('button', { name: '← Back' }).click()
  await page.getByRole('button', { name: 'Logout' }).click()
  await enterPin(page, PIN.sandhya)
  await startDay(page, PIN.sandhya)
  await openTable(page, 'Table 1')
  await page.getByRole('button', { name: /Desserts/ }).click()
  await page.getByRole('button', { name: /^Brownie\s*Rs\. 150/ }).click()
  await page.getByRole('button', { name: /^Pay Now/ }).click()
  await payWith(page, '💵 Cash')
  expect(readData('bills.json').completedBills[0]).toMatchObject({ total: 150 })
})

test('wages: shifts at close → My Hours; admin corrects; admin pays wages', async ({ page, request }) => {
  await login(page, PIN.sandhya)
  await startDay(page, PIN.sandhya)
  await page.getByRole('button', { name: /Day Active/ }).click()
  await page.getByRole('button', { name: 'End Day & Close Shop' }).click()
  await page.getByRole('button', { name: '+ Add shift' }).first().click()
  await page.getByLabel('Sandhya shift 1 start').selectOption('07:00')
  await page.getByLabel('Sandhya shift 1 end').selectOption('12:00')
  await page.getByRole('button', { name: '+ Add shift' }).first().click()
  await page.getByLabel('Sandhya shift 2 start').selectOption('17:00')
  await page.getByLabel('Sandhya shift 2 end').selectOption('21:00')
  await page.getByRole('button', { name: 'Next' }).click()
  await passElectricityIfAsked(page)
  await page.getByPlaceholder('Count the drawer').fill('1000')
  await page.getByPlaceholder('Check the QR app').fill('0')
  await page.getByRole('button', { name: 'Next' }).click()
  await page.getByPlaceholder('Enter PIN').fill(PIN.sandhya)
  await page.getByRole('button', { name: 'Confirm' }).click()
  await confirmEmailSent(page)
  await page.getByRole('button', { name: 'Close', exact: true }).click()

  // Staff sees their own shifts and what they're owed (9h × 70 = 630)
  await page.getByRole('button', { name: '👤 My Hours' }).click()
  await expect(page.getByText('7:00 AM–12:00 PM, 5:00 PM–9:00 PM')).toBeVisible()
  await expect(page.getByText(/Still to be paid: Rs\. 630/)).toBeVisible()

  // Admin trims the evening shift to 5–8 PM (8h → 560)
  await page.getByRole('button', { name: '← Back' }).click()
  await page.getByRole('button', { name: 'Logout' }).click()
  await enterPin(page, PIN.admin)
  await page.getByRole('button', { name: '⚙️ Admin' }).click()
  await page.getByRole('button', { name: '📅 History' }).click()
  await page.getByRole('button', { name: '📊 Daily Summary' }).click()
  await page.locator('button', { hasText: 'in Rs.' }).first().click()
  await page.getByRole('button', { name: '👥 Staff Shifts' }).click()
  await page.getByLabel('Sandhya shift 2 end').selectOption('20:00')
  await page.getByRole('button', { name: 'Save shifts' }).click()
  await expect(page.getByText(/Originally 7:00 AM–12:00 PM, 5:00 PM–9:00 PM \(9h\)/)).toBeVisible()
  expect(readData('days.json').history[0].summary.totalWages).toBe(560)

  // Users tab: owed 560 → pay it
  await page.getByRole('button', { name: '👥 Users' }).click()
  const sandhyaRow = page.locator('div', { hasText: /^Sandhya/ }).filter({ has: page.getByRole('button', { name: 'Pay' }) }).last()
  await expect(page.getByText('Pending: Rs.560')).toBeVisible()
  await sandhyaRow.getByRole('button', { name: 'Pay' }).click()
  await page.getByRole('button', { name: 'Record Payment' }).click()
  await expect.poll(async () => (await (await request.get(`${api}/wages/balances`)).json()).balances.find(b => b.userId === 2).pending).toBe(0)
})

test('creditors screen: add (phone checked), staff cannot remove, admin removes at zero, badge for admin', async ({ page, request }) => {
  await login(page, PIN.sandhya)
  await startDay(page, PIN.sandhya)
  await page.getByRole('button', { name: /Creditors/ }).click()
  await page.getByRole('button', { name: '+ Add Creditor' }).click()
  await page.getByPlaceholder('Customer name').fill('Gita')
  await page.getByPlaceholder('98XXXXXXXX').fill('98123')
  await expect(page.getByRole('button', { name: 'Add', exact: true })).toBeDisabled()
  await page.getByPlaceholder('98XXXXXXXX').fill('9812345678')
  await page.getByRole('button', { name: 'Add', exact: true }).click()
  await page.getByRole('button', { name: /Gita/ }).click()
  await expect(page.getByRole('button', { name: 'Remove creditor' })).toHaveCount(0) // staff
  await page.getByRole('button', { name: '← Back' }).click()
  await page.getByRole('button', { name: '← Back' }).click()

  // Admin sees the badge for Sandhya's activity, and can remove Gita (owes nothing)
  await page.getByRole('button', { name: 'Logout' }).click()
  await enterPin(page, PIN.admin)
  await expect(page.getByRole('button', { name: /Creditors/ })).toContainText('1')
  await page.getByRole('button', { name: /Creditors/ }).click()
  await expect(page.getByText(/new creditor movement/)).toBeVisible()
  await page.getByRole('button', { name: /Gita/ }).click()
  await page.getByRole('button', { name: 'Remove creditor' }).click()
  await page.getByRole('button', { name: 'Yes, remove' }).click()
  await expect(page.getByText('Gita removed')).toBeVisible()
  const list = await (await request.get(`${api}/creditors`)).json()
  expect(list.creditors).toHaveLength(0)
})

test('month rollover: closed days count fixed costs; first close of a new month sends last month', async ({ request }) => {
  const fs = await import('fs')
  // Last month's final two dates, worked out from today (shop time, UTC+5:45)
  const now = new Date(Date.now() + 345 * 60000)
  const lastOfPrev = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 0))
  const iso = (d) => d.toISOString().slice(0, 10)
  const d2 = iso(lastOfPrev)
  const d1 = iso(new Date(lastOfPrev.getTime() - 86400000))
  const ym = d2.slice(0, 7)

  // Books start on d1. d1 was opened and closed; d2 (the month's last date) was closed.
  fs.writeFileSync('tests/e2e/.data/settings.json', JSON.stringify({ ...readData('settings.json'), startDate: d1 }))
  fs.writeFileSync('tests/e2e/.data/electricity.json', JSON.stringify({ months: { [ym]: { units: 100, rate: 10, amount: 1000, enteredBy: 'Admin' } } }))
  fs.writeFileSync('tests/e2e/.data/days.json', JSON.stringify({
    currentDay: null,
    history: [{ id: 5, startedAt: `${d1}T02:00:00.000Z`, endedAt: `${d1}T15:00:00.000Z`, startingCash: 0, wages: [],
      summary: { totalSales: 5000, totalIn: 5000, totalOut: 1200, rent: 730 } }],
  }))
  const month = await (await request.get(`${api}/months/${ym}`)).json()
  expect(month.rows.map(r => [r.date, r.totalIn, r.totalOut])).toEqual([
    [d1, 5000, 1200],
    [d2, 0, 730 + 1000], // closed: rent + internet, plus the month's electricity on its last date
  ])
  expect(month.totals.net).toBe(5000 - 1200 - 1730)

  // A day in the current month, closed: last month's full email goes out (once)
  await request.post(`${api}/days/start`, { data: { userId: 2, userName: 'Sandhya', startingCash: 0 } })
  await endDayViaApi(request, { userId: 2, userName: 'Sandhya', countedCash: 0, countedQR: 0 })
  expect(readData('settings.json').monthlyEmailsSent || []).toContain(ym)
  await request.post(`${api}/days/start`, { data: { userId: 2, userName: 'Sandhya', startingCash: 0 } }) // reopen
  await endDayViaApi(request, { userId: 2, userName: 'Sandhya', countedCash: 0, countedQR: 0 })
  expect((readData('settings.json').monthlyEmailsSent || []).filter(m => m === ym)).toHaveLength(1)
})
