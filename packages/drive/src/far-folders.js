// Ordinary folders of my home server, opened from my other computers: its
// Downloads, a disk of photos. Nothing in them is part of commonplace, and
// nothing is copied until it's opened.
//
//   - Which folders is chosen at the home server itself, and is known only
//     to it. Another computer can't ask for more.
//   - Only computers of mine are answered (engine.toMine), and only inside
//     those folders, links included (local-folders.js). What a listing
//     leaves out, such as .ssh, can't be asked for by name either.
//   - Files are opened and copied from there, never changed.
//
// A question and its answer are one message each: JSON, and for part of a
// file its bytes after it.

import { $t } from '@commonplace/words'
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { EventEmitter } from 'node:events'
import { LocalFolders, isHidden } from './local-folders.js'

const PART = 256 * 1024 // bytes in an answer
const AT_ONCE = 8 // parts asked for together
const QUIET_MS = 20e3 // without a word, it's given up
const WORKING_MS = 5e3 // how often it says it's still at it
const ASKS = new Set(['folders', 'list', 'stat', 'read', 'copy'])

const pack = (head, bytes = Buffer.alloc(0)) => {
  const json = Buffer.from(JSON.stringify(head))
  const size = Buffer.alloc(4)
  size.writeUInt32BE(json.length)
  return Buffer.concat([size, json, bytes])
}
function unpack (data) {
  const size = data.length >= 4 ? data.readUInt32BE(0) : Infinity
  if (size > data.length - 4) return null
  try { return { head: JSON.parse(data.subarray(4, 4 + size).toString('utf8')), bytes: data.subarray(4 + size) } } catch { return null }
}

export class FarFolders extends EventEmitter {
  constructor (drive) {
    super()
    this.drive = drive
    this.offers = new LocalFolders({ dataDir: drive.dataDir, file: 'offered-folders.json' })
    this.copyIn = (abs) => drive.upload(abs) // (the desktop app opens documents as documents)
    this.known = new Map() // home server -> its folders, as last heard: [{ id, name }]
    this.near = new Set() // home servers asked since they came online
    this.asking = new Map() // question -> { device, resolve, reject, wait() }
    drive.engine.on('mine', (space, device, data) => { if (space === drive.indexId) this._heard(device, data) })
    drive.engine.on('status', (s) => { if (s?.docId === drive.indexId) this.look() })
  }

  // ---- at the home server ------------------------------------------------------------

  offered () { return this.offers.roots() }
  offer (dir) { this.offers.add(dir); this._tell() }
  stopOffering (id) { this.offers.remove(id); this._tell() }

  _open () { return this.drive.isHome ? this.offered().filter((r) => !r.missing).map(({ id, name }) => ({ id, name })) : [] }
  _tell () { this.drive.engine.toMine(this.drive.indexId, pack({ folders: this._open() })) }

  async _answer (device, { n, ask, root, rel = '', start = 0, length = PART, mtime }) {
    const say = (head, bytes) => this.drive.engine.toMine(this.drive.indexId, pack({ n, ...head }, bytes), device)
    const working = setInterval(() => say({ working: true }), WORKING_MS)
    try {
      if (ask === 'folders') return say({ ok: this._open() })
      if (!this.drive.isHome) throw new Error($t('This computer isn’t your home server any more.'))
      if (String(rel).split(/[\\/]+/).some(isHidden)) throw new Error($t('This isn’t in the folder.'))
      const { abs } = this.offers.resolve(String(root), String(rel))
      if (ask === 'list') return say({ ok: this.offers.list(String(root), String(rel)) })
      if (ask === 'stat') return say({ ok: this.offers.stat(String(root), String(rel)) })
      if (ask === 'copy') return say({ ok: await this.copyIn(abs) })
      const file = await fs.promises.open(abs, 'r')
      try {
        const st = await file.stat()
        if (st.mtimeMs !== mtime) throw new Error($t('The file changed while it was being read. Open it again.'))
        const buf = Buffer.alloc(Math.max(0, Math.min(PART, Number(length) || 0, st.size - start)))
        const { bytesRead } = buf.length ? await file.read(buf, 0, buf.length, Number(start)) : { bytesRead: 0 }
        say({ ok: true }, buf.subarray(0, bytesRead))
      } finally { await file.close() }
    } catch (err) { say({ error: err.code === 'ENOENT' ? $t('This file or folder is no longer there.') : err.message }) } finally { clearInterval(working) }
  }

  // ---- at my other computers ----------------------------------------------------------

  // Asks each home server that has come online which folders it offers.
  look () {
    const homes = this.drive.homes()
    for (const id of this.near) if (!homes.some((h) => h.id === id && h.online)) { this.near.delete(id); this.emit('changed') }
    for (const id of this.known.keys()) if (!homes.some((h) => h.id === id)) { this.known.delete(id); this.emit('changed') }
    for (const h of homes) {
      if (!h.online || this.near.has(h.id)) continue
      this.near.add(h.id)
      this._ask(h.id, { ask: 'folders' }).then(({ ok }) => this._learn(h.id, ok), () => this.near.delete(h.id)) // (again at the next change)
    }
  }

  _learn (device, folders) {
    if (!Array.isArray(folders)) return
    this.known.set(device, folders.slice(0, 200).map((f) => ({ id: String(f?.id), name: String(f?.name).slice(0, 255) })))
    this.emit('changed')
  }

  // [{ device, computer, online, root, name }]
  folders () {
    return this.drive.homes().flatMap((h) => (this.known.get(h.id) || []).map((f) => ({ device: h.id, computer: h.name, online: h.online, root: f.id, name: f.name })))
  }

  async list (device, root, rel) { return (await this._ask(device, { ask: 'list', root, rel })).ok }
  async stat (device, root, rel) { return (await this._ask(device, { ask: 'stat', root, rel })).ok }

  // Has it put into my Drive there, from where it comes to my others like
  // any file. Resolves to what copyIn gave.
  async copy (device, root, rel) { return (await this._ask(device, { ask: 'copy', root, rel })).ok }

  // Bytes start..end (inclusive) of a file as stat() gave it, in order, a
  // few parts asked for ahead.
  async * read (device, root, rel, { mtime, size }, start = 0, end = size - 1) {
    const coming = []
    let at = start
    const more = () => {
      const length = Math.min(PART, end - at + 1)
      const part = this._ask(device, { ask: 'read', root, rel, start: at, length, mtime })
      part.catch(() => {}) // (dealt with when it's its turn)
      coming.push(part)
      at += length
    }
    while (at <= end || coming.length) {
      while (at <= end && coming.length < AT_ONCE) more()
      const { bytes } = await coming.shift()
      if (!bytes.length) throw new Error($t('The file changed while it was being read. Open it again.'))
      yield bytes
    }
  }

  _ask (device, question) {
    return new Promise((resolve, reject) => {
      const n = crypto.randomBytes(8).toString('hex')
      const end = (fn, x) => { clearTimeout(timer); this.asking.delete(n); fn(x) }
      const away = () => end(reject, new Error($t('{name} can’t be reached right now.', { name: this.drive.homes().find((h) => h.id === device)?.name || $t('Your home server') })))
      const wait = () => { const t = setTimeout(away, QUIET_MS); t.unref?.(); return t }
      let timer = wait()
      this.asking.set(n, { device, resolve: (x) => end(resolve, x), reject: (x) => end(reject, x), wait: () => { clearTimeout(timer); timer = wait() } })
      if (!this.drive.engine.toMine(this.drive.indexId, pack({ n, ...question }), device)) away()
    })
  }

  _heard (device, data) {
    const { head, bytes } = unpack(data) || {}
    if (!head) return
    if (ASKS.has(head.ask)) { this._answer(device, head).catch((err) => this.drive.emit('error', err)); return }
    if (head.folders) { if (this.drive.homes().some((h) => h.id === device)) this._learn(device, head.folders); return }
    const asked = this.asking.get(head.n)
    if (asked?.device !== device) return
    if (head.working) asked.wait()
    else if (head.error) asked.reject(new Error(String(head.error)))
    else asked.resolve({ ok: head.ok, bytes })
  }

  stop () { for (const a of [...this.asking.values()]) a.reject(new Error($t('commonplace is closing.'))) }
}

// A folder of theirs as one of this computer's (LocalFolders.setFar): files
// are brought into `dir` as they're opened.
export const asRoot = (dir) => (f) => {
  const id = `f${crypto.createHash('sha256').update(`${f.device}|${f.root}`).digest('hex').slice(0, 15)}`
  return { id, path: path.join(dir, id), name: f.name, far: f }
}
