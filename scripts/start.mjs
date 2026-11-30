// `npm start`: everything the shop laptop needs in one command.
//  1. installs dependencies the first time (or after an update changes them)
//  2. starts the server (port 3001) and the app (port 5173) together
//  3. opens the app in the browser
// Ctrl+C stops both. Don't use Ctrl+Z: that only pauses them and keeps the port busy.
import { spawn, spawnSync } from 'child_process'
import fs from 'fs'
import path from 'path'
import { fileURLToPath } from 'url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const isWin = process.platform === 'win32'
const npm = isWin ? 'npm.cmd' : 'npm'
// Normally 3001 (server) and 5173 (app); PORT / APP_PORT override them (used for rehearsals)
const SERVER_PORT = process.env.PORT || '3001'
const APP_PORT = process.env.APP_PORT || '5173'
if (process.env.PORT) process.env.VITE_API_URL = `http://localhost:${SERVER_PORT}/api`

const [major, minor] = process.versions.node.split('.').map(Number)
if (major < 20 || (major === 20 && minor < 19)) {
  console.error(`\n✖ Node ${process.versions.node} is too old. Install Node 20.19 or newer from https://nodejs.org, then run npm start again.\n`)
  process.exit(1)
}

// Install when node_modules is missing or older than package-lock.json (e.g. after git pull)
const lock = path.join(ROOT, 'package-lock.json')
const marker = path.join(ROOT, 'node_modules', '.package-lock.json')
if (!fs.existsSync(marker) || fs.statSync(lock).mtimeMs > fs.statSync(marker).mtimeMs) {
  console.log('Installing (first run or after an update)…')
  const r = spawnSync(npm, ['install', '--no-audit', '--no-fund'], { cwd: ROOT, stdio: 'inherit', shell: isWin })
  if (r.status !== 0) { console.error('\n✖ npm install failed. Check the internet connection and try again.\n'); process.exit(1) }
}

const children = []
const run = (label, cmd, args) => {
  const child = spawn(cmd, args, { cwd: ROOT, stdio: ['ignore', 'pipe', 'pipe'], shell: isWin })
  const prefix = (chunk) => chunk.toString().split('\n').filter(Boolean).map(l => `[${label}] ${l}`).join('\n') + '\n'
  child.stdout.on('data', d => process.stdout.write(prefix(d)))
  child.stderr.on('data', d => process.stderr.write(prefix(d)))
  child.on('exit', code => {
    if (!stopping) { console.error(`\n✖ ${label} stopped (code ${code}). Stopping everything; run npm start again.\n`); stopAll(1) }
  })
  children.push(child)
  return child
}

let stopping = false
const stopAll = (code = 0) => {
  if (stopping) return
  stopping = true
  for (const c of children) { try { c.kill() } catch { /* already gone */ } }
  setTimeout(() => process.exit(code), 300)
}
process.on('SIGINT', () => stopAll(0))
process.on('SIGTERM', () => stopAll(0))

run('server', process.execPath, ['server/index.js'])
const app = run('app', npm, ['run', 'dev', '--', '--port', APP_PORT, '--strictPort'])

// Open the browser once the app is ready
let opened = false
app.stdout.on('data', d => {
  if (opened || !d.toString().includes(`localhost:${APP_PORT}`)) return
  opened = true
  const url = `http://localhost:${APP_PORT}`
  console.log(`\n✔ Blackbird POS is running: ${url}\n  (Ctrl+C here stops it)\n`)
  if (process.env.NO_BROWSER) return
  const opener = isWin ? ['cmd', ['/c', 'start', '', url]] : process.platform === 'darwin' ? ['open', [url]] : ['xdg-open', [url]]
  spawn(opener[0], opener[1], { stdio: 'ignore', detached: true }).on('error', () => {}).unref()
})
