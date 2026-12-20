// Put the shop's data back from a daily backup zip (attached to every day-end email).
//
//   node scripts/restore-backup.mjs ~/Downloads/backup-2026-12-20.zip
//
// Stop the POS first (Ctrl+C in its window). The current data files are copied to
// server/data/before-restore-<time>/ before anything is replaced, so a restore can be
// undone. --to <folder> restores into another folder instead of server/data.
import fs from 'fs'
import path from 'path'
import { fileURLToPath } from 'url'
import { readZip } from '../server/backup.js'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const args = process.argv.slice(2)
const toAt = args.indexOf('--to')
const target = toAt >= 0 ? path.resolve(args[toAt + 1]) : path.join(ROOT, 'server', 'data')
const zipPath = args.find((a, i) => !a.startsWith('--') && i !== toAt + 1)
const fail = (msg) => { console.error(`\n❌ ${msg}\n`); process.exit(1) }

if (!zipPath) fail('Which backup? Usage: node scripts/restore-backup.mjs path/to/backup-YYYY-MM-DD.zip')
if (!fs.existsSync(zipPath)) fail(`Can't find ${zipPath}`)

// Restoring under a running POS would be overwritten by its next save
if (toAt < 0) {
  const running = await fetch('http://localhost:3001/api/days/current').then(() => true, () => false)
  if (running) fail('The POS is still running. Stop it first (Ctrl+C in its window), then run this again.')
}

let files
try { files = readZip(fs.readFileSync(zipPath)) } catch (e) { fail(`${zipPath} isn't a backup zip (${e.message})`) }
files = files.filter(f => /^[\w.-]+\.json$/.test(f.name)) // plain data files only, nothing outside the folder
if (!files.some(f => f.name === 'days.json') || !files.some(f => f.name === 'bills.json')) fail(`${zipPath} doesn't look like a Blackbird backup (no days.json / bills.json)`)
for (const f of files) {
  try { JSON.parse(f.data.toString('utf8')) } catch { fail(`${f.name} in the backup is damaged`) }
}

fs.mkdirSync(target, { recursive: true })
const existing = fs.readdirSync(target).filter(f => f.endsWith('.json'))
if (existing.length) {
  const saved = path.join(target, `before-restore-${new Date().toISOString().replace(/[:.]/g, '-')}`)
  fs.mkdirSync(saved)
  for (const f of existing) fs.copyFileSync(path.join(target, f), path.join(saved, f))
  console.log(`Current data copied to ${saved}`)
}
for (const f of files) {
  const dest = path.join(target, f.name)
  const tmp = `${dest}.tmp`
  const fd = fs.openSync(tmp, 'w')
  try { fs.writeSync(fd, f.data); fs.fsyncSync(fd) } finally { fs.closeSync(fd) }
  fs.renameSync(tmp, dest)
  fs.rmSync(`${dest}.bak`, { force: true }) // an old .bak must not win over the restored file
}

const days = JSON.parse(files.find(f => f.name === 'days.json').data.toString('utf8'))
const last = days.history?.at(-1)
console.log(`\n✅ Restored ${files.length} files into ${target}`)
console.log(`   ${days.history?.length || 0} closed days${last ? `, the last one closed ${new Date(last.endedAt).toLocaleString('en-NP')}` : ''}.`)
console.log('   Start the POS again as usual.\n')
