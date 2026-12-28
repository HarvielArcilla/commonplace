// Links that open a file in a browser, for people without commonplace
// (@commonplace/weblink). Which there are, and whether one may be used now.
// The app shows the file through them (apps/desktop/src/web-links.js).
//
// Kept in my Drive's index, so any of my computers can answer. A link's
// secret and key are its own: nothing here comes from the file's keys, and
// nothing about who has the file changes. So turning one off is only
// forgetting it.
//
//   index.getMap('webLinks'): id -> { file, name, at, secret, key, tail,
//     introducers, until (ms, or null), ask, password: { salt, hash } or null, off }
//   index.getMap('webLinkUse'): id -> { n, last } (written as it's used)

import { $t } from '@commonplace/words'
import crypto from 'node:crypto'
import { canManage } from '@commonplace/core'
import { newLink } from '@commonplace/weblink'

const LINKS = 'webLinks'
const USE = 'webLinkUse'
const MOST = 200 // links at once
const KEPT_MS = 30 * 864e5 // how long one that ended is listed
const MIN_PASSWORD = 8
const COST = { N: 2 ** 15, r: 8, p: 1, maxmem: 64 * 1024 * 1024 }

const hashOf = (password, salt) => new Promise((resolve, reject) => crypto.scrypt(String(password).normalize('NFKC'), Buffer.from(salt, 'base64'), 32, COST, (err, key) => (err ? reject(err) : resolve(key))))

export class WebLinks {
  // Whether I may make one for a file, now: null, or why not. Asked again
  // each time one is used, so losing the right to share ends them.
  webLinkProblem (docId) {
    const entry = this.files.get(docId)
    if (!entry || entry.trashedAt || entry.ended || ['folder', 'notes', 'chat', 'org', 'talk', 'share'].includes(entry.type)) return $t('This file is no longer in your Drive.')
    if (!canManage(this.engine.access(docId)?.role)) return $t('Only the owner and people who can share can create browser links to this file.')
    if (!this.takeAllowed(docId)) return $t('People who can only view this file aren’t allowed to copy it, and commonplace can’t prevent that in a browser. Allow copying first, under Share.')
    if (this.network.get().relaysOnly) return $t('Browser links connect to this computer directly, so they’re not available while your IP address is hidden. You can change this in Settings, under Network.')
    return null
  }

  async makeWebLink (docId, { expiresIn = null, password = '', ask = false, name = '' } = {}) {
    const problem = this.webLinkProblem(docId)
    if (problem) throw new Error(problem)
    if (password && String(password).length < MIN_PASSWORD) throw new Error($t('Use a password of at least {MINPASSWORD} characters.', { MINPASSWORD: MIN_PASSWORD }))
    this._clearWebLinks()
    const map = this.index.getMap(LINKS)
    if (map.size >= MOST) throw new Error($t('You have {MOST} browser links, which is the limit. Turn off some you no longer need.', { MOST }))
    // (An organization can limit links to its folders, and what people from outside have.)
    const org = this.orgOf(docId)
    const rules = org ? this.orgRules(org) : null
    for (const days of [rules?.linkDays, rules?.outsideDays]) if (days) expiresIn = Math.min(expiresIn || Infinity, days * 864e5)
    const { introducers } = this.network.get()
    const { secret, key, tail } = await newLink({ introducers })
    let kept = null
    if (password) { const salt = crypto.randomBytes(16).toString('base64'); kept = { salt, hash: (await hashOf(password, salt)).toString('base64') } }
    const id = crypto.randomBytes(9).toString('base64url')
    map.set(id, { file: docId, name: String(name || '').trim().slice(0, 80), at: Date.now(), secret, key, tail, introducers, until: expiresIn ? Date.now() + expiresIn : null, ask: Boolean(ask), password: kept, off: false })
    this._changed()
    return id
  }

  // For the Share dialog: without what's secret in them.
  webLinks (docId) {
    const out = []
    for (const [id, l] of this.index.getMap(LINKS)) {
      if (l.file !== docId) continue
      const use = this.index.getMap(USE).get(id)
      out.push({ id, name: l.name, at: l.at, until: l.until, ask: l.ask, locked: Boolean(l.password), ended: this._webLinkEnded(l), opens: use?.n || 0, last: use?.last || null })
    }
    return out.sort((a, b) => b.at - a.at)
  }

  // The link itself, to send.
  webLinkText (id) { const tail = this.index.getMap(LINKS).get(String(id))?.tail; return tail ? `${this.network.get().linkPage}#${tail}` : null }

  stopWebLink (id) {
    const map = this.index.getMap(LINKS)
    const l = map.get(String(id))
    // (Its secret and key go at once: it can't be answered again.)
    if (l) map.set(String(id), { ...l, secret: null, key: null, tail: null, password: null, off: true, offAt: Date.now() })
    this._changed()
  }

  // Those that can be used now: [{ id, file, title, name, secret,
  // key, introducers, ask, locked }].
  webLinksOn () {
    const out = []
    for (const [id, l] of this.index.getMap(LINKS)) if (!this._webLinkEnded(l)) out.push({ id, file: l.file, title: this.files.get(l.file)?.title || '', name: l.name, secret: l.secret, key: l.key, introducers: l.introducers, ask: l.ask, locked: Boolean(l.password) })
    return out
  }

  async webLinkPassword (id, password) {
    const kept = this.index.getMap(LINKS).get(String(id))?.password
    if (!kept) return true
    const got = await hashOf(String(password || '').slice(0, 1000), kept.salt)
    return crypto.timingSafeEqual(got, Buffer.from(kept.hash, 'base64'))
  }

  webLinkUsed (id) {
    const map = this.index.getMap(USE)
    map.set(id, { n: (map.get(id)?.n || 0) + 1, last: Date.now() })
    this._changed()
  }

  watchWebLinks (fn) { const m = this.index.getMap(LINKS); m.observe(fn); return () => m.unobserve(fn) }

  _webLinkEnded (l) {
    if (l.off || !l.secret || !l.key) return 'off'
    if (l.until && l.until <= Date.now()) return 'expired'
    return this.webLinkProblem(l.file) ? 'unavailable' : null
  }

  _clearWebLinks () {
    const [map, use] = [this.index.getMap(LINKS), this.index.getMap(USE)]
    for (const [id, l] of [...map]) {
      const ended = l.off ? l.offAt || l.at : l.until && l.until <= Date.now() ? l.until : !this.files.has(l.file) ? 0 : null
      if (ended !== null && ended < Date.now() - KEPT_MS) { map.delete(id); use.delete(id) }
    }
  }
}
