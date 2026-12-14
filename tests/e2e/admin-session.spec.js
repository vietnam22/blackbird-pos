import { test, expect } from '@playwright/test'
import { resetData, login, enterPin, startDay, openTable, shot, PIN } from './helpers.js'

test.beforeEach(() => resetData())

test('admin cannot take orders: tables are locked until a staff member logs in', async ({ page }) => {
  await login(page, PIN.admin)
  await startDay(page, PIN.admin)
  await expect(page.getByText('Logged in as admin: tables are locked. Log out so staff can take orders.')).toBeVisible()
  for (const t of ['Table 1', 'Counter']) {
    await page.getByText(t, { exact: true }).click({ force: true })
    await expect(page.getByRole('heading', { name: t })).toHaveCount(0)
  }
  // Admin can still do admin things
  await expect(page.getByRole('button', { name: '⚙️ Admin' })).toBeEnabled()
  await shot(page, '19-admin-tables-locked')

  await page.getByRole('button', { name: 'Logout' }).click()
  await enterPin(page, PIN.sandhya)
  await expect(page.getByText('tables are locked')).toHaveCount(0)
  await openTable(page, 'Table 1') // staff can
})

test('admin is logged out after 10 idle minutes, with a warning; activity keeps them in', async ({ page }) => {
  await page.clock.install()
  await login(page, PIN.admin)
  await page.getByRole('button', { name: '⚙️ Admin' }).click()

  // 9 minutes of nothing: warning appears
  await page.clock.runFor('09:05')
  await expect(page.getByText(/logging out of admin in \d+s/)).toBeVisible()
  await shot(page, '20-idle-warning')

  // "Stay logged in" resets the clock: another 9 minutes is fine
  await page.getByRole('button', { name: 'Stay logged in' }).click()
  await expect(page.getByText(/logging out of admin/)).toHaveCount(0)
  await page.clock.runFor('08:00')
  await expect(page.getByText('User Management')).toBeVisible()

  // Working counts as activity
  await page.getByRole('button', { name: '📅 History' }).click()
  await page.clock.runFor('08:00')
  await expect(page.getByRole('button', { name: 'Logout' })).toHaveCount(0) // admin screen has no Logout; still in Admin
  await expect(page.getByText('📅 History').first()).toBeVisible()

  // Then truly idle for 10 minutes: logged out, with a note on the login screen
  await page.clock.runFor('10:01')
  await expect(page.getByText('Type PIN or tap keypad')).toBeVisible()
  await expect(page.getByText('Admin was logged out after 10 minutes of no activity.')).toBeVisible()
})

test('staff are never logged out for being idle', async ({ page }) => {
  await page.clock.install()
  await login(page, PIN.sandhya)
  await page.clock.runFor('30:00')
  await expect(page.getByRole('button', { name: 'Logout' })).toBeVisible()
})
