// Folders on this computer, shown in commonplace as they are ("On this
// computer"): your Desktop, Documents, a project. Nothing is copied: files
// are listed, opened and saved where they are. Node only.
//
//   - Only folders you add, and only inside them: every path is checked
//     against its folder, links included, so nothing reaches outside.
//   - Deleting goes to the system's Trash (the desktop app passes that in).
//   - Each save made here keeps the version before it (local history), so
//     an edit, yours or an AI's, can be taken back. Kept in commonplace's
//     own folder: 20 for a file, 3 for a big one.

import { $t } from '@commonplace/words'
import fs from 'node:fs'
import path from 'node:path'
import { readSaved, writeSaved, writeWhole } from '@commonplace/core'
import crypto from 'node:crypto'
import { fileKind } from './files.js'

export const MAX_LIST = 5000 // entries shown from one folder
export const HISTORY_KEEP = 20 // earlier versions kept per file
const SMALL = 5 * 1024 * 1024
const KEEP_BIG = 3 // of a file bigger than that
export const HISTORY_MAX_BYTES = 100 * 1024 * 1024 // files bigger than this have no history
const SITTING_MS = 10 * 60 * 1000 // saves as you type keep one version in this long
const HIDDEN = /^(\..*|desktop\.ini|thumbs\.db|icon\r|\$recycle\.bin|system volume information|node_modules|__pycache__)$/i

export const isHidden = (name) => HIDDEN.test(name)

const idOf = (p) => crypto.createHash('sha256').update(path.resolve(p)).digest('hex').slice(0, 16)
const inside = (child, parent) => {
  const rel = path.relative(parent, child)
  return rel === '' || (!!rel && !rel.startsWith('..') && !path.isAbsolute(rel))
}

export class LocalFolders {
  // trash(absPath): moves a file or folder to the system's Trash.
  constructor ({ dataDir, trash = null, file = 'local-folders.json' }) {
    this.dataDir = dataDir
    this.file = path.join(dataDir, file)
    this.historyDir = path.join(dataDir, 'local-history')
    this.trashItem = trash
    this.seq = 0
    this.visits = [] // folders of files opened from outside, until the app closes
    this.far = [] // folders of my home server, their opened files brought here (far-folders.js)
    this.autosaved = new Map() // path -> when it was last saved as someone typed
    this.state = readSaved(this.file, { roots: [] })
  }

  _save () { writeSaved(this.file, this.state) }

  // (visiting: not one that was added, only where an opened file is.)
  roots () {
    return [...[...this.state.roots, ...this.visits.filter((v) => !this.state.roots.some((r) => r.id === v.id))].map((r) => ({ ...r, missing: !fs.existsSync(r.path) })), ...this.far]
  }

  setFar (roots) { this.far = roots }
  farOf (id) { return this.far.find((r) => r.id === id) || null }

  _mayChange (id) {
    const r = this.farOf(id)
    if (r) throw new Error($t('Files on {name} can be opened and copied from here, but not changed.', { name: r.far.computer }))
  }

  // Where a file opened from Finder, Explorer or a terminal is: { rootId,
  // rel }, in the nearest folder that was added, else in its own.
  place (file) {
    const abs = path.resolve(String(file))
    if (!fs.statSync(abs).isFile()) throw new Error($t('This isn’t a file.'))
    if (inside(abs, this.dataDir)) throw new Error($t('This file belongs to commonplace itself.'))
    let root = this.state.roots.filter((r) => inside(abs, r.path)).sort((a, b) => b.path.length - a.path.length)[0]
    if (!root) {
      const dir = path.dirname(abs)
      root = { id: idOf(dir), path: dir, name: path.basename(dir) || dir, visiting: true }
      if (!this.visits.some((v) => v.id === root.id)) this.visits.push(root)
    }
    return { rootId: root.id, rel: path.relative(root.path, abs).split(path.sep).join('/') }
  }

  // Adds a folder. Not commonplace's own, not a whole disk.
  add (dir, name = null) {
    const abs = path.resolve(String(dir || ''))
    let st
    try { st = fs.statSync(abs) } catch { throw new Error($t('This folder doesn’t exist.')) }
    if (!st.isDirectory()) throw new Error($t('Choose a folder, not a file.'))
    if (path.parse(abs).root === abs) throw new Error($t('Choose a folder, not an entire disk.'))
    if (inside(abs, this.dataDir) || inside(this.dataDir, abs)) throw new Error($t('This folder contains commonplace’s own files. Choose another one.'))
    const id = idOf(abs)
    if (!this.state.roots.some((r) => r.id === id)) {
      this.state.roots.push({ id, path: abs, name: name || path.basename(abs) })
      this._save()
    }
    return this.roots().find((r) => r.id === id)
  }

  remove (id) {
    this.state.roots = this.state.roots.filter((r) => r.id !== id)
    this._save()
  }

  // The real path of rel inside the folder id, or an error. Links are
  // followed and must stay inside too.
  resolve (id, rel = '') {
    const root = this.state.roots.find((r) => r.id === id) || this.visits.find((r) => r.id === id) || this.farOf(id)
    if (!root) throw new Error($t('You haven’t added this folder.'))
    const parts = String(rel || '').split(/[\\/]+/).filter(Boolean)
    if (parts.some((p) => p === '..' || p === '.')) throw new Error($t('This isn’t in the folder.'))
    const abs = path.join(root.path, ...parts)
    if (!inside(abs, root.path)) throw new Error($t('This isn’t in the folder.'))
    // (Through links: where it really is must be inside where the folder really is.)
    let real
    try { real = fs.realpathSync(abs) } catch { real = null }
    if (real && !inside(real, fs.realpathSync(root.path))) throw new Error($t('This isn’t in the folder.'))
    return { root, abs, rel: parts.join('/') }
  }

  // A folder's files and folders, folders first, then by name.
  list (id, rel = '') {
    const { abs } = this.resolve(id, rel)
    const names = fs.readdirSync(abs).filter((n) => !HIDDEN.test(n))
    const entries = []
    for (const name of names.slice(0, MAX_LIST)) {
      let st
      try { st = fs.statSync(path.join(abs, name)) } catch { continue }
      const childRel = rel ? `${rel}/${name}` : name
      if (st.isDirectory()) entries.push({ name, rel: childRel, dir: true, mtime: st.mtimeMs })
      else if (st.isFile()) entries.push({ name, rel: childRel, dir: false, size: st.size, mtime: st.mtimeMs, ...fileKind(name) })
    }
    entries.sort((a, b) => (b.dir - a.dir) || a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' }))
    return { entries, truncated: names.length > MAX_LIST }
  }

  stat (id, rel) {
    const { abs } = this.resolve(id, rel)
    const st = fs.statSync(abs)
    return { size: st.size, mtime: st.mtimeMs, dir: st.isDirectory(), ...fileKind(path.basename(abs)) }
  }

  read (id, rel, max = 25 * 1024 * 1024) {
    const { abs } = this.resolve(id, rel)
    const st = fs.statSync(abs)
    if (!st.isFile()) throw new Error($t('This is a folder.'))
    if (st.size > max) throw new Error($t('This file is too large to open here.'))
    return { bytes: fs.readFileSync(abs), mtime: st.mtimeMs, size: st.size }
  }

  // Saves bytes over the file, keeping the version before in history. With
  // expectMtime, refuses if the file changed since (someone else saved).
  // autosave: one of many as someone types, so what it was before they
  // began isn't pushed out by every pause.
  write (id, rel, bytes, { expectMtime = null, autosave = false } = {}) {
    this._mayChange(id)
    const { abs } = this.resolve(id, rel)
    let before = null
    try { before = fs.statSync(abs) } catch {}
    if (before && expectMtime != null && Math.abs(before.mtimeMs - expectMtime) > 1) {
      const err = new Error($t('The file on disk has changed since it was opened.'))
      err.code = 'CHANGED'
      throw err
    }
    const again = autosave && before && this.autosaved.get(abs) === before.mtimeMs && Date.now() - (this.history(id, rel)[0]?.at || 0) < SITTING_MS
    if (before?.isFile() && before.size <= HISTORY_MAX_BYTES && !again) this._keep(abs, fs.readFileSync(abs))
    // Written beside it, then moved over it: never half a file.
    const next = path.join(path.dirname(abs), `.${path.basename(abs)}.commonplace-${process.pid}.tmp`)
    writeWhole(abs, bytes, { next, mode: before?.mode })
    const mtime = fs.statSync(abs).mtimeMs
    if (autosave) this.autosaved.set(abs, mtime)
    return { mtime }
  }

  // ---- changing what's in a folder ---------------------------------------------------

  _free (dir, name) {
    const ext = path.extname(name)
    const base = path.basename(name, ext)
    let n = 1
    let candidate = name
    while (fs.existsSync(path.join(dir, candidate))) candidate = `${base} (${++n})${ext}`
    return candidate
  }

  _cleanName (name) {
    const n = String(name || '').trim()
    if (!n || /[/\\]/.test(n) || n === '.' || n === '..') throw new Error($t('Enter a name without slashes.'))
    return n
  }

  rename (id, rel, name) {
    this._mayChange(id)
    const { abs } = this.resolve(id, rel)
    const clean = this._cleanName(name)
    const to = path.join(path.dirname(abs), clean)
    if (fs.existsSync(to) && to.toLowerCase() !== abs.toLowerCase()) throw new Error($t('An item with this name already exists here.'))
    fs.renameSync(abs, to)
    return path.posix.join(path.posix.dirname(rel), clean).replace(/^\.\//, '')
  }

  newFolder (id, rel, name = $t('New folder')) {
    this._mayChange(id)
    const { abs } = this.resolve(id, rel)
    const n = this._free(abs, this._cleanName(name))
    fs.mkdirSync(path.join(abs, n))
    return rel ? `${rel}/${n}` : n
  }

  newFile (id, rel, name = 'Untitled.md', bytes = '') {
    this._mayChange(id)
    const { abs } = this.resolve(id, rel)
    const n = this._free(abs, this._cleanName(name))
    fs.writeFileSync(path.join(abs, n), bytes, { flag: 'wx' })
    return rel ? `${rel}/${n}` : n
  }

  // The same with a file already on this disk, beside where it's going
  // (a video, too big to hold in memory).
  moveIn (id, rel, name, from) {
    this._mayChange(id)
    const { abs } = this.resolve(id, rel)
    const n = this._free(abs, this._cleanName(name))
    fs.renameSync(from, path.join(abs, n))
    return rel ? `${rel}/${n}` : n
  }

  // Puts it in place of a file. How that was is kept: as an earlier version,
  // or, too big for that, in the computer's Trash (returns true).
  async replaceWith (id, rel, from) {
    this._mayChange(id)
    const { abs } = this.resolve(id, rel)
    const before = fs.statSync(abs)
    const big = before.size > HISTORY_MAX_BYTES
    if (big) await this.trash(id, rel)
    else this._keep(abs, fs.readFileSync(abs))
    try { fs.chmodSync(from, before.mode) } catch {}
    fs.renameSync(from, abs)
    return big
  }

  async trash (id, rel) {
    this._mayChange(id)
    const { abs } = this.resolve(id, rel)
    if (!rel) throw new Error($t('Remove the folder from the sidebar instead.'))
    if (!this.trashItem) throw new Error($t('This computer has no Trash to move files to.'))
    await this.trashItem(abs)
  }

  // ---- local history -----------------------------------------------------------------

  _historyFor (abs) { return path.join(this.historyDir, crypto.createHash('sha256').update(abs).digest('hex').slice(0, 24)) }

  _keep (abs, bytes) {
    const dir = this._historyFor(abs)
    fs.mkdirSync(dir, { recursive: true })
    const list = fs.readdirSync(dir).filter((n) => n.endsWith('.v')).sort()
    // (The same as the last one kept: nothing new to keep.)
    if (list.length && fs.readFileSync(path.join(dir, list[list.length - 1])).equals(bytes)) return
    // (Named by when, then a count, so two in the same moment both stay.)
    fs.writeFileSync(path.join(dir, `${String(Date.now()).padStart(15, '0')}-${String(++this.seq % 10000).padStart(4, '0')}.v`), bytes)
    for (const old of list.slice(0, Math.max(0, list.length + 1 - (bytes.length > SMALL ? KEEP_BIG : HISTORY_KEEP)))) fs.rmSync(path.join(dir, old), { force: true })
  }

  // Keeps bytes as an earlier version of a file (what it said before
  // another app changed it); its id, to put it back.
  keepVersion (id, rel, bytes) {
    const { abs } = this.resolve(id, rel)
    if (bytes.length > HISTORY_MAX_BYTES) return null
    this._keep(abs, bytes)
    return this.history(id, rel)[0]?.id || null
  }

  // Earlier versions of a file, newest first.
  history (id, rel) {
    const { abs } = this.resolve(id, rel)
    const dir = this._historyFor(abs)
    let list = []
    try { list = fs.readdirSync(dir).filter((n) => n.endsWith('.v')) } catch {}
    return list.sort().reverse().map((n) => ({ id: n, at: Number(n.slice(0, 15)), size: fs.statSync(path.join(dir, n)).size }))
  }

  historyBytes (id, rel, versionId) {
    const { abs } = this.resolve(id, rel)
    if (!/^\d{15}-\d{4}\.v$/.test(String(versionId))) throw new Error($t('This version isn’t available.'))
    return fs.readFileSync(path.join(this._historyFor(abs), versionId))
  }

  // Puts an earlier version back (what's there now is kept, too).
  restore (id, rel, versionId) {
    return this.write(id, rel, this.historyBytes(id, rel, versionId))
  }
}
