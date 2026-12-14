import fs from 'fs'
import path from 'path'
import { expect } from '@playwright/test'

const FIXTURES = path.resolve('tests/e2e/fixtures')
const DATA = path.resolve('tests/e2e/.data')
export const SHOTS = path.resolve('tests/e2e/screenshots')

// Fresh data for every test. The server reads files on each request, so overwriting
// them is enough: no restart needed.
export const resetData = () => {
  fs.mkdirSync(DATA, { recursive: true })
  for (const f of fs.readdirSync(DATA)) fs.rmSync(path.join(DATA, f), { force: true, recursive: true })
  for (const f of fs.readdirSync(FIXTURES)) fs.copyFileSync(path.join(FIXTURES, f), path.join(DATA, f))
}

export const readData = (file) => JSON.parse(fs.readFileSync(path.join(DATA, file), 'utf8'))

// Test logins (tests/e2e/fixtures/users.json). Admin uses a password; staff use PINs.
// "Newboss" is an admin who still has only a PIN (must set a password on first login).
export const PIN = { admin: 'admin123', sandhya: '2222', shilu: '3333', newboss: '4444' }

export const shot = async (page, name) => {
  fs.mkdirSync(SHOTS, { recursive: true })
  await page.screenshot({ path: path.join(SHOTS, `${name}.png`), fullPage: true })
}

// Tap the PIN on the login keypad, the way staff do. Waits for the login screen first:
// typing while the app still shows "Loading…" loses the digits.
export const enterPin = async (page, pin, { expectHome = true } = {}) => {
  await expect(page.getByText('Type PIN or tap keypad')).toBeVisible({ timeout: 15_000 })
  if (/^\d{4}$/.test(pin)) {
    for (const d of pin) await page.getByRole('button', { name: d, exact: true }).click()
    await page.getByRole('button', { name: '→', exact: true }).click()
  } else {
    // Admin password: hidden text field, not the keypad
    await page.getByRole('button', { name: '🔒 Admin login' }).click()
    await page.getByLabel('Admin password').fill(pin)
    await page.getByRole('button', { name: 'Log in' }).click()
  }
  if (expectHome) await expect(page.getByRole('button', { name: 'Logout' })).toBeVisible()
}

export const login = async (page, pin, opts) => {
  await page.goto('/')
  await enterPin(page, pin, opts)
}

// Start the day from the home screen (Start Day → starting cash → PIN)
export const startDay = async (page, pin, cash = '1000') => {
  await page.getByRole('button', { name: /Day Closed/ }).click()
  await page.getByRole('button', { name: 'Start Day & Open Shop' }).click()
  await page.getByPlaceholder('e.g., 5000').fill(cash)
  await page.getByRole('button', { name: 'Next' }).click()
  await page.getByPlaceholder(/Enter (PIN|password)/).fill(pin)
  await page.getByRole('button', { name: 'Confirm' }).click()
  await expect(page.getByRole('button', { name: /Day Active/ })).toBeVisible()
}

// On the bill screen: find a menu item by search and tap it
export const addItem = async (page, name) => {
  await page.getByPlaceholder('🔍 Search menu...').fill(name)
  await page.getByRole('button', { name: new RegExp(`^${name.replace(/[()]/g, '\\$&')}\\s*Rs`) }).first().click()
}

export const openTable = async (page, table) => {
  await page.getByText(table, { exact: true }).click()
  await expect(page.getByRole('heading', { name: table })).toBeVisible()
}

// On the settle screen: pick a mode, confirm, tap OK
export const payWith = async (page, modeLabel) => {
  await page.getByRole('button', { name: modeLabel }).click()
  await page.getByRole('button', { name: /^Confirm (Settlement|Sale)$/ }).click()
  await page.getByRole('button', { name: 'OK' }).click()
  // The popup closes only once the server has saved the bill
  await expect(page.getByRole('button', { name: /^(OK|Saving…)$/ })).toHaveCount(0)
}

// On the last day of a month End Day asks for electricity. Tests that close a day call
// these so they pass whatever today's date is.
export const passElectricityIfAsked = async (page) => {
  const count = page.getByPlaceholder('Count the drawer')
  const power = page.getByRole('heading', { name: '⚡ Electricity' })
  await expect(count.or(power)).toBeVisible()
  if (await power.isVisible()) {
    await page.getByPlaceholder('e.g. 320').fill('0')
    await page.getByPlaceholder('e.g. 12').fill('1')
    await page.getByRole('button', { name: 'Next' }).click()
    await expect(count).toBeVisible()
  }
}

export const endDayViaApi = async (request, body) => {
  const api = 'http://localhost:3199/api'
  const { due } = await (await request.get(`${api}/electricity`)).json()
  if (due) await request.post(`${api}/electricity`, { data: { month: due.month, units: 0, rate: 1, enteredBy: 'test' } })
  return request.post(`${api}/days/end`, { data: body })
}

// After End Day the summary email dialog covers the closed screen until the email is
// sent (in tests it "sends" at once). Tap OK to get to the closed screen.
export const confirmEmailSent = async (page) => {
  await expect(page.getByRole('heading', { name: 'Email sent' })).toBeVisible({ timeout: 15_000 })
  await page.getByRole('dialog', { name: 'Summary email' }).getByRole('button', { name: 'OK' }).click()
  await expect(page.getByText('📧 Summary email sent')).toBeVisible()
}

// Make the test server's email sending fail like a dead internet connection (or work again)
// up: true | false | 'slow' (hangs 25 s, then fails)
export const setInternet = (up) => {
  const flag = path.join(DATA, 'email-test-fail')
  if (up === true) fs.rmSync(flag, { force: true })
  else fs.writeFileSync(flag, up === 'slow' ? 'slow' : 'no internet')
}
