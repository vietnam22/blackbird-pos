import { test, expect } from '@playwright/test'
import { resetData, readData, login, startDay, openTable, addItem, shot, PIN } from './helpers.js'

test.beforeEach(() => resetData())

test('cash: enter what the customer gave, see the change in big numbers', async ({ page }) => {
  await login(page, PIN.sandhya)
  await startDay(page, PIN.sandhya)
  await openTable(page, 'Counter')
  await addItem(page, 'Espresso') // Rs 90
  await page.getByRole('button', { name: /^Pay Now/ }).click()
  await page.getByRole('button', { name: '💵 Cash' }).click()

  // Quick buttons: exact and the likely notes
  await expect(page.getByRole('button', { name: 'Exact' })).toBeVisible()
  for (const n of ['Rs. 100', 'Rs. 500', 'Rs. 1,000']) await expect(page.getByRole('button', { name: n, exact: true })).toBeVisible()

  // Too little: says how much short, can't confirm
  await page.getByLabel('Cash received').fill('50')
  await expect(page.getByText('Rs. 40 short')).toBeVisible()
  await expect(page.getByRole('button', { name: /^Confirm (Settlement|Sale)$/ })).toBeDisabled()

  // A Rs 500 note: give back Rs 410
  await page.getByRole('button', { name: 'Rs. 500', exact: true }).click()
  await expect(page.getByText('Give back')).toBeVisible()
  await expect(page.getByText('Rs. 410')).toBeVisible()
  await shot(page, '21-cash-change')
  await page.getByRole('button', { name: /^Confirm (Settlement|Sale)$/ }).click()

  // The completed popup repeats it while they count the change
  const popup = page.getByText('Bill Completed Successfully!').locator('..')
  await expect(popup).toContainText('Give back')
  await expect(popup).toContainText('Rs. 410')
  await shot(page, '22-cash-change-done')
  await page.getByRole('button', { name: 'OK' }).click()
  await expect(page.getByRole('button', { name: /Day Active/ })).toBeVisible()
  expect(readData('bills.json').completedBills[0]).toMatchObject({ total: 90, paymentMode: 'cash' })
})

test('cash: entering the amount is optional (exact cash)', async ({ page }) => {
  await login(page, PIN.sandhya)
  await startDay(page, PIN.sandhya)
  await openTable(page, 'Table 1')
  await addItem(page, 'Espresso')
  await page.getByRole('button', { name: /^Pay Now/ }).click()
  await page.getByRole('button', { name: '💵 Cash' }).click()
  await expect(page.getByRole('button', { name: /^Confirm (Settlement|Sale)$/ })).toBeEnabled()
})

test('cash suggestions follow Nepal notes (no browser needed)', async () => {
  const { likelyCashAmounts } = await import('../../src/utils/cash.js')
  expect(likelyCashAmounts(25)).toEqual([25, 30, 50, 100, 500, 1000])
  expect(likelyCashAmounts(120)).toEqual([120, 150, 200, 500, 1000])
  expect(likelyCashAmounts(520)).toEqual([520, 550, 600, 1000])
  expect(likelyCashAmounts(1350)).toEqual([1350, 1400, 1500, 2000])
  expect(likelyCashAmounts(1000)).toEqual([1000])
})
