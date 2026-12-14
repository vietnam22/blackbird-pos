import { test, expect } from '@playwright/test'
import fs from 'fs'
import path from 'path'

// The shop laptop's very first run: data exactly as server/seed creates it (menu,
// settings, one admin with PIN 0000, everything else empty). Every screen must open
// without a single browser error.

const DATA = path.resolve('tests/e2e/.data')
const useSeed = () => {
  for (const f of fs.readdirSync(DATA)) fs.rmSync(path.join(DATA, f), { force: true, recursive: true })
  fs.cpSync(path.resolve('server/seed'), DATA, { recursive: true })
}

test('first run from server/seed: every screen opens cleanly with empty data', async ({ page }) => {
  useSeed()
  const errors = []
  page.on('pageerror', e => errors.push(`pageerror: ${e.message}`))
  page.on('console', m => { if (m.type() === 'error') errors.push(`console: ${m.text()}`) })

  // Starting admin: PIN 0000 once, then must set a password
  await page.goto('/')
  await expect(page.getByText('Type PIN or tap keypad')).toBeVisible({ timeout: 15_000 })
  for (const d of '0000') await page.getByRole('button', { name: d, exact: true }).click()
  await page.getByRole('button', { name: '→', exact: true }).click()
  await expect(page.getByText('Set your admin password')).toBeVisible()
  await page.getByLabel('New password', { exact: true }).fill('blackbird1')
  await page.getByLabel('Confirm new password').fill('blackbird1')
  await page.getByRole('button', { name: 'Save password' }).click()
  await expect(page.getByRole('button', { name: 'Logout' })).toBeVisible()
  await expect(page.getByText('Day is closed')).toBeVisible()

  const back = () => page.getByRole('button', { name: '← Back' }).first().click()
  const visit = async (button, mustSee) => {
    await page.getByRole('button', { name: button }).click()
    await expect(page.getByText(mustSee).first()).toBeVisible()
  }

  // Home screen buttons, day closed and nothing recorded yet
  await visit(/Sales/, /No day has been started yet|Total Sales/); await back()
  await visit(/Exchange/, 'Start the day first'); await back()
  await visit(/Inventory/, 'No inventory items set up yet'); await page.getByRole('button', { name: 'History' }).click(); await expect(page.getByText('No entries yet')).toBeVisible(); await back()
  await visit(/Creditors/, 'No creditors yet'); await page.getByRole('button', { name: 'Activity Log' }).click(); await expect(page.getByText('No activity')).toBeVisible(); await back()
  await visit(/My Hours/, 'No hours recorded yet'); await back()

  // Admin: every tab and every setting
  await page.getByRole('button', { name: '⚙️ Admin' }).click()
  await expect(page.getByText('User Management')).toBeVisible()
  await page.getByRole('button', { name: '📅 History' }).click()
  await visit('📊 Daily Summary', 'No days yet'); await page.getByRole('button', { name: '← Back' }).last().click()
  await visit('📆 Monthly Summary', /(Profit|Loss) so far|No days recorded yet/); await page.getByRole('button', { name: '← Back' }).last().click()
  await visit('🔎 Track Sales & Inventory', 'Pick menu items'); await page.getByRole('button', { name: '← Back' }).last().click()
  await page.getByRole('button', { name: '⚙️ Settings' }).click()
  for (const [name, mustSee] of [
    [/^🍽️\s*Menu/, 'Menu Management'],
    [/Inventory Items/, 'No categories yet'],
    [/Fixed Costs/, 'Rs. 730 a day right now'],
    [/Credit Limit/, 'Rs. 3,000'],
    [/Summary Emails/, 'Summary Emails'],
  ]) {
    await visit(name, mustSee)
    await page.getByRole('button', { name: '← Settings' }).click()
  }
  await back()

  // Open the first day, open a table, look at the menu, settle nothing, close the day
  await page.getByRole('button', { name: /Day Closed/ }).click()
  await page.getByRole('button', { name: 'Start Day & Open Shop' }).click()
  await page.getByPlaceholder('e.g., 5000').fill('3000')
  await page.getByRole('button', { name: 'Next' }).click()
  await page.getByPlaceholder('Enter password').fill('blackbird1')
  await page.getByRole('button', { name: 'Confirm' }).click()
  await expect(page.getByRole('button', { name: /Day Active/ })).toBeVisible()
  // As admin the tables are locked: tapping one does nothing
  await expect(page.getByText('Logged in as admin: tables are locked')).toBeVisible()
  await page.getByText('Table 1', { exact: true }).click({ force: true })
  await expect(page.getByRole('heading', { name: 'Table 1' })).toHaveCount(0)
  await visit(/Sales/, 'Total Sales'); await back()
  await page.getByRole('button', { name: /Day Active/ }).click()
  await page.getByRole('button', { name: 'End Day & Close Shop' }).click()
  await expect(page.getByText('No staff set up')).toBeVisible() // only the admin exists yet
  await page.getByRole('button', { name: 'Next' }).click()
  const power = page.getByRole('heading', { name: '⚡ Electricity' })
  await expect(page.getByPlaceholder('Count the drawer').or(power)).toBeVisible()
  if (await power.isVisible()) { // only if this test runs on a month's last day
    await page.getByPlaceholder('e.g. 320').fill('0'); await page.getByPlaceholder('e.g. 12').fill('1')
    await page.getByRole('button', { name: 'Next' }).click()
  }
  await page.getByPlaceholder('Count the drawer').fill('3000')
  await page.getByPlaceholder('Check the QR app').fill('0')
  await page.getByRole('button', { name: 'Next' }).click()
  await page.getByPlaceholder('Enter password').fill('blackbird1')
  await page.getByRole('button', { name: 'Confirm' }).click()
  await expect(page.getByText('Day Closed Successfully')).toBeVisible()
  await expect(page.getByText('Matches').first()).toBeVisible()

  expect(errors, errors.join('\n')).toEqual([])
})
