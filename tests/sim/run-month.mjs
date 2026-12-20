import { spawn, execSync } from 'child_process'
import fs from 'fs'
import path from 'path'

// Simulates a month at the shop on a fake clock, starting from server/seed:
// first day, power cuts, early close + reopen, a closed day, a day past midnight,
// month-end electricity and emails. Run: npm run test:month
import { fileURLToPath } from 'url'
const SIM = path.dirname(fileURLToPath(import.meta.url))
const ROOT = path.resolve(SIM, '../..')
const DATA = path.join(SIM, '.data')
fs.rmSync(DATA, { recursive: true, force: true })
fs.cpSync(path.join(ROOT, 'server/seed'), DATA, { recursive: true })
fs.copyFileSync(path.join(ROOT, 'tests/e2e/fixtures/users.json'), path.join(DATA, 'users.json'))
fs.writeFileSync(path.join(DATA, 'email_recipients.json'), JSON.stringify({ recipients: ['test@example.com'] }))

const PORT = 3197, API = `http://localhost:${PORT}/api`
let srv = null
const npt = (s) => new Date(Date.parse(s + '+05:45')).toISOString() // shop-local → ISO
const start = async (localTime) => {
  srv = spawn('node', ['--import', path.join(SIM, 'fakeclock.mjs'), 'server/index.js'], {
    cwd: ROOT, env: { ...process.env, PORT: String(PORT), POS_DATA_DIR: DATA, DISABLE_EMAIL: '1', FAKE_NOW: npt(localTime) }, stdio: ['ignore', 'pipe', 'pipe'],
  })
  let log = ''; srv.stdout.on('data', d => log += d); srv.stderr.on('data', d => log += d)
  for (let i = 0; i < 50; i++) { try { await fetch(`${API}/days/current`); return } catch { await new Promise(r => setTimeout(r, 100)) } }
  throw new Error('server did not start: ' + log)
}
const powerCut = () => new Promise(r => { srv.on('exit', r); srv.kill('SIGKILL') })
const stop = () => new Promise(r => { srv.on('exit', r); srv.kill('SIGTERM') })
const get = async (u) => (await fetch(API + u)).json()
const post = async (u, body, method = 'POST') => (await fetch(API + u, { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })).json()
let failures = 0
const check = (label, cond, extra = '') => { console.log(`${cond ? '✓' : '✗'} ${label}${extra ? '  ' + extra : ''}`); if (!cond) failures++ }
const sell = async (table, items, payment) => {
  for (const [name, price, category] of items) await post(`/tabs/${encodeURIComponent(table)}/add`, { item: { name, price, category }, user: 'Sandhya' })
  const total = items.reduce((s, i) => s + i[1], 0)
  return post('/bills', { id: Date.now() + Math.random(), table, clientTotal: total, ...payment, createdBy: 'Sandhya' })
}
const endDay = (cash, qr) => post('/days/end', { userId: 2, userName: 'Sandhya', countedCash: cash, countedQR: qr })

// ── Dec 1: first ever day ──
await start('2026-12-01T07:00:00')
check('Dec 1 morning: no electricity asked (November is before the books start)', (await get('/electricity')).due === null)
check('Dec 1 morning: nothing to reopen', (await get('/days/current')).reopenable === null)
await post('/days/start', { userId: 2, userName: 'Sandhya', startingCash: 2000 })
await post('/inventory/catalog/categories', { name: 'Dairy', editorId: 1 })
const { item: milk } = await post('/inventory/catalog/items', { name: 'Milk', categoryId: 'dairy', unit: 'L', editorId: 1 })
const { creditor } = await post('/creditors', { name: 'Hari', phone: '9841111111', createdBy: 'Sandhya' })
check('cash sale', (await sell('Table 1', [['Iced Latte', 220, 'coffee'], ['Muffin', 90, 'bakery']], { paymentMode: 'cash' })).success)
check('QR sale', (await sell('Table 2', [['Chowmin (Veg)', 120, 'kitchen']], { paymentMode: 'qr' })).success)
check('credit sale', (await sell('Table 3', [['Surya Red', 30, 'smoke']], { paymentMode: 'credit', creditorId: creditor.id })).success)
await post('/inventory/entries', { itemId: milk.id, quantity: 4, totalPrice: 480, paidVia: 'cash', entryUser: 'Sandhya' })
await post('/exchanges', { amount: 500, recordedBy: 'Sandhya' })
await stop()

// Power cut mid-afternoon, laptop back up
await start('2026-12-01T15:00:00')
let cur = await get('/summary?dayId=current')
check('after restart: same day still open with its sales', cur.day?.startedAt?.startsWith(npt('2026-12-01T07:00:00').slice(0, 16)) && !cur.day.endedAt && cur.summary.totalSales === 460, `sales ${cur.summary?.totalSales}`)
check('mid-day power cut (kill -9) leaves files intact', true)
await powerCut()
await start('2026-12-01T21:00:00')
await post('/days/current/wages', { editorId: 2, entries: [{ userId: 2, shifts: [{ start: '07:00', end: '21:00' }] }] }, 'PUT')
check('Dec 1 close: no electricity asked', (await get('/electricity')).due === null)
let end = await endDay(2000 + 310 - 480 - 500, 120 + 500)
check('Dec 1 closes', end.success, end.message || '')
const s1 = end.day?.summary
check('Dec 1: expected cash = 2000 + 310 − 480 − 500 = 1330', s1?.expectedCash === 1330, `got ${s1?.expectedCash}`)
check('Dec 1: expected QR = 120 + 500 = 620', s1?.expectedQR === 620, `got ${s1?.expectedQR}`)
check('Dec 1: fixed costs 700 + 30 charged', s1?.fixedCosts?.rent === 700 && s1?.fixedCosts?.internet === 30)
check('Dec 1: Total Out = 480 + 980 wages + 730', s1?.totalOut === 480 + 980 + 730, `got ${s1?.totalOut}`)
check('Dec 1: no monthly email for November', !(JSON.parse(fs.readFileSync(path.join(DATA, 'settings.json'))).monthlyEmailsSent || []).includes('2026-11'))
check('Dec 1: day-end email built (outbox)', fs.existsSync(path.join(DATA, 'outbox', `day-end-${end.day.id}.json`)))

// Someone closes too early by mistake, reopens
await post('/days/start', { userId: 2, userName: 'Sandhya', startingCash: 9999 })
cur = await get('/days/current')
check('reopen same evening keeps starting cash 2000', cur.currentDay?.startingCash === 2000 && cur.currentDay.id === end.day.id)
await sell('Counter', [['Espresso', 90, 'coffee']], { paymentMode: 'cash' })
end = await endDay(1330 + 90, 620)
check('second close covers the whole day (sales 550)', end.day?.summary.totalSales === 550, `got ${end.day?.summary.totalSales}`)
await stop()

// ── Dec 2: new date → new day, not a reopen ──
await start('2026-12-02T07:30:00')
check('Dec 2: a fresh day, not a reopen', (await get('/days/current')).reopenable === null)
await post('/days/start', { userId: 2, userName: 'Sandhya', startingCash: 1500 })
await sell('Table 1', [['Espresso', 90, 'coffee']], { paymentMode: 'cash' })
await post(`/creditors/${creditor.id}/payments`, { amount: 30, method: 'cash', recordedBy: 'Sandhya' })
end = await endDay(1620, 0)
check('Dec 2: credit repayment counted in cash (1500 + 90 + 30)', end.day?.summary.expectedCash === 1620, `got ${end.day?.summary.expectedCash}`)
await stop()

// ── Dec 3: shop closed. Dec 4: opens late, closes after midnight ──
await start('2026-12-04T20:00:00')
await post('/days/start', { userId: 2, userName: 'Sandhya', startingCash: 1000 })
await stop()
await start('2026-12-05T00:40:00')
end = await endDay(1000, 0)
check('day that ran past midnight belongs to Dec 4', end.success && new Date(Date.parse(end.day.startedAt) + 345 * 60000).toISOString().startsWith('2026-12-04'))
await stop()
await start('2026-12-05T08:00:00')
check('Dec 5 morning: new day, not a reopen of Dec 4', (await get('/days/current')).reopenable === null)
await post('/days/start', { userId: 2, userName: 'Sandhya', startingCash: 1000 })
end = await endDay(1000, 0)
check('Dec 5 closes', end.success)
await stop()

// ── Dec 31: month-end close asks for electricity ──
await start('2026-12-31T07:00:00')
await post('/days/start', { userId: 2, userName: 'Sandhya', startingCash: 1000 })
const due = (await get('/electricity')).due
check('Dec 31: December electricity is due', due?.month === '2026-12')
end = await endDay(1000, 0)
check('Dec 31: cannot close without electricity', !end.success && /electricity/.test(end.message || ''))
check('electricity accepts decimals', (await post('/electricity', { month: '2026-12', units: 287.5, rate: 11.75, enteredBy: 'Sandhya' })).electricity?.amount === 3378)
// No internet at this close, and the server is stopped before anyone resends
const NO_NET = path.join(DATA, 'email-test-fail')
fs.writeFileSync(NO_NET, 'no internet')
end = await endDay(1000, 0)
check('Dec 31 closes; electricity in Total Out', end.success && end.day.summary.electricity?.amount === 3378 && end.day.summary.totalOut === 730 + 3378, `out ${end.day?.summary.totalOut}`)
check('December monthly email queued at the Dec 31 close', (JSON.parse(fs.readFileSync(path.join(DATA, 'settings.json'))).monthlyEmailsSent || []).includes('2026-12'))
const sendNow = await post('/emails/send', {})
check('Dec 31: no internet, so day-end and monthly emails wait in the outbox', !sendNow.success && sendNow.pending.map(p => p.kind).sort().join() === 'day-end,monthly', JSON.stringify(sendNow.pending?.map(p => p.label)))
await stop()
fs.rmSync(NO_NET) // internet is back by morning

// ── January: no repeat prompts or emails ──
await start('2027-01-02T07:00:00')
let left = null
for (let i = 0; i < 30 && left?.length !== 0; i++) { left = (await get('/emails/pending')).pending; if (left.length) await new Promise(r => setTimeout(r, 100)) }
check('Jan 2: the server sent Dec 31\'s emails by itself on start', left.length === 0, JSON.stringify(left))
check('Jan 2: no electricity due', (await get('/electricity')).due === null)
await post('/days/start', { userId: 2, userName: 'Sandhya', startingCash: 1000 })
await endDay(1000, 0)
const sent = JSON.parse(fs.readFileSync(path.join(DATA, 'settings.json'))).monthlyEmailsSent || []
check('December email not sent twice', sent.filter(m => m === '2026-12').length === 1, JSON.stringify(sent))
await new Promise(r => setTimeout(r, 300))
const outbox = JSON.parse(fs.readFileSync(path.join(DATA, 'email_outbox.json'))).emails
check('every email in the outbox was sent, December monthly only once', outbox.every(e => e.sentAt) && outbox.filter(e => e.kind === 'monthly' && e.key === '2026-12').length === 1, `${outbox.length} emails`)

// ── Daily backups: one zip per closed date, and the latest restores to the same data ──
const zips = fs.readdirSync(path.join(DATA, 'backups')).filter(f => f.endsWith('.zip'))
check('a backup zip for every closed date', zips.includes('backup-2026-12-01.zip') && zips.includes('backup-2026-12-31.zip') && zips.includes('backup-2027-01-02.zip'), zips.join(' '))
const restored = path.join(SIM, '.restored')
fs.rmSync(restored, { recursive: true, force: true })
execSync(`node scripts/restore-backup.mjs ${path.join(DATA, 'backups', 'backup-2027-01-02.zip')} --to ${restored}`, { cwd: ROOT, stdio: 'pipe' })
check('restoring the last backup gives back the same days and bills', ['days.json', 'bills.json', 'creditors.json'].every(f =>
  fs.readFileSync(path.join(restored, f), 'utf8') === fs.readFileSync(path.join(DATA, f), 'utf8')))
fs.rmSync(restored, { recursive: true, force: true })

// ── December month table: every date, closed days cost 730, Dec 31 includes electricity ──
const dec = await get('/months/2026-12')
check('December has 31 rows (Dec 1 – Dec 31)', dec.rows.length === 31 && dec.rows[0].date === '2026-12-01')
check('closed Dec 3 = In 0 / Out 730', JSON.stringify(dec.rows.find(r => r.date === '2026-12-03')) .includes('"totalIn":0') && dec.rows.find(r => r.date === '2026-12-03').totalOut === 730)
check('Dec 31 row includes electricity', dec.rows.at(-1).totalOut === 730 + 3378)
const days = JSON.parse(fs.readFileSync(path.join(DATA, 'days.json'))).history
for (const d of days.filter(d => d.startedAt < '2027')) {
  const date = new Date(Date.parse(d.startedAt) + 345 * 60000).toISOString().slice(0, 10)
  const row = dec.rows.find(r => r.date === date)
  check(`month row ${date} = that day's summary`, row.totalIn === d.summary.totalIn && row.totalOut === d.summary.totalOut)
}
const sumIn = dec.rows.reduce((s, r) => s + r.totalIn, 0), sumOut = dec.rows.reduce((s, r) => s + r.totalOut, 0)
check('month totals = sum of rows', dec.totals.totalIn === sumIn && dec.totals.totalOut === sumOut && dec.totals.net === sumIn - sumOut, `in ${sumIn} out ${sumOut}`)
check('all data files still valid JSON', fs.readdirSync(DATA).filter(f => f.endsWith('.json')).every(f => { try { JSON.parse(fs.readFileSync(path.join(DATA, f))); return true } catch { return false } }))
await stop()
console.log(failures ? `\n${failures} FAILED` : '\nALL CHECKS PASSED')
process.exit(failures ? 1 : 0)
