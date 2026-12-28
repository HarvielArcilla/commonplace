// The computer's side of browser links: who's let in, and what's sent. The
// app uses it for the files it has (desktop/src/web-links.js), and an
// always-on computer for the sealed pages it was left (server/src/links.js).
//
// What's said over the connection (pipe.js):
//
//   browser: { t: 'hi' }                   host: { t: 'need', locked, ask }
//   browser: { t: 'in', proof, name, pass } host: { t: 'no', why } or { t: 'ok', pass }
//   host: { t: 'busy', part }               (it's being made; 0..1)
//   host: { t: 'page', head }, then its pieces as bytes   (sealed: index.js)
//   host: { t: 'talk', sealed }             the comments made through this link
//   browser: { t: 'back', id, sealed }      an answer to a form, or a comment
//   host: { t: 'got', id, held }  or { t: 'not', id, why }
//   host: { t: 'over', why }                turned off, or not let in

import { EventEmitter } from 'node:events'
import { MOST_BACK, hashOf, newId, roomOf, signAnswer } from './index.js'
import { Introducer } from './introducer.js'
import { answerTo } from './pipe.js'

const MOST_OPEN = 20 // browsers at once
const MOST_ON_ONE = 8 // of them, on one link
const MOST_SERVERS = 10
const MOST_HELLOS = 40 // from one link in HELLO_MS (whoever has it can ask as often as they like)
const HELLO_MS = 10 * 60e3
const MOST_TRIES = 5 // at the password, from one browser
const MOST_WRONG = 30 // from all of them on one link in WRONG_MS; then it waits
const WRONG_MS = 60 * 60e3
const MOST_NOTES = 30 // sent back by one browser in HELLO_MS
const TO_CONNECT = 45e3
const TO_DECIDE = 3 * 60e3
const MOST_SDP = 24 * 1024
const MOST_NAME = 60
const GIVES_WAY = 1500 // how long an always-on computer waits for one of the person's own to answer

const isOffer = (o) => typeof o === 'string' && o.length < MOST_SDP && /^v=0\r?\n/.test(o) && /^a=fingerprint:sha-256 /mi.test(o) && !/^m=(audio|video)/m.test(o)
export const plainName = (n) => String(n || '').replace(/[\p{C}\p{Zl}\p{Zp}]/gu, ' ').replace(/\s+/g, ' ').trim().slice(0, MOST_NAME)
const isText = (x, most) => typeof x === 'string' && x.length <= most

export class LinkHost extends EventEmitter {
  // links(): those that can be used now: [{ id, room, hello, answer, key,
  //   introducers, ask, proof (hashOf it, or null) }].
  // page(link, tell): { head, pieces (sealed, one after another), stamp }.
  // stampOf(link): what tells one version of it from another.
  // back(link, sealed, who): takes what a browser sends; { held } if it's
  //   only kept for later. Throws { why } when it can't be.
  // talk(link): { stamp, sealed }: the comments, or null.
  // away: it's an always-on computer, which gives way to the person's own.
  constructor ({ links, page, stampOf, back, talk = async () => null, used = () => {}, away = false, answer = answerTo, stun, makeIntroducer = (o) => new Introducer(o) }) {
    super()
    Object.assign(this, { links, page, stampOf, back, talk, used, away, answer, stun, makeIntroducer, paused: false })
    this.rooms = new Map() // room -> { link, open, seal }
    this.sessions = new Map() // id -> { id, link, at, state, tries, timer, pipe, stamp, name }
    this.hellos = new Map() // link -> [when]
    this.wrong = new Map() // link -> [when]
    this.passes = new Map() // pass -> { link, name }: let in once already, so not asked about again
    this.met = new Set() // hellos seen already (they come from several servers)
    this.told = new Set() // hellos one of the others has answered
    this.line = null
    this.turn = Promise.resolve()
    this.tick = setInterval(() => this.reconcile(), 60e3) // (links end by the clock)
    this.tick.unref?.()
  }

  // Listens while there's a link on, and only then.
  reconcile () {
    const next = this.turn.then(async () => {
      if (this.closed) return
      const on = this.paused ? [] : this.links()
      const rooms = new Map()
      for (const l of on) {
        const was = this.rooms.get(l.room)
        rooms.set(l.room, was?.link.id === l.id && was.link.hello === l.hello ? { ...was, link: l } : { ...await roomOf(l), link: l })
      }
      if (this.closed) return
      this.rooms = rooms
      const ids = new Set(on.map((l) => l.id))
      for (const s of [...this.sessions.values()]) if (!ids.has(s.link)) this.end(s.id, 'off')
      for (const [pass, p] of this.passes) if (!ids.has(p.link)) this.passes.delete(pass)
      if (!on.length) { this.line?.close(); this.line = null } else {
        const servers = [...new Set(on.flatMap((l) => l.introducers))].slice(0, MOST_SERVERS)
        if (this.line?.servers.join(' ') !== servers.join(' ')) {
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
    if (!r || !this._on(r.link.id)) return
    const note = await r.open('hello', text)
    if (!note) { const said = await r.open('answer', text); if (said) remember(this.told, said.id); return }
    if (!isOffer(note.offer) || this.met.has(note.id)) return
    remember(this.met, note.id)
    // (The person's own computer shows it as it is this minute, so it goes
    // first. When that has just failed, it's the other way round.)
    if (this.away !== Boolean(note.turn % 2)) {
      await new Promise((resolve) => setTimeout(resolve, GIVES_WAY))
      if (this.told.has(note.id) || !this._on(r.link.id)) return
    }
    const link = r.link.id
    if (this.sessions.size >= MOST_OPEN || [...this.sessions.values()].filter((s) => s.link === link).length >= MOST_ON_ONE || !this._within(this.hellos, link, MOST_HELLOS, HELLO_MS)) return
    const s = { id: newId(), link, at: Date.now(), state: 'meeting', tries: 0, pipe: null, stamp: null, name: '', sent: [] }
    this.sessions.set(s.id, s)
    this._wait(s, TO_CONNECT)
    try {
      s.pipe = await this.answer(note.offer, { stun: this.stun?.() })
      if (!this.sessions.has(s.id)) { s.pipe.close(); return }
      s.pipe.onText = (words) => this._hear(s, words).catch((err) => { this.emit('trouble', err); this.end(s.id, 'trouble') })
      s.pipe.onClose = () => this.end(s.id)
      const by = await signAnswer(r.link.key, { room, id: note.id, offer: note.offer, answer: s.pipe.answer })
      await this.line?.send(room, await r.seal('answer', { t: 'answer', id: note.id, answer: s.pipe.answer, ...by }))
    } catch (err) { this.emit('trouble', err); this.end(s.id) }
  }

  async _hear (s, words) {
    if (typeof words !== 'string' || words.length > MOST_BACK + 200) return
    let m
    try { m = JSON.parse(words) } catch { return }
    if (m?.t === 'hi') { const l = this._link(s.link); this._say(s, { t: 'need', locked: Boolean(l.proof), ask: Boolean(l.ask) }); return }
    if (m?.t === 'in' && !s.asked) {
      s.asked = true
      try {
        const res = await this.admit(s.id, m)
        if (res.no) { this._say(s, { t: 'no', why: res.no }); return }
        this._say(s, { t: 'ok', pass: res.pass })
      } finally { s.asked = false }
      await this._show(s)
      return
    }
    if (m?.t === 'back' && isText(m.id, 64)) {
      try {
        if (s.state !== 'in') throw refusal('not in')
        if (!this._few(s)) throw refusal('slow')
        const res = await this.back(this._link(s.link), m.sealed, { id: m.id, name: s.name })
        this._say(s, { t: 'got', id: m.id, held: Boolean(res?.held) })
      } catch (err) {
        if (!err.why) this.emit('trouble', err)
        this._say(s, { t: 'not', id: m.id, why: err.why || 'trouble' })
      }
    }
  }

  // Lets one in, or says why not: { pass } or { no: 'password' | 'wait' | 'declined' }.
  async admit (id, { proof = '', name = '', pass = '' } = {}) {
    const s = this._one(id)
    if (s.state === 'in') return { pass: s.pass }
    if (s.state === 'asking') return { no: 'wait' }
    const l = this._link(s.link)
    if (l.proof) {
      if (this._count(this.wrong, s.link, WRONG_MS) >= MOST_WRONG) return { no: 'wait' }
      if (s.tries >= MOST_TRIES) { this.end(id, 'tries'); return { no: 'password' } }
      s.tries++
      // (Counted before it's looked at, so many at once count too.)
      const count = Date.now()
      this._note(this.wrong, s.link, count)
      if (!isText(proof, 100) || await hashOf(proof) !== l.proof) return { no: 'password' }
      this._unnote(this.wrong, s.link, count)
      s.tries = 0
    }
    const known = isText(pass, 100) && this.passes.get(pass)
    if (known?.link === s.link) Object.assign(s, { name: known.name, pass })
    else {
      s.name = plainName(name)
      if (l.ask) {
        s.state = 'asking'
        this._wait(s, TO_DECIDE)
        const yes = await new Promise((resolve) => { s.decide = resolve; this.emit('asking', { session: id, link: s.link, name: s.name }) })
        if (!this.sessions.has(id)) return { no: 'declined' }
        if (!yes) { this.end(id, 'declined'); return { no: 'declined' } }
        s.pass = newId()
        this.passes.set(s.pass, { link: s.link, name: s.name })
      }
    }
    this._link(s.link) // (it may have been turned off meanwhile)
    clearTimeout(s.timer)
    s.state = 'in'
    this.used(s.link)
    this.emit('changed')
    return { pass: s.pass }
  }

  decide (id, yes) { this.sessions.get(id)?.decide?.(Boolean(yes)) }

  // Sends the page, and again if it changed meanwhile.
  async _show (s) {
    if (s.showing) { s.again = true; return }
    s.showing = true
    try {
      do {
        s.again = false
        const l = this._link(s.link)
        const p = await this.page(l, (part) => this._say(s, { t: 'busy', part }))
        if (!this.sessions.has(s.id) || !this._on(s.link)) return
        if (p.stamp !== s.stamp) {
          this._say(s, { t: 'page', head: p.head })
          for await (const piece of p.pieces()) { if (!this.sessions.has(s.id)) return; await s.pipe.send(piece) }
          s.stamp = p.stamp
        }
        await this._talk(s)
      } while (s.again)
    } finally { s.showing = false }
  }

  async _talk (s) {
    const t = await this.talk(this._link(s.link))
    if (!t || t.stamp === s.talked || !this.sessions.has(s.id)) return
    s.talked = t.stamp
    this._say(s, { t: 'talk', sealed: t.sealed })
  }

  // Something may have changed: those looking are shown it, and those whose
  // link no longer works are shown out.
  look () {
    for (const s of [...this.sessions.values()]) {
      if (!this._on(s.link)) this.end(s.id, 'off')
      else if (s.state === 'in' && (s.stamp || s.showing)) {
        if (this.stampOf(this._link(s.link)) !== s.stamp) this._show(s).catch((err) => { this.emit('trouble', err); this.end(s.id, 'trouble') })
        else this._talk(s).catch(() => {})
      }
    }
  }

  end (id, why = null) {
    const s = this.sessions.get(id)
    if (!s) return
    clearTimeout(s.timer)
    this.sessions.delete(id)
    s.decide?.(false)
    if (why) { this._say(s, { t: 'over', why }); setTimeout(() => s.pipe?.close(), 300).unref?.() } else s.pipe?.close()
    this.emit('over', id)
    this.emit('changed')
  }

  // How many are looking through these links now.
  looking (ids) { return [...this.sessions.values()].filter((s) => ids.includes(s.link) && s.state === 'in').length }

  close () {
    this.closed = true
    clearInterval(this.tick)
    for (const id of [...this.sessions.keys()]) this.end(id)
    this.line?.close()
    this.line = null
  }

  _say (s, m) { s.pipe?.send(JSON.stringify(m))?.catch?.(() => {}) }
  _one (id) { const s = this.sessions.get(id); if (!s) throw new Error('over'); return s }
  _on (id) { return this.paused || this.closed ? null : this.links().find((x) => x.id === id) || null }
  _link (id) {
    const l = this._on(id)
    if (!l) { for (const s of [...this.sessions.values()]) if (s.link === id) this.end(s.id, 'off'); throw new Error('off') }
    return l
  }

  _few (s) { s.sent = s.sent.filter((t) => t > Date.now() - HELLO_MS); return s.sent.push(Date.now()) <= MOST_NOTES }
  _wait (s, ms) { clearTimeout(s.timer); s.timer = setTimeout(() => { if (s.state !== 'in') this.end(s.id, 'late') }, ms); s.timer.unref?.() }
  _count (map, id, ms) { const list = (map.get(id) || []).filter((t) => t > Date.now() - ms); map.set(id, list); return list.length }
  _note (map, id, at = Date.now()) { map.set(id, [...(map.get(id) || []), at]) }
  _unnote (map, id, at) { const list = map.get(id) || []; const i = list.indexOf(at); if (i >= 0) list.splice(i, 1) }
  _within (map, id, most, ms) { if (this._count(map, id, ms) >= most) return false; this._note(map, id); return true }
}

// Something a browser sent that can't be taken, and why, in a word the page knows.
export const refusal = (why) => Object.assign(new Error(why), { why })
function remember (set, id) { set.add(id); if (set.size > 5000) set.delete(set.values().next().value) }
