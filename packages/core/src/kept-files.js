// Files kept whole instead of as pieces (chunks.js). An upload that's also a
// real file in a folder on this computer (drive/open-folders.js) would be on
// the disk twice. Here it shares that file's space instead:
//
//   - a copy that shares it until either changes, where the disk can do
//     that (APFS, Btrfs, XFS);
//   - else the same file under a second name (a hard link). Deleting or
//     replacing the one in the folder leaves this one. Changing it in place
//     changes both, so that's only done where asked (link).
//
// Either way a piece read from here counts only if its hash is right, so
// what was changed is never taken for what it was: it's then not here, like
// a piece that never was. Nothing here is encrypted, as the file beside it
// isn't; what no longer has one goes back to being pieces (files.js, settle).

import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { isHex64 } from './ids.js'
import { readSaved, writeSaved } from './whole.js'

const sha256 = (data) => crypto.createHash('sha256').update(data).digest('hex')

export class KeptFiles {
  // size: bytes in a piece.
  constructor (dir, size) {
    this.dir = dir
    this.size = size
    this._files = null // sha256 of a file -> { size, chunks, here: Set(hash) }
    this._at = new Map() // piece -> Map(sha256 of a file it's in -> which piece of it)
  }

  get files () {
    if (this._files) return this._files
    this._files = new Map()
    let names = []
    try { names = fs.readdirSync(this.dir) } catch {}
    for (const n of names) {
      const sha = n.replace(/\.json$/, '')
      if (n === sha || !isHex64(sha)) { if (!names.includes(`${n}.json`)) fs.rmSync(path.join(this.dir, n), { force: true }); continue } // (stopped halfway)
      const f = readSaved(path.join(this.dir, n))
      let size = -1
      try { size = fs.statSync(this._path(sha)).size } catch {}
      if (Array.isArray(f?.chunks) && f.chunks.every(isHex64) && size >= 0) this._add(sha, f)
      else this._drop(sha)
    }
    return this._files
  }

  _path (sha) { return path.join(this.dir, sha) }

  _add (sha, { size, chunks }) {
    this._files.set(sha, { size, chunks, here: new Set(chunks) })
    chunks.forEach((h, i) => { if (!this._at.has(h)) this._at.set(h, new Map()); this._at.get(h).set(sha, i) })
  }

  _drop (sha) {
    fs.rmSync(`${this._path(sha)}.json`, { force: true })
    fs.rmSync(this._path(sha), { force: true })
    for (const h of this._files.get(sha)?.here || []) this._forget(sha, h)
    this._files.delete(sha)
  }

  _forget (sha, hash) { const at = this._at.get(hash); at.delete(sha); if (!at.size) this._at.delete(hash) }

  // Shares `file`, which should be this version: { sha256, size, chunks }.
  // Resolves to whether it does, every piece of it having been read and found right.
  // still(): asked at the end, whether it's wanted after all.
  async keep (file, { sha256: sha, size, chunks }, { link = false, still = () => true } = {}) {
    // (Already, for another document that says the same; or what's left of it.)
    const now = this.files.get(sha)
    if (now) return chunks.every((h) => now.here.has(h))
    fs.mkdirSync(this.dir, { recursive: true })
    const at = this._path(sha)
    fs.rmSync(at, { force: true })
    try { await fs.promises.copyFile(file, at, fs.constants.COPYFILE_FICLONE_FORCE) } catch {
      fs.rmSync(at, { force: true })
      if (!link) return false
      try { await fs.promises.link(file, at) } catch { return false }
    }
    if (!await this._right(at, size, chunks) || !still()) { fs.rmSync(at, { force: true }); return false }
    writeSaved(`${at}.json`, { size, chunks }, { sync: false })
    this._add(sha, { size, chunks })
    return true
  }

  async _right (at, size, chunks) {
    const handle = await fs.promises.open(at, 'r')
    try {
      if ((await handle.stat()).size !== size) return false
      const buf = Buffer.alloc(this.size)
      for (const [i, h] of chunks.entries()) {
        const { bytesRead } = await handle.read(buf, 0, this.size, i * this.size)
        if (sha256(buf.subarray(0, bytesRead)) !== h) return false
      }
      return true
    } finally { await handle.close() }
  }

  has (hash) { return this.files.size > 0 && this._at.has(hash) }
  all () { return this.files.size ? [...this._at.keys()] : [] }
  bytes () { let n = 0; for (const f of this.files.values()) n += f.size; return n }
  age (hash) { try { return Date.now() - fs.statSync(`${this._path([...this._at.get(hash).keys()][0])}.json`).mtimeMs } catch { return Infinity } }
  sizeOf (hash) { const [[sha, i]] = this._at.get(hash); return Math.min(this.size, this.files.get(sha).size - i * this.size) }

  // The piece, or null if none of the files has it as it was any more.
  read (hash) {
    for (const [sha, i] of [...this._at.get(hash) || []]) {
      const data = this._readFrom(sha, i, hash)
      if (data) return data
      this.release(sha, hash)
    }
    return null
  }

  _readFrom (sha, i, hash) {
    const buf = Buffer.alloc(this.sizeOf(hash))
    let fd = null
    try {
      fd = fs.openSync(this._path(sha), 'r')
      const n = fs.readSync(fd, buf, 0, buf.length, i * this.size)
      if (n === buf.length && sha256(buf) === hash) return buf
    } catch {} finally { if (fd !== null) fs.closeSync(fd) }
    return null
  }

  // The piece isn't wanted any more.
  remove (hash) { if (this.files.size) for (const sha of [...this._at.get(hash)?.keys() || []]) this.release(sha, hash) }

  // A file needn't have this piece any more, or hasn't. It goes with its last one.
  release (sha, hash) {
    const f = this.files.get(sha)
    if (!f?.here.delete(hash)) return
    this._forget(sha, hash)
    if (!f.here.size) this._drop(sha)
  }
}
