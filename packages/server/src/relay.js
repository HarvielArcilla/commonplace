// The always-on relay: a blind mailbox store that keeps encrypted copies of
// files for people who aren't online at the same time, and passes new
// changes along live to whoever is connected. See core/src/relay-protocol.js
// for what it can and can't see.
//
// Storage, one folder per box:
//   boxes/<box>/log.bin    u32 seq | u32 length | blob, appended
// and one per file whose uploads it keeps:
//   chunks/<store>/<name>  one sealed chunk, and a hash of it

import crypto from 'node:crypto'
import { EventEmitter } from 'node:events'
import fs from 'node:fs'
import path from 'node:path'
import Hyperswarm from 'hyperswarm'
import DHT from 'hyperdht'
import {
  messageReader, encodeMsg, verifyBox, putProof, compactProof, dropProof, chunkProof, MAX_RELAY_CHUNK, MAX_NAMES
} from '@commonplace/core/relay-protocol'
import { writeSaved } from '@commonplace/core/whole'
import { dropIfSilent } from '@commonplace/core/silent'

const BOX = /^[0-9a-f]{64}$/
const NAME = /^[0-9a-f]{64}$/
const KEEP_FREE = 512 * 1024 ** 2 // of its disk, whatever its quota
const MAX_BEHIND = 256 * 1024 ** 2 // sent to someone who isn't taking it
const HASH = 32
const sha256 = (data) => crypto.createHash('sha256').update(data).digest()
const EACH = 4096 // what a box or a chunk takes on a disk, however little is in it
const MAX_LISTENING = 50000 // boxes one connection hears about

export class RelayServer extends EventEmitter {
  // quotaBytes: the most this relay stores in total, documents and uploaded
  // files' chunks together.
  // answer(token, op, args): what someone who looks after this computer asks
  // of it (packages/server); resolves to the answer, or throws.
  // free(): bytes free on its disk (it keeps some, whatever its quota).
  constructor ({ dir, swarm = {}, quotaBytes = 4 * 1024 ** 3, answer = null, free = () => freeBytes(dir) } = {}) {
    super()
    this.dir = dir
    this.quotaBytes = quotaBytes
    this.answer = answer
    this.free = free
    this.usedBytes = 0
    this.swarmOpts = swarm
    this.boxes = new Map() // box -> { last, count, bytes }
    this.listeners = new Map() // box -> Set(conn): who's told of what arrives
    this.connections = new Set()
  }

  async start () {
    fs.mkdirSync(path.join(this.dir, 'boxes'), { recursive: true })
    this.usedBytes = countBytes(path.join(this.dir, 'chunks'))
    for (const name of fs.readdirSync(path.join(this.dir, 'boxes'))) {
      if (!BOX.test(name)) continue
      const b = this._mend(name)
      if (b) { this.boxes.set(name, b); this.usedBytes += b.bytes }
    }
    this.swarm = new Hyperswarm({ ...this.swarmOpts, keyPair: this.swarmOpts.keyPair || loadKeyPair(this.dir) })
    this.swarm.on('connection', (socket) => { dropIfSilent(socket); this.accept(socket) })
    await this.swarm.listen()
  }

  // Waits to be found under a topic (what someone's recovery key finds).
  waitUnder (topic, on = true) {
    const t = Buffer.from(topic, 'hex')
    if (on) this.swarm.join(t, { server: true, client: false })
    else this.swarm.leave(t).catch(() => {})
  }

  // Puts one thing in a box in place of whatever was there; or, with none,
  // empties it. Asked for by someone who looks after this computer.
  hold (box, blob) {
    if (!BOX.test(box)) throw new Error('bad box')
    const was = this.boxes.get(box)
    const dir = path.join(this.dir, 'boxes', box)
    if (blob) {
      const bytes = EACH + blob.length + 8
      this.makeRoom(bytes - (was?.bytes || 0))
      fs.mkdirSync(dir, { recursive: true })
      fs.writeFileSync(path.join(dir, 'log.bin.tmp'), frame(1, blob))
      fs.renameSync(path.join(dir, 'log.bin.tmp'), path.join(dir, 'log.bin'))
      this.boxes.set(box, { last: 1, count: 1, bytes })
      this.usedBytes += bytes
    } else { this.boxes.delete(box); fs.rmSync(dir, { recursive: true, force: true }) }
    this.usedBytes -= was?.bytes || 0
  }

  async stop () {
    await this.swarm?.destroy()
  }

  get key () { return this.swarm?.keyPair.publicKey.toString('hex') || null }

  // How full it is, for the app's settings.
  stats () {
    return { boxes: this.boxes.size, usedBytes: this.usedBytes, quotaBytes: this.quotaBytes, full: this.usedBytes > this.quotaBytes * 0.95 || this.free() < KEEP_FREE * 1.5, connections: this.connections.size }
  }

  // Takes a connection: from the network, or in memory from a Drive running
  // in the same process.
  accept (socket) {
    socket.on('error', () => {})
    // What it asks is answered in turn, and no sooner than it takes what it's
    // been sent: asking for a lot without reading any of it fills no memory.
    const conn = { socket, boxes: new Set(), full: false, behind: 0, send: (head, payload) => { if (socket.write(encodeMsg(head, payload)) === false) conn.full = true } }
    this.connections.add(conn)
    const asked = []
    const work = () => {
      while (asked.length && !conn.full) {
        const { head, payload } = asked.shift()
        try { this._onMessage(conn, head, payload) } catch (err) { conn.send({ t: 'error', box: head.box, id: head.id, reason: err.message }) }
      }
      if (asked.length) socket.pause(); else socket.resume()
    }
    const reader = messageReader((head, payload) => {
      if (!head || typeof head !== 'object') throw new Error('invalid relay message')
      asked.push({ head, payload })
    })
    socket.on('drain', () => { Object.assign(conn, { full: false, behind: 0 }); work() })
    socket.on('data', (chunk) => { try { reader.push(chunk); work() } catch { socket.destroy() } })
    socket.on('close', () => {
      this.connections.delete(conn)
      for (const box of conn.boxes) this._unlisten(box, conn)
    })
    this.emit('connection')
  }

  _onMessage (conn, head, payload) {
    if (head.t === 'ask') return this._ask(conn, head)
    const box = String(head.box || '')
    if (!BOX.test(box)) throw new Error('bad box')
    if (head.t === 'get') return this._get(conn, box, Number(head.after) || 0)
    if (head.t === 'put') return this._put(conn, box, head, payload)
    if (head.t === 'compact') return this._compact(conn, box, head, payload)
    if (head.t === 'drop') return this._drop(conn, box, head)
    if (head.t === 'chas') return this._chunksHas(conn, box, head)
    if (head.t === 'cput') return this._chunkPut(conn, box, head, payload)
    if (head.t === 'cget') return this._chunkGet(conn, box, head)
    if (head.t === 'cdrop') return this._chunksDrop(conn, box, head)
    throw new Error('unknown message')
  }

  // What someone who looks after this computer asks of it.
  async _ask (conn, head) {
    const reply = (more) => { if (this.connections.has(conn)) conn.send({ t: 'said', id: head.id, ...more }) }
    if (!this.answer) return reply({ error: 'This relay doesn’t take requests.' })
    try { reply({ ok: await this.answer(String(head.token || ''), String(head.op || ''), head.args && typeof head.args === 'object' ? head.args : {}) }) } catch (err) { reply({ error: String(err.message || err).slice(0, 300) }) }
  }

  _get (conn, box, after) {
    const b = this.boxes.get(box)
    if (b && b.last > after) for (const { seq, blob } of this._read(box)) if (seq > after) conn.send({ t: 'blob', box, seq }, blob)
    conn.send({ t: 'end', box, last: b?.last || 0, count: b?.count || 0 })
    if (conn.boxes.size >= MAX_LISTENING && !conn.boxes.has(box)) return
    conn.boxes.add(box)
    if (!this.listeners.has(box)) this.listeners.set(box, new Set())
    this.listeners.get(box).add(conn)
  }

  _unlisten (box, conn) {
    const all = this.listeners.get(box)
    all?.delete(conn)
    if (all && !all.size) this.listeners.delete(box)
  }

  // Room for this many bytes more, within the quota and the disk's.
  // Throws when there's no room for so many more bytes.
  makeRoom (bytes) {
    if (this.usedBytes + bytes > this.quotaBytes || this.free() - bytes < KEEP_FREE) throw new Error('full')
  }

  _put (conn, box, head, payload) {
    if (!verifyBox(box, putProof(box, payload), head.sig)) throw new Error('bad signature')
    const b = this.boxes.get(box) || { last: 0, count: 0, bytes: 0 }
    const more = payload.length + 8 + (b.bytes ? 0 : EACH)
    this.makeRoom(more)
    const seq = b.last + 1
    fs.mkdirSync(path.join(this.dir, 'boxes', box), { recursive: true })
    fs.appendFileSync(path.join(this.dir, 'boxes', box, 'log.bin'), frame(seq, payload))
    this.boxes.set(box, { last: seq, count: b.count + 1, bytes: b.bytes + more })
    this.usedBytes += more
    conn.send({ t: 'ok', box, seq, id: head.id })
    for (const other of this.listeners.get(box) || []) if (other !== conn) this._tell(other, { t: 'blob', box, seq }, payload)
  }

  // Something new, to someone listening. One that has stopped taking what
  // it's sent is let go: it asks for the rest when it's back.
  _tell (conn, head, payload) {
    if (conn.full && (conn.behind += payload.length) > MAX_BEHIND) conn.socket.destroy()
    else conn.send(head, payload)
  }

  // Replaces every blob up to `upTo` with one (the whole file, re-sealed by
  // whoever compacts), so a box doesn't grow forever.
  _compact (conn, box, head, payload) {
    const b = this.boxes.get(box)
    const upTo = Number(head.upTo)
    if (!b || !(upTo > 0) || upTo > b.last) throw new Error('nothing to compact')
    if (!verifyBox(box, compactProof(box, upTo, payload), head.sig)) throw new Error('bad signature')
    const keep = this._read(box).filter((x) => x.seq > upTo)
    const dir = path.join(this.dir, 'boxes', box)
    const tmp = path.join(dir, 'log.bin.tmp')
    fs.writeFileSync(tmp, Buffer.concat([frame(upTo, payload), ...keep.map((x) => frame(x.seq, x.blob))]))
    fs.renameSync(tmp, path.join(dir, 'log.bin'))
    const bytes = EACH + payload.length + 8 + keep.reduce((n, x) => n + x.blob.length + 8, 0)
    this.usedBytes += bytes - b.bytes
    this.boxes.set(box, { last: b.last, count: 1 + keep.length, bytes })
    conn.send({ t: 'ok', box, seq: upTo, id: head.id })
  }

  _drop (conn, box, head) {
    if (!verifyBox(box, dropProof(box), head.sig)) throw new Error('bad signature')
    this.usedBytes -= this.boxes.get(box)?.bytes || 0
    this.boxes.delete(box)
    fs.rmSync(path.join(this.dir, 'boxes', box), { recursive: true, force: true })
    conn.send({ t: 'ok', box, id: head.id })
  }

  // ---- uploaded files' chunks ------------------------------------------------

  _chunkFile (box, name) {
    if (!NAME.test(String(name || ''))) throw new Error('bad chunk name')
    return path.join(this.dir, 'chunks', box, name)
  }

  // A chunk as it was given, and whether it's certain to be: a hash of it is
  // kept after it. (One from before that was done is passed on, not counted on.)
  _chunk (box, name) {
    let all
    try { all = fs.readFileSync(this._chunkFile(box, name)) } catch { return null }
    const data = all.subarray(0, -HASH)
    return sha256(data).equals(all.subarray(-HASH)) ? { data, sound: true } : { data: all, sound: false }
  }

  _chunksHas (conn, box, head) {
    const names = (Array.isArray(head.names) ? head.names : []).slice(0, MAX_NAMES)
    conn.send({ t: 'have', box, id: head.id, names: names.filter((n) => NAME.test(String(n)) && (head.sure ? this._chunk(box, n)?.sound : fs.existsSync(this._chunkFile(box, n)))) })
  }

  _chunkPut (conn, box, head, payload) {
    const file = this._chunkFile(box, head.name)
    if (payload.length > MAX_RELAY_CHUNK) throw new Error('too big')
    if (!verifyBox(box, chunkProof(box, head.name, payload), head.sig)) throw new Error('bad signature')
    if (!this._chunk(box, head.name)?.sound) {
      this.makeRoom(payload.length + EACH)
      this.usedBytes -= sizeOn(file)
      fs.mkdirSync(path.dirname(file), { recursive: true })
      fs.writeFileSync(`${file}.tmp`, Buffer.concat([payload, sha256(payload)]))
      fs.renameSync(`${file}.tmp`, file)
      this.usedBytes += sizeOn(file)
    }
    conn.send({ t: 'ok', box, id: head.id })
  }

  _chunksDrop (conn, box, head) {
    if (!verifyBox(box, dropProof(box), head.sig)) throw new Error('bad signature')
    const dir = path.join(this.dir, 'chunks', box)
    let names = []
    try { names = fs.readdirSync(dir) } catch {}
    for (const n of names) this.usedBytes -= sizeOn(path.join(dir, n))
    fs.rmSync(dir, { recursive: true, force: true })
    conn.send({ t: 'ok', box, id: head.id })
  }

  _chunkGet (conn, box, head) {
    const data = this._chunk(box, head.name)?.data
    if (data) conn.send({ t: 'chunk', box, name: head.name, id: head.id }, data)
    else conn.send({ t: 'nochunk', box, name: head.name, id: head.id })
  }

  // A box as it is on disk, its log cut back to the last whole blob (the
  // power can go in the middle of one, and what's appended after half a blob
  // could never be read). Null if there's nothing in it.
  _mend (box) {
    const file = path.join(this.dir, 'boxes', box, 'log.bin')
    fs.rmSync(`${file}.tmp`, { force: true })
    let bytes = 0
    let last = 0
    let count = 0
    let fd
    try { fd = fs.openSync(file, 'r+') } catch (err) {
      // (Only when there's truly nothing: one that can't be opened just now is kept.)
      if (err.code !== 'ENOENT') throw new Error(`Something it keeps can’t be opened (${err.code}): ${file}`)
      fs.rmSync(path.dirname(file), { recursive: true, force: true })
      return null
    }
    try {
      const { size } = fs.fstatSync(fd)
      const head = Buffer.alloc(8)
      while (bytes + 8 <= size) {
        fs.readSync(fd, head, 0, 8, bytes)
        const end = bytes + 8 + head.readUInt32BE(4)
        if (end > size) break
        last = head.readUInt32BE(0)
        count++
        bytes = end
      }
      if (bytes < size) fs.ftruncateSync(fd, bytes)
    } finally { fs.closeSync(fd) }
    return { last, count, bytes: bytes + EACH }
  }

  _read (box) {
    let buf
    try { buf = fs.readFileSync(path.join(this.dir, 'boxes', box, 'log.bin')) } catch { return [] }
    const out = []
    for (let off = 0; off + 8 <= buf.length;) {
      const seq = buf.readUInt32BE(off)
      const len = buf.readUInt32BE(off + 4)
      if (off + 8 + len > buf.length) break // torn final write
      out.push({ seq, blob: buf.subarray(off + 8, off + 8 + len) })
      off += 8 + len
    }
    return out
  }
}

function freeBytes (dir) {
  try { const s = fs.statfsSync(dir); return s.bavail * s.bsize } catch { return Infinity }
}

// What a chunk takes, or 0 if it isn't there.
function sizeOn (file) { try { return fs.statSync(file).size + EACH } catch { return 0 } }

function countBytes (dir) {
  let n = 0
  for (const store of fs.existsSync(dir) ? fs.readdirSync(dir) : []) {
    if (!BOX.test(store)) continue
    for (const name of fs.readdirSync(path.join(dir, store))) {
      if (name.endsWith('.tmp')) fs.rmSync(path.join(dir, store, name), { force: true }) // (stopped halfway)
      else if (NAME.test(name)) n += sizeOn(path.join(dir, store, name))
    }
  }
  return n
}

function frame (seq, blob) {
  const head = Buffer.alloc(8)
  head.writeUInt32BE(seq, 0)
  head.writeUInt32BE(blob.length, 4)
  return Buffer.concat([head, blob])
}

// An address is a public key, so it must stay the same.
export function loadKeyPair (dir) {
  const file = path.join(dir, 'key.json')
  if (fs.existsSync(file)) {
    let saved = null
    try { saved = JSON.parse(fs.readFileSync(file, 'utf8')) } catch (err) { if (err.code) throw err }
    if (!/^[0-9a-f]{64}$/.test(saved?.publicKey) || !/^[0-9a-f]{128}$/.test(saved?.secretKey)) throw new Error(`Its address (${file}) is damaged. Put key.json back from a backup, or delete it to start again as a new computer, which people then have to add again.`)
    return { publicKey: Buffer.from(saved.publicKey, 'hex'), secretKey: Buffer.from(saved.secretKey, 'hex') }
  }
  const kp = DHT.keyPair()
  writeSaved(file, { publicKey: kp.publicKey.toString('hex'), secretKey: kp.secretKey.toString('hex') }, { mode: 0o600 })
  return kp
}
