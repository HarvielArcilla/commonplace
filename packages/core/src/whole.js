// Files written whole or not at all. The new contents go beside the old,
// all the way to the disk, and only then take their place: a computer that
// loses power finds one or the other, never half of either or nothing.

import fs from 'node:fs'
import path from 'node:path'

// sync: false for what can be made again (many small files at once), where
// waiting for the disk each time would cost more than it saves. next: what
// it's called until it's done.
export function writeWhole (file, contents, { mode, sync = true, next = `${file}.new` } = {}) {
  try {
    const fd = fs.openSync(next, 'w', mode ?? 0o666)
    try {
      fs.writeFileSync(fd, contents)
      if (mode !== undefined) try { fs.fchmodSync(fd, mode & 0o7777) } catch {}
      if (sync) fs.fsyncSync(fd)
    } finally { fs.closeSync(fd) }
    fs.renameSync(next, file)
  } catch (err) {
    fs.rmSync(next, { force: true }) // (a full disk, say: the old one stays)
    throw err
  }
  if (sync && process.platform !== 'win32') {
    // (The new name itself, too.)
    try { const dir = fs.openSync(path.dirname(file), 'r'); try { fs.fsyncSync(dir) } finally { fs.closeSync(dir) } } catch {}
  }
}

export const writeSaved = (file, value, options) => writeWhole(file, JSON.stringify(value, null, 2), options)

// What writeSaved kept, or `fallback` when there's nothing yet. One that
// can't be made sense of is put aside (.damaged) rather than written over;
// one that can't be read at all (no permission, a failing disk) is an error,
// since starting again from nothing would replace what's still there.
export function readSaved (file, fallback = null) {
  let text
  try { text = fs.readFileSync(file, 'utf8') } catch (err) { if (err.code === 'ENOENT') return fallback; throw err }
  try {
    const value = JSON.parse(text)
    if (value && typeof value === 'object') return value
  } catch {}
  console.warn(`${path.basename(file)} was damaged, so it was put aside as ${path.basename(file)}.damaged.`)
  fs.renameSync(file, `${file}.damaged`)
  return fallback
}
