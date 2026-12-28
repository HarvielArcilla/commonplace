// Showing files through browser links (@commonplace/weblink, and which there
// are: drive/parts/web-links.js). This is what decides: the window only
// carries the connection (renderer/web-host.js) and draws the file.
//
//   a sealed hello comes in  -> greet(): is the link on, is there room?
//   the window answers it    -> answered(): signed, sealed and sent back
//   the browser asks to see  -> admit(): the password, or my yes
//   the window draws it      -> page(): the finished page, for one admitted
//
// A browser is given a page to look at, made here from what the file shows:
// never the file, its keys, its history, comments, or who else has it.

import { $t } from '@commonplace/words'
import { EventEmitter } from 'node:events'
import { newId, roomOf, signAnswer } from '@commonplace/weblink'
import { Introducer } from '@commonplace/weblink/introducer'

const MOST_OPEN = 20 // browsers at once
const MOST_ON_ONE = 8 // of them, on one link
const MOST_SERVERS = 10
const MOST_HELLOS = 40 // from one link in HELLO_MS (whoever has it can ask as often as they like)
const HELLO_MS = 10 * 60e3
const MOST_TRIES = 5 // at the password, from one browser
const MOST_WRONG = 30 // from all of them on one link in WRONG_MS; then it waits
const WRONG_MS = 60 * 60e3
const TO_CONNECT = 45e3
const TO_DECIDE = 3 * 60e3
const MOST_SDP = 24 * 1024
const MOST_NAME = 60
export const MOST_PAGE = 80 * 1024 * 1024 // bytes

const isOffer = (o) => typeof o === 'string' && o.length < MOST_SDP && /^v=0\r?\n/.test(o) && /^a=fingerprint:sha-256 /mi.test(o) && !/^m=(audio|video)/m.test(o)
const plainName = (n) => String(n || '').replace(/[\p{C}\p{Zl}\p{Zp}]/gu, ' ').replace(/\s+/g, ' ').trim().slice(0, MOST_NAME)

// 'offer' ({ session, offer }): for the window to answer. 'over' (session,
// why): the window closes it. 'asking' ({ session, title, name }): somebody
// waits for my yes. 'newer' (session): the file has changed. 'changed'.
export class WebHost extends EventEmitter {
  constructor ({ drive, makePage, makeIntroducer = (o) => new Introducer(o) }) {
    super()
    Object.assign(this, { drive, makePage, makeIntroducer, paused: false })
    this.rooms = new Map() // room -> { link, open, seal }
    this.sessions = new Map() // id -> { id, link, file, at, state, tries, timer }
    this.hellos = new Map() // link -> [when]
    this.wrong = new Map() // link -> [when]
    this.met = new Set() // hellos answered already (they come from several servers)
    this.line = null
    this.unwatch = drive.watchWebLinks(() => this.reconcile())
    this.onChanged = () => this._look()
    drive.on('changed', this.onChanged)
    this.turn = Promise.resolve()
    this.tick = setInterval(() => this.reconcile(), 60e3) // (links end by the clock)
    this.tick.unref?.()
    this.reconcile()
  }

  // Listens while there's a link on, and only then.
  reconcile () {
    const next = this.turn.then(async () => {
      if (this.closed) return
      const on = this.paused ? [] : this.drive.webLinksOn()
      const rooms = new Map()
      for (const l of on) {
        const was = [...this.rooms].find(([, r]) => r.link.id === l.id && r.link.secret === l.secret)
        if (was) rooms.set(was[0], { ...was[1], link: l })
        else { const { room, open, seal } = await roomOf(l.secret); rooms.set(room, { link: l, room, open, seal }) }
      }
      if (this.closed) return
      this.rooms = rooms
      const ids = new Set(on.map((l) => l.id))
      for (const s of [...this.sessions.values()]) if (!ids.has(s.link)) this.end(s.id, 'off')
      if (!on.length) { this.line?.close(); this.line = null } else {
        const servers = [...new Set(on.flatMap((l) => l.introducers))].slice(0, MOST_SERVERS)
        const same = this.line?.servers.join(' ') === servers.join(' ')
        if (!same) {
          this.line?.close()
          this.line = this.makeIntroducer({ addresses: servers, onNote: (room, text) => this.greet(room, text).catch(() => {}), onState: () => this.emit('changed') })
          this.line.servers = servers
        }
        this.line.listen([...rooms.keys()])
      }
      this.emit('changed')
    })
    this.turn = next.catch(() => {})
    return next
  }

  // While commonplace is locked, no link works.
  pause (on) { this.paused = on; if (on) for (const id of [...this.sessions.keys()]) this.end(id); return this.reconcile() }

  get online () { return this.line?.online || 0 }

  // Someone with a link says hello. Whatever isn't right gets no answer: an
  // answer would say that the link is one.
  async greet (room, text) {
    const r = this.rooms.get(room)
    const note = r && this._on(r.link.id) && await r.open('hello', text)
    if (!note || !isOffer(note.offer) || this.met.has(note.id)) return
    this.met.add(note.id)
    if (this.met.size > 5000) this.met.delete(this.met.values().next().value)
    const { id: link, file } = r.link
    if (this.sessions.size >= MOST_OPEN || [...this.sessions.values()].filter((s) => s.link === link).length >= MOST_ON_ONE || !this._within(this.hellos, link, MOST_HELLOS, HELLO_MS)) return
    const s = { id: newId(), link, file, room, note: note.id, offer: note.offer, at: Date.now(), state: 'meeting', tries: 0, stamp: null }
    this.sessions.set(s.id, s)
    this._wait(s, TO_CONNECT)
    this.emit('offer', { session: s.id, offer: note.offer })
  }

  async answered (session, answer) {
    const s = this.sessions.get(session)
    const r = s && this.rooms.get(s.room)
    if (!r || s.state !== 'meeting' || typeof answer !== 'string' || answer.length > MOST_SDP) return
    s.state = 'answered'
    const by = await signAnswer(r.link.key, { room: s.room, id: s.note, offer: s.offer, answer })
    s.offer = null
    await this.line?.send(s.room, await r.seal('answer', { t: 'answer', id: s.note, answer, ...by }))
  }

  // What the browser is told first: whether a password or a yes is needed.
  // (Not the title: that's for someone let in.)
  hello (session) {
    const { link } = this._one(session)
    const l = this._link(link)
    return { locked: l.locked, ask: l.ask }
  }

  // Lets one in, or says why not: { ok } or { no: 'password' | 'wait' | 'declined' }.
  async admit (session, { password = '', name = '' } = {}) {
    const s = this._one(session)
    if (s.state === 'in') return { ok: true }
    if (s.state === 'asking') return { no: 'wait' }
    const l = this._link(s.link)
    if (l.locked) {
      if (this._count(this.wrong, s.link, WRONG_MS) >= MOST_WRONG) return { no: 'wait' }
      if (s.tries >= MOST_TRIES) { this.end(session, 'tries'); return { no: 'password' } }
      s.tries++
      // (Counted before it's looked at, so many at once count too.)
      const count = Date.now()
      this._note(this.wrong, s.link, count)
      if (!await this.drive.webLinkPassword(s.link, password)) return { no: 'password' }
      this._unnote(this.wrong, s.link, count)
      s.tries = 0
    }
    if (l.ask) {
      s.state = 'asking'
      s.name = plainName(name)
      this._wait(s, TO_DECIDE)
      const yes = await new Promise((resolve) => { s.decide = resolve; this.emit('asking', { session, file: s.file, title: l.title, name: s.name }) })
      if (!this.sessions.has(session)) return { no: 'declined' }
      if (!yes) { this.end(session, 'declined'); return { no: 'declined' } }
    }
    this._link(s.link) // (it may have been turned off meanwhile)
    clearTimeout(s.timer)
    s.state = 'in'
    this.drive.webLinkUsed(s.link)
    return { ok: true }
  }

  decide (session, yes) { this.sessions.get(session)?.decide?.(Boolean(yes)) }

  // Which file one that's in may see. Everything that draws it asks here.
  fileFor (session) {
    const s = this._one(session)
    if (s.state !== 'in') throw new Error('not let in')
    this._link(s.link)
    return s.file
  }

  // The page itself, as bytes. made: what the window drew of the file.
  async page (session, made) {
    const file = this.fileFor(session)
    const stamp = this._stamp(file)
    const { html, title, by } = await this.makePage(file, made)
    const bytes = new TextEncoder().encode(html)
    if (bytes.length > MOST_PAGE) throw new Error($t('This file is too large to show in a browser.'))
    const s = this._one(session)
    this.fileFor(session)
    s.stamp = stamp
    s.told = false
    return { bytes, title, by }
  }

  end (session, why = 'over') {
    const s = this.sessions.get(session)
    if (!s) return
    clearTimeout(s.timer)
    this.sessions.delete(session)
    s.decide?.(false)
    this.emit('over', session, why)
    this.emit('changed')
  }

  // How many are looking at a file now.
  looking (file) { return [...this.sessions.values()].filter((s) => s.file === file && s.state === 'in').length }

  close () {
    this.closed = true
    this.unwatch()
    this.drive.off('changed', this.onChanged)
    clearInterval(this.tick)
    for (const id of [...this.sessions.keys()]) this.end(id)
    this.line?.close()
    this.line = null
  }

  _one (session) { const s = this.sessions.get(session); if (!s) throw new Error('over'); return s }
  _on (id) { return this.paused ? null : this.drive.webLinksOn().find((x) => x.id === id) || null }
  _link (id) {
    const l = this._on(id)
    if (!l) { for (const s of [...this.sessions.values()]) if (s.link === id) this.end(s.id, 'off'); throw new Error('off') }
    return l
  }

  _stamp (file) { const f = this.drive.describe(file); return `${f?.lastChangeAt || 0}|${f?.title || ''}|${f?.upload?.at || 0}` }
  // Those looking at a file that has changed are told once, and those whose
  // link no longer works are shown out.
  _look () {
    if (!this.sessions.size) return
    clearTimeout(this.soon)
    this.soon = setTimeout(() => {
      if (this.closed) return
      const on = new Set(this.drive.webLinksOn().map((l) => l.id))
      for (const s of [...this.sessions.values()]) {
        if (!on.has(s.link)) this.end(s.id, 'off')
        else if (s.state === 'in' && s.stamp && !s.told && s.stamp !== this._stamp(s.file)) { s.told = true; this.emit('newer', s.id) }
      }
    }, 1500)
    this.soon.unref?.()
  }

  _wait (s, ms) { clearTimeout(s.timer); s.timer = setTimeout(() => { if (s.state !== 'in') this.end(s.id, 'late') }, ms); s.timer.unref?.() }
  _count (map, id, ms) { const list = (map.get(id) || []).filter((t) => t > Date.now() - ms); map.set(id, list); return list.length }
  _note (map, id, at = Date.now()) { map.set(id, [...(map.get(id) || []), at]) }
  _unnote (map, id, at) { const list = map.get(id) || []; const i = list.indexOf(at); if (i >= 0) list.splice(i, 1) }
  _within (map, id, most, ms) { if (this._count(map, id, ms) >= most) return false; this._note(map, id); return true }
}
