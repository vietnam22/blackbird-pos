import nodemailer from 'nodemailer'
import fs from 'fs'
import path from 'path'
import { fileURLToPath } from 'url'
import { formatShifts } from './shifts.js'
import { monthLabel } from './monthly.js'

const __filename = fileURLToPath(import.meta.url)
const __dirname = path.dirname(__filename)

// The Gmail login lives in server/emailConfig.js, which is NOT in git (it holds a
// password). Copy server/emailConfig.example.js to emailConfig.js on each machine and
// fill it in. Without it the app runs normally and just doesn't send emails.
let EMAIL_CONFIG = { senderEmail: '', appPassword: '', recipients: [], shopName: 'Blackbird Cafe' }
let emailConfigured = false
try {
  EMAIL_CONFIG = { ...EMAIL_CONFIG, ...(await import('./emailConfig.js')).EMAIL_CONFIG }
  emailConfigured = !!(EMAIL_CONFIG.senderEmail && EMAIL_CONFIG.appPassword)
} catch {
  console.warn('\n⚠️  server/emailConfig.js is missing: summary emails will NOT be sent. See server/emailConfig.example.js\n')
}
const EMAIL_RECIPIENTS_FILE = path.join(process.env.POS_DATA_DIR ? path.resolve(process.env.POS_DATA_DIR) : path.join(__dirname, 'data'), 'email_recipients.json')

const getRecipients = () => {
  try {
    const data = JSON.parse(fs.readFileSync(EMAIL_RECIPIENTS_FILE, 'utf8'))
    return data.recipients || []
  } catch {
    return EMAIL_CONFIG.recipients || []
  }
}

const transporter = nodemailer.createTransport({
  service: 'gmail',
  auth: {
    user: EMAIL_CONFIG.senderEmail,
    pass: EMAIL_CONFIG.appPassword,
  },
  // A weak connection can otherwise hang for many minutes
  connectionTimeout: 30_000,
  greetingTimeout: 30_000,
  socketTimeout: 60_000,
})

// Set DISABLE_EMAIL=1 when testing so no real emails go out. Emails are also skipped
// (with a log line) when emailConfig.js is missing.
const emailDisabled = () => process.env.DISABLE_EMAIL === '1'
const send = async (message) => {
  if (!emailConfigured) { console.warn(`[email] not configured, skipped: ${message.subject}`); return }
  await transporter.sendMail(message)
}

const dataDir = () => (process.env.POS_DATA_DIR ? path.resolve(process.env.POS_DATA_DIR) : path.join(__dirname, 'data'))

// Send one built email ({ subject, html }) to the current recipients. Throws on failure.
// Used by the outbox (server/outbox.js) for the day-end and monthly emails.
// Test mode (DISABLE_EMAIL=1): nothing goes out and it counts as sent, unless the file
// <data>/email-test-fail exists, which makes it fail like a dead internet connection
// (or, if the file says "slow", like one that hangs for 25 seconds first).
export const deliverEmail = async ({ subject, html, attachments = [] }) => {
  // Attachments (the daily backup zip) are files in the data folder; one that has gone
  // missing is left off rather than holding the email back
  const files = attachments.map(a => ({ filename: a.filename, path: path.join(dataDir(), a.file) })).filter(a => fs.existsSync(a.path))
  if (emailDisabled()) {
    const flag = path.join(dataDir(), 'email-test-fail')
    if (fs.existsSync(flag)) {
      if (fs.readFileSync(flag, 'utf8').trim() === 'slow') await new Promise(r => setTimeout(r, 25_000))
      throw new Error('getaddrinfo ENOTFOUND smtp.gmail.com (simulated: no internet)')
    }
    console.log('[email disabled] would send:', subject, files.length ? `with ${files.map(f => f.filename).join(', ')}` : '')
    return { attached: files.map(f => f.filename) }
  }
  if (!emailConfigured) throw new Error('Email is not set up on this computer (server/emailConfig.js is missing)')
  const recipients = getRecipients()
  if (recipients.length === 0) throw new Error('No one to send it to. Add an address in Admin → Settings → Summary Emails')
  await transporter.sendMail({
    from: `"${EMAIL_CONFIG.shopName}" <${EMAIL_CONFIG.senderEmail}>`,
    to: recipients.join(', '),
    subject,
    html,
    attachments: files,
  })
  return { attached: files.map(f => f.filename) }
}

// Month table (Date / Total In / Total Out), used in the day-end and monthly emails
const fmtRs = (n) => `Rs. ${(n || 0).toLocaleString()}`
const monthTableHtml = (month, { showNet = false } = {}) => {
  const rowDate = (d) => new Date(`${d}T00:00:00Z`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', weekday: 'short', timeZone: 'UTC' })
  const rows = month.rows.map(r => `
      <tr style="border-bottom: 1px solid #333;">
        <td style="padding: 6px 8px;">${rowDate(r.date)}${r.opened ? '' : ' <span style="color:#888;font-size:11px;">(closed)</span>'}</td>
        <td style="padding: 6px 8px; text-align: right; color: #4ade80;">${fmtRs(r.totalIn)}</td>
        <td style="padding: 6px 8px; text-align: right; color: #f87171;">${fmtRs(r.totalOut)}</td>
      </tr>`).join('')
  const { totalIn, totalOut, net } = month.totals
  return `
    <table width="100%" cellpadding="0" cellspacing="0" style="border-collapse: collapse; font-size: 14px; color: #fff;">
      <tr style="color: #888; font-size: 12px; text-transform: uppercase; border-bottom: 2px solid #444;">
        <th style="padding: 6px 8px; text-align: left;">Date</th>
        <th style="padding: 6px 8px; text-align: right;">Total In</th>
        <th style="padding: 6px 8px; text-align: right;">Total Out</th>
      </tr>
      ${rows}
      <tr style="font-weight: bold; border-top: 2px solid #444;">
        <td style="padding: 8px;">Total</td>
        <td style="padding: 8px; text-align: right; color: #4ade80;">${fmtRs(totalIn)}</td>
        <td style="padding: 8px; text-align: right; color: #f87171;">${fmtRs(totalOut)}</td>
      </tr>
      ${showNet ? `<tr style="font-weight: bold;">
        <td style="padding: 8px;">${net >= 0 ? 'Profit' : 'Loss'}${month.complete ? '' : ' so far'} <span style="color: #888; font-weight: normal; font-size: 12px;">(In − Out)</span></td>
        <td colspan="2" style="padding: 8px; text-align: right; color: ${net >= 0 ? '#4ade80' : '#f87171'};">${fmtRs(Math.abs(net))}</td>
      </tr>` : ''}
    </table>`
}

// The full monthly email, built once and queued in the outbox
export const buildMonthlyEmail = (month) => {
  const label = monthLabel(month.month)
  const { net } = month.totals
  const html = `
    <!DOCTYPE html>
    <html>
    <head><meta charset="UTF-8"></head>
    <body style="margin: 0; padding: 20px; background: #111;">
      <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; padding: 20px; background: #1a1a1a; color: #fff; border-radius: 12px;">
        <h2 style="text-align: center;">${EMAIL_CONFIG.shopName} - ${label}</h2>
        <div style="background: ${net >= 0 ? '#1e3d1e' : '#3d1e1e'}; padding: 20px; border-radius: 8px; text-align: center; margin-bottom: 20px; border: 2px solid ${net >= 0 ? '#4ade80' : '#f87171'};">
          <p style="margin: 0; font-size: 16px;">${net >= 0 ? 'Profit' : 'Loss'} for the month</p>
          <p style="margin: 10px 0 0 0; font-size: 32px; font-weight: bold; color: ${net >= 0 ? '#4ade80' : '#f87171'};">${fmtRs(Math.abs(net))}</p>
        </div>
        <div style="background: #2a2a2a; border-radius: 8px; padding: 15px;">${monthTableHtml(month, { showNet: true })}</div>
        <p style="text-align: center; color: #888; font-size: 12px; margin-top: 20px;">Total Out includes inventory, staff wages, daily rent and internet, and the month's electricity. Days the shop was closed still count rent and internet.</p>
      </div>
    </body>
    </html>`
  return {
    subject: `${EMAIL_CONFIG.shopName} - Monthly Summary ${label}: ${net >= 0 ? '+' : '-'}Rs.${Math.abs(net).toLocaleString()}`,
    html,
  }
}

export const sendDayStartEmail = async (dayData) => {
  if (emailDisabled()) return { success: false, error: 'Email disabled (DISABLE_EMAIL=1)' }
  const { startedBy, startedAt } = dayData
  const date = new Date(startedAt).toLocaleDateString('en-US', {
    weekday: 'long',
    year: 'numeric',
    month: 'long',
    day: 'numeric',
  })
  const time = new Date(startedAt).toLocaleTimeString('en-US', {
    hour: '2-digit',
    minute: '2-digit',
  })

  const html = `
    <!DOCTYPE html>
    <html>
    <head><meta charset="UTF-8"></head>
    <body style="margin: 0; padding: 20px; background: #111;">
      <div style="font-family: Arial, sans-serif; max-width: 500px; margin: 0 auto; padding: 20px; background: #1a1a1a; color: #fff; border-radius: 12px;">
        <h2 style="text-align: center; color: #4ade80;">[OPEN] ${EMAIL_CONFIG.shopName} - Day Started</h2>
        <div style="background: #2a2a2a; padding: 20px; border-radius: 8px; text-align: center;">
          <p style="font-size: 18px; margin: 0;">${date}</p>
          <p style="color: #888; margin: 10px 0;">Opened at <strong>${time}</strong></p>
          <p style="color: #888; margin: 0;">By: <strong>${startedBy.userName}</strong></p>
        </div>
        <p style="text-align: center; color: #4ade80; margin-top: 20px;">Have a great day!</p>
      </div>
    </body>
    </html>
  `

  try {
    const recipients = getRecipients()
    if (recipients.length === 0) {
      console.log('No email recipients configured')
      return { success: false, error: 'No recipients' }
    }
    await send({
      from: `"${EMAIL_CONFIG.shopName}" <${EMAIL_CONFIG.senderEmail}>`,
      to: recipients.join(', '),
      subject: `[OPEN] ${EMAIL_CONFIG.shopName} - Day Started (${date})`,
      html,
    })
    console.log('Day start email sent!')
    return { success: true }
  } catch (error) {
    console.error('Failed to send day end email:', error)
    return { success: false, error }
  }
}

// The day-end email, built once at close from the saved summary and queued in the outbox
export const buildDayEndEmail = (summary) => {
  const {
    date,
    endedBy,
    endedAt,
    soldItemsList = [],
    soldByCategory = null,
    totalIn = 0,
    inventoryItems = [],
    inventoryTotal = 0,
    staffWages = [],
    totalWages = 0,
    rent = 0,
    fixedCostAmount = null,
    fixedCostCountedEarlier = false,
    fixedCosts = null,
    electricity = null,
    totalOut = 0,
    expectedCash = 0,
    expectedQR = 0,
    creditActivity = [],
    monthToDate = null,
    countedCash = null,
    billCount = 0,
    favorites = [],
    exchangeTotal = 0,
    earlierCloses = [],
    creditOutstanding = null,
    countedQR = null,
    cashDifference = null,
    qrDifference = null,
    startingCash = 0,
    cashFromSales = 0,
    cashFromCredit = 0,
    inventoryCash = 0,
    qrFromSales = 0,
    qrFromCredit = 0,
    backup = null,
  } = summary


  const formattedDate = new Date(date).toLocaleDateString('en-US', {
    weekday: 'long',
    year: 'numeric',
    month: 'long',
    day: 'numeric',
  })
  const time = new Date(endedAt).toLocaleTimeString('en-US', {
    hour: '2-digit',
    minute: '2-digit',
  })

  // Daily emails track money in and out only. Profit/loss is a month-end figure.

  // ✅ FIX: Build sales items HTML with explicit filtering and validation
  // Money In, part 1: sales by item
  const itemsHtml = soldItemsList.length === 0
    ? '<p style="color: #666;">No sales today</p>'
    : soldItemsList.map(item => `
        <div style="display: flex; justify-content: space-between; padding: 5px 0; border-bottom: 1px solid #333;">
          <span>${item.name} <span style="color: #888;">x${item.quantity || 0}</span></span>
          <span style="color: #4ade80;">Rs. ${(item.total || 0).toLocaleString()}</span>
        </div>`).join('')

  // Money In, part 2: each menu category and what it brought in
  const groups = soldByCategory?.length ? soldByCategory : (soldItemsList.length ? [{ name: 'Items', icon: '', total: soldItemsList.reduce((t, i) => t + (i.total || 0), 0), quantity: 0, items: soldItemsList }] : [])
  const salesHtml = groups.length === 0
    ? '<p style="color: #666;">No sales today</p>'
    : groups.map(g => `
        <div style="padding: 6px 0; border-bottom: 1px solid #333;">
          <div style="display: flex; justify-content: space-between; font-weight: bold; padding: 4px 0;">
            <span>${g.icon ? g.icon + ' ' : ''}${g.name}</span>
            <span style="color: #4ade80;">Rs. ${(g.total || 0).toLocaleString()}</span>
          </div>
        </div>`).join('')

  // ✅ FIX: Build inventory items HTML with explicit filtering
  let inventoryHtml = ''
  if (!inventoryItems || inventoryItems.length === 0) {
    inventoryHtml = '<p style="color: #666;">No inventory purchases</p>'
  } else {
    const invParts = []
    inventoryItems.forEach((item) => {
      if (item && item.item) {  // Validate item exists
        invParts.push(`
          <div style="display: flex; justify-content: space-between; padding: 5px 0; border-bottom: 1px solid #333;">
            <span>${item.item} <span style="color: #888;">x${item.quantity || 0}${item.unit ? ' ' + item.unit : ''}</span></span>
            <span style="color: #f87171;">Rs. ${(item.totalPrice || 0).toLocaleString()}</span>
          </div>
        `)
      }
    })
    inventoryHtml = invParts.join('')
  }

  // ✅ FIX: Build staff wages HTML with explicit filtering
  let staffHtml = ''
  if (!staffWages || staffWages.length === 0) {
    staffHtml = '<p style="color: #666;">No staff hours</p>'
  } else {
    const staffParts = []
    staffWages.forEach((staff) => {
      if (staff && staff.name) {  // Validate staff exists
        staffParts.push(`
          <div style="display: flex; justify-content: space-between; padding: 5px 0; border-bottom: 1px solid #333;">
            <span>${staff.name} <span style="color: #888;">${formatShifts(staff.shifts)} · ${staff.hours || 0}h x Rs.${staff.hourlyRate || 0}</span></span>
            <span style="color: #f87171;">Rs. ${(staff.amount || 0).toLocaleString()}</span>
          </div>
        `)
      }
    })
    staffHtml = staffParts.join('')
  }

  const describeCredit = (a) => {
    const amt = `Rs. ${(a.amount || 0).toLocaleString()}`
    if (a.type === 'credit_given') return { text: `${a.name} took ${amt} on credit${a.table ? ` (${a.table})` : ''}`, color: '#fbbf24' }
    if (a.type === 'payment_received') return { text: `${a.name} paid ${amt} ${a.method === 'qr' ? 'by QR' : 'cash'}`, color: '#4ade80' }
    if (a.type === 'creditor_added') return { text: `New creditor: ${a.name}`, color: '#ccc' }
    if (a.type === 'creditor_removed') return { text: `Creditor removed: ${a.name}`, color: '#ccc' }
    return null
  }
  const creditRows = creditActivity.map(a => ({ a, d: describeCredit(a) })).filter(x => x.d)
  const creditHtml = creditRows.length === 0
    ? '<p style="color: #666;">No creditor activity today</p>'
    : creditRows.map(({ a, d }) => `
          <div style="display: flex; justify-content: space-between; padding: 5px 0; border-bottom: 1px solid #333;">
            <span style="color: ${d.color};">${d.text}</span>
            <span style="color: #888; font-size: 12px;">${new Date(a.timestamp).toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' })}${a.by ? ` · ${a.by}` : ''}</span>
          </div>`).join('')

  const html = `
    <!DOCTYPE html>
    <html>
    <head><meta charset="UTF-8"></head>
    <body style="margin: 0; padding: 20px; background: #111;">
      <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; padding: 20px; background: #1a1a1a; color: #fff; border-radius: 12px;">
        <h2 style="text-align: center; color: #f87171;">${EMAIL_CONFIG.shopName} - Day Ended</h2>
        
        <div style="background: #2a2a2a; padding: 15px; border-radius: 8px; text-align: center; margin-bottom: 20px;">
          <p style="font-size: 18px; margin: 0;">${formattedDate}</p>
          <p style="color: #888; margin: 10px 0;">Closed at <strong>${time}</strong> by <strong>${endedBy.userName}</strong></p>
          ${earlierCloses.length ? `<p style="color: #fbbf24; margin: 6px 0 0 0; font-size: 13px;">Reopened after ${earlierCloses.length === 1 ? 'an earlier close' : `${earlierCloses.length} earlier closes`} today (${earlierCloses.map(c => new Date(c.endedAt).toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' })).join(', ')}). These figures cover the whole day.</p>` : ''}
        </div>


        <!-- Summary Row -->
        <table width="100%" cellpadding="0" cellspacing="10" style="margin-bottom: 20px;">
          <tr>
            <td style="background: #1e3d1e; padding: 15px; border-radius: 8px; text-align: center; width: 50%;">
              <p style="margin: 0; color: #888; font-size: 12px;">TOTAL IN</p>
              <p style="margin: 5px 0 0 0; font-size: 20px; color: #4ade80; font-weight: bold;">Rs. ${totalIn.toLocaleString()}</p>
              <p style="margin: 4px 0 0 0; color: #bbf7d0; font-size: 13px;">${billCount} ${billCount === 1 ? 'bill' : 'bills'}</p>
            </td>
            <td style="background: #3d1e1e; padding: 15px; border-radius: 8px; text-align: center; width: 50%;">
              <p style="margin: 0; color: #888; font-size: 12px;">TOTAL OUT</p>
              <p style="margin: 5px 0 0 0; font-size: 20px; color: #f87171; font-weight: bold;">Rs. ${totalOut.toLocaleString()}</p>
            </td>
          </tr>
        </table>

        <!-- Money In Section -->
        <div style="background: #2a2a2a; border-radius: 8px; overflow: hidden; margin-bottom: 15px;">
          <div style="background: #1e3d1e; padding: 10px 15px;">
            <strong>💰 MONEY IN</strong>
          </div>
          <div style="padding: 15px;">
            <p style="color: #888; font-size: 12px; margin: 0 0 8px 0; text-transform: uppercase;">Sales by item</p>
            ${itemsHtml}
            <p style="color: #888; font-size: 12px; margin: 18px 0 8px 0; text-transform: uppercase;">Sales by category</p>
            ${salesHtml}
            ${favorites.length ? `
            <p style="color: #888; font-size: 12px; margin: 18px 0 8px 0; text-transform: uppercase;">⭐ Favorites</p>
            ${favorites.map(f => `
            <div style="display: flex; justify-content: space-between; padding: 6px 0; border-bottom: 1px solid #333;">
              <span><strong>${f.name}</strong> <span style="color: #fbbf24;">${f.quantity.toLocaleString()}${f.unit ? ' ' + f.unit : ''}</span></span>
              <span style="color: #4ade80;">Rs. ${f.revenue.toLocaleString()}</span>
            </div>`).join('')}` : ''}
            <div style="display: flex; justify-content: space-between; padding-top: 10px; margin-top: 10px; border-top: 2px solid #444; font-weight: bold;">
              <span>Total Sales <span style="color: #888; font-weight: normal;">(${billCount} ${billCount === 1 ? 'bill' : 'bills'})</span></span>
              <span style="color: #4ade80;">Rs. ${totalIn.toLocaleString()}</span>
            </div>
          </div>
        </div>

        <!-- Money Out Section -->
        <div style="background: #2a2a2a; border-radius: 8px; overflow: hidden; margin-bottom: 15px;">
          <div style="background: #3d1e1e; padding: 10px 15px;">
            <strong>💸 MONEY OUT - Expenses</strong>
          </div>
          <div style="padding: 15px;">
            <p style="color: #888; font-size: 12px; margin: 0 0 10px 0; text-transform: uppercase;">Inventory (${inventoryItems?.length || 0} items)</p>
            ${inventoryHtml}
            <div style="display: flex; justify-content: space-between; padding: 5px 0; color: #888; font-size: 13px;">
              <span>Inventory Subtotal</span>
              <span>Rs. ${inventoryTotal.toLocaleString()}</span>
            </div>

            <p style="color: #888; font-size: 12px; margin: 15px 0 10px 0; text-transform: uppercase;">Staff Wages (${staffWages?.length || 0} workers)</p>
            ${staffHtml}
            <div style="display: flex; justify-content: space-between; padding: 5px 0; color: #888; font-size: 13px;">
              <span>Wages Subtotal</span>
              <span>Rs. ${totalWages.toLocaleString()}</span>
            </div>

            <p style="color: #888; font-size: 12px; margin: 15px 0 10px 0; text-transform: uppercase;">Fixed Costs</p>
            ${fixedCostCountedEarlier
              ? `<div style="display: flex; justify-content: space-between; padding: 5px 0;"><span>Rent + Internet</span><span style="color: #888;">Rs. ${(fixedCostAmount || 0).toLocaleString()}, already counted in today's earlier close</span></div>`
              : fixedCosts
                ? `<div style="display: flex; justify-content: space-between; padding: 5px 0;"><span>🏠 Rent</span><span style="color: #f87171;">Rs. ${fixedCosts.rent.toLocaleString()}</span></div>
            <div style="display: flex; justify-content: space-between; padding: 5px 0;"><span>🌐 Internet</span><span style="color: #f87171;">Rs. ${fixedCosts.internet.toLocaleString()}</span></div>`
                : `<div style="display: flex; justify-content: space-between; padding: 5px 0;"><span>Rent + Utilities</span><span style="color: #f87171;">Rs. ${rent.toLocaleString()}</span></div>`}
            ${electricity ? `<div style="display: flex; justify-content: space-between; padding: 5px 0;"><span>⚡ Electricity for the month <span style="color: #888;">${electricity.units} units × Rs. ${electricity.rate}</span></span><span style="color: #f87171;">Rs. ${electricity.amount.toLocaleString()}</span></div>` : ''}

            <div style="display: flex; justify-content: space-between; padding-top: 10px; margin-top: 10px; border-top: 2px solid #444; font-weight: bold;">
              <span>Total Expenses</span>
              <span style="color: #f87171;">Rs. ${totalOut.toLocaleString()}</span>
            </div>
          </div>
        </div>

        <!-- Day close summary: the same as the "Day Closed Successfully" screen -->
        ${(() => {
          const diffRow = (d) => d == null ? '' : `
              <div style="display: flex; justify-content: space-between; padding: 4px 0; font-weight: bold; color: ${d === 0 ? '#4ade80' : d > 0 ? '#fbbf24' : '#f87171'};">
                <span>${d === 0 ? 'Matches' : d > 0 ? 'Over' : 'Short'}</span><span>${d === 0 ? '✔' : `Rs. ${Math.abs(d).toLocaleString()}`}</span>
              </div>`
          // How the expected figure was reached, line by line (same lines as Admin → History)
          const line = (label, n, { bold = false, muted = false } = {}) => `
              <div style="display: flex; justify-content: space-between; gap: 10px; padding: 4px 0;${bold ? ' font-weight: bold; border-top: 1px solid #555; margin-top: 4px; padding-top: 8px;' : ''}${muted ? ' color: #aaa;' : ''}"><span>${label}</span><span style="white-space: nowrap;">Rs. ${(n || 0).toLocaleString()}</span></div>`
          const block = (label, steps, expectedLabel, expected, counted, d, note = '') => `
            <div style="background: #333; border-radius: 8px; padding: 12px 15px; margin-bottom: 10px;">
              <div style="color: #aaa; font-size: 13px; margin-bottom: 6px;">${label}</div>
              ${steps.map(([l, n]) => line(l, n, { muted: true })).join('')}
              ${line(`= ${expectedLabel}`, expected, { bold: true })}
              <div style="display: flex; justify-content: space-between; padding: 4px 0;"><span>Counted</span><span style="font-weight: bold;">${counted == null ? '—' : `Rs. ${counted.toLocaleString()}`}</span></div>
              ${diffRow(d)}
              ${note ? `<div style="color: #888; font-size: 11px; margin-top: 6px;">${note}</div>` : ''}
            </div>`
          const cashSteps = [
            ['Opening cash', startingCash],
            ['+ Sales in cash (incl. cash part of split and credit + cash bills)', cashFromSales],
            ['+ Credit repaid in cash', cashFromCredit],
            ['− Inventory bought with cash', inventoryCash],
            ['− Exchanges (QR in, cash given out)', exchangeTotal],
          ]
          const qrSteps = [
            ['+ Sales by QR (incl. QR part of split and credit + QR bills)', qrFromSales],
            ['+ Credit repaid by QR', qrFromCredit],
            ['+ Exchanges (QR in, cash given out)', exchangeTotal],
          ]
          return `
        <div style="background: #2a2a2a; border-radius: 8px; overflow: hidden; margin-bottom: 15px;">
          <div style="background: #2d3d2d; padding: 10px 15px;"><strong>✅ DAY CLOSE SUMMARY</strong></div>
          <div style="padding: 15px;">
            ${block('💵 Cash in counter', cashSteps, 'Expected cash', expectedCash, countedCash, cashDifference)}
            ${block('📱 QR received', qrSteps, 'Expected QR', expectedQR, countedQR, qrDifference, "Inventory paid by QR isn't taken off here (you track that on the phone).")}
            <table width="100%" cellpadding="0" cellspacing="8"><tr>
              <td style="background: #333; padding: 12px; border-radius: 8px; text-align: center; width: 50%;">
                <p style="margin: 0; color: #888; font-size: 12px;">🧾 Total Sales</p>
                <p style="margin: 5px 0 0 0; font-size: 18px; font-weight: bold;">Rs. ${totalIn.toLocaleString()}</p>
                <p style="margin: 2px 0 0 0; color: #888; font-size: 12px;">${billCount} ${billCount === 1 ? 'bill' : 'bills'}</p>
              </td>
              <td style="background: #333; padding: 12px; border-radius: 8px; text-align: center; width: 50%;">
                <p style="margin: 0; color: #888; font-size: 12px;">📦 Inventory Spent</p>
                <p style="margin: 5px 0 0 0; font-size: 18px; font-weight: bold; color: #f87171;">Rs. ${inventoryTotal.toLocaleString()}</p>
              </td>
            </tr></table>
          </div>
        </div>`
        })()}

        <!-- Creditor activity -->
        <div style="background: #2a2a2a; border-radius: 8px; overflow: hidden; margin-bottom: 15px;">
          <div style="background: #3d3420; padding: 10px 15px;">
            <strong>💳 CREDITOR ACTIVITY (${creditRows.length})</strong>
          </div>
          <div style="padding: 15px;">
            ${creditHtml}
            ${creditOutstanding ? `
            <div style="display: flex; justify-content: space-between; padding-top: 10px; margin-top: 10px; border-top: 2px solid #444; font-weight: bold;">
              <span>Total credit remaining</span>
              <span style="color: #fbbf24;">Rs. ${creditOutstanding.total.toLocaleString()}</span>
            </div>` : ''}
          </div>
        </div>

        ${monthToDate ? `
        <!-- Month so far -->
        <div style="background: #2a2a2a; border-radius: 8px; overflow: hidden; margin-bottom: 15px;">
          <div style="background: #1e2d3d; padding: 10px 15px;">
            <strong>📆 ${monthLabel(monthToDate.month).toUpperCase()} SO FAR</strong>
          </div>
          <div style="padding: 10px;">${monthTableHtml(monthToDate, { showNet: true })}</div>
        </div>` : ''}

        ${backup ? `<div style="background: #2a2a2a; border-radius: 8px; padding: 12px 15px; margin-top: 15px; color: #aaa; font-size: 13px;">
          📎 <strong style="color: #fff;">Backup attached:</strong> ${backup.filename}, all the shop's records as of this close (${backup.files.length} files). Keep this email; if the shop computer ever loses its data, this restores it (see DEPLOY.md).
        </div>` : ''}
        <p style="text-align: center; color: #888; font-size: 12px; margin-top: 20px;">
          Generated by ${EMAIL_CONFIG.shopName} POS System
        </p>
      </div>
    </body>
    </html>
  `

  // Test mode: also keep a copy beside the data, so tests can check it against history
  if (emailDisabled()) {
    const outbox = path.join(dataDir(), 'outbox')
    fs.mkdirSync(outbox, { recursive: true })
    fs.writeFileSync(path.join(outbox, `day-end-${summary.dayId}.json`), JSON.stringify({ summary, html }, null, 2))
  }

  return {
    subject: `${EMAIL_CONFIG.shopName} - Daily Summary (${formattedDate}): In Rs.${totalIn.toLocaleString()} · Out Rs.${totalOut.toLocaleString()}`,
    html,
  }
}
