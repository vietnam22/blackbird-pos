import { test, expect } from '@playwright/test'
import { resetData, readData, login, enterPin, openTable, addItem, shot, PIN } from './helpers.js'

test.beforeEach(() => resetData())

const api = 'http://localhost:3199/api'

test('credit limit: no one can owe more than the limit; admin changes it under Settings', async ({ page, request }) => {
  // Hari already owes Rs 2,800 (limit Rs 3,000)
  await request.post(`${api}/days/start`, { data: { userId: 1, userName: 'Admin', startingCash: 0 } })
  const { creditor } = await (await request.post(`${api}/creditors`, { data: { name: 'Hari', phone: '9841111111', createdBy: 'Admin' } })).json()
  await request.post(`${api}/tabs/Table%208/add`, { data: { item: { name: 'Big order', price: 2800, category: 'kitchen' }, user: 'Admin' } })
  await request.post(`${api}/bills`, { data: { id: 1, table: 'Table 8', clientTotal: 2800, paymentMode: 'credit', creditorId: creditor.id } })

  // The server refuses going over, whatever the screen does
  await request.post(`${api}/tabs/Table%208/add`, { data: { item: { name: 'Tea', price: 300, category: 'tea' }, user: 'Admin' } })
  const refused = await (await request.post(`${api}/bills`, { data: { id: 2, table: 'Table 8', clientTotal: 300, paymentMode: 'credit', creditorId: creditor.id } })).json()
  expect(refused.error).toContain('at most Rs. 200 more')
  await request.post(`${api}/tabs/Table%208/cancel`)

  // The pay screen says so and blocks Confirm
  await login(page, PIN.sandhya)
  await openTable(page, 'Table 1')
  await addItem(page, 'Mocha (Hot)') // 190 → fits (room 200)
  await page.getByRole('button', { name: 'Add one more Mocha (Hot)' }).click() // 380 → too much
  await page.getByRole('button', { name: /^Pay Now/ }).click()
  await page.getByRole('button', { name: '📝 Credit', exact: true }).click()
  await page.getByPlaceholder('Search or add creditor...').fill('Hari')
  await page.getByText('Hari', { exact: true }).click()
  await expect(page.getByText(/Over the Rs\. 3,000 credit limit\. Hari can take at most Rs\. 200 more/)).toBeVisible()
  await expect(page.getByRole('button', { name: 'Confirm Settlement' })).toBeDisabled()
  await shot(page, '14-credit-limit')

  // Credit + cash: Rs 180 cash, Rs 200 credit is fine
  await page.getByRole('button', { name: '📝 Credit + 💵/📱' }).click() // Hari stays selected
  const inputs = page.locator('input[inputmode="numeric"]')
  await inputs.nth(0).fill('180')
  await expect(inputs.nth(2)).toHaveValue('200')
  await expect(page.getByText(/Can take up to Rs\. 200 more/)).toBeVisible()
  await page.getByRole('button', { name: 'Confirm Settlement' }).click()
  await page.getByRole('button', { name: 'OK' }).click()
  await expect(page.getByRole('button', { name: /Day Active/ })).toBeVisible()

  // Admin → Settings → Credit Limit shows who is at/over and lets the limit change
  await page.getByRole('button', { name: 'Logout' }).click()
  await enterPin(page, PIN.admin)
  await page.getByRole('button', { name: '⚙️ Admin' }).click()
  await page.getByRole('button', { name: '⚙️ Settings' }).click()
  await page.getByRole('button', { name: /Credit Limit/ }).click()
  await page.getByLabel('Credit limit').fill('5000')
  await page.getByRole('button', { name: 'Save' }).click()
  await expect(page.getByText('✔ Credit limit is now Rs. 5,000 per person.')).toBeVisible()
  expect(readData('settings.json').creditLimit).toBe(5000)
})

test('admin tabs are just Users, History and Settings', async ({ page }) => {
  await login(page, PIN.admin)
  await page.getByRole('button', { name: '⚙️ Admin' }).click()
  await expect(page.getByRole('button', { name: /Update (Menu|Fixed Costs|Inventory Items)/ })).toHaveCount(0)
  await page.getByRole('button', { name: '⚙️ Settings' }).click()
  for (const name of ['Menu', 'Inventory Items', 'Fixed Costs', 'Credit Limit', 'Summary Emails']) {
    await expect(page.getByRole('button', { name: new RegExp(name) })).toBeVisible()
  }
  await shot(page, '15-settings')
})
