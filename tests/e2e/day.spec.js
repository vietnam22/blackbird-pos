import { test, expect } from '@playwright/test'
import { resetData, readData, login, startDay, openTable, addItem, payWith, shot, PIN, passElectricityIfAsked } from './helpers.js'

test.beforeEach(() => resetData())

test('a full day: start, order, +/−, settle, blind count, close', async ({ page }) => {
  await login(page, PIN.sandhya)
  await startDay(page, PIN.sandhya, '1000')

  // Order on Table 1: Espresso, then + for a second one
  await openTable(page, 'Table 1')
  await addItem(page, 'Espresso')
  await expect(page.getByText('Rs. 90').first()).toBeVisible()
  await page.getByRole('button', { name: 'Add one more Espresso' }).click()
  await expect(page.getByText('x2')).toBeVisible()
  await shot(page, '01-bill-with-items')

  // Settle in cash
  await page.getByRole('button', { name: /^Pay Now/ }).click()
  await payWith(page, '💵 Cash')
  await expect(page.getByText(/Today: 1 bills • Rs\. 180/)).toBeVisible()

  // End Day: shifts → blind count (no expected figures shown) → PIN → summary
  await page.getByRole('button', { name: /Day Active/ }).click()
  await page.getByRole('button', { name: 'End Day & Close Shop' }).click()
  await page.getByRole('button', { name: '+ Add shift' }).first().click()
  await page.getByLabel('Sandhya shift 1 start').selectOption('07:00')
  await page.getByLabel('Sandhya shift 1 end').selectOption('12:00')
  await expect(page.getByText('Rs. 70/hr')).toHaveCount(0) // no pay shown to whoever closes
  await page.getByRole('button', { name: 'Next' }).click()
  await passElectricityIfAsked(page)

  await expect(page.getByPlaceholder('Count the drawer')).toBeVisible()
  await expect(page.getByText(/Expected/)).toHaveCount(0) // blind count: nothing to match against
  await shot(page, '02-blind-count')
  await page.getByPlaceholder('Count the drawer').fill('1170')
  await page.getByPlaceholder('Check the QR app').fill('0')
  await page.getByRole('button', { name: 'Next' }).click()
  await page.getByPlaceholder('Enter PIN').fill(PIN.sandhya)
  await page.getByRole('button', { name: 'Confirm' }).click()

  await expect(page.getByText('Day Closed Successfully')).toBeVisible()
  await expect(page.getByText('Short')).toBeVisible() // expected 1180, counted 1170
  await shot(page, '03-day-closed')

  const day = readData('days.json').history[0]
  expect(day.summary.totalSales).toBe(180)
  expect(day.summary.expectedCash).toBe(1180)
  expect(day.summary.cashDifference).toBe(-10)
  expect(day.summary.staffWages[0]).toMatchObject({ name: 'Sandhya', hours: 5, amount: 350 })
})

test('tapping OK several times records the bill once', async ({ page }) => {
  await login(page, PIN.sandhya)
  await startDay(page, PIN.sandhya)
  await openTable(page, 'Table 2')
  await addItem(page, 'Espresso')
  await page.getByRole('button', { name: /^Pay Now/ }).click()
  await page.getByRole('button', { name: '💵 Cash' }).click()
  await page.getByRole('button', { name: 'Confirm Settlement' }).click()
  // Three taps faster than the screen can re-render, like an impatient tap on a slow laptop
  await page.getByRole('button', { name: 'OK' }).evaluate(btn => { btn.click(); btn.click(); btn.click() })
  await expect(page.getByRole('button', { name: /Day Active/ })).toBeVisible()
  expect(readData('bills.json').completedBills).toHaveLength(1)
})
