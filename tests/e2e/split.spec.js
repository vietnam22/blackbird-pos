import { test, expect } from '@playwright/test'
import { resetData, readData, login, startDay, openTable, addItem, payWith, shot, PIN } from './helpers.js'

test.beforeEach(() => resetData())

test('split bill: pay for some items plus extra, rest stays on the table', async ({ page }) => {
  await login(page, PIN.sandhya)
  await startDay(page, PIN.sandhya)
  await openTable(page, 'Table 3')
  await addItem(page, 'Espresso')                       // 90
  await page.getByRole('button', { name: 'Add one more Espresso' }).click()
  await addItem(page, 'Doppio')                         // 130

  await page.getByRole('button', { name: '✂️ Split Bill' }).click()
  await page.getByRole('button', { name: 'One more Doppio', exact: true }).click()
  // Only one Doppio on the table: + is greyed out and disabled at the limit
  await expect(page.getByRole('button', { name: 'One more Doppio', exact: true })).toBeDisabled()
  await page.getByPlaceholder('e.g. 50').fill('20')
  await expect(page.getByRole('button', { name: 'Pay Rs. 150' })).toBeVisible()
  await shot(page, '04-split-panel')
  await page.getByRole('button', { name: 'Pay Rs. 150' }).click()

  await expect(page.getByRole('heading', { name: 'Split Bill - Table 3' })).toBeVisible()
  await payWith(page, '📱 QR')

  // Back on the table with what's left: 2 Espresso (180) − 20 paid = 160
  await expect(page.getByText('Still to pay')).toBeVisible()
  await expect(page.getByText('Rs. 160').first()).toBeVisible()
  await expect(page.getByRole('button', { name: 'Cancel Order' })).toHaveCount(0)
  await shot(page, '05-after-split')

  await page.getByRole('button', { name: /^Pay Now/ }).click()
  await payWith(page, '💵 Cash')
  const bills = readData('bills.json').completedBills
  expect(bills.map(b => b.total)).toEqual([150, 160])
  expect(readData('bills.json').openTabs['Table 3']).toBeUndefined()
})

test('credit + cash/QR: the three amounts must add up', async ({ page }) => {
  await login(page, PIN.sandhya)
  await startDay(page, PIN.sandhya)
  await openTable(page, 'Table 4')
  await addItem(page, 'Mocha (Hot)')                    // 190
  await page.getByRole('button', { name: 'Add one more Mocha (Hot)' }).click() // 380
  await page.getByRole('button', { name: /^Pay Now/ }).click()
  await page.getByRole('button', { name: '📝 Credit + 💵/📱' }).click()

  // New creditor from the pay screen: phone is required and checked
  await page.getByPlaceholder('Search or add creditor...').fill('Bikash')
  await page.getByText('+ Add New Creditor').click()
  await page.getByPlaceholder('98XXXXXXXX').fill('12345')
  await expect(page.getByText(/valid Nepal mobile/)).toBeVisible()
  await page.getByPlaceholder('98XXXXXXXX').fill('9812345678')
  await page.getByRole('button', { name: 'Add & Select' }).click()

  const inputs = page.locator('input[inputmode="numeric"]')
  await inputs.nth(0).fill('100') // cash → credit auto-fills 280
  await inputs.nth(1).fill('50')  // QR → credit 230
  await expect(inputs.nth(2)).toHaveValue('230')
  await shot(page, '06-credit-cash-qr')
  await page.getByRole('button', { name: 'Confirm Settlement' }).click()
  await page.getByRole('button', { name: 'OK' }).click()
  await expect(page.getByRole('button', { name: /Day Active/ })).toBeVisible()

  const bill = readData('bills.json').completedBills[0]
  expect(bill.partialPayment).toMatchObject({ cashAmount: 100, qrAmount: 50, creditAmount: 230 })
})
