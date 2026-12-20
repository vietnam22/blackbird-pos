// Daily backup: a .zip of every shop data file, made at each close and attached to the
// day-end email, so Gmail holds a copy of the shop's records for every day.
// A copy is also kept in <data>/backups/ (the last 30). Restore with
// `node scripts/restore-backup.mjs backup-YYYY-MM-DD.zip` (see DEPLOY.md).
//
// The zip is written by hand (Node's zlib, no extra packages): standard "deflate" zip
// files that any computer can open by double-clicking.
import fs from 'fs'
import path from 'path'
import zlib from 'zlib'

const KEEP = 30
// Not shop records: the email outbox (built emails) and the .bak/.tmp safety copies
const included = (f) => f.endsWith('.json') && f !== 'email_outbox.json'

// Zip format: local header + data for each file, then the central directory
export const makeZip = (files) => { // files: [{ name, data: Buffer }]
  const parts = [], central = []
  let offset = 0
  const now = new Date()
  const dosTime = (now.getHours() << 11) | (now.getMinutes() << 5) | (now.getSeconds() >> 1)
  const dosDate = ((now.getFullYear() - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate()
  for (const { name, data } of files) {
    const nameBuf = Buffer.from(name, 'utf8')
    const packed = zlib.deflateRawSync(data)
    const crc = zlib.crc32(data)
    const local = Buffer.alloc(30)
    local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(20, 4); local.writeUInt16LE(0x0800, 6)
    local.writeUInt16LE(8, 8); local.writeUInt16LE(dosTime, 10); local.writeUInt16LE(dosDate, 12)
    local.writeUInt32LE(crc, 14); local.writeUInt32LE(packed.length, 18); local.writeUInt32LE(data.length, 22)
    local.writeUInt16LE(nameBuf.length, 26); local.writeUInt16LE(0, 28)
    const dir = Buffer.alloc(46)
    dir.writeUInt32LE(0x02014b50, 0); dir.writeUInt16LE(20, 4); dir.writeUInt16LE(20, 6); dir.writeUInt16LE(0x0800, 8)
    dir.writeUInt16LE(8, 10); dir.writeUInt16LE(dosTime, 12); dir.writeUInt16LE(dosDate, 14)
    dir.writeUInt32LE(crc, 16); dir.writeUInt32LE(packed.length, 20); dir.writeUInt32LE(data.length, 24)
    dir.writeUInt16LE(nameBuf.length, 28); dir.writeUInt32LE(offset, 42)
    parts.push(local, nameBuf, packed)
    central.push(dir, nameBuf)
    offset += local.length + nameBuf.length + packed.length
  }
  const dirBuf = Buffer.concat(central)
  const end = Buffer.alloc(22)
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(files.length, 8); end.writeUInt16LE(files.length, 10)
  end.writeUInt32LE(dirBuf.length, 12); end.writeUInt32LE(offset, 16)
  return Buffer.concat([...parts, dirBuf, end])
}

// Read a zip made by makeZip (or any plain deflate/stored zip): [{ name, data }]
export const readZip = (buf) => {
  const endAt = buf.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]))
  if (endAt < 0) throw new Error('Not a zip file')
  const count = buf.readUInt16LE(endAt + 10)
  let p = buf.readUInt32LE(endAt + 16)
  const out = []
  for (let i = 0; i < count; i++) {
    const method = buf.readUInt16LE(p + 10), size = buf.readUInt32LE(p + 20)
    const nameLen = buf.readUInt16LE(p + 28), extraLen = buf.readUInt16LE(p + 30), commentLen = buf.readUInt16LE(p + 32)
    const localAt = buf.readUInt32LE(p + 42)
    const name = buf.toString('utf8', p + 46, p + 46 + nameLen)
    const dataAt = localAt + 30 + buf.readUInt16LE(localAt + 26) + buf.readUInt16LE(localAt + 28)
    const raw = buf.subarray(dataAt, dataAt + size)
    out.push({ name, data: method === 8 ? zlib.inflateRawSync(raw) : Buffer.from(raw) })
    p += 46 + nameLen + extraLen + commentLen
  }
  return out
}

// Zip the data folder into <data>/backups/backup-<date>.zip (a reclose the same date
// replaces it) and keep the newest 30. Returns { filename, path, files, bytes }.
export const writeBackup = (dataDir, date) => {
  const files = fs.readdirSync(dataDir).filter(included).sort()
    .map(name => ({ name, data: fs.readFileSync(path.join(dataDir, name)) }))
  const zip = makeZip(files)
  const dir = path.join(dataDir, 'backups')
  fs.mkdirSync(dir, { recursive: true })
  const filename = `backup-${date}.zip`
  const target = path.join(dir, filename)
  // Same crash-safe pattern as storage.js: never leave a half-written zip
  const tmp = `${target}.tmp`
  const fd = fs.openSync(tmp, 'w')
  try { fs.writeSync(fd, zip); fs.fsyncSync(fd) } finally { fs.closeSync(fd) }
  fs.renameSync(tmp, target)
  const old = fs.readdirSync(dir).filter(f => /^backup-.*\.zip$/.test(f)).sort().reverse().slice(KEEP)
  for (const f of old) fs.rmSync(path.join(dir, f), { force: true })
  return { filename, path: target, files: files.map(f => f.name), bytes: zip.length }
}
