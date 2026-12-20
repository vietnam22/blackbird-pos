import { test, expect } from '@playwright/test'
import fs from 'fs'
import path from 'path'
import { resetData, readData, login, startDay, passElectricityIfAsked, shot, PIN, confirmEmailSent } from './helpers.js'

const api = 'http://localhost:3199/api'
const rs = (n) => `Rs. ${(n || 0).toLocaleString()}`

test.beforeEach(() => resetData())

// The day-end email and Admin → History must show the same figures: both come from the
// one summary saved when the day closes. This builds a busy day with every kind of money
// movement, closes it through the screens, and compares the email (saved to the outbox
// in test mode) with what history shows.
test('the day-end email and history show the same figures', async ({ page, request }) => {
  await login(page, PIN.admin)
  await startDay(page, PIN.admin, '2000')

  const post = (url, data) => request.post(`${api}${url}`, { data })
  const sell = async (table, items, payment) => {
    for (const [name, price, category] of items) await post(`/tabs/${encodeURIComponent(table)}/add`, { item: { name, price, category }, user: 'Admin' })
    const total = items.reduce((s, i) => s + i[1], 0)
    const res = await (await post('/bills', { id: Date.now() + Math.random(), table, clientTotal: total, ...payment, createdBy: 'Admin' })).json()
    expect(res.success).toBe(true)
  }
  const { creditor } = await (await post('/creditors', { name: 'Hari', phone: '9841111111', createdBy: 'Admin' })).json()
  await sell('Table 1', [['Iced Latte', 220, 'coffee'], ['Iced Latte', 220, 'coffee']], { paymentMode: 'cash' })
  await sell('Table 2', [['Momo', 200, 'kitchen']], { paymentMode: 'qr' })
  await sell('Table 3', [['Flat White', 180, 'coffee'], ['Muffin', 90, 'bakery']], { paymentMode: 'cash_qr', cashAmount: 100, qrAmount: 170 })
  await sell('Table 4', [['Momo', 200, 'kitchen'], ['Surya Red', 30, 'smoke']], { paymentMode: 'partial', creditorId: creditor.id, partialPayment: { cashAmount: 80, qrAmount: 0, creditAmount: 150 } })
  await post(`/creditors/${creditor.id}/payments`, { amount: 50, method: 'qr', recordedBy: 'Admin' })
  await post('/inventory/catalog/categories', { name: 'Dairy', editorId: 1 })
  const { item: milk } = await (await post('/inventory/catalog/items', { name: 'Milk', categoryId: 'dairy', unit: 'L', editorId: 1 })).json()
  await post('/inventory/entries', { itemId: milk.id, quantity: 4, totalPrice: 480, paidVia: 'cash', entryUser: 'Admin' })
  await post('/exchanges', { amount: 300, note: 'Ram dai', recordedBy: 'Admin' })

  // Close through the screens: one shift, blind count a little short
  await page.reload()
  await page.getByRole('button', { name: '🔒 Admin login' }).click()
  await page.getByLabel('Admin password').fill(PIN.admin)
  await page.getByRole('button', { name: 'Log in' }).click()
  await page.getByRole('button', { name: /Day Active/ }).click()
  await page.getByRole('button', { name: 'End Day & Close Shop' }).click()
  await page.getByRole('button', { name: '+ Add shift' }).first().click()
  await page.getByLabel('Sandhya shift 1 start').selectOption('07:00')
  await page.getByLabel('Sandhya shift 1 end').selectOption('15:30')
  await page.getByRole('button', { name: 'Next' }).click()
  await passElectricityIfAsked(page)
  await page.getByPlaceholder('Count the drawer').fill('1830')
  await page.getByPlaceholder('Check the QR app').fill('720')
  await page.getByRole('button', { name: 'Next' }).click()
  await page.getByPlaceholder('Enter password').fill(PIN.admin)
  await page.getByRole('button', { name: 'Confirm' }).click()
  await expect(page.getByText('Day Closed Successfully')).toBeVisible()
  await expect(page.getByText('4 bills')).toBeVisible() // bill count on the closed screen

  // History (what Admin → History shows) vs the email that went out
  const day = readData('days.json').history[0]
  const history = (await (await request.get(`${api}/summary?dayId=${day.id}`)).json()).summary
  const outbox = path.resolve(`tests/e2e/.data/outbox/day-end-${day.id}.json`)
  const email = JSON.parse(fs.readFileSync(outbox, 'utf8'))

  // 1. The email was built from exactly the saved summary
  const { creditActivity: _a, ...emailSummary } = email.summary
  const { creditActivity: _b, ...historySummary } = history
  for (const key of Object.keys(historySummary)) {
    expect(emailSummary[key], `email.${key} should equal history.${key}`).toEqual(historySummary[key])
  }

  // 2. Every headline figure history shows appears in the email as sent
  for (const n of [history.totalIn, history.totalOut, history.expectedCash, history.countedCash, history.expectedQR,
                   history.countedQR, history.inventoryTotal, history.totalWages, history.fixedCosts.rent, history.fixedCosts.internet]) {
    expect(email.html).toContain(rs(n))
  }
  expect(email.html).toContain(`Short`)
  // Number of bills, in the Total In box and both Total Sales lines
  expect(history.billCount).toBe(4)
  expect(email.html.split(`${history.billCount} bills`).length - 1).toBe(3)
  expect(email.html).toContain(rs(Math.abs(history.cashDifference)))
  // The email shows how expected cash and QR were reached, line by line
  const esc = (t) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const emailLine = (label, amount) =>
    expect(email.html, `email line "${label}"`).toMatch(new RegExp(`<span>${esc(label)}[^<]*</span><span[^>]*>${esc(rs(amount))}</span>`))
  for (const [label, amount] of [['Opening cash', 2000], ['+ Sales in cash', 620], ['+ Credit repaid in cash', 0],
                                 ['− Inventory bought with cash', 480], ['− Exchanges', 300], ['= Expected cash', 1840],
                                 ['+ Sales by QR', 370], ['+ Credit repaid by QR', 50], ['+ Exchanges', 300], ['= Expected QR', 720]]) {
    emailLine(label, amount)
  }
  const emailPage = await page.context().newPage()
  await emailPage.setContent(email.html)
  await shot(emailPage, '24-email-cash-breakdown')
  await emailPage.close()

  // 3. And the figures are what this day actually was
  expect(history.totalSales).toBe(440 + 200 + 270 + 230)
  expect(history.expectedCash).toBe(2000 + 440 + 100 + 80 - 480 - 300)        // 1840
  expect(history.expectedQR).toBe(200 + 170 + 50 + 300)                        // 720
  expect(history.creditGiven).toBe(150)
  expect(history.totalWages).toBe(Math.round(8.5 * 70))                         // 595

  // 4. The History screen shows the same Total Out, and so does the month
  await confirmEmailSent(page)
  await page.getByRole('button', { name: 'Close', exact: true }).click()
  await page.getByRole('button', { name: '⚙️ Admin' }).click()
  await page.getByRole('button', { name: '📅 History' }).click()
  await page.getByRole('button', { name: '📊 Daily Summary' }).click()
  await page.locator('button', { hasText: 'in Rs.' }).first().click()
  await expect(page.getByText('TOTAL OUT', { exact: true }).locator('..')).toContainText(rs(history.totalOut))
  await expect(page.getByText('TOTAL IN', { exact: true }).locator('..')).toContainText('4 bills')

  // Cash breakdown adds up to the expected cash: 2000 + 620 + 0 − 480 − 300 = 1840
  const breakdown = page.getByText('💵 Cash breakdown').locator('..')
  for (const [label, amount] of [['Opening cash', 2000], ['+ Sales in cash', 620], ['+ Credit repaid in cash', 0],
                                 ['− Inventory bought with cash', 480], ['− Exchanges', 300], ['= Expected cash', 1840],
                                 ['Counted at close', 1830], ['Short', 10]]) {
    await expect(breakdown.locator('div', { hasText: label }).last()).toContainText(rs(amount))
  }
  // QR breakdown: 370 sales + 50 credit repaid + 300 exchanges = 720, counted 720
  const qr = page.getByText('📱 QR breakdown').locator('..')
  for (const [label, amount] of [['+ Sales by QR', 370], ['+ Credit repaid by QR', 50], ['+ Exchanges', 300], ['= Expected QR', 720], ['Counted at close', 720]]) {
    await expect(qr.locator('div', { hasText: label }).last()).toContainText(rs(amount))
  }
  await expect(qr).toContainText('Matches')
  await shot(page, '23-cash-breakdown')

  // Bills → QR / Cash: every line behind the expected figures, adding up to them
  const trail = (await (await request.get(`${api}/summary?dayId=${day.id}`)).json()).trail
  expect(trail.qr.reduce((t, l) => t + l.amount, 0)).toBe(history.expectedQR)
  expect(trail.cash.reduce((t, l) => t + l.amount, 0)).toBe(history.expectedCash)
  expect(trail.qr.map(l => l.kind).sort()).toEqual(['bill', 'bill', 'credit', 'exchange'])
  await page.getByRole('button', { name: /^🧾 Bills/ }).click()
  await page.getByRole('button', { name: /^📱 QR \(4\)/ }).click()
  await expect(page.getByText('Credit repaid · Hari')).toBeVisible()
  await expect(page.getByText(/part of a Rs\. \d+ bill/).first()).toBeVisible() // split / credit + QR bills
  await expect(page.getByText('These lines add up to')).toHaveCount(0)
  const lines = page.locator('button[aria-pressed]')
  await expect(lines).toHaveCount(4)
  await lines.nth(0).click()
  await expect(lines.nth(0)).toHaveAttribute('aria-pressed', 'true')
  await expect(page.getByText('1 of 4')).toBeVisible()
  await shot(page, '25-qr-one-by-one')
  await page.getByRole('button', { name: /^💵 Cash \(/ }).click()
  await expect(page.getByText('Opening cash')).toBeVisible()
  await expect(page.getByText(/^Inventory · Milk/)).toBeVisible()
  await expect(page.getByText('These lines add up to')).toHaveCount(0)
  await page.getByRole('button', { name: /^All bills/ }).click()
  await expect(page.getByText('Table 4').first()).toBeVisible()
  const months = (await (await request.get(`${api}/months`)).json()).months
  const month = await (await request.get(`${api}/months/${months.at(-1)}`)).json()
  expect(month.rows.find(r => r.opened).totalOut).toBe(history.totalOut)
})
