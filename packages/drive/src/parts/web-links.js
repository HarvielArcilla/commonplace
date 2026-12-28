// Links that open a file in a browser, for people without commonplace
// (@commonplace/weblink). Which there are, and whether one may be used now.
// The app shows the file through them (apps/desktop/src/web-links.js).
//
// Kept in my Drive's index, so any of my computers can answer. A link's
// secret and key are its own: nothing here comes from the file's keys, and
// nothing about who has the file changes. So turning one off is only
// forgetting it.
//
//   index.getMap('webLinks'): id -> { file, name, at, introducers, until (ms,
//     or null), ask, talk (they can comment), away (an always-on computer
//     shows it while mine are off), off;
//     secret, key, post, tail (weblink's newLink), room, hello, answer (its
//     noteKeys), proof (hashed) and part (its fromPassword), or null }
//   index.getMap('webLinkUse'): id -> { n, last } (written as it's used)

import { $t } from '@commonplace/words'
import crypto from 'node:crypto'
import { canManage } from '@commonplace/core'
import { fromPassword, hashOf, newLink, noteKeys } from '@commonplace/weblink'

const LINKS = 'webLinks'
const USE = 'webLinkUse'
const MOST = 200 // links at once
const KEPT_MS = 30 * 864e5 // how long one that ended is listed
const MIN_PASSWORD = 8
const SECRETS = ['secret', 'key', 'post', 'tail', 'hello', 'answer', 'proof', 'part']

export class WebLinks {
  // Whether I may make one for a file, now: null, or why not. Asked again
  // each time one is used, so losing the right to share ends them.
  // away: one that an always-on computer can show, so that nobody needs to
  // reach this one.
  webLinkProblem (docId, { away = false } = {}) {
    const entry = this.files.get(docId)
    if (!entry || entry.trashedAt || entry.ended || ['folder', 'notes', 'chat', 'org', 'talk', 'share'].includes(entry.type)) return $t('This file is no longer in your Drive.')
    if (!canManage(this.engine.access(docId)?.role)) return $t('Only the owner and people who can share can create browser links to this file.')
    if (!this.takeAllowed(docId)) return $t('People who can only view this file aren’t allowed to copy it, and commonplace can’t prevent that in a browser. Allow copying first, under Share.')
    if (this.network.get().relaysOnly && !(away && this.linkComputers().length)) return $t('Your IP address is hidden, so browser links are available only through an always-on computer. Add one in Settings, under Always-on computers.')
    return null
  }

  // My always-on computers that can show them while my own are off. (This
  // one, if it's one, can't.)
  linkComputers () { return [...this.mineMap.keys()].filter((key) => key !== this.localRelay?.key) }

  async makeWebLink (docId, { expiresIn = null, password = '', ask = false, talk = false, away = false, name = '' } = {}) {
    // (Who comments is approved first, and there's nobody to ask while my
    // computers are off. A form is only filled in.)
    if (this.files.get(docId)?.type === 'form') ask = talk = false
    if (talk) ask = true
    away = Boolean(away) && !ask && this.linkComputers().length > 0
    const problem = this.webLinkProblem(docId, { away })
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
    const made = await newLink({ introducers })
    const { proof = null, part = null } = password ? await fromPassword(made.secret, password) : {}
    const id = crypto.randomBytes(9).toString('base64url')
    map.set(id, { file: docId, name: String(name || '').trim().slice(0, 80), at: Date.now(), ...made, ...await noteKeys(made.secret), proof: proof && await hashOf(proof), part, introducers, until: expiresIn ? Date.now() + expiresIn : null, ask: Boolean(ask), talk: Boolean(talk), away, off: false })
    this._changed()
    return id
  }

  // For the Share dialog: without what's secret in them.
  webLinks (docId) {
    const out = []
    for (const [id, l] of this.index.getMap(LINKS)) {
      if (l.file !== docId) continue
      const use = this.index.getMap(USE).get(id)
      out.push({ id, name: l.name, at: l.at, until: l.until, ask: l.ask, talk: l.talk, away: l.away, locked: Boolean(l.proof), ended: this._webLinkEnded(l), opens: use?.n || 0, last: use?.last || null })
    }
    return out.sort((a, b) => b.at - a.at)
  }

  // The link itself, to send.
  webLinkText (id) { const tail = this.index.getMap(LINKS).get(String(id))?.tail; return tail ? `${this.network.get().linkPage}#${tail}` : null }

  stopWebLink (id) {
    const map = this.index.getMap(LINKS)
    const l = map.get(String(id))
    // (Its secret and key go at once: it can't be answered again.)
    if (l) map.set(String(id), { ...l, ...Object.fromEntries(SECRETS.map((k) => [k, null])), off: true, offAt: Date.now() })
    this._changed()
  }

  // One, with everything in it, unless it was turned off. (One that has
  // expired may still have answers to collect.)
  webLink (id) { const l = this.index.getMap(LINKS).get(String(id)); return l && { ...l, id: String(id), ended: this._webLinkEnded(l) } }

  // Those that can be used now, with everything in them and their id.
  // here: only those this computer may show itself.
  webLinksOn ({ here = false } = {}) {
    if (here && this.network.get().relaysOnly) return []
    const out = []
    for (const [id, l] of this.index.getMap(LINKS)) if (!this._webLinkEnded(l)) out.push({ ...l, id })
    return out
  }

  webLinkUsed (id, n = 1, last = Date.now()) {
    const map = this.index.getMap(USE)
    map.set(id, { n: (map.get(id)?.n || 0) + n, last: Math.max(last, map.get(id)?.last || 0) })
    this._changed()
  }

  watchWebLinks (fn) { const m = this.index.getMap(LINKS); m.observe(fn); return () => m.unobserve(fn) }

  _webLinkEnded (l) {
    if (l.off || !l.secret || !l.key) return 'off'
    if (l.until && l.until <= Date.now()) return 'expired'
    return this.webLinkProblem(l.file, l) ? 'unavailable' : null
  }

  _clearWebLinks () {
    const [map, use] = [this.index.getMap(LINKS), this.index.getMap(USE)]
    for (const [id, l] of [...map]) {
      const ended = l.off ? l.offAt || l.at : l.until && l.until <= Date.now() ? l.until : !this.files.has(l.file) ? 0 : null
      if (ended !== null && ended < Date.now() - KEPT_MS) { map.delete(id); use.delete(id) }
    }
  }
}
