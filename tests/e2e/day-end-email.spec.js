import { test, expect } from '@playwright/test'
import fs from 'fs'
import path from 'path'
import { readZip } from '../../server/backup.js'
import { resetData, readData, login, startDay, PIN, passElectricityIfAsked, confirmEmailSent, setInternet, shot } from './helpers.js'

// The day-end email is mandatory: after End Day a dialog waits for it to be sent.
// If it can't be sent (no internet), staff get Resend, and after 3 failed tries
// "Close without email"; the email stays in the server's outbox and a red bar on the
// home screen offers Resend until it goes out.

test.beforeEach(() => resetData())

const closeDay = async (page, pin) => {
  await page.getByRole('button', { name: /Day Active/ }).click()
  await page.getByRole('button', { name: 'End Day & Close Shop' }).click()
  await page.getByRole('button', { name: '+ Add shift' }).first().click()
  await page.getByLabel('Sandhya shift 1 start').selectOption('07:00')
  await page.getByLabel('Sandhya shift 1 end').selectOption('12:00')
  await page.getByRole('button', { name: 'Next' }).click()
  await passElectricityIfAsked(page)
  await page.getByPlaceholder('Count the drawer').fill('1000')
  await page.getByPlaceholder('Check the QR app').fill('0')
  await page.getByRole('button', { name: 'Next' }).click()
  await page.getByPlaceholder('Enter PIN').fill(pin)
  await page.getByRole('button', { name: 'Confirm' }).click()
  await expect(page.getByText('Day Closed Successfully')).toBeVisible()
}

const dayEndEmails = () => readData('email_outbox.json').emails.filter(e => e.kind === 'day-end')

test('internet working: the email is sent and only then can the dialog be closed', async ({ page }) => {
  await login(page, PIN.sandhya)
  await startDay(page, PIN.sandhya)
  await closeDay(page, PIN.sandhya)
  await shot(page, 'email-01-sent')
  await confirmEmailSent(page)
  await page.getByRole('button', { name: 'Close', exact: true }).click()
  await expect(page.getByText(/Not sent yet/)).toHaveCount(0)

  const [email] = dayEndEmails()
  expect(email.sentAt).toBeTruthy()
  expect(email.html).toBeUndefined() // sent emails drop their body to keep the file small
})

test('no internet: Resend, then after 3 tries close without email; the red bar resends it later', async ({ page }) => {
  await login(page, PIN.sandhya)
  await startDay(page, PIN.sandhya)
  setInternet(false)
  await closeDay(page, PIN.sandhya)

  const dialog = page.getByRole('dialog', { name: 'Summary email' })
  const failed = dialog.getByText(/Email isn't sent\. Please check the WiFi is connected.*Mobile Data Hotspot/)
  const resend = dialog.getByRole('button', { name: /Resend email/ })
  const skip = dialog.getByRole('button', { name: /Close without email/ })

  await expect(failed).toBeVisible()
  await expect(dialog.getByRole('button', { name: 'OK' })).toHaveCount(0)
  await expect(skip).toHaveCount(0) // not after one try
  await shot(page, 'email-02-failed')

  await resend.click()
  await expect(failed).toBeVisible()
  await expect(skip).toHaveCount(0) // two tries
  await resend.click()
  await expect(skip).toBeVisible() // three tries
  await shot(page, 'email-03-can-skip')
  await skip.click()
  await expect(dialog).toHaveCount(0)
  await expect(page.getByText('Email not sent yet. It will go out by itself')).toBeVisible()
  await page.getByRole('button', { name: 'Close', exact: true }).click()

  // Home screen: red bar until it is sent
  const bar = page.getByRole('alert').filter({ hasText: 'Not sent yet' })
  await expect(bar).toContainText(/Day-end summary for \w{3}, \w{3} \d+/)
  expect(dayEndEmails()[0]).toMatchObject({ sentAt: null })
  expect(dayEndEmails()[0].attempts).toBeGreaterThanOrEqual(3)
  await bar.getByRole('button', { name: 'Resend email' }).click()
  await expect(bar).toContainText('Please check the WiFi') // still no internet
  await shot(page, 'email-04-home-bar')

  // Internet back: Resend from the bar sends it and the bar goes away
  setInternet(true)
  await bar.getByRole('button', { name: 'Resend email' }).click()
  await expect(bar).toHaveCount(0)
  expect(dayEndEmails()[0].sentAt).toBeTruthy()
})

test('no internet, then the hotspot: Resend in the dialog sends it', async ({ page }) => {
  await login(page, PIN.sandhya)
  await startDay(page, PIN.sandhya)
  setInternet(false)
  await closeDay(page, PIN.sandhya)
  const dialog = page.getByRole('dialog', { name: 'Summary email' })
  await expect(dialog.getByText(/Email isn't sent/)).toBeVisible()
  setInternet(true)
  await dialog.getByRole('button', { name: /Resend email/ }).click()
  await confirmEmailSent(page)
  expect(dayEndEmails()[0].sentAt).toBeTruthy()
})

test('reopening a day replaces its unsent email with the new close', async ({ page, request }) => {
  const api = 'http://localhost:3199/api'
  await login(page, PIN.sandhya)
  await startDay(page, PIN.sandhya)
  setInternet(false)
  await closeDay(page, PIN.sandhya)
  await expect(page.getByText(/Email isn't sent/)).toBeVisible()
  // Reopen and close again through the API
  const users = (await (await request.get(`${api}/users`)).json())
  const sandhya = (users.users || users).find(u => u.name === 'Sandhya')
  expect((await (await request.post(`${api}/days/start`, { data: { userId: sandhya.id, userName: 'Sandhya' } })).json()).reopened).toBe(true)
  expect((await (await request.post(`${api}/days/end`, { data: { userId: sandhya.id, userName: 'Sandhya', countedCash: 1000, countedQR: 0 } })).json()).success).toBe(true)
  const pending = (await (await request.get(`${api}/emails/pending`)).json()).pending
  expect(pending.filter(p => p.kind === 'day-end')).toHaveLength(1)
  setInternet(true)
  expect((await (await request.post(`${api}/emails/send`)).json()).success).toBe(true)
})

test('hanging connection: "Still trying…" after 10 s, gives up at 20 s', async ({ page }) => {
  test.setTimeout(90_000)
  await login(page, PIN.sandhya)
  await startDay(page, PIN.sandhya)
  setInternet('slow')
  await closeDay(page, PIN.sandhya)
  const dialog = page.getByRole('dialog', { name: 'Summary email' })
  const started = Date.now()
  await expect(dialog.getByText('Sending summary email…')).toBeVisible()
  await expect(dialog.getByRole('button', { name: 'OK' })).toBeDisabled()
  await expect(dialog.getByText('Still trying…')).toBeVisible({ timeout: 15_000 })
  await shot(page, 'email-05-still-trying')
  await expect(dialog.getByText(/Email isn't sent/)).toBeVisible({ timeout: 20_000 })
  const waited = (Date.now() - started) / 1000
  expect(waited).toBeGreaterThan(17)
  expect(waited).toBeLessThan(25)
})

test('daily backup: a zip of all the data is attached to the day-end email', async ({ page }) => {
  await login(page, PIN.sandhya)
  await startDay(page, PIN.sandhya)
  await closeDay(page, PIN.sandhya)
  await confirmEmailSent(page)

  const [email] = dayEndEmails()
  const date = new Date(Date.parse(readData('days.json').history[0].startedAt) + 345 * 60000).toISOString().slice(0, 10)
  expect(email.attached).toEqual([`backup-${date}.zip`])
  const zipFile = path.resolve(`tests/e2e/.data/backups/backup-${date}.zip`)
  const files = readZip(fs.readFileSync(zipFile))
  const names = files.map(f => f.name)
  for (const n of ['bills.json', 'days.json', 'users.json', 'menu.json', 'settings.json', 'creditors.json']) expect(names).toContain(n)
  expect(names).not.toContain('email_outbox.json')
  expect(names.some(n => n.endsWith('.bak'))).toBe(false)
  // The backup holds the day just closed
  const days = JSON.parse(files.find(f => f.name === 'days.json').data)
  expect(days.history).toHaveLength(1)
  expect(days.history[0].summary.countedCash).toBe(1000)
  // And the email says so
  const saved = JSON.parse(fs.readFileSync(path.resolve(`tests/e2e/.data/outbox/day-end-${days.history[0].id}.json`), 'utf8'))
  expect(saved.html).toContain(`Backup attached:</strong> backup-${date}.zip`)
})
