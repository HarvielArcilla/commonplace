// Local, append-only persistence for Yjs documents.
//
// Each document gets a folder:
//   snapshot.bin  - the whole document state at the last compaction
//   updates.log   - length-prefixed Yjs updates appended since then
//   state.json    - small bookkeeping (sync status, which edits peers have)
//
// Appends are synchronous so an edit is on disk before we tell anyone about it.
//
// With a key (docs/MODEL.md, "Sealed"), everything is encrypted on disk:
// each file, and each update in the log, sealed with AES-GCM under this
// computer's storage key, which lives in the system keychain. Files written
// before there was a key are still read, and are encrypted the next time
// they're written. exportDoc gives plain contents (moving to another
// computer re-encrypts them under that computer's key).

import { $t } from '@commonplace/words'
import fs from 'node:fs'
import path from 'node:path'
import * as Y from 'yjs'
import { seal, open } from './crypto.js'
import { writeWhole } from './whole.js'

const COMPACT_AFTER = 500
const SPARE = /\.(new|damaged)$/ // half written, or put aside
const MAGIC = Buffer.from('CPE1') // an encrypted file or log record starts with this

// A log is one block after another: a length, then that many bytes.
function block (bytes) {
  const len = Buffer.alloc(4)
  len.writeUInt32BE(bytes.length)
  return Buffer.concat([len, bytes])
}
// The one at `at`, or null if there isn't a whole one there.
function blockAt (buf, at) {
  if (at + 4 > buf.length) return null
  const end = at + 4 + buf.readUInt32BE(at)
  return end > buf.length ? null : { bytes: buf.subarray(at + 4, end), end }
}

export class FileStore {
  constructor (dir, { key = null } = {}) {
    this.dir = dir
    this.key = key ? Buffer.from(key) : null
    fs.mkdirSync(dir, { recursive: true })
  }

  // Bytes as they go to disk, and back.
  _seal (bytes) {
    return this.key ? Buffer.concat([MAGIC, seal(this.key, Buffer.from(bytes))]) : Buffer.from(bytes)
  }

  _open (bytes) {
    if (!bytes.subarray(0, 4).equals(MAGIC)) return bytes // from before there was a key
    if (!this.key) throw new Error($t('This computer’s files are encrypted, and its storage key is missing.'))
    const plain = open(this.key, bytes.subarray(4))
    if (!plain) throw new Error($t('A file couldn’t be decrypted with this computer’s storage key.'))
    return plain
  }

  _read (file) { return this._open(fs.readFileSync(file)) }

  // For what else a Drive keeps beside its files (activity, templates):
  // encrypted the same way. Whole or not at all. (Plain from before: read,
  // and encrypted when it's next written.)
  readBeside (file) { return this._read(file) }
  writeBeside (file, bytes) {
    writeWhole(file, this._seal(Buffer.from(bytes)), { mode: 0o600 })
  }

  _write (file, bytes, mode) {
    // (Many small files at once, which can all be made again.)
    writeWhole(file, this._seal(bytes), { mode, sync: false })
  }

  _docDir (id) {
    if (!/^[a-z0-9-]+$/.test(id)) throw new Error('bad document id')
    return path.join(this.dir, id)
  }

  has (id) {
    return fs.existsSync(this._docDir(id))
  }

  // Applies everything on disk to ydoc. Compacts if the log has grown long.
  load (id, ydoc) {
    const dir = this._docDir(id)
    fs.mkdirSync(dir, { recursive: true })
    const snapshot = path.join(dir, 'snapshot.bin')
    const log = path.join(dir, 'updates.log')
    if (fs.existsSync(snapshot)) Y.applyUpdate(ydoc, this._read(snapshot), 'disk')
    let count = 0
    let plain = false
    for (const { bytes, sealed } of this._readLog(log, Y.decodeUpdate)) {
      if (!sealed) plain = true
      Y.applyUpdate(ydoc, bytes, 'disk')
      count++
    }
    // (Compacting also encrypts what was written before there was a key.)
    if (count > COMPACT_AFTER || (this.key && (plain || this._plainFile(snapshot)))) this.compact(id, ydoc)
    return count
  }

  _plainFile (file) {
    try {
      const fd = fs.openSync(file, 'r')
      const head = Buffer.alloc(4)
      fs.readSync(fd, head, 0, 4, 0)
      fs.closeSync(fd)
      return !head.equals(MAGIC)
    } catch { return false }
  }

  append (id, bytes, log = 'updates.log') {
    fs.appendFileSync(path.join(this._docDir(id), log), block(this._seal(bytes)))
  }

  // Everything in one of a document's logs, oldest first; and a log written
  // anew.
  records (id, log) { return this._readLog(path.join(this._docDir(id), log)).map((r) => r.bytes) }

  // A log's blocks, opened: [{ bytes, sealed }]. The power can go in the
  // middle of the last one, and what's added after half a block is read as
  // part of it. So half a block at the end is cut off, before anything's
  // added; and where later ones did follow it, they're found again by how
  // each begins, and the log is written anew without the half (the old one
  // is kept beside it, .damaged). check: throws if a plain block isn't
  // what it should be. (A sealed one that opens is.)
  _readLog (file, check = () => {}) {
    if (!fs.existsSync(file)) return []
    const buf = fs.readFileSync(file)
    const found = []
    const raw = []
    let last = 0 // where the last good one ends
    let hurt = false
    let failed = null
    for (let at = 0; at < buf.length;) {
      const b = blockAt(buf, at)
      let bytes = null
      if (b) try { bytes = this._open(b.bytes); if (bytes === b.bytes) check(bytes) } catch (err) { bytes = null; failed ||= err }
      if (bytes) {
        if (at !== last) hurt = true
        found.push({ bytes, sealed: bytes !== b.bytes })
        raw.push(b.bytes)
        last = at = b.end
        continue
      }
      const next = this.key ? buf.indexOf(MAGIC, at + 5) : -1
      if (next < 0) break
      at = Math.max(at + 1, next - 4)
    }
    // (Nothing in it opens: that isn't a cut, it's the wrong key.)
    if (!found.length && failed) throw failed
    if (hurt || (failed && last < buf.length)) {
      fs.copyFileSync(file, `${file}.damaged`)
      writeWhole(file, Buffer.concat(raw.map(block)))
    } else if (last < buf.length) fs.truncateSync(file, last)
    return found
  }

  writeRecords (id, log, records) {
    const file = path.join(this._docDir(id), log)
    writeWhole(file, Buffer.concat(records.map((r) => block(this._seal(r)))), { sync: false })
  }

  compact (id, ydoc) {
    const dir = this._docDir(id)
    // (The snapshot is on the disk before the edits in it leave the log.)
    const log = path.join(dir, 'updates.log')
    const had = fs.existsSync(log) && fs.statSync(log).size > 0
    writeWhole(path.join(dir, 'snapshot.bin'), this._seal(Y.encodeStateAsUpdate(ydoc)), { sync: had })
    fs.writeFileSync(log, Buffer.alloc(0))
  }

  // What's on disk of a document's contents, to tell whether they changed.
  stampOf (id) {
    const size = (name) => { try { return fs.statSync(path.join(this._docDir(id), name)).size } catch { return 0 } }
    return `${size('snapshot.bin')}+${size('updates.log')}`
  }

  readState (id) { return this.readJSON(id, 'state') }

  writeState (id, state) { this.writeJSON(id, 'state', state) }

  readJSON (id, name) {
    try {
      return JSON.parse(this._read(path.join(this._docDir(id), `${name}.json`)).toString('utf8'))
    } catch {
      return null
    }
  }

  writeJSON (id, name, value) {
    const dir = this._docDir(id)
    fs.mkdirSync(dir, { recursive: true })
    this._write(path.join(dir, `${name}.json`), Buffer.from(JSON.stringify(value)), 0o600)
  }

  readBinary (id, name) {
    try { return new Uint8Array(this._read(path.join(this._docDir(id), `${name}.bin`))) } catch { return null }
  }

  writeBinary (id, name, bytes) {
    const dir = this._docDir(id)
    fs.mkdirSync(dir, { recursive: true })
    this._write(path.join(dir, `${name}.bin`), Buffer.from(bytes))
  }

  removeFile (id, name) {
    if (!/^[a-z0-9._-]+$/i.test(name)) throw new Error('bad file name')
    fs.rmSync(path.join(this._docDir(id), name), { force: true })
  }

  // Every file belonging to one document, decrypted, for moving it to
  // another computer (over an encrypted connection, or into a backup that's
  // encrypted with its own key).
  exportDoc (id) {
    const dir = this._docDir(id)
    const out = {}
    if (!fs.existsSync(dir)) return out
    for (const f of fs.readdirSync(dir)) {
      if (SPARE.test(f)) continue
      const file = path.join(dir, f)
      if (f.endsWith('.log')) { out[f] = this._plainLog(file).toString('base64'); continue }
      out[f] = this._read(file).toString('base64')
    }
    return out
  }

  _plainLog (file) { return Buffer.concat(this._readLog(file).map((r) => block(r.bytes))) }

  _sealedLog (plain) {
    const out = []
    for (let b = blockAt(plain, 0); b; b = blockAt(plain, b.end)) out.push(block(this._seal(b.bytes)))
    return Buffer.concat(out)
  }

  // Plain files from exportDoc, encrypted under this computer's key.
  importDoc (id, files) {
    const dir = this._docDir(id)
    fs.mkdirSync(dir, { recursive: true })
    for (const [f, b64] of Object.entries(files)) {
      if (!/^[a-z0-9._-]+$/i.test(f) || SPARE.test(f)) continue
      const bytes = Buffer.from(b64, 'base64')
      if (f.endsWith('.log')) fs.writeFileSync(path.join(dir, f), this._sealedLog(bytes))
      else this._write(path.join(dir, f), bytes)
    }
  }

  remove (id) {
    fs.rmSync(this._docDir(id), { recursive: true, force: true })
  }

  // Encrypts every plain file (written before there was a key, or brought
  // in by a move or a restore). Returns how many it encrypted.
  sealExisting () {
    if (!this.key) return 0
    let n = 0
    for (const id of fs.existsSync(this.dir) ? fs.readdirSync(this.dir) : []) {
      if (!/^[a-z0-9-]+$/.test(id)) continue
      const dir = path.join(this.dir, id)
      let files
      try { files = fs.readdirSync(dir) } catch { continue }
      for (const f of files) {
        const file = path.join(dir, f)
        if (SPARE.test(f) || !this._plainFile(file) || !fs.statSync(file).size) continue
        if (f.endsWith('.log')) fs.writeFileSync(file, this._sealedLog(this._plainLog(file)))
        else this._write(file, fs.readFileSync(file))
        n++
      }
    }
    return n
  }

  // Bytes on disk for one document.
  sizeOf (id) {
    const dir = this._docDir(id)
    let n = 0
    try { for (const f of fs.readdirSync(dir)) n += fs.statSync(path.join(dir, f)).size } catch {}
    return n
  }
}
