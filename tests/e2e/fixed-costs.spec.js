import { test, expect } from '@playwright/test'
import fs from 'fs'
import path from 'path'
import { resetData, readData, login, shot, PIN, confirmEmailSent } from './helpers.js'

const api = 'http://localhost:3199/api'

// A day that started on Oct 31 (the month's last day) and is still open, so closing it
// asks for October's electricity whatever today's date is.
const openDayOnLastOfMonth = () => {
  const p = path.resolve('tests/e2e/.data/days.json')
  fs.writeFileSync(p, JSON.stringify({
    currentDay: { id: 1, startedAt: '2026-10-31T02:00:00.000Z', startedBy: { userId: 1, userName: 'Admin' }, startingCash: 1000, wages: [], endedAt: null, endedBy: null },
    history: [],
  }))
}

test.beforeEach(() => resetData())

test('last day of the month: closing asks for electricity, which goes into Total Out', async ({ page, request }) => {
  openDayOnLastOfMonth()

  // Can't close without it
  const refused = await (await request.post(`${api}/days/end`, { data: { userId: 1, userName: 'Admin', countedCash: 1000, countedQR: 0 } })).json()
  expect(refused.message).toContain("October 2026's electricity first")

  await login(page, PIN.admin)
  await page.getByRole('button', { name: /Day Active/ }).click()
  await page.getByRole('button', { name: 'End Day & Close Shop' }).click()
  await page.getByRole('button', { name: 'Next' }).click() // no shifts
  await expect(page.getByRole('heading', { name: '⚡ Electricity' })).toBeVisible()
  await expect(page.getByText('End of October 2026')).toBeVisible()
  // Decimals: 287.5 units × Rs 11.75 = 3,378.125 → Rs 3,378
  await page.getByPlaceholder('e.g. 320').fill('287.5')
  await page.getByPlaceholder('e.g. 12').fill('11.75')
  await expect(page.getByText('Electricity for October 2026: Rs. 3,378')).toBeVisible()
  await shot(page, '16-electricity')
  await page.getByRole('button', { name: 'Next' }).click()
  await page.getByPlaceholder('Count the drawer').fill('1000')
  await page.getByPlaceholder('Check the QR app').fill('0')
  await page.getByRole('button', { name: 'Next' }).click()
  await page.getByPlaceholder('Enter password').fill(PIN.admin)
  await page.getByRole('button', { name: 'Confirm' }).click()
  await expect(page.getByText('Day Closed Successfully')).toBeVisible()

  const s = readData('days.json').history[0].summary
  expect(s.fixedCosts).toEqual({ rent: 700, internet: 30 })
  expect(s.electricity).toMatchObject({ units: 287.5, rate: 11.75, amount: 3378 })
  expect(s.totalOut).toBe(700 + 30 + 3378)

  // The monthly table copies that day's Total Out
  const month = await (await request.get(`${api}/months/2026-10`)).json()
  expect(month.rows.find(r => r.date === '2026-10-31').totalOut).toBe(4108)

  // History spells each cost out
  await confirmEmailSent(page)
  await page.getByRole('button', { name: 'Close', exact: true }).click()
  await page.getByRole('button', { name: '⚙️ Admin' }).click()
  await page.getByRole('button', { name: '📅 History' }).click()
  await page.getByRole('button', { name: '📊 Daily Summary' }).click()
  await page.getByRole('button', { name: /Oct 31/ }).click()
  await expect(page.getByText('🏠 Rent')).toBeVisible()
  await expect(page.getByText('🌐 Internet')).toBeVisible()
  await expect(page.getByText('⚡ Electricity for the month · 287.5 units × Rs. 11.75')).toBeVisible()
  await shot(page, '18-history-costs')
})

test('rent and internet are changed separately under Settings → Fixed Costs', async ({ page }) => {
  await login(page, PIN.admin)
  await page.getByRole('button', { name: '⚙️ Admin' }).click()
  await page.getByRole('button', { name: '⚙️ Settings' }).click()
  await page.getByRole('button', { name: /Fixed Costs/ }).click()
  await expect(page.getByText(/Rs\. 730 a day right now/)).toBeVisible()
  await page.getByLabel('Internet per day').fill('40')
  await page.getByRole('button', { name: 'Save' }).nth(1).click()
  await expect(page.getByText('✔ Internet is now Rs. 40 a day, from today.', { exact: false })).toBeVisible()
  await expect(page.getByText(/Rs\. 740 a day right now/)).toBeVisible()
  await shot(page, '17-fixed-costs')
  const st = readData('settings.json')
  expect(st.internetHistory.at(-1).amount).toBe(40)
  expect(st.rentHistory || []).toHaveLength(0)
})
