import { test, expect } from '@playwright/test'
import fs from 'fs'
import path from 'path'
import { resetData, readData, login, endDayViaApi, shot, PIN } from './helpers.js'

const api = 'http://localhost:3199/api'

test.beforeEach(() => resetData())

test('tracking favorites: group items with a unit, see counts and revenue in history and the email', async ({ page, request }) => {
  // Admin → Settings → Tracking Favorites: "Coffee" counted in cups
  await login(page, PIN.admin)
  await page.getByRole('button', { name: '⚙️ Admin' }).click()
  await page.getByRole('button', { name: '⚙️ Settings' }).click()
  await page.getByRole('button', { name: /Tracking Favorites/ }).click()
  await expect(page.getByText('No favorites yet')).toBeVisible()
  await page.getByRole('button', { name: '+ New favorite' }).click()
  await page.getByPlaceholder('e.g. Cigarettes').fill('Coffee')
  await page.getByPlaceholder('e.g. pcs, cups').fill('cups')
  await page.getByLabel('Search menu items').fill('espresso')
  await page.getByRole('button', { name: 'Espresso', exact: true }).click()
  await page.getByLabel('Search menu items').fill('doppio')
  await page.getByRole('button', { name: 'Doppio', exact: true }).click()
  await shot(page, '24-favorite-edit')
  await page.getByRole('button', { name: 'Save favorite' }).click()
  await expect(page.getByText('✔ Coffee saved')).toBeVisible()
  await expect(page.getByText('Espresso, Doppio')).toBeVisible()
  expect(readData('favorites.json').groups).toEqual([expect.objectContaining({ name: 'Coffee', unit: 'cups', items: ['Espresso', 'Doppio'] })])

  // A day: 2 Espresso (90) + 1 Doppio (130) + 1 Momo, which isn't in the favorite
  await request.post(`${api}/days/start`, { data: { userId: 2, userName: 'Sandhya', startingCash: 0 } })
  for (const [name, price, category] of [['Espresso', 90, 'coffee'], ['Espresso', 90, 'coffee'], ['Doppio', 130, 'coffee'], ['Momo', 200, 'kitchen']]) {
    await request.post(`${api}/tabs/Table%201/add`, { data: { item: { name, price, category }, user: 'Sandhya' } })
  }
  await request.post(`${api}/bills`, { data: { id: 1, table: 'Table 1', clientTotal: 510, paymentMode: 'cash' } })
  const live = (await (await request.get(`${api}/summary?dayId=current`)).json()).summary
  expect(live.favorites).toEqual([expect.objectContaining({ name: 'Coffee', unit: 'cups', quantity: 3, revenue: 310 })])
  await endDayViaApi(request, { userId: 2, userName: 'Sandhya', countedCash: 510, countedQR: 0 })

  // History shows it
  await page.getByRole('button', { name: '← Settings' }).click()
  await page.getByRole('button', { name: '📅 History' }).click()
  await page.getByRole('button', { name: '📊 Daily Summary' }).click()
  await page.locator('button', { hasText: 'in Rs.' }).first().click()
  const fav = page.getByText('⭐ Favorites').locator('..')
  await expect(fav).toContainText('Coffee · 3 cups')
  await expect(fav).toContainText('Rs. 310')
  await shot(page, '25-favorites-history')

  // And the email (saved to the outbox in test mode)
  const day = readData('days.json').history[0]
  const email = JSON.parse(fs.readFileSync(path.resolve(`tests/e2e/.data/outbox/day-end-${day.id}.json`), 'utf8'))
  // Inside Money In, right after Sales by category and before the Total Sales line
  const html = email.html
  expect(html.indexOf('⭐ Favorites')).toBeGreaterThan(html.indexOf('Sales by category'))
  expect(html.indexOf('⭐ Favorites')).toBeLessThan(html.indexOf('Total Sales'))
  expect(email.html).toMatch(/Coffee<\/strong> <span[^>]*>3 cups<\/span>/)
  expect(email.summary.favorites).toEqual(day.summary.favorites)
})
