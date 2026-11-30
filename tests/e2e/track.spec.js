import { test, expect } from '@playwright/test'
import { resetData, login, shot, PIN } from './helpers.js'

test.beforeEach(() => resetData())

test('track: Surya Red and Light sold vs bought, side by side', async ({ page, request }) => {
  const api = 'http://localhost:3199/api'
  // Stock list, a day, purchases and sales
  await request.post(`${api}/inventory/catalog/categories`, { data: { name: 'Cigarettes', editorId: 1 } })
  const red = (await (await request.post(`${api}/inventory/catalog/items`, { data: { name: 'Surya Red', categoryId: 'cigarettes', unit: 'pcs', editorId: 1 } })).json()).item
  const light = (await (await request.post(`${api}/inventory/catalog/items`, { data: { name: 'Surya Light', categoryId: 'cigarettes', unit: 'pcs', editorId: 1 } })).json()).item
  await request.post(`${api}/days/start`, { data: { userId: 1, userName: 'Admin', startingCash: 0 } })
  await request.post(`${api}/inventory/entries`, { data: { itemId: red.id, quantity: 20, totalPrice: 440, paidVia: 'cash', entryUser: 'Admin' } })
  await request.post(`${api}/inventory/entries`, { data: { itemId: light.id, quantity: 10, totalPrice: 220, paidVia: 'qr', entryUser: 'Admin' } })
  for (const [n, name] of [[3, 'Surya Red'], [1, 'Surya Light']]) {
    for (let i = 0; i < n; i++) await request.post(`${api}/tabs/Counter/add`, { data: { item: { name, price: 25, category: 'smoke' }, user: 'Admin' } })
  }
  await request.post(`${api}/bills`, { data: { id: 1, table: 'Counter', clientTotal: 100, paymentMode: 'cash' } })

  await login(page, PIN.admin)
  await page.getByRole('button', { name: '⚙️ Admin' }).click()
  await page.getByRole('button', { name: '📅 History' }).click()
  await expect(page.getByRole('button', { name: /Monitor Item/ })).toHaveCount(0) // old screens gone
  await page.getByRole('button', { name: '🔎 Track Sales & Inventory' }).click()
  await page.getByRole('button', { name: 'Today' }).click()

  // Sales: open the Smoke category like on the bill screen
  await page.getByRole('button', { name: /Smoke/ }).click()
  await page.getByRole('button', { name: 'Surya Red', exact: true }).click()
  // Inventory: by search
  await page.getByLabel('Search 📦 Inventory: items bought').fill('surya')
  await page.getByRole('button', { name: 'Surya Red · pcs' }).click()
  await page.getByRole('button', { name: 'Surya Light · pcs' }).click()

  const table = page.locator('table')
  await expect(table.locator('th')).toHaveText([/Date/, /Surya Red\s*sold/, /Surya Red\s*bought \(pcs\)/, /Surya Light\s*bought \(pcs\)/])
  const total = table.locator('tfoot tr').first()
  await expect(total).toContainText('3')
  await expect(total).toContainText('Rs. 75')
  await expect(total).toContainText('20 pcs')
  await expect(total).toContainText('Rs. 440')
  await expect(total).toContainText('10 pcs')
  await expect(table.locator('tfoot tr').nth(1)).not.toContainText('never')
  await shot(page, '11-track')
})
