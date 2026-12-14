import { test, expect } from '@playwright/test'
import fs from 'fs'
import path from 'path'
import { resetData, readData, login, shot, PIN } from './helpers.js'

const api = 'http://localhost:3199/api'

test.beforeEach(() => resetData())

test('creditors list shows when each person last took credit or paid', async ({ page, request }) => {
  const add = async (name, phone) => (await (await request.post(`${api}/creditors`, { data: { name, phone, createdBy: 'Admin' } })).json()).creditor
  const siddhanta = await add('Siddhanta', '9846032015')
  const kamala = await add('Kamala', '9812345678')
  await add('Gita', '9801111111') // never used credit

  // Siddhanta's last credit was 28 days ago (written straight into the data)
  const bills = readData('bills.json')
  const ago28 = new Date(Date.now() - 28 * 86400000).toISOString()
  bills.completedBills.push({ id: 1, table: 'Table 1', items: [{ name: 'Tea', price: 300 }], total: 300, paymentMode: 'credit', creditorId: siddhanta.id, creditName: 'Siddhanta', timestamp: ago28 })
  bills.completedBills.push({ id: 2, table: 'Table 2', items: [{ name: 'Tea', price: 200 }], total: 200, paymentMode: 'credit', creditorId: kamala.id, creditName: 'Kamala', timestamp: ago28 })
  fs.writeFileSync(path.resolve('tests/e2e/.data/bills.json'), JSON.stringify(bills))

  // Kamala paid some back today
  await request.post(`${api}/days/start`, { data: { userId: 2, userName: 'Sandhya', startingCash: 0 } })
  await request.post(`${api}/creditors/${kamala.id}/payments`, { data: { amount: 50, method: 'cash', recordedBy: 'Sandhya' } })

  await login(page, PIN.sandhya)
  await page.getByRole('button', { name: /Creditors/ }).click()
  const row = (name) => page.getByRole('button', { name: new RegExp(`^${name}`) })
  await expect(row('Siddhanta')).toContainText('Last activity: 28 days ago')
  await expect(row('Kamala')).toContainText('Last activity: today')
  await expect(row('Gita')).toContainText('No activity yet')
  await shot(page, '26-creditor-last-activity')
})
