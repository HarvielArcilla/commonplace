// Calendars this computer keeps in step: with one online (packages/calendar/
// src/online.js), and calendars that only say when you're busy (free.js).
//
// Where each is and how to sign in stays here, in online-calendars.json,
// encrypted as files are, with passwords sealed by the keychain as well. The
// calendar itself says only what it's called and who keeps it in step, so
// anyone who can change it can't have your password sent somewhere else.

import { $t } from '@commonplace/words'
import path from 'node:path'
import { canEdit } from '@commonplace/core'
import { addDays, ONLINE } from '@commonplace/calendar/model'
import { addressOf, findCalendars, googleServer, Server, serverFor, syncAccount, syncLink } from '@commonplace/calendar/online'
import { AHEAD, busyTimes, freeTimes, showBusy } from '@commonplace/calendar/free'
import { keychainUsable, seal, unseal } from './keychain.js'

const EVERY = 5 * 60e3
const LINK_EVERY = 30 * 60e3
const SOON = 4000 // after a change here

export class Calendars {
  constructor (drive, web) {
    this.drive = drive
    this.web = web
    this.file = path.join(drive.dataDir, 'online-calendars.json')
    this.saved = this._read(this.file, {})
    this.saved.online ||= {} // docId -> { kind, url, name, readOnly, user, sealed, provider, at }
    this.saved.busy ||= {} // docId -> [docIds it says are busy]
    this.going = new Map() // docId -> promise
    this.soon = new Map() // docId -> timer
    this.found = new Map() // what an account had, till one is picked
    this.timer = setInterval(() => this.look(), 60e3)
    this.timer.unref?.()
    setTimeout(() => this.look(), 7000).unref?.()
    this.heard = (docId) => this._changed(docId)
    this.drive.engine.on('update', this.heard)
  }

  destroy () { clearInterval(this.timer); for (const t of this.soon.values()) clearTimeout(t); this.drive.engine.off('update', this.heard) }

  _read (file, none) { try { return JSON.parse(this.drive.store.readBeside(file).toString('utf8')) } catch { return none } }
  _save () { this.drive.store.writeBeside(this.file, Buffer.from(JSON.stringify(this.saved))) }
  _stateFile (docId) { return path.join(this.drive.dataDir, `online-calendar-${docId.replace(/\W/g, '')}.json`) }

  _doc (docId) {
    const f = this.drive.describe(docId)
    const doc = this.drive.getDoc(docId)
    if (f?.kind !== 'calendar' || !doc || !canEdit(this.drive.engine.access(docId)?.role)) throw new Error($t('You don’t have permission to edit this calendar.'))
    return doc.ydoc
  }

  status (docId) {
    const o = this.saved.online[docId]
    return { online: o ? { kind: o.kind, name: o.name, user: o.user || '', at: o.at || null } : null, busy: this.saved.busy[docId] || null, syncing: this.going.has(docId) }
  }

  // ---- online -----------------------------------------------------------------------

  // The calendars in an account: by an address and password, or with Google.
  // They're kept here, with how to sign in, until one is picked.
  async find ({ user = '', password = '', server = '', provider = null } = {}) {
    if (!keychainUsable()) throw new Error($t('This computer has no keychain to store the password securely, so it can’t connect a calendar.'))
    const web = provider ? await this.web.ask(provider, 'calendar', { user }) : null
    const who = web ? web.user : String(user).trim()
    const start = web ? googleServer(who) : String(server).trim() || serverFor(who)
    if (!start) throw new Error($t('Enter the address of the calendar server.'))
    if (!web && (!who || !password)) throw new Error($t('Enter the address and password.'))
    const list = await findCalendars(new Server(web ? { token: web.token } : { user: who, password: String(password) }), start)
    this.found.clear()
    for (const c of list) this.found.set(c.url, { ...c, user: who, provider: web?.provider || null, sealed: seal(web ? JSON.stringify(web) : String(password)) })
    return list.map(({ url, name, readOnly }) => ({ url, name, readOnly }))
  }

  // Keeps a calendar in step with one that was found, or with a link.
  async follow (docId, { url, link = false }) {
    const ydoc = this._doc(docId)
    const is = link ? { kind: 'link', url: addressOf(url).href, name: addressOf(url).hostname, readOnly: true } : { kind: 'caldav', ...this.found.get(url) }
    if (!is.url) throw new Error($t('Find the calendars in the account first.'))
    if (is.readOnly && ydoc.getMap('events').size) throw new Error($t('This calendar has events of its own, and that one can only be read. Use a new calendar for it.'))
    this.saved.online[docId] = is
    this._save()
    this.drive.store.writeBeside(this._stateFile(docId), Buffer.from('{}'))
    const res = await this.sync(docId)
    // (A first time that fails leaves nothing behind.)
    if (res.error && !this.saved.online[docId]?.at) { this.leave(docId); throw new Error(res.error) }
    this.found.clear()
    return res
  }

  // Stops keeping it in step from here. Its events stay, on both sides.
  leave (docId) {
    delete this.saved.online[docId]
    delete this.saved.busy[docId]
    this._save()
    this.drive.store.writeBeside(this._stateFile(docId), Buffer.from('{}'))
    const ydoc = this.drive.getDoc(docId)?.ydoc
    if (ydoc?.getMap(ONLINE).get('by') === this.drive.device.id) ydoc.getMap(ONLINE).clear()
  }

  async _key (docId, o) {
    if (o.kind === 'link') return null
    const words = unseal(o.sealed)
    if (!words) throw new Error($t('This computer’s keychain didn’t return the password. Connect the account again.'))
    if (!o.provider) return { user: o.user, password: words }
    const kept = JSON.parse(words)
    const now = await this.web.fresh(kept)
    if (now !== kept) { o.sealed = seal(JSON.stringify(now)); this._save() }
    return { token: now.token }
  }

  sync (docId) {
    if (this.going.has(docId)) return this.going.get(docId)
    const job = this._sync(docId).finally(() => this.going.delete(docId))
    this.going.set(docId, job)
    return job
  }

  async _sync (docId) {
    const o = this.saved.online[docId]
    const ydoc = this.drive.getDoc(docId)?.ydoc
    if (!o || !ydoc) return { pulled: 0, pushed: 0 }
    const say = (error) => {
      const m = ydoc.getMap(ONLINE)
      const now = { kind: o.kind, name: o.name, readOnly: Boolean(o.readOnly), by: this.drive.device.id, byName: this.drive.device.name, error: error || null }
      ydoc.transact(() => { for (const [k, v] of Object.entries(now)) if (m.get(k) !== v) m.set(k, v) }, 'online')
    }
    try {
      const file = this._stateFile(docId)
      const res = await (o.kind === 'link' ? syncLink : syncAccount)(ydoc, o, this._read(file, {}), new Server(await this._key(docId, o)))
      this.drive.store.writeBeside(file, Buffer.from(JSON.stringify(res.state)))
      if (!this.saved.online[docId]) return res
      o.at = Date.now()
      this._save()
      say(res.error)
      return { pulled: res.pulled, pushed: res.pushed, error: res.error }
    } catch (err) {
      o.tried = Date.now()
      if (o.at) say(err.message)
      return { pulled: 0, pushed: 0, error: err.message }
    }
  }

  // ---- when I'm busy ----------------------------------------------------------------

  // Makes a calendar say when some others are busy, or stops it.
  showBusy (docId, from) {
    this._doc(docId)
    const of = (Array.isArray(from) ? from : []).filter((id) => id !== docId && this.drive.describe(id)?.kind === 'calendar')
    if (!of.length) return this.leave(docId)
    this.saved.busy[docId] = of
    this._save()
    const m = this._doc(docId).getMap(ONLINE)
    m.doc.transact(() => { for (const [k, v] of Object.entries({ kind: 'busy', readOnly: true, by: this.drive.device.id, byName: this.drive.device.name })) m.set(k, v) }, 'online')
    this._busy(docId)
  }

  _busy (docId) {
    const ydoc = this.drive.getDoc(docId)?.ydoc
    const from = (this.saved.busy[docId] || []).map((id) => (this.drive.describe(id)?.trashedAt ? null : this.drive.getDoc(id)?.ydoc)).filter(Boolean)
    if (ydoc) showBusy(ydoc, from, { title: $t('Busy') })
  }

  // When nobody is busy in any of some calendars: [[from, to]].
  free (docIds, { minutes = 60, first = 9, last = 17, days = 21, weekends = false } = {}) {
    const ydocs = (Array.isArray(docIds) ? docIds : []).filter((id) => this.drive.describe(id)?.kind === 'calendar').map((id) => this.drive.getDoc(id)?.ydoc).filter(Boolean)
    const from = new Date(Date.now() + 5 * 60e3)
    const within = (n, lo, hi, none) => (Number.isFinite(Number(n)) ? Math.min(hi, Math.max(lo, Number(n))) : none)
    const span = within(days, 1, AHEAD, 21)
    return freeTimes(busyTimes(ydocs, new Date(), addDays(from, span + 1)), { from, days: span, minutes: within(minutes, 5, 1440, 60), first: within(first, 0, 23, 9), last: within(last, 1, 24, 17), weekends: Boolean(weekends), most: 40 })
  }

  // ---- when --------------------------------------------------------------------------

  _changed (docId) {
    const o = this.saved.online[docId]
    // (Also while it's going: what changed may be too late for that one. After
    // its own changes that's one look for nothing.)
    if (o && !o.readOnly) this._after(docId, async () => { await this.going.get(docId); this.sync(docId) })
    for (const [shown, from] of Object.entries(this.saved.busy)) if (from.includes(docId)) this._after(shown, () => this._busy(shown))
  }

  _after (docId, fn) {
    clearTimeout(this.soon.get(docId))
    const t = setTimeout(() => { this.soon.delete(docId); fn() }, SOON)
    t.unref?.()
    this.soon.set(docId, t)
  }

  look () {
    const now = Date.now()
    for (const [docId, o] of Object.entries(this.saved.online)) {
      if (!this.drive.describe(docId)) { this.leave(docId); continue }
      if (now - Math.max(o.at || 0, o.tried || 0) > (o.kind === 'link' ? LINK_EVERY : EVERY)) this.sync(docId)
    }
    // (Once a day there's a day more to say.)
    const day = new Date().toDateString()
    if (day !== this.day) { this.day = day; for (const docId of Object.keys(this.saved.busy)) if (this.drive.describe(docId)) this._busy(docId); else this.leave(docId) }
  }
}
