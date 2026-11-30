import { test, expect } from '@playwright/test'
import { resetData, readData, login, enterPin, startDay, shot, PIN, endDayViaApi } from './helpers.js'

test.beforeEach(() => resetData())

test('staff cannot see Sales or Admin', async ({ page }) => {
  await login(page, PIN.sandhya)
  await expect(page.getByRole('button', { name: '📊 Sales' })).toHaveCount(0)
  await expect(page.getByRole('button', { name: '⚙️ Admin' })).toHaveCount(0)
  await expect(page.getByRole('button', { name: '👤 My Hours' })).toBeVisible()
})

test('inventory: admin builds the list, restock picks from it', async ({ page }) => {
  await login(page, PIN.admin)
  await startDay(page, PIN.admin)

  await page.getByRole('button', { name: '⚙️ Admin' }).click()
  await page.getByRole('button', { name: '⚙️ Settings' }).click()
  await page.getByRole('button', { name: /Inventory Items/ }).click()
  await page.getByPlaceholder('New category name').fill('Cigarettes')
  await page.getByRole('button', { name: '+ Category' }).click()
  await page.getByPlaceholder('New item in Cigarettes').fill('Surya Light')
  // Unit is required, and fixed once added
  await expect(page.getByRole('button', { name: 'Add', exact: true })).toBeDisabled()
  await page.getByLabel('Unit').selectOption('pcs')
  await expect(page.getByText("Surya Light will always be counted in pcs. This can't be changed later.")).toBeVisible()
  await page.getByRole('button', { name: 'Add', exact: true }).click()
  await expect(page.getByText('✔ Surya Light added')).toBeVisible()

  // Near-duplicate refused
  await page.getByPlaceholder('New item in Cigarettes').fill('suryalight')
  await page.getByLabel('Unit').selectOption('pcs')
  await page.getByRole('button', { name: 'Add', exact: true }).click()
  await expect(page.getByText('"Surya Light" already exists')).toBeVisible()
  await shot(page, '07-inventory-catalog')

  // Restock: no free text, pick from the list
  await page.getByRole('button', { name: '← Back' }).click()
  await page.getByRole('button', { name: /Inventory/ }).first().click()
  await expect(page.getByPlaceholder(/Coffee Beans/)).toHaveCount(0)
  // Search finds it across categories; a non-match says so
  await page.getByLabel('Search inventory items').fill('zzz')
  await expect(page.getByText('Nothing matches "zzz"')).toBeVisible()
  await page.getByLabel('Search inventory items').fill('sur li')
  await page.getByLabel('Search inventory items').press('Enter') // one match: Enter picks it
  await expect(page.getByText('Quantity (pcs) of Surya Light')).toBeVisible()
  await page.getByPlaceholder('e.g., 10').fill('20')
  await page.getByPlaceholder('e.g., 5000').fill('1000')
  await page.getByRole('button', { name: 'Add to Inventory' }).click()
  await expect(page.getByText('✔ Surya Light added')).toBeVisible()
  await shot(page, '08-restock')

  expect(readData('inventory.json').entries[0]).toMatchObject({ item: 'Surya Light', quantity: 20, unit: 'pcs', totalPrice: 1000 })
})

test('staff record inventory directly; admin can undo a mistake, even after the day closed', async ({ page, request }) => {
  const api = 'http://localhost:3199/api'
  await request.post(`${api}/inventory/catalog/categories`, { data: { name: 'Dairy', editorId: 1 } })
  await request.post(`${api}/inventory/catalog/items`, { data: { name: 'Milk', categoryId: 'dairy', unit: 'L', editorId: 1 } })

  // Staff: no request/approve step, enter it straight in
  await login(page, PIN.sandhya)
  await startDay(page, PIN.sandhya, '1000')
  await page.getByRole('button', { name: /Inventory/ }).first().click()
  await expect(page.getByRole('button', { name: /Requests/ })).toHaveCount(0)
  await page.getByRole('button', { name: /Milk/ }).click()
  await page.getByPlaceholder('e.g., 10').fill('40')        // meant 4
  await page.getByPlaceholder('e.g., 5000').fill('4800')     // meant 480
  await page.getByRole('button', { name: 'Add to Inventory' }).click()
  await expect(page.getByText('✔ Milk added')).toBeVisible()
  await page.getByRole('button', { name: 'History' }).click()
  await expect(page.getByRole('button', { name: 'Undo' })).toHaveCount(0) // staff can't undo

  // Close the day with the mistake in it (expected cash 1000 − 4800 = −3800)
  await endDayViaApi(request, { userId: 2, userName: 'Sandhya', countedCash: 1000, countedQR: 0 })
  expect(readData('days.json').history[0].summary.expectedCash).toBe(-3800)

  // Admin undoes it the next morning
  await page.getByRole('button', { name: '← Back' }).click()
  await page.getByRole('button', { name: 'Logout' }).click()
  await enterPin(page, PIN.admin)
  await page.getByRole('button', { name: /Inventory/ }).first().click()
  await page.getByRole('button', { name: 'History' }).click()
  await page.getByRole('button', { name: 'Undo' }).click()
  await page.getByRole('button', { name: 'Undo it' }).click()
  await expect(page.getByText(/Undone by Admin/)).toBeVisible()
  await shot(page, '10-inventory-undo')

  const summary = readData('days.json').history[0].summary
  expect(summary.inventoryTotal).toBe(0)
  expect(summary.expectedCash).toBe(1000)
  expect(summary.cashDifference).toBe(0)
})

test('creditor: add payment applies to the oldest bill first', async ({ page, request }) => {
  await login(page, PIN.admin)
  await startDay(page, PIN.admin)
  // Set up a creditor with two credit bills through the API (UI flows are tested elsewhere)
  const api = 'http://localhost:3199/api'
  const { creditor } = await (await request.post(`${api}/creditors`, { data: { name: 'Hari', phone: '9841111111', createdBy: 'Admin' } })).json()
  for (const [id, price] of [[1, 1000], [2, 400]]) {
    await request.post(`${api}/tabs/Table%201/add`, { data: { item: { name: 'Latte', price, category: 'coffee' }, user: 'Admin' } })
    await request.post(`${api}/bills`, { data: { id, table: 'Table 1', clientTotal: price, paymentMode: 'credit', creditorId: creditor.id } })
  }

  await page.reload()
  await enterPin(page, PIN.admin)
  await page.getByRole('button', { name: /Creditors/ }).click()
  await page.getByRole('button', { name: /Hari/ }).click()
  await expect(page.getByText('Rs. 1,400').first()).toBeVisible()

  await page.getByRole('button', { name: '+ Add Payment' }).click()
  await page.getByPlaceholder('e.g. 600').fill('600')
  await expect(page.getByText('Rs. 600 of Rs. 1,000')).toBeVisible()
  await shot(page, '09-creditor-payment')
  await page.getByRole('button', { name: 'Confirm Payment' }).click()
  await expect(page.getByText('Rs. 800').first()).toBeVisible()
  await expect(page.getByText('Owes Rs. 400').first()).toBeVisible()
})
