// The words in every file, so any of them can be found by what's inside.
//
// Each app says what words its files have (`words(ydoc)`, a line for each
// paragraph, cell or shape) and which files they point to (`linksTo`). They're
// kept beside each file (words.json, encrypted like the rest of it), and in
// memory once something's been looked for. Looking is reading through them:
// that takes milliseconds for thousands of files, and there's no index that
// could be wrong. It all stays on this computer.
//
// readFile(bytes, name): the words in an uploaded file (the desktop app's
// words-worker.js), or null.

import { commentLinks } from '@commonplace/core/threads'
import { currentVersion } from './files.js'

const VERSION = 1
const MOST = 400e3 // letters kept of one file
const MOST_BYTES = 40 * 1024 * 1024 // of an upload that's read for its words
const QUIET = 4000 // ms after a change before it's read again
const PACE = 25 // ms between files, reading them for the first time
const HITS = 12

export class Words {
  constructor (drive, { readFile = null } = {}) {
    this.drive = drive
    this.readFile = readFile
    this.known = new Map() // docId -> { text, low, links }
    this.stale = new Set() // changed since they were read
    this.over = false
    drive.engine.on('update', (docId, _u, origin) => { if (origin !== 'disk') this._changed(docId) })
  }

  // Reads what hasn't been, a file at a time, when there's nothing better to do.
  start (after = 15000) { this._timer = setTimeout(() => this.ready({ pace: PACE }).catch(() => {}), after); this._timer.unref?.() }
  stop () { this.over = true; clearTimeout(this._timer); clearTimeout(this._soon) }

  _changed (docId) {
    if (!this.known.has(docId)) return
    this.stale.add(docId)
    clearTimeout(this._soon)
    this._soon = setTimeout(() => this.ready({ pace: PACE }).catch(() => {}), QUIET)
    this._soon.unref?.()
  }

  // Resolves once every file's words are known.
  async ready ({ pace = 0 } = {}) {
    let since = Date.now()
    let opened = 0
    for (const e of [...this.drive.files.values()]) {
      if (this.over) return
      if (!e.type || (this.known.has(e.docId) && !this.stale.has(e.docId))) continue
      const read = await this._read(e)
      if (read && ++opened % 50 === 0) this.drive.engine.unloadIdle() // (not all of them in memory at once)
      if (pace && read) await new Promise((resolve) => setTimeout(resolve, pace))
      else if (Date.now() - since > 30) { await new Promise((resolve) => setImmediate(resolve)); since = Date.now() }
    }
    for (const id of this.known.keys()) if (!this.drive.files.has(id)) this.known.delete(id)
  }

  // Whether it had to be opened for them.
  async _read (e) {
    const { store } = this.drive.engine
    const doc = this.drive.getDoc(e.docId)
    if (!doc) return false
    this.stale.delete(e.docId)
    // (What's in memory may be ahead of what's on disk by a moment, so the
    // stamp is taken first: at worst it's read once more.)
    const stamp = `${VERSION} ${store.stampOf(e.docId)}`
    const kept = this.known.has(e.docId) ? null : store.readJSON(e.docId, 'words')
    if (kept?.stamp === stamp) { this._keep(e.docId, kept); return false }
    const app = this.drive.appsByType.get(e.type)
    let text = ''
    let links = []
    try {
      if (e.type === 'file') text = await this._upload(e, doc.ydoc)
      else {
        text = String(app?.words?.(doc.ydoc) || '')
        links = [...(app?.linksTo?.(doc.ydoc) || [])]
      }
      links = [...new Set([...links, ...commentLinks(doc.ydoc)])].slice(0, 2000)
    } catch (err) { console.warn('words:', e.docId, err?.message) }
    if (text === null) return false // (not here yet: looked at again when it changes)
    const now = { stamp, text: text.slice(0, MOST), links }
    this._keep(e.docId, now)
    try { store.writeJSON(e.docId, 'words', now) } catch {}
    return true
  }

  async _upload (e, ydoc) {
    const v = currentVersion(ydoc)
    if (!v || !this.readFile || v.size > MOST_BYTES) return ''
    const bytes = this.drive.uploads.read(e.docId, MOST_BYTES)
    return bytes ? (await this.readFile(bytes, v.name)) || '' : null
  }

  _keep (docId, { text, links }) { this.known.set(docId, { text, low: simple(text), links: new Set(links) }) }

  // Files with these words in them: [{ docId, before, word, after }], those
  // that have them together first, then those with all of them in a line.
  async find (q, { most = HITS } = {}) {
    await this.ready()
    const want = simple(q).trim().replace(/\s+/g, ' ')
    if (want.length < 2) return []
    const words = want.split(' ')
    const hits = []
    for (const [docId, { text, low }] of this.known) {
      let at = low.indexOf(want)
      let length = want.length
      let score = 2
      if (at < 0) {
        if (words.length < 2) continue
        at = inOneLine(low, words)
        if (at < 0) continue
        length = words[0].length
        score = 0
      }
      if (at === 0 || !/[\p{L}\p{N}]/u.test(low[at - 1])) score += 1
      const e = this.drive.files.get(docId)
      if (!e || e.trashedAt) continue
      hits.push({ docId, at, length, score, when: Math.max(e.lastEditedAt || 0, e.lastOpenedAt || 0, e.addedAt || 0), text })
    }
    return hits.sort((a, b) => b.score - a.score || b.when - a.when).slice(0, most).map(({ docId, at, length, text }) => ({ docId, ...around(text, at, length) }))
  }

  // The files that point to one, by chips or by something shown from it.
  async linking (docId) {
    await this.ready()
    return [...this.known].filter(([id, k]) => id !== docId && k.links.has(docId) && !this.drive.files.get(id)?.trashedAt).map(([id]) => id)
  }
}

// Without capitals or accents, letter for letter, so places in it are places
// in the text.
export function simple (s) {
  const low = String(s).toLowerCase()
  const same = low.length === s.length ? low : Array.from(s, (c) => { const l = c.toLowerCase(); return l.length === c.length ? l : c }).join('')
  return same.replace(/[\u00c0-\u024f]/g, (c) => { const b = c.normalize('NFD')[0]; return b.length === 1 ? b : c })
}

function inOneLine (low, words) {
  const first = words[0]
  for (let at = low.indexOf(first), n = 0; at >= 0 && n < 400; at = low.indexOf(first, at + 1), n++) {
    const start = low.lastIndexOf('\n', at) + 1
    const end = low.indexOf('\n', at)
    const line = low.slice(start, end < 0 ? undefined : end)
    if (words.every((w) => line.includes(w))) return at
  }
  return -1
}

function around (text, at, length) {
  const start = Math.max(0, text.lastIndexOf('\n', at - 1) + 1, at - 40)
  const nl = text.indexOf('\n', at + length)
  const end = Math.min(nl < 0 ? text.length : nl, at + length + 120)
  const cut = start > 0 && text[start - 1] !== '\n'
  return { before: `${cut ? '…' : ''}${text.slice(start, at)}`, word: text.slice(at, at + length), after: text.slice(at + length, end) }
}
