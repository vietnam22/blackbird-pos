// Outbox for the day-end and monthly emails, so they always arrive in the end.
//
// At close the email is built once and saved here (email_outbox.json) before anything
// is sent. Then it is sent, and only marked sent once Gmail has accepted it. Anything
// still unsent (no internet, the window was closed, the laptop lost power) is tried
// again when the server starts, every few minutes while it runs, and whenever someone
// taps "Resend email" (the close dialog or the home screen's red bar).
//
// File: { emails: [{ id, kind: 'day-end' | 'monthly', key, label, subject, html,
//   attachments: [{ filename, file (path inside the data folder) }],
//   createdAt, attempts, lastAttemptAt, lastError, sentAt }] }
// A sent email keeps its record but drops its html, so the file stays small.
import { readJSON, writeJSON } from './storage.js'
import { deliverEmail } from './emailService.js'

// How long one try may take before staff are told it failed (the send itself carries
// on in the background and is still recorded if it gets through)
export const ATTEMPT_MS = 20_000
const RETRY_EVERY_MS = 5 * 60_000

let FILE = null
const read = () => readJSON(FILE, { emails: [] })
const inFlight = new Map() // id → promise of the running send, so a resend never sends twice

export const initOutbox = (file) => { FILE = file }

const publicEmail = ({ id, kind, key, label, createdAt, attempts, lastAttemptAt, lastError }) =>
  ({ id, kind, key, label, createdAt, attempts, lastAttemptAt, lastError })

export const pendingEmails = () => read().emails.filter(e => !e.sentAt).map(publicEmail)

// Save a built email for sending. A day closed again (reopened) replaces its earlier,
// still-unsent email, which the new one covers.
export const queueEmail = ({ kind, key, label, subject, html, attachments = [] }) => {
  const data = read()
  data.emails = data.emails.filter(e => e.sentAt || !(e.kind === kind && String(e.key) === String(key)))
  const entry = { id: `${kind}-${key}-${Date.now()}`, kind, key, label, subject, html, attachments, createdAt: new Date().toISOString(), attempts: 0, lastAttemptAt: null, lastError: null, sentAt: null }
  data.emails.push(entry)
  writeJSON(FILE, data)
  return entry.id
}

const update = (id, change) => {
  const data = read()
  const e = data.emails.find(x => x.id === id)
  if (!e) return
  change(e)
  writeJSON(FILE, data)
}

const attempt = (entry) => {
  if (inFlight.has(entry.id)) return inFlight.get(entry.id)
  const p = deliverEmail(entry)
    .then((result) => {
      update(entry.id, e => { e.sentAt = new Date().toISOString(); e.attempts += 1; e.lastAttemptAt = e.sentAt; e.lastError = null; e.attached = result?.attached || []; delete e.html })
      console.log(`[email] sent: ${entry.subject}`)
      return true
    })
    .catch(err => {
      const message = err?.message || String(err)
      update(entry.id, e => { e.attempts += 1; e.lastAttemptAt = new Date().toISOString(); e.lastError = message })
      console.error(`[email] not sent (${entry.label}): ${message}`)
      return false
    })
    .finally(() => inFlight.delete(entry.id))
  inFlight.set(entry.id, p)
  return p
}

// Try every unsent email and wait up to waitMs. Returns what is still unsent.
export const sendPending = async ({ waitMs = ATTEMPT_MS } = {}) => {
  const unsent = read().emails.filter(e => !e.sentAt)
  if (unsent.length) {
    let timer
    const timeout = new Promise(resolve => { timer = setTimeout(resolve, waitMs) })
    await Promise.race([Promise.all(unsent.map(attempt)), timeout])
    clearTimeout(timer)
  }
  const pending = pendingEmails()
  const stillTrying = pending.some(e => inFlight.has(e.id))
  return { pending, stillTrying }
}

// On server start and then every few minutes, quietly retry anything unsent
export const startAutoRetry = () => {
  const run = () => { if (pendingEmails().length) sendPending().catch(() => {}) }
  run()
  setInterval(run, RETRY_EVERY_MS).unref?.()
}
