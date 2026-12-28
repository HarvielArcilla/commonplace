// Introduction servers: public ones that pass a small sealed note from a
// browser to the computer that has a file, and its answer back. commonplace
// uses Nostr relays, since anyone can run one, there are hundreds, and what's
// sent this way (an "ephemeral" event) is passed on and never kept.
//
// They learn the network addresses of whoever connects, and that notes went
// to a room, which is a random number. Several are used at once, so one that
// is down doesn't matter; what arrives twice is told apart by its id.

import { schnorr } from '@noble/curves/secp256k1.js'
import { MOST_NOTE } from './index.js'

const KIND = 21075 // (20000 to 29999: passed on, not kept)
const TAG = 'x'
const FIRST_WAIT = 2000
const LONGEST_WAIT = 5 * 60e3
const CHECK_EVERY = 4 * 60e3
const hex = (bytes) => Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')

async function eventOf (key, room, content) {
  const e = { pubkey: hex(schnorr.getPublicKey(key)), created_at: Math.floor(Date.now() / 1000), kind: KIND, tags: [[TAG, room]], content }
  const id = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify([0, e.pubkey, e.created_at, e.kind, e.tags, e.content]))))
  return { ...e, id: hex(id), sig: hex(schnorr.sign(id, key)) }
}

export class Introducer {
  // onNote(room, content): one that came. onState(): one connected or not.
  constructor ({ addresses, onNote = () => {}, onState = () => {}, WebSocket = globalThis.WebSocket }) {
    Object.assign(this, { onNote, onState, WebSocket, rooms: [], closed: false })
    this.key = schnorr.utils.randomSecretKey() // (new each time: it says nothing about who I am)
    this.lines = addresses.map((address) => ({ address, ws: null, open: false, wait: FIRST_WAIT, timer: 0, asked: 0 }))
    this.seen = new Set()
    for (const line of this.lines) this._connect(line)
    this.check = setInterval(() => this._check(), CHECK_EVERY)
    this.check.unref?.()
  }

  get online () { return this.lines.filter((l) => l.open).length }

  // Which rooms to hear.
  listen (rooms) {
    this.rooms = [...new Set(rooms)]
    for (const line of this.lines) this._ask(line)
  }

  // To every server that's connected, now or in the next few seconds.
  async send (room, content) {
    const event = JSON.stringify(['EVENT', await eventOf(this.key, room, content)])
    for (const line of this.lines) {
      if (line.open) this._put(line, event)
      else (line.later ||= []).push({ event, till: Date.now() + 10e3 })
    }
  }

  close () {
    this.closed = true
    clearInterval(this.check)
    for (const line of this.lines) { clearTimeout(line.timer); line.open = false; try { line.ws?.close() } catch {} }
  }

  _put (line, text) { try { line.ws.send(text) } catch {} }

  _ask (line) {
    if (!line.open) return
    if (!this.rooms.length) { this._put(line, JSON.stringify(['CLOSE', 'rooms'])); return }
    line.asked ||= Date.now()
    this._put(line, JSON.stringify(['REQ', 'rooms', { kinds: [KIND], [`#${TAG}`]: this.rooms, since: Math.floor(Date.now() / 1000) - 30 }]))
  }

  // (A connection can be gone without a word, after sleep say: asked again
  // now and then, one that doesn't answer is made again.)
  _check () {
    for (const line of this.lines) {
      if (!line.open || !this.rooms.length) continue
      if (line.asked && Date.now() - line.asked > CHECK_EVERY / 2) { try { line.ws.close() } catch {} this._gone(line); continue }
      this._ask(line)
    }
  }

  _connect (line) {
    if (this.closed) return
    let ws
    try { ws = line.ws = new this.WebSocket(line.address) } catch { this._gone(line); return }
    ws.onopen = () => {
      if (ws !== line.ws || this.closed) { ws.close(); return }
      Object.assign(line, { open: true, wait: FIRST_WAIT, asked: 0 })
      this._ask(line)
      for (const { event, till } of line.later || []) if (till > Date.now()) this._put(line, event)
      line.later = null
      this.onState()
    }
    ws.onmessage = ({ data }) => { if (ws === line.ws) this._hear(line, data) }
    ws.onerror = () => {}
    ws.onclose = () => { if (ws === line.ws) this._gone(line) }
  }

  _gone (line) {
    const was = line.open
    Object.assign(line, { open: false, ws: null, asked: 0 })
    if (this.closed) return
    clearTimeout(line.timer)
    line.timer = setTimeout(() => this._connect(line), line.wait * (0.8 + Math.random() * 0.4))
    line.timer.unref?.()
    line.wait = Math.min(LONGEST_WAIT, line.wait * 2)
    if (was) this.onState()
  }

  _hear (line, data) {
    if (typeof data !== 'string' || data.length > MOST_NOTE + 2048) return
    let m
    try { m = JSON.parse(data) } catch { return }
    if (!Array.isArray(m)) return
    if (m[0] === 'EOSE') { line.asked = 0; return }
    const e = m[0] === 'EVENT' && m[2]
    if (!e || e.kind !== KIND || typeof e.content !== 'string' || typeof e.id !== 'string' || !Array.isArray(e.tags)) return
    const room = e.tags.find((t) => Array.isArray(t) && t[0] === TAG)?.[1]
    if (!this.rooms.includes(room) || this.seen.has(e.id)) return
    this.seen.add(e.id)
    if (this.seen.size > 5000) this.seen.delete(this.seen.values().next().value)
    this.onNote(room, e.content)
  }
}
