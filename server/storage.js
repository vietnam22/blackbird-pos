import fs from 'fs'

// Crash-safe JSON storage.
//
// The shop laptop can lose power at any moment. A plain writeFileSync that is cut off
// halfway leaves a truncated file. The old readJSON then quietly returned the empty
// default, and the next write replaced the whole file with almost nothing.
//
// writeJSON writes a temp file, flushes it to disk, keeps the previous good copy as
// <file>.bak, and then renames the temp file into place. The rename is atomic, so the
// file on disk is always either the old version or the new one, never half of each.
//
// readJSON falls back to <file>.bak if the main file is unreadable. If neither file can
// be parsed it throws instead of returning the default, so a bad file is never
// silently overwritten.

const parse = (file) => JSON.parse(fs.readFileSync(file, 'utf8'))

export const readJSON = (file, def) => {
  const bak = `${file}.bak`
  if (!fs.existsSync(file) && !fs.existsSync(bak)) return structuredClone(def)
  try {
    return parse(file)
  } catch (err) {
    if (fs.existsSync(bak)) {
      try {
        const data = parse(bak)
        console.warn(`[storage] ${file} unreadable (${err.message}); recovered from backup`)
        return data
      } catch { /* fall through */ }
    }
    throw new Error(`[storage] ${file} is corrupt and no usable backup exists. Not overwriting it. Fix it by hand.`)
  }
}

export const writeJSON = (file, data) => {
  const tmp = `${file}.tmp`
  const fd = fs.openSync(tmp, 'w')
  try {
    fs.writeSync(fd, JSON.stringify(data, null, 2))
    fs.fsyncSync(fd)
  } finally {
    fs.closeSync(fd)
  }
  // Keep the last good version only if it actually parses
  if (fs.existsSync(file)) {
    try { parse(file); fs.copyFileSync(file, `${file}.bak`) } catch { /* current file is bad, keep the old .bak */ }
  }
  fs.renameSync(tmp, file)
}
