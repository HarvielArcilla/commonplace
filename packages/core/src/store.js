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

import fs from 'node:fs'
import path from 'node:path'
import * as Y from 'yjs'
import { seal, open } from './crypto.js'

const COMPACT_AFTER = 500
const MAGIC = Buffer.from('CPE1') // an encrypted file or log record starts with this

// A log is one block after another: a length, then that many bytes. (A
// torn final write is ignored.)
function block (bytes) {
  const len = Buffer.alloc(4)
  len.writeUInt32BE(bytes.length)
  return Buffer.concat([len, bytes])
}
function * blocks (buf) {
  for (let at = 0; at + 4 <= buf.length;) {
    const end = at + 4 + buf.readUInt32BE(at)
    if (end > buf.length) return
    yield buf.subarray(at + 4, end)
    at = end
  }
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
    if (!this.key) throw new Error('This computer’s files are encrypted and its storage key is missing.')
    const plain = open(this.key, bytes.subarray(4))
    if (!plain) throw new Error('A file couldn’t be decrypted with this computer’s storage key.')
    return plain
  }

  _read (file) { return this._open(fs.readFileSync(file)) }

  // For what else a Drive keeps beside its files (activity, templates):
  // encrypted the same way. Whole or not at all. (Plain from before: read,
  // and encrypted when it's next written.)
  readBeside (file) { return this._read(file) }
  writeBeside (file, bytes) {
    fs.writeFileSync(`${file}.new`, this._seal(Buffer.from(bytes)), { mode: 0o600 })
    fs.renameSync(`${file}.new`, file)
  }

  _write (file, bytes, mode) {
    const tmp = `${file}.tmp`
    fs.writeFileSync(tmp, this._seal(bytes), mode ? { mode } : undefined)
    fs.renameSync(tmp, file)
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
    if (fs.existsSync(log)) {
      for (const record of blocks(fs.readFileSync(log))) {
        if (!record.subarray(0, 4).equals(MAGIC)) plain = true
        Y.applyUpdate(ydoc, this._open(record), 'disk')
        count++
      }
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
  * records (id, log) {
    const file = path.join(this._docDir(id), log)
    if (fs.existsSync(file)) for (const record of blocks(fs.readFileSync(file))) yield this._open(record)
  }

  writeRecords (id, log, records) {
    const file = path.join(this._docDir(id), log)
    fs.writeFileSync(`${file}.tmp`, Buffer.concat(records.map((r) => block(this._seal(r)))))
    fs.renameSync(`${file}.tmp`, file)
  }

  compact (id, ydoc) {
    const dir = this._docDir(id)
    this._write(path.join(dir, 'snapshot.bin'), Y.encodeStateAsUpdate(ydoc))
    fs.writeFileSync(path.join(dir, 'updates.log'), Buffer.alloc(0))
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
      if (f.endsWith('.tmp')) continue
      const file = path.join(dir, f)
      if (f.endsWith('.log')) { out[f] = this._plainLog(file).toString('base64'); continue }
      out[f] = this._read(file).toString('base64')
    }
    return out
  }

  _plainLog (file) {
    return Buffer.concat([...blocks(fs.readFileSync(file))].map((r) => block(this._open(r))))
  }

  _sealedLog (plain) {
    return Buffer.concat([...blocks(plain)].map((r) => block(this._seal(this._open(r)))))
  }

  // Plain files from exportDoc, encrypted under this computer's key.
  importDoc (id, files) {
    const dir = this._docDir(id)
    fs.mkdirSync(dir, { recursive: true })
    for (const [f, b64] of Object.entries(files)) {
      if (!/^[a-z0-9._-]+$/i.test(f) || f.endsWith('.tmp')) continue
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
        if (f.endsWith('.tmp') || !this._plainFile(file) || !fs.statSync(file).size) continue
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
