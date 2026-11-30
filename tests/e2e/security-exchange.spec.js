import { test, expect } from '@playwright/test'
import { resetData, readData, login, enterPin, startDay, shot, PIN } from './helpers.js'

test.beforeEach(() => resetData())

test('admin logs in with a password; the keypad PIN no longer works for admins', async ({ page, request }) => {
  // The browser never receives PINs or password hashes
  const users = await (await request.get('http://localhost:3199/api/users')).json()
  expect(JSON.stringify(users)).not.toContain('2222')
  expect(JSON.stringify(users)).not.toContain('scrypt')

  // An admin still on a PIN must set a password straight away
  await login(page, PIN.newboss, { expectHome: false })
  await expect(page.getByText('Set your admin password')).toBeVisible()
  await page.getByLabel('New password', { exact: true }).fill('123456')
  await page.getByLabel('Confirm new password').fill('123456')
  await page.getByRole('button', { name: 'Save password' }).click()
  await expect(page.getByText('Use both letters and numbers')).toBeVisible()
  await page.getByLabel('New password', { exact: true }).fill('chiya42')
  await page.getByLabel('Confirm new password').fill('chiya42')
  await shot(page, '12-set-password')
  await page.getByRole('button', { name: 'Save password' }).click()
  await expect(page.getByRole('button', { name: 'Logout' })).toBeVisible()

  // Old PIN is dead, password works
  await page.getByRole('button', { name: 'Logout' }).click()
  await enterPin(page, PIN.newboss, { expectHome: false })
  await expect(page.getByText('Invalid PIN')).toBeVisible()
  await enterPin(page, 'chiya42')
  expect(readData('users.json').users.find(u => u.name === 'Newboss').pin).toBeUndefined()
})

test('exchange: customer pays QR, takes cash; expected drawer moves; admin can undo', async ({ page, request }) => {
  await login(page, PIN.sandhya)
  await startDay(page, PIN.sandhya, '5000')
  await page.getByRole('button', { name: '💱 Exchange' }).click()
  await page.getByPlaceholder('e.g. 1000').fill('1000')
  await page.getByPlaceholder('e.g. Ram dai').fill('Ram dai')
  await page.getByRole('button', { name: 'Record exchange' }).click()
  await expect(page.getByText('QR of Rs. 1,000 received?')).toBeVisible()
  await page.getByRole('button', { name: 'Yes, record it' }).click()
  await expect(page.getByText(/give the customer Rs\. 1,000 cash/)).toBeVisible()
  await expect(page.getByRole('button', { name: 'Undo' })).toHaveCount(0) // staff can't undo
  await shot(page, '13-exchange')

  let s = (await (await request.get('http://localhost:3199/api/summary?dayId=current')).json()).summary
  expect(s.expectedCash).toBe(4000)
  expect(s.expectedQR).toBe(1000)
  expect(s.totalSales).toBe(0) // not a sale

  // Admin undoes it
  await page.getByRole('button', { name: '← Back' }).click()
  await page.getByRole('button', { name: 'Logout' }).click()
  await enterPin(page, PIN.admin)
  await page.getByRole('button', { name: '💱 Exchange' }).click()
  await page.getByRole('button', { name: 'Undo' }).click()
  await page.getByRole('button', { name: 'Undo it' }).click()
  await expect(page.getByText(/undone by Admin/)).toBeVisible()
  s = (await (await request.get('http://localhost:3199/api/summary?dayId=current')).json()).summary
  expect(s.expectedCash).toBe(5000)
  expect(s.expectedQR).toBe(0)
})
