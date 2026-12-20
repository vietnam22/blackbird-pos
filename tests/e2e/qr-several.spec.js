import { test, expect } from '@playwright/test'
import { resetData, readData, login, startDay, openTable, addItem, PIN, shot } from './helpers.js'

// Two friends share a Rs 230 bill: one sends 100 by QR, the other 130. Staff record
// one QR bill with two QR payments, and History → Bills → QR lists them separately.
test.beforeEach(() => resetData())

test('one bill paid by two QR payments shows as two QR lines in history', async ({ page, request }) => {
  await login(page, PIN.sandhya)
  await startDay(page, PIN.sandhya)
  await openTable(page, 'Table 1')
  await addItem(page, 'Latte (Ice)') // 210
  await page.getByRole('button', { name: /^Pay Now/ }).click()
  await page.getByRole('button', { name: '📱 QR' }).click()
  const confirm = page.getByRole('button', { name: /^Confirm (Settlement|Sale)$/ })
  await expect(confirm).toBeEnabled() // one QR payment is the default

  await page.getByRole('button', { name: 'Several QR payments' }).click()
  await expect(confirm).toBeDisabled()
  await page.getByLabel('QR payment 1').fill('100')
  await expect(page.getByText('Rs. 110 still to enter')).toBeVisible()
  await page.getByRole('button', { name: 'Rs. 110 (the rest)' }).click()
  await expect(page.getByLabel('QR payment 2')).toHaveValue('110')
  await expect(page.getByText('Rs. 100 + Rs. 110 = Rs. 210 of Rs. 210 ✔')).toBeVisible()
  await expect(confirm).toBeEnabled()

  // A third payment, then too much, then fix it
  await page.getByRole('button', { name: '+ Another payment' }).click()
  await expect(confirm).toBeDisabled() // empty payment 3
  await page.getByLabel('QR payment 3').fill('50')
  await expect(page.getByText('Rs. 50 too much')).toBeVisible()
  await page.getByLabel('QR payment 2').fill('60')
  await expect(page.getByText('Rs. 100 + Rs. 60 + Rs. 50 = Rs. 210 of Rs. 210 ✔')).toBeVisible()
  await shot(page, 'qr-several-01-pay-screen')
  await confirm.click()
  await expect(page.getByText('QR in 3 payments: Rs. 100 + Rs. 60 + Rs. 50')).toBeVisible()
  await page.getByRole('button', { name: 'OK' }).click()
  await expect(page.getByText(/Today: 1 bills • Rs\. 210/)).toBeVisible()

  const bill = readData('bills.json').completedBills.at(-1)
  expect(bill).toMatchObject({ paymentMode: 'qr', total: 210, qrPayments: [100, 60, 50] })

  // The server refuses payments that don't add up
  const api = 'http://localhost:3199/api'
  await request.post(`${api}/tabs/${encodeURIComponent('Table 2')}/add`, { data: { item: { name: 'Espresso', price: 90, category: 'coffee' }, user: 'Sandhya' } })
  const bad = await (await request.post(`${api}/bills`, { data: { id: Date.now(), table: 'Table 2', clientTotal: 90, paymentMode: 'qr', qrPayments: [50, 30], createdBy: 'Sandhya' } })).json()
  expect(bad.success).toBe(false)
  expect(bad.error).toMatch(/add up/)

  // History → Bills → QR: three lines, adding up to the expected QR
  await page.getByRole('button', { name: 'Logout' }).click()
  await page.getByRole('button', { name: '🔒 Admin login' }).click()
  await page.getByLabel('Admin password').fill(PIN.admin)
  await page.getByRole('button', { name: 'Log in' }).click()
  await page.getByRole('button', { name: '⚙️ Admin' }).click()
  await page.getByRole('button', { name: '📅 History' }).click()
  await page.getByRole('button', { name: '📊 Daily Summary' }).click()
  await page.locator('button', { hasText: 'OPEN' }).first().click() // today's day, still open
  await page.getByRole('button', { name: /^🧾 Bills/ }).click()
  await expect(page.getByText('QR in 3 payments: Rs. 100 + Rs. 60 + Rs. 50')).toBeVisible()
  await page.getByRole('button', { name: /^📱 QR \(3\)/ }).click()
  for (const [n, amount] of [[1, 100], [2, 60], [3, 50]]) {
    const line = page.locator('button[aria-pressed]').filter({ hasText: `QR payment ${n} of 3` })
    await expect(line).toContainText(`Rs. ${amount}`)
    await expect(line).toContainText('part of a Rs. 210 bill')
  }
  await expect(page.getByText('These lines add up to')).toHaveCount(0)
  await shot(page, 'qr-several-02-history')
})
