// Uploaded files (any type) and what they cost your disk.
//
// A file is a document of type 'file' whose `versions` list says, for each
// upload, its name, size, SHA-256 and the hashes of its 256 KB chunks. The
// chunks themselves move separately (core/chunks.js) and only when this
// computer decides to fetch them. With the default limits (all of them
// settings, see policy.js):
//
//   - your own uploads are kept, of course;
//   - other people's files download by themselves only if they're small
//     (10 MB or less) and of an ordinary kind, and only within a daily
//     budget per person (200 MB) and in all (1 GB);
//   - anything bigger, over your largest-file limit, or a kind that can run
//     code (.exe, .dmg, .sh, web pages, documents with macros, ...), waits
//     for you to say yes, and then is never opened directly, only saved;
//   - nothing downloads if it would leave less than 2 GB free on the disk;
//   - nothing at all comes from people you've blocked.
//
// Chunks you didn't ask for are refused, so the network can't fill your
// disk. Shared documents are guarded too (see Drive._guard).

import { $t, bytes as formatBytes } from '@commonplace/words'
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { EventEmitter } from 'node:events'
import { Ahead, CHUNK_SIZE, canEdit, isHex64, readSaved, writeSaved } from '@commonplace/core'
import { MAP_FILES, RAW_FILES } from '@commonplace/core/file-exts'
import { HARD_MAX_FILE_BYTES, DEFAULT_POLICY } from './policy.js'
import { HAVE } from './parts/home.js'
import { Room } from './room.js'

export const MAX_FILE_BYTES = DEFAULT_POLICY.maxFileBytes
const VERSIONS = 'versions'
const HOUR = 3600e3

// Kinds of file that can run code when opened.
const RISKY = new Set('exe msi msp com scr pif bat cmd ps1 psm1 vbs vbe js jse wsf wsh hta cpl msc jar app command sh bash zsh csh ksh fish pkg mpkg dmg apk ipa deb rpm run bin reg lnk url iso img dll so dylib sys drv py pyw rb pl php scpt workflow appimage xpi crx desktop terminal inf cab vb ws application appx appxbundle msix msixbundle mht mhtml svg docm dotm xlsm xltm xlam pptm potm ppam pkl pickle joblib pt pth'.split(' '))
const KINDS = {
  image: 'png jpg jpeg gif webp bmp heic heif avif tif tiff ico psd psb ai sketch procreate kra ora',
  raw: RAW_FILES.join(' '),
  model: 'stl obj ply 3mf glb gltf fbx dae usdz step stp iges igs brep blend',
  drawing: 'dxf dwg',
  map: MAP_FILES.join(' '),
  video: 'mp4 m4v mov webm mkv avi',
  audio: 'mp3 m4a wav ogg oga flac aac opus aif aiff',
  soundfont: 'sf2',
  pdf: 'pdf',
  book: 'epub mobi azw3 azw prc fb2',
  mail: 'eml mbox msg emlx pst ost',
  contacts: 'vcf vcard',
  webpage: 'html htm xhtml', // (shown sealed off: see the desktop app's page-scheme.js)
  notebook: 'ipynb',
  data: 'sqlite sqlite3 db parquet pq arrow arrows feather avro jsonl ndjson npy npz safetensors dta sav zsav sas7bdat xpt rds rda rdata mat h5 hdf5 hdf he5 nc4',
  font: 'ttf otf woff woff2',
  comic: 'cbz cbr',
  text: 'txt md csv tsv json log xml yaml yml ini toml srt vtt ass ssa',
  archive: 'zip tar gz tgz bz2 tbz tbz2 xz txz 7z rar',
  document: 'doc dot docx odt ott fodt rtf pages',
  spreadsheet: 'xls xlt xlsx ods ots fods numbers',
  presentation: 'ppt pps pot pptx odp otp fodp key'
}
const KIND_OF = new Map(Object.entries(KINDS).flatMap(([k, list]) => list.split(' ').map((e) => [e, k])))

// What a file name says about it (never what the sender says).
export function fileKind (name) {
  const ext = (/\.([a-z0-9]{1,12})$/i.exec(String(name || ''))?.[1] || '').toLowerCase()
  return { ext, kind: RISKY.has(ext) ? 'program' : KIND_OF.get(ext) || 'other', risky: RISKY.has(ext) }
}

// A file name that is safe to save: no folders, no invisible characters that
// disguise the real extension ("photo‮gnp.exe"), nothing Windows refuses.
export function safeFileName (name) {
  let n = String(name || '').normalize('NFC')
    .replace(/[\u0000-\u001f\u007f\u200b-\u200f\u202a-\u202e\u2066-\u2069\ufeff]/g, '')  
    .replace(/[/\\:*?"<>|]/g, '_')
    .replace(/^[.\s]+|[.\s]+$/g, '')
  if (/^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(n)) n = `_${n}`
  if (n.length > 150) {
    const ext = /\.[^.]{1,10}$/.exec(n)?.[0] || ''
    n = n.slice(0, 150 - ext.length) + ext
  }
  return n || 'file'
}

export { formatBytes }

// ---- the app descriptor ------------------------------------------------------------

export const currentVersion = (ydoc) => {
  const list = ydoc.getArray(VERSIONS).toArray().filter(validVersion)
  return list.sort((a, b) => (a.at - b.at) || (a.id < b.id ? -1 : 1)).pop() || null
}

// (Said once for each: its chunks are thousands, and it never changes.)
const checked = new WeakMap()
function validVersion (v) {
  if (!v || typeof v !== 'object') return false
  if (!checked.has(v)) checked.set(v, isValid(v))
  return checked.get(v)
}
function isValid (v) {
  return typeof v.id === 'string' && Number.isInteger(v.size) && v.size >= 0 && v.size <= HARD_MAX_FILE_BYTES &&
    Array.isArray(v.chunks) && v.chunks.length === Math.ceil(v.size / CHUNK_SIZE) && v.chunks.every((h) => isHex64(h)) &&
    isHex64(v.sha256)
}

const sets = new WeakMap()
const chunksIn = (v) => { if (!sets.has(v)) sets.set(v, new Set(v.chunks)); return sets.get(v) }

export const filesApp = {
  type: 'file',
  kind: 'file',
  name: $t('Uploaded file'),
  description: $t('Any uploaded file, up to your file size limit (100 MB by default).'),
  hidden: true, // made by uploading, not from the New menu
  schemaVersion: 1,
  initContent () {},
  preview (ydoc) {
    const v = currentVersion(ydoc)
    return v ? `${fileKind(v.name).ext.toUpperCase() || $t('File')} · ${formatBytes(v.size)}` : $t('Waiting for the file')
  },
  thumbnail (ydoc) {
    const v = currentVersion(ydoc)
    return v ? { name: safeFileName(v.name), ...fileKind(v.name), size: v.size, image: typeof v.thumb === 'string' && v.thumb.startsWith('data:image/jpeg;base64,') && v.thumb.length < 60000 ? v.thumb : null } : null
  },
  history: { roots: [] }
}

// ---- the manager -------------------------------------------------------------------

export class Files extends EventEmitter {
  // makeThumb(path) -> small JPEG data URL or null (the desktop app makes it).
  constructor (drive, { makeThumb = null, clearTemp } = {}) {
    super()
    this.drive = drive
    this.engine = drive.engine
    this.blobs = drive.engine.chunks.blobs
    this.makeThumb = makeThumb
    this.policy = drive.policy
    this.file = path.join(drive.dataDir, 'storage.json')
    this.state = { approved: {}, removed: {}, ...readSaved(this.file, {}) }
    // Settings from before limits moved to the policy.
    if (this.state.settings) {
      if (this.policy.fresh && this.state.settings.autoBytes != null) this.policy.set({ autoBytes: this.state.settings.autoBytes })
      delete this.state.settings
    }
    this.watched = new Set()
    this.reading = new Map() // docId -> Ahead: files read while they arrive
    this.awaited = new Map() // piece -> Set of what to call once it's here
    this.room = new Room(this, { clearTemp })
    // Limits changed, or a new day's budget: look again at what's waiting.
    this.policy.onChange(() => this.decideAll())
    this.timer = setInterval(() => this.decideAll(), HOUR)
    this.timer.unref?.()
    // Only serve chunks that belong to the file being asked about.
    this.engine.allowChunk = (docId, hash) => this._versionsOf(docId).some((v) => chunksIn(v).has(hash))
    this.engine.chunks.on('chunk', (docId, hash) => {
      this._arrived(hash)
      this._progress(docId)
    })
  }

  get settings () { return this.policy.all() }

  setSettings (patch) { this.policy.set(patch) }

  decideAll () { for (const docId of this.watched) this._decide(docId); this.drive._sayHome() }

  decide (docId) { if (this.watched.has(docId)) this._decide(docId) }

  destroy () { clearInterval(this.timer); this.room.destroy() }

  // Who answers for a file: its owner, as signed in its membership log.
  ownerOf (docId) {
    return this.engine.access(docId)?.owner || this.drive.files.get(docId)?.owner?.userId || null
  }

  // Called for every file in the Drive; acts only on uploaded files.
  watch (docId) {
    if (this.watched.has(docId)) return
    const doc = this.engine.getDoc(docId)
    if (!doc) return
    this.watched.add(docId)
    doc.ydoc.getArray(VERSIONS).observe(() => { this._decide(docId); this.drive._changed(docId) })
    this._decide(docId)
  }

  rest (docId) { this.watched.delete(docId) }

  unwatch (docId) {
    this.watched.delete(docId)
    this.engine.chunks.cancel(docId)
    this.gc()
  }

  // ---- uploading --------------------------------------------------------------------

  async upload (filePath, { folderId = null, name = null } = {}) {
    const info = await this._read(filePath, name, { shared: Boolean(folderId && this.drive.shared.isFolder(folderId)) })
    const docId = await this.drive.create('file', info.name, { folderId })
    this._addVersion(docId, info)
    return docId
  }

  async uploadVersion (docId, filePath) {
    if (this.drive.describe(docId)?.kind !== 'file') throw new Error($t('This isn’t an uploaded file.'))
    const access = this.engine.access(docId)
    if (!canEdit(access?.role)) throw new Error($t('Only people who can edit can upload a new version.'))
    const info = await this._read(filePath, null, { shared: (this.drive.describe(docId).members || []).length > 1 })
    this._addVersion(docId, info)
    this.drive.rename(docId, info.name)
  }

  async _read (filePath, name, { shared }) {
    const stat = await fs.promises.stat(filePath)
    if (!stat.isFile()) throw new Error($t('This isn’t a file.'))
    if (stat.size > HARD_MAX_FILE_BYTES) throw new Error($t('This file is {formatBytes}. The largest file commonplace can keep is {formatBytes2}.', { formatBytes: formatBytes(stat.size), formatBytes2: formatBytes(HARD_MAX_FILE_BYTES) }))
    const max = this.policy.get('maxFileBytes')
    if (shared && stat.size > max) throw new Error($t('This file is {formatBytes}. The limit is {formatBytes2} (set in Settings), because everyone in the folder stores a copy.', { formatBytes: formatBytes(stat.size), formatBytes2: formatBytes(max) }))
    this.checkSpace(stat.size)
    await this.room.makeRoom(stat.size)
    const chunks = []
    const whole = crypto.createHash('sha256')
    const handle = await fs.promises.open(filePath, 'r')
    try {
      const buf = Buffer.alloc(CHUNK_SIZE)
      for (let off = 0; off < stat.size; off += CHUNK_SIZE) {
        const { bytesRead } = await handle.read(buf, 0, Math.min(CHUNK_SIZE, stat.size - off), off)
        const piece = Buffer.from(buf.subarray(0, bytesRead))
        const hash = crypto.createHash('sha256').update(piece).digest('hex')
        whole.update(piece)
        this.blobs.write(hash, piece)
        chunks.push(hash)
      }
    } finally { await handle.close() }
    const clean = safeFileName(name || path.basename(filePath))
    let thumb = null
    if (fileKind(clean).kind === 'image' && this.makeThumb) { try { thumb = await this.makeThumb(filePath) } catch {} }
    return { name: clean, size: stat.size, sha256: whole.digest('hex'), chunks, thumb }
  }

  _addVersion (docId, info) {
    const doc = this.engine.getDoc(docId)
    const me = this.drive.identity
    const v = { id: crypto.randomBytes(6).toString('hex'), ...info, chunkSize: CHUNK_SIZE, by: me.userId, byName: me.name, at: Date.now() }
    doc.ydoc.transact(() => doc.ydoc.getArray(VERSIONS).push([v]), 'local')
    this.gc()
  }

  // ---- what to download ---------------------------------------------------------

  _versionsOf (docId) {
    const doc = this.engine.getDoc(docId)
    return doc ? doc.ydoc.getArray(VERSIONS).toArray().filter(validVersion) : []
  }

  _decide (docId) {
    const doc = this.engine.getDoc(docId)
    const v = doc && currentVersion(doc.ydoc)
    if (!v) return
    const missing = v.chunks.filter((h) => !this.blobs.has(h))
    if (!missing.length) { this.engine.chunks.cancel(docId); this.room.back(docId); this.drive._haveAll(docId, v.id); return }
    const why = this._holdReason(docId, v)
    if (why === 'moved') this.room.noteAway(docId)
    if (why) { this.engine.chunks.cancel(docId); return }
    // Downloading by itself counts against today's budgets.
    if (this.state.approved[docId] !== v.id && !this._mine(docId, v)) this.policy.spendDownload(`${docId}:${v.id}`, this.ownerOf(docId) || v.by, v.size)
    this.engine.chunks.want(docId, missing)
  }

  // Whether one of my own computers has this version (parts/home.js): then
  // the limits on what others send don't apply.
  _mine (docId, v) { return this.drive.files.get(docId)?.[HAVE] === v.id }

  // Whether it's kept somewhere I count on, and not here: it comes when opened.
  isAway (docId) { return Boolean(this.state.moved[docId]) }

  // Why a file isn't downloading by itself, or null.
  _holdReason (docId, v) {
    const p = this.policy
    const owner = this.ownerOf(docId)
    const mine = this._mine(docId, v)
    if (mine && this.drive.isHome) return this._spaceProblem(v.size) ? 'space' : null
    if (this.state.moved[docId] && this.state.approved[docId] !== v.id) return 'moved'
    if (this.state.removed[docId] === v.id) return 'removed'
    if (owner && p.isBlocked(owner)) return 'blocked'
    if (this.state.approved[docId] === v.id) return this._spaceProblem(v.size) ? 'space' : this.room.mustWait(docId) ? 'full' : null
    // (With a home server, a computer with a storage limit takes what's small
    // and fits, and leaves the rest there until it's opened.)
    if (mine) return this.drive.homes().length && this.room.wouldCrowd(docId, v.size) ? 'moved' : this._spaceProblem(v.size) ? 'space' : this.room.mustWait(docId) ? 'full' : null
    if (v.size > p.get('maxFileBytes')) return 'limit'
    if (p.get('askRisky') && fileKind(v.name).risky) return 'risky'
    if (v.size > p.get('autoBytes')) return 'large'
    if (this._spaceProblem(v.size)) return 'space'
    if (this.room.mustWait(docId)) return 'full'
    if (!p.alreadyCounted(`${docId}:${v.id}`) && !p.fitsDownload(owner || v.by, v.size)) return 'budget'
    return null
  }

  // Opened, and it's somewhere else: downloads it, making room if need be.
  bring (docId) {
    this.approve(docId)
    if (this.status(docId).hold === 'full') this.room.tidy(this.room._missing([docId])).catch((err) => this.drive.emit('error', err))
  }

  // Says yes to downloading the current version of a file.
  approve (docId) {
    const v = this._current(docId)
    if (!v) return
    const owner = this.ownerOf(docId)
    if (owner && this.policy.isBlocked(owner)) throw new Error($t('You’ve blocked the person who shared this. Unblock them in Settings first.'))
    this.state.approved[docId] = v.id
    delete this.state.removed[docId]
    this._save()
    this._decide(docId)
    this.drive._changed()
  }

  status (docId) {
    const v = this._current(docId)
    if (!v) return { ready: false, waiting: true }
    const have = v.chunks.filter((h) => this.blobs.has(h)).length
    const ready = have === v.chunks.length
    const hold = ready ? null : this._holdReason(docId, v)
    return {
      ready,
      name: safeFileName(v.name),
      size: v.size,
      ...fileKind(v.name),
      progress: v.chunks.length ? have / v.chunks.length : 1,
      downloading: !ready && !hold && this.engine.chunks.pending(docId) > 0,
      hold, // 'moved' | 'large' | 'risky' | 'space' | 'full' | 'removed' | … | null
      movedTo: hold === 'moved' ? this.room.keeperOf(docId)?.name || null : null,
      movedOff: hold === 'moved' && this.room.keeperOf(docId)?.online === false,
      by: v.by,
      byName: v.byName,
      at: v.at,
      versions: this._versionsOf(docId).length
    }
  }

  _progress (docId) {
    if (!this.engine.chunks.pending(docId)) this.decide(docId) // (it's all here)
    const now = Date.now()
    if (now - (this._lastProgress || 0) > 400 || !this.engine.chunks.pending(docId)) { this._lastProgress = now; this.drive._changed(docId) }
  }

  // Whether the current version is all here and undamaged: every piece read
  // and checked. One that isn't what it should be is fetched again.
  async whole (docId) {
    const v = this._current(docId)
    if (!v) return false
    let all = true
    for (const [i, h] of v.chunks.entries()) {
      if (!this.blobs.check(h)) all = false
      if (i % 8 === 7) await new Promise((resolve) => setImmediate(resolve))
    }
    if (!all) { this.decide(docId); this.drive._changed(docId) }
    return all && this._current(docId)?.id === v.id
  }

  _current (docId) {
    const doc = this.engine.getDoc(docId)
    return doc ? currentVersion(doc.ydoc) : null
  }

  // ---- getting the file out ----------------------------------------------------

  // Writes the current version to `target`, checking every byte.
  async saveTo (docId, target) {
    const v = this._current(docId)
    if (!v) throw new Error($t('This file hasn’t arrived yet.'))
    if (v.chunks.some((h) => !this.blobs.has(h))) throw new Error($t('This file isn’t on this computer yet.'))
    const tmp = `${target}.${process.pid}.part`
    const out = await fs.promises.open(tmp, 'w')
    const whole = crypto.createHash('sha256')
    try {
      for (const h of v.chunks) { const data = this.blobs.read(h); whole.update(data); await out.write(data) }
    } finally { await out.close() }
    if (whole.digest('hex') !== v.sha256) { await fs.promises.rm(tmp, { force: true }); throw new Error($t('This file is damaged. Download it again.')) }
    await fs.promises.rename(tmp, target)
    return target
  }

  // Bytes of a small file, for previews.
  read (docId, max = 25 * 1024 * 1024) {
    const v = this._current(docId)
    if (!v || v.size > max || v.chunks.some((h) => !this.blobs.has(h))) return null
    return Buffer.concat(v.chunks.map((h) => this.blobs.read(h)))
  }

  // Bytes start..end (inclusive) of a file that's here, read a chunk at a
  // time as they're wanted: for showing large files (video, PDFs) without
  // loading them whole. null if it isn't all here.
  range (docId, start = 0, end = Infinity) {
    const v = this._current(docId)
    if (!v || v.chunks.some((h) => !this.blobs.has(h))) return null
    const from = Math.max(0, Math.min(Number(start) || 0, v.size))
    const to = Math.min(Number.isFinite(end) ? end : v.size - 1, v.size - 1)
    const blobs = this.blobs
    return {
      size: v.size,
      start: from,
      end: to,
      length: Math.max(0, to - from + 1),
      * chunks () {
        for (let i = Math.floor(from / CHUNK_SIZE); i < v.chunks.length && i * CHUNK_SIZE <= to; i++) {
          const data = blobs.read(v.chunks[i])
          const at = i * CHUNK_SIZE
          yield data.subarray(Math.max(0, from - at), Math.min(data.length, to - at + 1))
        }
      }
    }
  }

  // The same of a file that may still be arriving: each piece is waited for,
  // and what's being read is fetched before the rest. stop(): whoever asked
  // has gone (a wait ends there).
  stream (docId, start = 0, end = Infinity) {
    const v = this._current(docId)
    if (!v) return null
    const from = Math.max(0, Math.min(Number(start) || 0, v.size))
    const to = Math.min(Number.isFinite(end) ? end : v.size - 1, v.size - 1)
    const gone = new AbortController()
    return { size: v.size, start: from, end: to, length: Math.max(0, to - from + 1), chunks: () => this._pieces(docId, v, from, to, gone.signal), stop: () => gone.abort() }
  }

  async * _pieces (docId, v, from, to, gone) {
    const me = Symbol('reader')
    try {
      for (let i = Math.floor(from / CHUNK_SIZE); i < v.chunks.length && i * CHUNK_SIZE <= to; i++) {
        if (!this.blobs.has(v.chunks[i])) await this._arrives(docId, v, i, me, gone)
        if (gone.aborted) return
        const data = this.blobs.read(v.chunks[i])
        const at = i * CHUNK_SIZE
        yield data.subarray(Math.max(0, from - at), Math.min(data.length, to - at + 1))
      }
    } finally {
      const all = this.reading.get(docId)
      all?.done(me)
      if (all && !all.readers.size) { this.reading.delete(docId); this.engine.chunks.soonest.delete(docId) }
    }
  }

  _arrived (hash) {
    for (const go of this.awaited.get(hash) || []) go()
    this.awaited.delete(hash)
  }

  async _arrives (docId, v, i, reader, gone) {
    if (!this.reading.has(docId)) {
      const all = new Ahead()
      this.reading.set(docId, all)
      this.engine.chunks.soonest.set(docId, function * () { for (const n of all.first(v.chunks.length)) yield v.chunks[n] })
    }
    this.reading.get(docId).at(reader, i)
    this.engine.chunks.pump(docId)
    const hash = v.chunks[i]
    if (!this.awaited.has(hash)) this.awaited.set(hash, new Set())
    const waiting = this.awaited.get(hash)
    await new Promise((resolve) => {
      waiting.add(resolve)
      gone.addEventListener('abort', () => { waiting.delete(resolve); if (!waiting.size) this.awaited.delete(hash); resolve() }, { once: true })
      if (gone.aborted) resolve()
    })
  }

  // ---- kept once ---------------------------------------------------------------------

  // `file`, in a folder on this computer, is the current version: its
  // contents are kept as that file from now on, not as pieces too
  // (core/kept-files.js). Resolves to whether they are.
  async keepAs (docId, file, options) {
    const v = this._current(docId)
    if (!v || v.chunks.some((h) => !this.blobs.has(h))) return false
    return this.blobs.keepFile(file, v, options)
  }

  // The pieces of it that aren't here, from a file that should be it.
  // Resolves to whether it's all here now.
  async mend (docId, file) {
    const v = this._current(docId)
    const handle = v && await fs.promises.open(file, 'r').catch(() => null)
    if (!handle) return false
    try {
      const buf = Buffer.alloc(CHUNK_SIZE)
      for (const [i, h] of v.chunks.entries()) {
        if (this.blobs.has(h)) continue
        const { bytesRead } = await handle.read(buf, 0, CHUNK_SIZE, i * CHUNK_SIZE)
        if (!this.blobs.write(h, buf.subarray(0, bytesRead))) return false
      }
    } finally { await handle.close() }
    this._progress(docId)
    return true
  }

  // Files kept whole that no folder has any more (`beside`: the documents
  // whose files still are) go back to being pieces, sealed like the rest.
  async settle (beside) {
    const { kept } = this.blobs
    if (!kept.files.size) return
    const still = new Set([...beside].map((id) => this._current(id)?.sha256))
    const needed = this._referenced()
    for (const [sha, f] of [...kept.files]) {
      if (still.has(sha) || this._spaceProblem(f.size)) continue
      for (const [i, h] of f.chunks.entries()) {
        const data = needed.has(h) && kept.has(h) && kept.read(h)
        if (data) this.blobs.write(h, data)
        kept.release(sha, h)
        if (i % 8 === 7) await new Promise((resolve) => setImmediate(resolve))
      }
    }
  }

  // Deletes this computer's copy of a file's contents (it can be downloaded
  // again from anyone who has it).
  removeCopy (docId) {
    delete this.state.approved[docId]
    this._save()
    const v = this._current(docId)
    if (v) this.state.removed[docId] = v.id // don't download it straight back
    const keep = this._referenced({ except: docId })
    for (const v of this._versionsOf(docId)) for (const h of v.chunks) if (!keep.has(h)) this.blobs.remove(h)
    this.engine.chunks.cancel(docId)
    this.drive._changed()
  }

  // Chunks still needed: every current version in the Drive.
  _referenced ({ except = null } = {}) {
    const keep = new Set()
    for (const docId of this.watched) {
      if (docId === except) continue
      const v = this._current(docId)
      if (v) for (const h of v.chunks) keep.add(h)
    }
    return keep
  }

  // Deletes chunks nothing in the Drive uses any more (old versions, removed files).
  gc () {
    const keep = this._referenced()
    let freed = 0
    for (const h of this.blobs.all()) {
      if (keep.has(h) || this.blobs.age(h) < 10 * 60e3) continue // recent: maybe an upload still being set up
      freed += this.blobs.size(h)
      this.blobs.remove(h)
    }
    return freed
  }

  // ---- space -----------------------------------------------------------------------

  freeBytes () {
    try { const s = fs.statfsSync(this.drive.dataDir); return s.bavail * s.bsize } catch { return Infinity }
  }

  _spaceProblem (bytes) {
    return this.freeBytes() - bytes < this.policy.get('keepFreeBytes')
  }

  // Throws if that much more wouldn't leave the disk enough room.
  checkSpace (bytes) {
    if (this._spaceProblem(bytes)) throw new Error($t('There isn’t enough free space. commonplace always leaves at least {formatBytes} free on your disk. You can change this in Settings.', { formatBytes: formatBytes(this.policy.get('keepFreeBytes')) }))
  }

  // What commonplace takes on this computer, file by file.
  // Uploads that hold exactly the same: [{ bytes, files: [{ docId, title }] }],
  // the largest first. (Their content is kept once, however many there are.)
  identical () {
    const by = new Map()
    for (const entry of this.drive.files.values()) {
      if (entry.type !== 'file' || entry.trashedAt) continue
      const v = this._current(entry.docId)
      if (!v?.size) continue
      if (!by.has(v.sha256)) by.set(v.sha256, { bytes: v.size, files: [] })
      by.get(v.sha256).files.push({ docId: entry.docId, title: entry.title })
    }
    return [...by.values()].filter((g) => g.files.length > 1).sort((a, b) => b.bytes - a.bytes)
  }

  usage () {
    const files = []
    let docs = 0
    for (const entry of this.drive.files.values()) {
      const docBytes = this.drive.store.sizeOf(entry.docId)
      docs += docBytes
      const v = entry.type === 'file' ? this._current(entry.docId) : null
      const local = v ? v.chunks.filter((h) => this.blobs.has(h)).reduce((n, h) => n + this.blobs.size(h), 0) : 0
      const owner = this.ownerOf(entry.docId) || entry.owner?.userId || null
      files.push({ docId: entry.docId, title: entry.title, type: entry.type, bytes: docBytes + local, contentBytes: local, mine: owner === this.drive.identity.userId, owner, ownerName: entry.owner?.name || null, held: Boolean(entry.held), heldReason: entry.heldReason || null })
    }
    // Who your space goes to: the people whose files take the most here.
    const people = new Map()
    for (const f of files) {
      if (f.mine || !f.owner) continue
      const p = people.get(f.owner) || { userId: f.owner, name: f.ownerName || $t('Someone'), bytes: 0, files: 0 }
      p.bytes += f.bytes
      p.files++
      people.set(f.owner, p)
    }
    return {
      docs,
      uploads: this.blobs.totalBytes(),
      used: this.room.used(), // (with the real files in commonplace's own folders)
      free: this.freeBytes(),
      settings: this.settings,
      files: files.sort((a, b) => b.bytes - a.bytes),
      people: [...people.values()].sort((a, b) => b.bytes - a.bytes),
      blocked: this.policy.blocked
    }
  }

  _save () {
    try { writeSaved(this.file, this.state, { sync: false }) } catch {}
  }
}
