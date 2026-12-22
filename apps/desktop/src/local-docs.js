// Files on this computer opened where they are (On this computer; see
// @commonplace/drive/local-folders). A Markdown file opens in commonDocs, a
// CSV in commonSheets, any other text in commonCode: each as a document
// held here in memory, never stored or synced, that the window edits like
// any other. Edits are saved back to the file a moment after they stop;
// a change made to the file by another app comes in, merged with what you
// were doing. Pictures, PDFs, video, books and the rest are shown from the
// file (cplocal://).

import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { Readable } from 'node:stream'
import { protocol } from 'electron'
import * as Y from 'yjs'
import * as awarenessProtocol from 'y-protocols/awareness'
import { diffChars } from 'diff'
import { META } from '@commonplace/core/container'
import { looksLikeText, decodeText, MAX_CODE_BYTES } from '@commonplace/code'
import { viewerKind } from './viewers.js'

export const LOCAL_SCHEME = 'cplocal'
export const LOCAL_SCHEME_DEF = { scheme: LOCAL_SCHEME, privileges: { standard: true, secure: true, stream: true, supportFetchAPI: true, corsEnabled: true } }
const SAVE_MS = 600
// Scripts that are plain text, so fine to read and edit (never run).
const TEXT_RISKY = new Set('js mjs cjs sh bash zsh fish ps1 psm1 bat cmd vbs py pyw rb pl php command desktop reg inf'.split(' '))
const CHECK_MS = 1500
const MAX_EDIT_BYTES = MAX_CODE_BYTES

const TYPES = {
  png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', avif: 'image/avif', bmp: 'image/bmp', ico: 'image/x-icon', svg: 'image/svg+xml',
  mp4: 'video/mp4', m4v: 'video/mp4', webm: 'video/webm', mov: 'video/quicktime', mkv: 'video/x-matroska', ogv: 'video/ogg',
  mp3: 'audio/mpeg', m4a: 'audio/mp4', wav: 'audio/wav', ogg: 'audio/ogg', oga: 'audio/ogg', flac: 'audio/flac', opus: 'audio/ogg', aac: 'audio/aac', weba: 'audio/webm',
  pdf: 'application/pdf', ai: 'application/pdf', epub: 'application/epub+zip',
  mobi: 'application/x-mobipocket-ebook', azw3: 'application/x-mobipocket-ebook', azw: 'application/x-mobipocket-ebook', prc: 'application/x-mobipocket-ebook', fb2: 'application/x-fictionbook+xml'
}
// How the window shows a file it doesn't edit.
const VIEWER = (ext) => (ext === 'pdf' || ext === 'ai' ? 'pdf' : ['epub', 'mobi', 'azw3', 'azw', 'prc', 'fb2'].includes(ext) ? 'book' : ['eml', 'mbox', 'emlx', 'msg', 'pst', 'ost'].includes(ext) ? 'mail' : ['html', 'htm', 'xhtml'].includes(ext) ? 'page' : viewerKind(ext) ? 'view' : TYPES[ext]?.split('/')[0] || null)
// (Shown first, with their code a click away.)
export const CODE_TOO = new Set(['html', 'htm', 'xhtml', 'ipynb', 'jsonl', 'ndjson'])

export class LocalDocs {
  // apps: type -> app descriptor; send(channel, ...args) to the window.
  constructor ({ folders, apps, send }) {
    this.folders = folders
    this.apps = apps
    this.send = send
    this.docs = new Map() // docId -> { rootId, rel, kind, ydoc, awareness, text, mtime, size, base }
    this.known = new Map() // id -> { rootId, rel }: files described, for pages
    this.timer = setInterval(() => { for (const id of this.docs.keys()) this._check(id) }, CHECK_MS)
    this.timer.unref?.()
  }

  destroy () {
    clearInterval(this.timer)
    for (const id of [...this.docs.keys()]) this.close(id)
  }

  static idFor (rootId, rel) { return `l${crypto.createHash('sha256').update(`${rootId}\0${rel}`).digest('hex').slice(0, 31)}` }

  has (docId) { return this.docs.has(docId) }

  // Where an open file is on disk.
  pathOf (docId) {
    const d = this.docs.get(docId) || this.known.get(docId)
    return d ? this.folders.resolve(d.rootId, d.rel).abs : null
  }

  // What a file is, and how it opens: an editable document (with docId),
  // or a viewer with the address to show it from.
  describe (rootId, rel, { asCode = false } = {}) {
    const st = this.folders.stat(rootId, rel)
    if (st.dir) throw new Error('That’s a folder.')
    const name = path.posix.basename(rel)
    const ext = st.ext
    const kind = this._kindFor(ext, rootId, rel, st, { asCode })
    const viewer = kind ? null : VIEWER(ext)
    const id = LocalDocs.idFor(rootId, rel)
    this.known.set(id, { rootId, rel })
    return {
      rootId,
      rel,
      name,
      ext,
      size: st.size,
      mtime: st.mtime,
      risky: st.risky,
      kind: kind || 'localfile',
      viewer,
      id,
      docId: kind ? id : null,
      // (A page's code can be edited, from the page.)
      codeEditable: CODE_TOO.has(ext) && st.size <= MAX_EDIT_BYTES,
      view: viewer === 'view' ? viewerKind(ext) : null,
      convert: viewer === 'book' && ext !== 'epub' ? ext : null, // (made into an ePub as it opens)
      src: viewer && viewer !== 'mail' && viewer !== 'view' ? (viewer === 'page' ? `cppage://${id}/` : fileAddress(rootId, rel)) : null
    }
  }

  // The kind of document a file is edited as, or null to only show it.
  // (Web pages are shown first; their code opens from there.)
  _kindFor (ext, rootId, rel, st, { asCode = false } = {}) {
    // (A script is only text here: commonCode never runs anything. What
    // can run code is kept from being opened elsewhere, not from being read.)
    if (st.size > MAX_EDIT_BYTES) return null
    if (ext === 'md' || ext === 'markdown') return 'markdown'
    if (ext === 'csv') return 'sheet'
    if (VIEWER(ext) && !(asCode && CODE_TOO.has(ext))) return null
    if (st.risky && !TEXT_RISKY.has(ext)) return null
    const head = this.folders.read(rootId, rel, MAX_EDIT_BYTES).bytes.subarray(0, 64 * 1024)
    return looksLikeText(head) ? 'code' : null
  }

  // A file shown as a web page (page-scheme.js asks): where it is.
  pageFile (id) { return this.known.get(id) || null }

  // A page's text as it is now: from its open document, else from disk.
  pageText (id) {
    const d = this.docs.get(id)
    if (d) return Buffer.from(this._read(d.app, d.ydoc), 'utf8')
    const f = this.known.get(id)
    return f ? this.folders.read(f.rootId, f.rel).bytes : null
  }

  // ---- documents ---------------------------------------------------------------------

  // Opens (or finds) the document for a file; what the window's doc:open needs.
  open (rootId, rel, { asCode = false } = {}) {
    const info = this.describe(rootId, rel, { asCode })
    if (!info.docId) throw new Error('This file can’t be edited here.')
    let d = this.docs.get(info.docId)
    if (!d) {
      const { bytes, mtime, size } = this.folders.read(rootId, rel, MAX_EDIT_BYTES)
      const text = decodeText(bytes)
      const ydoc = new Y.Doc()
      const app = this.apps.get(info.kind)
      ydoc.transact(() => {
        app.initContent?.(ydoc)
        ydoc.getMap(META).set('title', info.name)
        this._write(app, ydoc, text)
      }, 'disk')
      // (text: the document as it reads back now, so a file whose Markdown
      // we'd write a little differently isn't rewritten until someone
      // actually edits it.)
      d = { rootId, rel, kind: info.kind, app, ydoc, awareness: new awarenessProtocol.Awareness(ydoc), text: this._read(app, ydoc), disk: text, mtime, size, base: Y.encodeStateAsUpdate(ydoc), saveTimer: null }
      ydoc.on('update', (_u, origin) => { if (origin !== 'disk') this._schedule(info.docId) })
      this.docs.set(info.docId, d)
    }
    return { docId: info.docId, info }
  }

  state (docId) {
    const d = this.docs.get(docId)
    if (!d) return null
    return {
      state: Y.encodeStateAsUpdate(d.ydoc),
      awareness: awarenessProtocol.encodeAwarenessUpdate(d.awareness, [...d.awareness.getStates().keys()]),
      file: { docId, kind: d.kind, title: path.posix.basename(d.rel), local: { rootId: d.rootId, rel: d.rel }, role: 'owner' }
    }
  }

  apply (docId, update) {
    const d = this.docs.get(docId)
    if (d) Y.applyUpdate(d.ydoc, update, 'renderer')
  }

  awareness (docId, update) {
    const d = this.docs.get(docId)
    if (d) awarenessProtocol.applyAwarenessUpdate(d.awareness, update, 'renderer')
  }

  close (docId) {
    const d = this.docs.get(docId)
    if (!d) return
    clearTimeout(d.saveTimer)
    try { this._save(docId) } catch {}
    d.ydoc.destroy()
    this.docs.delete(docId)
  }

  _read (app, ydoc) {
    return app.disk.write ? app.disk.read(ydoc) : ydoc.getText(app.disk.text).toString()
  }

  // Text into a document: the app's own way in (Markdown block by block,
  // CSV cell by cell), or, for plain text, the characters that differ.
  _write (app, ydoc, next) {
    if (app.disk.write) { app.disk.write(ydoc, next); return }
    const text = ydoc.getText(app.disk.text)
    let at = 0
    for (const part of diffChars(text.toString(), next)) {
      if (part.added) { text.insert(at, part.value); at += part.value.length } else if (part.removed) text.delete(at, part.value.length)
      else at += part.value.length
    }
  }

  _schedule (docId) {
    const d = this.docs.get(docId)
    if (!d) return
    clearTimeout(d.saveTimer)
    d.saveTimer = setTimeout(() => {
      try { this._save(docId) } catch (err) { this.send('local:problem', docId, err.message) }
    }, SAVE_MS)
  }

  _save (docId) {
    const d = this.docs.get(docId)
    if (!d) return
    const text = this._read(d.app, d.ydoc)
    if (text === d.text) return
    try {
      const { mtime } = this.folders.write(d.rootId, d.rel, Buffer.from(text, 'utf8'), { expectMtime: d.mtime })
      Object.assign(d, { text, disk: text, mtime, base: Y.encodeStateAsUpdate(d.ydoc) })
      this.send('local:saved', docId, mtime)
    } catch (err) {
      // Changed on disk meanwhile: take that in first, then save the two together.
      if (err.code !== 'CHANGED') throw err
      this._check(docId, true)
      this._schedule(docId)
    }
  }

  // Changed on disk by something else? Merge it in: the change from what
  // the file said when we last read or wrote it, applied on top of that
  // version, so what you did meanwhile stays.
  _check (docId, force = false) {
    const d = this.docs.get(docId)
    if (!d) return
    let st
    try { st = this.folders.stat(d.rootId, d.rel) } catch { this.send('local:gone', docId); return }
    if (!force && st.mtime === d.mtime && st.size === d.size) return
    const next = decodeText(this.folders.read(d.rootId, d.rel, MAX_EDIT_BYTES).bytes)
    Object.assign(d, { mtime: st.mtime, size: st.size })
    if (next === d.disk) return
    // What it said before, kept: the change can be taken back (Earlier
    // versions), whatever made it.
    const was = this.folders.keepVersion(d.rootId, d.rel, Buffer.from(d.disk, 'utf8'))
    const base = new Y.Doc()
    Y.applyUpdate(base, d.base)
    const sv = Y.encodeStateVector(base)
    base.transact(() => this._write(d.app, base, next))
    const update = Y.encodeStateAsUpdate(base, sv)
    Y.applyUpdate(d.ydoc, update, 'disk')
    this.send('doc:update', docId, update)
    d.disk = next
    d.text = this._read(d.app, base) // (the file, as the document writes it)
    d.base = Y.encodeStateAsUpdate(base)
    base.destroy()
    // (If what you did meanwhile means the document now says something
    // else, that's saved.)
    if (this._read(d.app, d.ydoc) !== d.text) this._schedule(docId)
    this.send('local:changed', docId, was)
  }
}

// ---- showing files from disk -------------------------------------------------------

export const fileAddress = (rootId, rel) => `${LOCAL_SCHEME}://${rootId}/${String(rel).split('/').map(encodeURIComponent).join('/')}`

const CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'Range', 'Access-Control-Expose-Headers': 'Content-Range, Content-Length, Accept-Ranges' }

export function serveLocal (folders) {
  protocol.handle(LOCAL_SCHEME, (req) => {
    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS })
    let abs
    const url = new URL(req.url)
    const rel = url.pathname.split('/').filter(Boolean).map(decodeURIComponent).join('/')
    try { abs = folders().resolve(url.hostname, rel).abs } catch { return new Response('Not here', { status: 404 }) }
    const ext = path.extname(abs).slice(1).toLowerCase()
    const type = TYPES[ext]
    if (!type) return new Response('Not shown here', { status: 415 })
    let size
    try { size = fs.statSync(abs).size } catch { return new Response('Not here', { status: 404 }) }
    const m = /^bytes=(\d*)-(\d*)$/.exec(req.headers.get('range') || '')
    let start = 0
    let end = size - 1
    if (m) {
      if (m[1] === '' && m[2] !== '') start = Math.max(0, size - Number(m[2]))
      else { start = Number(m[1] || 0); if (m[2] !== '') end = Math.min(size - 1, Number(m[2])) }
      if (start >= size) return new Response('', { status: 416, headers: { ...CORS, 'Content-Range': `bytes */${size}` } })
    }
    const headers = {
      ...CORS,
      'Content-Type': type,
      'Content-Length': String(end - start + 1),
      'Accept-Ranges': 'bytes',
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
      ...(ext === 'svg' ? { 'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; img-src data:" } : {}),
      ...(m ? { 'Content-Range': `bytes ${start}-${end}/${size}` } : {})
    }
    return new Response(Readable.toWeb(fs.createReadStream(abs, { start, end })), { status: m ? 206 : 200, headers })
  })
}
