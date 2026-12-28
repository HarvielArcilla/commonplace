// Browser links left with my always-on computers, so that they open while
// this one's off. Each is left the page as it is now, sealed with the link's
// key (web-links.js), and again when the file changes; and what people sent
// back through it is collected. (Its side: server/src/links.js.)
//
// Only for links that need nothing of me: not those where I approve people.

import { createHash } from 'node:crypto'
import { EventEmitter } from 'node:events'

const SETTLES = 10e3 // after a change, before it's sent
const EVERY = 5 * 60e3 // to look for what was sent back, and links that have ended
const PART = 3 * 1024 * 1024
const SOON = 30e3 // after leaving one, before leaving it again
const short = (x) => createHash('sha256').update(JSON.stringify(x)).digest('base64url').slice(0, 24)

export class LeftPages extends EventEmitter {
  constructor ({ drive, pages, settles = SETTLES }) {
    super()
    Object.assign(this, { drive, pages, settles, paused: false })
    this.states = new Map() // link -> Map(computer -> 'ready' | 'sending' | what went wrong)
    this.leftAt = new Map() // `${computer} ${link}` -> when
    this.turn = Promise.resolve()
    this.onChanged = () => this.soon()
    this.onConnected = () => this.soon(1500)
    drive.on('changed', this.onChanged)
    drive.relays?.on('connected', this.onConnected)
    this.unwatch = drive.watchWebLinks(() => this.soon(500))
    this.tick = setInterval(() => this.soon(0), EVERY)
    this.tick.unref?.()
    this.soon(3000)
  }

  close () {
    this.closed = true
    clearInterval(this.tick)
    clearTimeout(this.timer)
    this.unwatch()
    this.drive.off('changed', this.onChanged)
    this.drive.relays?.off('connected', this.onConnected)
  }

  // Not while commonplace is locked. (What was left goes on being shown.)
  pause (on) { this.paused = on; if (!on) this.soon(0) }

  // (Sooner wins: a change every second doesn't put it off for ever.)
  soon (ms = this.settles) {
    const at = Date.now() + ms
    if (this.closed || (this.timer && this.at <= at)) return
    clearTimeout(this.timer)
    this.at = at
    this.timer = setTimeout(() => { this.timer = null; this.sync().catch((err) => console.error('browser links:', err.message)) }, ms)
    this.timer.unref?.()
  }

  // How it stands with one: 'ready' on one of them at least, 'sending',
  // 'waiting' for one to be online, or { problem }.
  stateOf (id) {
    const l = this.drive.webLink(id)
    if (!l?.away || l.ended) return null
    const all = [...this.states.get(id)?.values() || []]
    for (const s of ['ready', 'sending']) if (all.includes(s)) return s
    return all[0] ? { problem: all[0] } : 'waiting'
  }

  _state (id, key, state) {
    if (!this.states.has(id)) this.states.set(id, new Map())
    const m = this.states.get(id)
    if (m.get(key) === state) return
    m.set(key, state)
    this.emit('changed')
  }

  sync () {
    const next = this.turn.then(async () => {
      for (const key of this.drive.linkComputers()) if (!this.closed && !this.paused && this.drive.relays?.isConnected(key)) await this._with(key)
    })
    this.turn = next.catch(() => {})
    return next
  }

  // One computer: collects, clears away, and leaves what's changed.
  async _with (key) {
    const ask = (op, args) => this.drive.askAlwaysOn(key, op, args)
    const want = this.drive.webLinksOn().filter((l) => l.away)
    let there
    try { there = (await ask('link-list')).links } catch (err) { for (const l of want) this._state(l.id, key, err.message); return }
    for (const t of there) {
      const l = this.drive.webLink(t.id)
      if (!l) continue // (made on another of my computers, and not known here yet)
      await this.collect(key, l, t)
      if (l.ended) await ask('link-drop', { id: t.id })
    }
    for (const l of want) {
      try { await this._leave(key, l, there.find((t) => t.id === l.id)) } catch (err) { this._state(l.id, key, err.message) }
      if (this.closed || this.paused) return
    }
  }

  // What people sent back while my computers were off.
  async collect (key, l, { notes, opens, last }) {
    if (opens) { this.drive.webLinkUsed(l.id, opens, last); await this.drive.askAlwaysOn(key, 'link-took', { id: l.id, opens }) }
    for (let left = notes; left > 0;) {
      const { notes: some } = await this.drive.askAlwaysOn(key, 'link-notes', { id: l.id })
      if (!some.length) return
      const took = []
      for (const n of some) {
        try { if (l.secret && l.file) await this.pages.back(l, n.sealed, { id: n.id }, { at: Math.min(Date.now(), Math.max(l.at, Number(n.at) || 0)) }) } catch (err) {
          // (One that isn't right goes. Anything else is tried again.)
          if (!err.why) { console.error('browser link:', err.message); continue }
        }
        took.push(n.id)
      }
      if (!took.length) return
      await this.drive.askAlwaysOn(key, 'link-took', { id: l.id, ids: took })
      left -= took.length
    }
  }

  // What's been sent through one that's about to be turned off: afterwards
  // it can't be opened. (A few seconds, no more: it's to be off now.)
  async last (id) {
    const l = this.drive.webLink(id)
    if (!l?.away || !l.secret) return
    const all = this.drive.linkComputers().filter((key) => this.drive.relays?.isConnected(key)).map(async (key) => {
      const there = (await this.drive.askAlwaysOn(key, 'link-list')).links.find((t) => t.id === id)
      if (there) await this.collect(key, l, there)
    })
    await Promise.race([Promise.allSettled(all), new Promise((resolve) => setTimeout(resolve, 5000))])
  }

  async _leave (key, l, there) {
    const f = this.drive.describe(l.file)
    const asOf = f.lastChangeAt || 0
    // (With the link's secret in them, these say nothing of what's in it to
    // the computer that has them.)
    const what = short([l.secret, this.pages.change(l.file), l.until, l.proof])
    // (Two of my computers may draw it a little differently: the first to
    // leave a version of it is enough.)
    if (there?.stamp && (there.what === what || there.asOf > asOf)) { this._state(l.id, key, 'ready'); return }
    const k = `${key} ${l.id}`
    const since = Date.now() - (this.leftAt.get(k) || 0)
    if (there?.stamp && since < SOON) { this.soon(SOON - since); return }
    if (!there?.stamp) this._state(l.id, key, 'sending')
    const page = await this.pages.page(l)
    const ask = (op, args) => this.drive.askAlwaysOn(key, op, { id: l.id, ...args })
    const stamp = short([l.secret, page.stamp, l.until])
    const { room, hello, answer, proof, introducers, until } = l
    const { need } = await ask('link-put', { link: { room, hello, answer, key: l.key, proof, introducers, until, takes: page.takes }, page: { head: page.head, stamp, what, asOf, size: page.size } })
    if (need) for await (const { at, data } of parts(page.pieces())) await ask('link-part', { stamp, at, data: data.toString('base64') })
    this.leftAt.set(k, Date.now())
    this._state(l.id, key, 'ready')
  }
}

// Sealed pieces, each after its length, a few megabytes at a time.
async function * parts (pieces) {
  let [some, bytes, at] = [[], 0, 0]
  const take = () => { const data = Buffer.concat(some); const part = { at, data }; at += data.length; some = []; bytes = 0; return part }
  for await (const p of pieces) {
    const head = Buffer.alloc(4)
    head.writeUInt32BE(p.length)
    some.push(head, p)
    bytes += 4 + p.length
    if (bytes >= PART) yield take()
  }
  if (bytes) yield take()
}
