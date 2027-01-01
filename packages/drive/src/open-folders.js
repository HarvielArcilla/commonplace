// Open folders (docs/MODEL.md, "Open and Sealed"): a space kept as real
// files in a folder on this computer, for Finder, a terminal, Git and
// agents.
//
//   - Code and other text files are the real files, edited from either
//     side. An edit made outside commonplace is merged with everyone else's
//     as edits by you: commonplace keeps the version it last wrote, and
//     applies only the difference between that and what's on disk now.
//   - Uploaded files are the real files; changing one on disk uploads a new
//     version. Their contents are on the disk once where it can share them
//     (core/kept-files.js).
//   - Documents are Markdown files, edited from either side: a change on
//     disk comes back block by block, keeping what Markdown can't hold
//     (comments, colors). So anything that can edit a text file (an AI,
//     a script) can work on them without knowing commonplace.
//   - Spreadsheets are CSV files (the first sheet), edited from either
//     side: the cells that changed on disk come back in.
//   - What I can only view (or comment on) is read-only on disk. One
//     changed anyway is kept as a file of its own beside it, never lost.
//   - A new file on disk joins the space; one deleted goes to the Trash
//     (where it can be brought back), however many change at once: what
//     you, a script or an AI do to the files is yours to do, and
//     commonplace keeps up rather than asking.
//   - Nothing starting with a dot (.git included) and no system clutter
//     (.DS_Store and the like) is ever picked up.
//
// Only spaces whose sharer allows it can be Open (the space's `share`
// entry), and My Drive and spaces you own always can. What's open where
// is this computer's own setting.

import { $t } from '@commonplace/words'
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import * as Y from 'yjs'
import { diffChars } from 'diff'
import { canEdit, readSaved, writeSaved, writeWhole } from '@commonplace/core'
import { safeFileName } from './files.js'

const SCAN_MS = 2000 // how often to look
const CALM_SCAN_MS = 20e3 // when no window is shown, and nothing has changed for a while
const CALM_MS = 60e3
const SETTLES = 256 * 1024 // bytes: a larger file takes a moment to be put there
const TEXT_MAX = 8 * 1024 * 1024 // bytes: a larger file isn't looked at as a document
const WORTH_ONCE = 1024 ** 2 // bytes: a smaller file may as well be kept twice
const ONCE_A_ROUND = 512 * 1024 ** 2 // bytes looked through to keep them once
const IGNORE = /^(\..*|desktop\.ini|thumbs\.db|icon\r|.*~|.*\.tmp|.*\.swp)$/i
const hash = (bytes) => crypto.createHash('sha256').update(bytes).digest('hex')

// The same of a file, without having it all in memory.
async function hashOf (file) {
  const h = crypto.createHash('sha256')
  for await (const part of fs.createReadStream(file, { highWaterMark: 1024 ** 2 })) h.update(part)
  return h.digest('hex')
}
function hashNow (file) {
  const h = crypto.createHash('sha256')
  const fd = fs.openSync(file, 'r')
  try { const buf = Buffer.alloc(1024 ** 2); for (let n; (n = fs.readSync(fd, buf, 0, buf.length, null)) > 0;) h.update(buf.subarray(0, n)) } finally { fs.closeSync(fd) }
  return h.digest('hex')
}

export class OpenFolders {
  // filesRoot: where spaces are kept as files unless you choose otherwise
  // (the desktop app gives ~/commonplace; without one, nothing is kept
  // until asked).
  // whole(name): whether a file that's text inside is shown some better way
  // than as text (a map, mail, a drawing), and so stays as it came.
  constructor (drive, { filesRoot = null, whole = () => false } = {}) {
    this.whole = whole
    this.drive = drive
    this.filesRoot = filesRoot
    this.file = path.join(drive.dataDir, 'open-folders.json')
    this.choicesFile = path.join(drive.dataDir, 'open-folders-choices.json')
    this.state = readSaved(this.file, {})
    // Spaces you stopped keeping as files here: left as you chose.
    this.choices = readSaved(this.choicesFile, { stopped: [] })
    this.queue = Promise.resolve()
    // Files that are on disk as they are in commonplace, until they change
    // here: they aren't read again to see. (A sheet's TODAY() on disk is
    // from when it was last written.)
    this.same = new Set()
    this.beyond = new Set() // uploads that couldn't be mended from their file (_mend)
    this.shown = true // whether someone may be looking (a window is shown)
    this._stir()
  }

  // One thing at a time (a scan, a write, a yes or no), whoever asks.
  _serial (fn) {
    const run = this.queue.then(fn, fn)
    this.queue = run.catch(() => {})
    return run
  }

  get me () { return this.drive.identity.userId }

  // (Told of every change to a file that isn't just being read from disk.)
  changed (docId) { if (this.same.delete(docId)) this._stir() }

  // Something changed: look often for a while.
  _stir () { this.stirred = Date.now() }

  start () {
    this.timer = setInterval(() => {
      const now = Date.now()
      if (!this.shown && now - this.stirred > CALM_MS && now - this.looked < CALM_SCAN_MS) return
      this.looked = now
      this.syncAll().catch((err) => this.drive.emit('error', err))
    }, SCAN_MS)
    this.timer.unref?.()
    return this.syncAll()
  }

  stop () { clearInterval(this.timer) }

  _save () {
    const now = JSON.stringify(this.state)
    if (now === this.saved) return
    writeWhole(this.file, now, { mode: 0o600, sync: false })
    this.saved = now
    this._stir()
  }

  // Whether this space may be Open on a computer: My Drive, spaces I own,
  // and spaces whose sharer hasn't Sealed them (Open is the default).
  allowed (spaceId) {
    if (spaceId === this.drive.indexId) return true
    // (Only shared folders: a file shared alone opens in commonplace.)
    if (!this.drive.shared.isFolder(spaceId)) return false
    const log = this.drive.engine.getDoc(spaceId)?.members
    if (!log?.exists) return false
    if (this._orgSaysNo(spaceId)) return false
    // (Kept as files, anyone could take them.)
    return log.owns(this.me) || (log.open !== 'sealed' && this.drive.mayTake(spaceId))
  }

  // Its organization keeps its folders inside commonplace, admins' too.
  _orgSaysNo (spaceId) {
    const org = this.drive.orgOf(spaceId)
    return Boolean(org) && !this.drive.orgRules(org).asFiles
  }

  list () {
    return Object.entries(this.state).map(([spaceId, s]) => ({
      spaceId,
      root: s.root,
      name: spaceId === this.drive.indexId ? $t('My Drive') : this.drive.files.get(spaceId)?.title || $t('Shared folder'),
    }))
  }

  // Keeps a space as real files in `root` (an empty folder, or a new one).
  // adopt: the folder already has files, and they join the space where
  // they are (a folder from your Desktop, shared). Without it, the folder
  // must be empty: the space's files are put there.
  open (spaceId, root, { adopt = false } = {}) { return this._serial(() => this._open(spaceId, root, { adopt })) }

  async _open (spaceId, root, { adopt = false } = {}) {
    if (!this.allowed(spaceId)) throw new Error($t('The owner keeps this folder Sealed, so it can be opened only in commonplace.'))
    if (!path.isAbsolute(root)) throw new Error($t('Choose a folder on this computer.'))
    for (const [id, s] of Object.entries(this.state)) {
      if (id !== spaceId && (inside(root, s.root) || inside(s.root, root))) throw new Error($t('This folder is inside another folder kept as files, or contains one.'))
    }
    fs.mkdirSync(root, { recursive: true })
    // (Asked for: whatever was chosen before, it's kept again.)
    if (this.choices.stopped.includes(spaceId)) {
      this.choices.stopped = this.choices.stopped.filter((x) => x !== spaceId)
      writeSaved(this.choicesFile, this.choices)
    }
    const full = fs.readdirSync(root).some((n) => !IGNORE.test(n))
    if (full && !adopt && !this.state[spaceId]) {
      const err = new Error($t('This folder contains files. Import them too, or choose an empty folder.'))
      err.code = 'NOT_EMPTY'
      throw err
    }
    this.state[spaceId] = { root, files: {} }
    this.same.clear()
    this._save()
    await this._sync(spaceId)
    this.drive._changed()
  }

  // Stops keeping the space as files. The files stay where they are.
  // byChoice: you stopped it (it isn't kept as files here again unless
  // you ask); otherwise its sharer Sealed it.
  close (spaceId, { byChoice = false } = {}) {
    delete this.state[spaceId]
    this._save()
    if (byChoice && !this.choices.stopped.includes(spaceId)) {
      this.choices.stopped.push(spaceId)
      writeSaved(this.choicesFile, this.choices)
    }
    this.drive._changed()
  }

  // Someone's access ended and their copy goes with it, or an organization
  // wants its files kept inside: the ones written here are deleted, but not
  // one changed since (that's their own work).
  takeAway (spaceId) {
    const s = this.state[spaceId]
    if (!s) return Promise.resolve()
    this.close(spaceId)
    return this._serial(async () => this._clear(s)) // (after a round of writing that's under way)
  }

  _clear (s) {
    for (const f of Object.values(s.files)) {
      const file = path.join(s.root, f.rel)
      try {
        if (hashNow(file) !== f.hash) continue
        fs.rmSync(file)
        // (And the folders it was in, once they're empty.)
        for (let dir = path.dirname(file); inside(dir, s.root); dir = path.dirname(dir)) { fs.rmdirSync(dir); if (path.resolve(dir) === path.resolve(s.root)) break }
      } catch {}
    }
  }

  // Every space that may be, kept as files in filesRoot (My Drive in
  // "My Drive", each shared folder by its name), unless you stopped it.
  // A folder there already (from before) has its files brought in.
  async _keepByDefault () {
    if (!this.filesRoot) return
    const spaces = [this.drive.indexId, ...this.drive.shared.folders().filter((e) => !e.trashedAt).map((e) => e.docId)]
    for (const spaceId of spaces) {
      if (!spaceId || this.state[spaceId] || this.choices.stopped.includes(spaceId) || !this.allowed(spaceId)) continue
      const name = spaceId === this.drive.indexId ? $t('My Drive') : safeFileName(this.drive.files.get(spaceId)?.title || $t('Shared folder'))
      const taken = new Set(Object.values(this.state).map((s) => path.resolve(s.root)))
      let root = path.join(this.filesRoot, name)
      for (let i = 2; taken.has(path.resolve(root)); i++) root = path.join(this.filesRoot, `${name} (${i})`)
      try {
        fs.mkdirSync(root, { recursive: true })
        await this._open(spaceId, root, { adopt: true })
      } catch (err) { this.drive.emit('error', err) }
    }
  }

  // Where a file is on disk, if its space is kept as files here.
  pathOf (docId) {
    for (const s of Object.values(this.state)) {
      const f = s.files?.[docId]
      if (f?.rel) return path.join(s.root, f.rel)
    }
    return null
  }

  // Whether a folder is one of commonplace's own (in filesRoot), and not
  // one the person chose.
  _ours (s) { return Boolean(this.filesRoot) && inside(s.root, this.filesRoot) }

  // What the files in its own folders take. (Those kept once count with the uploads.)
  managedBytes () {
    let n = 0
    for (const s of Object.values(this.state)) if (this._ours(s)) for (const f of Object.values(s.files)) n += f.once ? 0 : f.size || 0
    return n
  }

  // A file whose contents are moving off this computer: its copy here goes
  // too, from commonplace's own folders. False, having done nothing, if it's
  // in a folder the person chose, was changed there, or is being written.
  // (At once, never in turn with the rounds: a round that brings a file in
  // may be waiting for the room this makes.)
  letGo (docId) {
    if (this.writing === docId) return false
    const at = Object.values(this.state).filter((s) => s.files[docId])
    const fileOf = (s) => path.join(s.root, s.files[docId].rel)
    if (!at.every((s) => { try { return this._ours(s) && hashNow(fileOf(s)) === s.files[docId].hash } catch { return false } })) return false
    for (const s of at) { fs.rmSync(fileOf(s), { force: true }); delete s.files[docId] }
    if (at.length) this._save()
    return true
  }

  syncAll () {
    return this._serial(async () => {
      await this._keepByDefault()
      for (const spaceId of Object.keys(this.state)) {
        // (Shared back to Sealed only: stop, and say so.)
        if (!this.allowed(spaceId)) {
          const s = this.state[spaceId]
          this.close(spaceId)
          if (this._orgSaysNo(spaceId)) this._clear(s)
          this.drive.emit('open-closed', spaceId)
          continue
        }
        await this._sync(spaceId)
      }
      await this.drive.uploads.settle(Object.values(this.state).flatMap((s) => Object.entries(s.files).filter(([, f]) => f.once).map(([docId]) => docId)))
    })
  }

  sync (spaceId) { return this._serial(() => this._sync(spaceId)) }

  // One round: what changed on disk comes in, then what changed in
  // commonplace goes out.
  async _sync (spaceId) {
    const s = this.state[spaceId]
    if (!s || !fs.existsSync(s.root)) return
    // (One that can't come in, for want of room say, doesn't hold up the rest.)
    for (const c of await this._scan(spaceId, s)) await this._apply(spaceId, s, c).catch((err) => this.drive.emit('error', err))
    await this._writeOut(spaceId, s)
    this._save()
  }

  // What's on disk that differs from what was last written.
  async _scan (spaceId, s) {
    const changes = []
    const known = new Map(Object.entries(s.files).map(([docId, f]) => [f.rel, docId]))
    for (const [docId, f] of Object.entries(s.files)) {
      const file = path.join(s.root, f.rel)
      let st
      try { st = fs.statSync(file) } catch { changes.push({ kind: 'delete', docId, rel: f.rel }); continue }
      // (Same time and size: unchanged, unless that time is recent; some
      // disks keep times to the second, and an edit within it would look
      // the same.)
      if (st.mtimeMs === f.mtime && st.size === f.size && Date.now() - st.mtimeMs > 3000) continue
      const now = await hashOf(file).catch(() => null)
      if (!now || !s.files[docId]) continue // (gone, or let go, meanwhile)
      if (now === f.hash) { f.mtime = st.mtimeMs; f.size = st.size; continue }
      if (!f.readOnly) { changes.push({ kind: 'edit', docId, rel: f.rel }); continue }
      // A copy that can't go back in (a document as Markdown) was changed
      // anyway: the change becomes a file of its own, never lost, and the
      // copy is written again.
      const dir = path.dirname(file)
      const ext = path.extname(f.rel)
      const name = this._unique(dir, `${path.basename(f.rel, ext)} (edited)${ext}`, new Set(fs.readdirSync(dir).map((n) => path.join(dir, n).toLowerCase())))
      fs.renameSync(file, path.join(dir, name))
      fs.chmodSync(path.join(dir, name), 0o644)
      delete s.files[docId]
    }
    for (const rel of walk(s.root)) if (!known.has(rel)) changes.push({ kind: 'new', rel })
    return changes
  }

  async _apply (spaceId, s, c) {
    this.same.delete(c.docId)
    const file = path.join(s.root, c.rel)
    if (c.kind === 'delete') {
      if (this.drive.files.has(c.docId)) this.drive.trash(c.docId)
      delete s.files[c.docId]
      return
    }
    if (c.kind === 'new') {
      let st
      try { st = fs.statSync(file) } catch { return }
      if (!st.isFile()) return
      // (Still being copied in: next time round, once it has stopped changing.)
      if (st.size > SETTLES && Date.now() - st.ctimeMs < SCAN_MS) return
      const folderId = await this._folderFor(spaceId, path.dirname(c.rel))
      const bytes = st.size <= TEXT_MAX ? fs.readFileSync(file) : null
      // A Markdown file is a document, a CSV a spreadsheet, kept as the
      // same file. (As the document writes it, it may read a little
      // differently: the file stays as it is until the document changes.)
      const own = this._ownApp(path.basename(file))
      if (own && bytes) {
        const ext = own.disk.ext.includes('.') ? `.${own.disk.ext}` : path.extname(file)
        const docId = await this.drive.create(own.type, path.basename(file, ext), { folderId, build: (ydoc) => own.disk.write(ydoc, bytes.toString('utf8')) })
        s.files[docId] = { rel: c.rel, hash: hash(bytes), mtime: st.mtimeMs, size: st.size, docHash: this._docHash(docId) }
        this._saveBase(docId)
        return
      }
      const app = this._textApp()
      const text = app && bytes && !this.whole(path.basename(file)) && bytes.length <= (app.maxBytes || TEXT_MAX) && app.accepts(bytes)
      const docId = text
        ? await this.drive.createFromText(app.type, path.basename(file), app.decode(bytes), { folderId })
        : await this.drive.upload(file, { folderId })
      s.files[docId] = { rel: c.rel, hash: bytes ? hash(bytes) : await hashOf(file), mtime: st.mtimeMs, size: st.size, version: text ? undefined : this._version(docId) }
      if (text) this._saveBase(docId)
      return
    }
    // An edit.
    const entry = this.drive.files.get(c.docId)
    if (!entry) return
    const st = fs.statSync(file)
    if (entry.type === 'file') {
      // (Kept once: what it was may have changed with it. Another document
      // that says the same finds out now, and is mended from its own file.)
      if (s.files[c.docId].once) await this.drive.uploads.whole(c.docId)
      await this.drive.uploadVersion(c.docId, file)
      if (s.files[c.docId]) Object.assign(s.files[c.docId], { hash: await hashOf(file), mtime: st.mtimeMs, size: st.size, version: this._version(c.docId), once: undefined })
      return
    }
    const bytes = fs.readFileSync(file)
    const app = this.drive.appsByType.get(entry.type)
    if (app?.disk?.editable) {
      s.files[c.docId].docHash = this._merge(c.docId, app.disk, app.decode ? app.decode(bytes) : bytes.toString('utf8'), spaceId, s.files[c.docId]?.hash)
      // What's on disk is now in the document: the next edit on disk is
      // compared with this. (If the document says anything else, it's
      // written out next, and that becomes the base instead.)
      this._saveBase(c.docId)
    }
    Object.assign(s.files[c.docId], { hash: hash(bytes), mtime: st.mtimeMs, size: st.size })
  }

  // Which version of an upload this computer has.
  _version (docId) { const st = this.drive.uploads.status(docId); return `${st.at}|${st.size}` }

  // An upload whose contents went missing while its file here is still as it
  // was (two that were the same, kept once, and one was changed).
  async _mend (docId, s, f) {
    const key = `${docId}|${f.version}`
    if (f.version !== this._version(docId) || this.beyond.has(key)) return false
    if (await this.drive.uploads.mend(docId, path.join(s.root, f.rel))) { f.once = undefined; return true }
    this.beyond.add(key)
    return false
  }

  // An upload that's in the folder as it is in commonplace: once is enough.
  // (Under a second name only in commonplace's own folders, and where a
  // change made to it is mine to make.)
  async _once (docId, s, f, file) {
    if (f.once !== undefined || f.size < WORTH_ONCE || this.readThrough > ONCE_A_ROUND) return
    this.readThrough += f.size
    f.once = await this.drive.uploads.keepAs(docId, file, { link: this._ours(s) && canEdit(this.drive.engine.access(docId)?.role) })
  }

  // The app whose own file this is on disk: .md documents, .csv sheets,
  // .task.md tasks, .map.geojson maps.
  _ownApp (name) {
    const end = name.toLowerCase().replace(/\.markdown$/, '.md')
    return [...this.drive.appsByType.values()].filter((a) => a.disk?.editable && a.disk.write && a.disk.ext && end.endsWith(`.${a.disk.ext}`) && a.type !== 'paged').sort((a, b) => b.disk.ext.length - a.disk.ext.length)[0] || null
  }

  // What the document says, as its file: to tell "the document changed"
  // apart from "the file is written a little differently".
  _docHash (docId) {
    const entry = this.drive.files.get(docId)
    const app = entry && this.drive.appsByType.get(entry.type)
    const doc = this.drive.getDoc(docId)
    return app?.disk && doc ? hash(Buffer.from(app.disk.read(doc.ydoc), 'utf8')) : null
  }

  // An outside edit, as edits by you on top of the version commonplace last
  // wrote, so they merge with whatever others did meanwhile (the version on
  // disk wins nowhere it didn't change).
  _merge (docId, disk, next, spaceId, wrote) {
    const doc = this.drive.getDoc(docId)
    if (!doc) return
    const baseState = this.drive.store.readBinary(docId, 'disk-base')
    let base = new Y.Doc()
    if (baseState) Y.applyUpdate(base, baseState)
    // The base must be what the file said before this edit. If it isn't
    // (lost, or from before), the document as it is now is the next best:
    // comparing with something else would add the whole file again.
    if (!baseState || hash(Buffer.from(disk.read(base), 'utf8')) !== wrote) {
      base = new Y.Doc()
      Y.applyUpdate(base, Y.encodeStateAsUpdate(doc.ydoc))
    }
    const sv = Y.encodeStateVector(base)
    if (disk.write) disk.write(base, next, { resolvePage: (title) => this._page(spaceId, title) })
    else {
      // Plain text: the characters that changed.
      const text = base.getText(disk.text)
      let at = 0
      base.transact(() => {
        for (const part of diffChars(text.toString(), next)) {
          if (part.added) { text.insert(at, part.value); at += part.value.length } else if (part.removed) text.delete(at, part.value.length)
          else at += part.value.length
        }
      })
    }
    Y.applyUpdate(doc.ydoc, Y.encodeStateAsUpdate(base, sv), 'local')
    // (What the file says, as the document writes it: if the document
    // reads just like that after the merge, the file needn't be rewritten.)
    return hash(Buffer.from(disk.read(base), 'utf8'))
  }

  // The page a [[link]] written on disk points at: a document with that
  // title, in this space if there is one.
  _page (spaceId, title) {
    const want = String(title).trim().toLowerCase()
    const pages = [...this.drive.files.values()].filter((e) => !e.trashedAt && (e.type === 'markdown' || e.type === 'paged') && String(e.title || '').trim().toLowerCase() === want)
    const page = pages.find((e) => e.space === spaceId) || pages[0]
    return page ? { ref: page.docId, label: page.title } : null
  }

  _saveBase (docId) {
    const doc = this.drive.getDoc(docId)
    if (doc) this.drive.store.writeBinary(docId, 'disk-base', Y.encodeStateAsUpdate(doc.ydoc))
  }

  // What's in commonplace and differs from disk, written out.
  async _writeOut (spaceId, s) {
    const want = this._tree(spaceId)
    this.readThrough = 0 // bytes, to keep files once
    const taken = new Set()
    for (const [docId, f] of Object.entries(s.files)) if (want.has(docId)) taken.add(f.rel.toLowerCase())
    for (const [docId, { entry, dir }] of want) {
      const f = s.files[docId]
      const app = this.drive.appsByType.get(entry.type)
      let bytes = null
      let name = null
      let readOnly = false
      if (entry.type === 'file') {
        const st = this.drive.uploads.status(docId)
        if (!st.ready && !(f && !['removed', 'moved', 'space'].includes(st.hold) && await this._mend(docId, s, f))) continue
        name = st.name
      } else if (app?.disk) {
        if (!f || !this.same.has(docId)) {
          const doc = this.drive.getDoc(docId)
          if (!doc) continue
          bytes = Buffer.from(app.disk.read(doc.ydoc), 'utf8')
        }
        // (Read-only too where I can only view or comment.)
        readOnly = !app.disk.editable || !canEdit(this.drive.engine.access(docId)?.role)
        name = app.disk.ext ? `${entry.title || 'Untitled'}.${app.disk.ext}` : entry.title || 'untitled.txt'
      } else continue
      // Where it goes: its folder, under its name, or "name (2)" if another
      // file here has that name. Renamed or moved in commonplace: moved on disk.
      const wanted = safeFileName(name)
      let rel = f?.rel
      if (!rel || !sameName(rel, dir, wanted)) {
        if (f) taken.delete(f.rel.toLowerCase())
        // (Never over a file already there that isn't this one: one with
        // the same name is kept, and this one is "name (2)".)
        const newRel = path.join(dir, this._unique(dir, wanted, taken, s.root))
        if (rel && fs.existsSync(path.join(s.root, rel))) {
          fs.mkdirSync(path.dirname(path.join(s.root, newRel)), { recursive: true })
          fs.renameSync(path.join(s.root, rel), path.join(s.root, newRel))
          f.rel = newRel
        }
        rel = newRel
        taken.add(rel.toLowerCase())
      }
      const file = path.join(s.root, rel)
      if (entry.type === 'file') {
        const version = this._version(docId)
        if (f?.version === version && fs.existsSync(file)) { if (f.rel !== rel) f.rel = rel; await this._once(docId, s, f, file); continue }
        fs.mkdirSync(path.dirname(file), { recursive: true })
        this.writing = docId
        try { await this.drive.uploads.saveTo(docId, file) } finally { this.writing = null }
        const stat = fs.statSync(file)
        s.files[docId] = { rel, hash: await hashOf(file), mtime: stat.mtimeMs, size: stat.size, version }
        continue
      }
      const h = bytes ? hash(bytes) : f.hash
      // (Unchanged since it was last read from the file: the file stays as
      // it is, even if the document would write it a little differently.)
      if ((f?.hash === h || f?.docHash === h) && f.rel === rel && fs.existsSync(file)) {
        // (Able to edit now, or not any more.)
        if (Boolean(f.readOnly) !== readOnly) { fs.chmodSync(file, readOnly ? 0o444 : 0o644); f.readOnly = readOnly || undefined; if (!readOnly) this._saveBase(docId) }
        this.same.add(docId)
        continue
      }
      // (Gone from the disk since it was looked at: next time round.)
      if (!bytes) { this.same.delete(docId); continue }
      fs.mkdirSync(path.dirname(file), { recursive: true })
      if (fs.existsSync(file)) fs.chmodSync(file, 0o644)
      writeWhole(file, bytes, { sync: false, next: `${file}.tmp` })
      if (readOnly) fs.chmodSync(file, 0o444)
      const stat = fs.statSync(file)
      s.files[docId] = { rel, hash: h, mtime: stat.mtimeMs, size: stat.size, readOnly: readOnly || undefined, docHash: h }
      if (!readOnly) this._saveBase(docId)
      this.same.add(docId)
    }
    // Gone from the space (moved away, deleted in commonplace): gone from disk.
    for (const [docId, f] of Object.entries(s.files)) {
      if (want.has(docId)) continue
      const file = path.join(s.root, f.rel)
      try {
        if (await hashOf(file) === f.hash) fs.rmSync(file, { force: true }) // (changed on disk since: left there)
      } catch {}
      delete s.files[docId]
    }
  }

  _unique (dir, name, taken, root = null) {
    const ext = path.extname(name)
    const stem = name.slice(0, name.length - ext.length)
    for (let i = 1; ; i++) {
      const candidate = i === 1 ? name : `${stem} (${i})${ext}`
      if (taken.has(path.join(dir, candidate).toLowerCase())) continue
      if (root && fs.existsSync(path.join(root, dir, candidate))) continue
      return candidate
    }
  }

  // docId -> { entry, dir }: the files of a space and the folder each sits
  // in (My Drive's own folders; shared folders inside a shared folder).
  _tree (spaceId) {
    const out = new Map()
    const { files, shared, folders, indexId } = this.drive
    const myDir = (folderId) => {
      const names = []
      const seen = new Set()
      for (let id = folderId; id && folders.has(id) && !seen.has(id); id = folders.get(id).parentId) { seen.add(id); names.unshift(safeFileName(folders.get(id).name)) }
      return names.join(path.sep)
    }
    const walkSpace = (id, dir, depth) => {
      if (depth > 8) return
      for (const e of files.values()) {
        if (e.trashedAt || e.type === 'folder' || e.type === 'share' || e.type === 'org' || e.type === 'chat' || e.type === 'talk' || e.type === 'notes') continue
        const mine = id === indexId && (e.space === indexId || shared.isShare(e.space))
        if (e.space === id || mine) out.set(e.docId, { entry: e, dir: id === indexId ? myDir(e.folderId) : dir })
      }
      for (const e of files.values()) {
        if (e.type === 'folder' && !e.trashedAt && shared.spaceOf(e.docId) === id) walkSpace(e.docId, path.join(dir, safeFileName(e.title || $t('Shared folder'))), depth + 1)
      }
    }
    walkSpace(spaceId, '', 0)
    return out
  }

  // Where a new file in `dir` goes: the folder with that name (one of mine
  // in My Drive, a shared folder inside a shared one), made if it's new.
  async _folderFor (spaceId, dir) {
    if (!dir || dir === '.') return spaceId === this.drive.indexId ? null : spaceId
    const parts = dir.split(path.sep)
    if (spaceId === this.drive.indexId) {
      let parent = null
      for (const name of parts) {
        const f = [...this.drive.folders.values()].find((x) => (x.parentId || null) === parent && safeFileName(x.name) === name)
        parent = f ? f.id : this.drive.createFolder(name, parent)
      }
      return parent
    }
    let at = spaceId
    for (const name of parts) {
      const f = [...this.drive.files.values()].find((e) => e.type === 'folder' && !e.trashedAt && this.drive.shared.spaceOf(e.docId) === at && safeFileName(e.title || '') === name)
      at = f ? f.docId : await this.drive.createSharedFolder(name, at)
    }
    return at
  }

  // The app new text files on disk become (commonCode), if there is one.
  _textApp () { return [...this.drive.appsByType.values()].find((a) => a.disk?.editable && a.fromText && a.accepts) || null }
}

// Is rel in dir, named `name` or "name (n)"?
function sameName (rel, dir, name) {
  if (path.dirname(rel) !== (dir || '.')) return false
  const ext = path.extname(name)
  const stem = name.slice(0, name.length - ext.length)
  const base = path.basename(rel)
  return base === name || new RegExp(`^${stem.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')} \\(\\d+\\)${ext.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`).test(base)
}

const inside = (a, b) => { const rel = path.relative(b, a); return !rel.startsWith('..') && !path.isAbsolute(rel) }

// Every file under root, as paths relative to it, skipping dotfiles and
// system clutter (and anything inside a skipped folder).
function walk (root, dir = '', out = []) {
  let names
  try { names = fs.readdirSync(path.join(root, dir), { withFileTypes: true }) } catch { return out }
  for (const d of names) {
    if (IGNORE.test(d.name)) continue
    const rel = path.join(dir, d.name)
    if (d.isDirectory()) walk(root, rel, out)
    else if (d.isFile()) out.push(rel)
  }
  return out
}
