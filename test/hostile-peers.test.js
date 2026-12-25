// People (and relays) who mean harm: what a stranger, or someone in a file,
// can send. Nothing they send may bring the app down, tie it up, fill its
// memory, or get past what they're allowed to do.

import test from 'node:test'
import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { Duplex } from 'node:stream'
import * as Y from 'yjs'
import * as awareness from 'y-protocols/awareness'
import { SyncEngine, FileStore, loadOrCreateIdentity, newDocSecret, deriveDocKeys } from '@commonplace/core'
import { MSG, encodeFrame, frameReader } from '../packages/core/src/protocol.js'
import { seal } from '../packages/core/src/crypto.js'
import { encodeMsg, messageReader, boxKeys, putProof } from '@commonplace/core/relay-protocol'
import { RelayServer } from '@commonplace/server/relay'

const tmp = (t) => { const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'commonplace-hostile-')); t.after(() => fs.rmSync(dir, { recursive: true, force: true })); return dir }
// The same numbers every time.
const random = (seed) => () => (seed = (seed * 48271) % 2147483647) / 2147483647

function pair () {
  const ends = [0, 1].map(() => new Duplex({ read () {}, write (chunk, _enc, done) { this.other.push(chunk); done() }, final (done) { this.other.push(null); done() } }))
  ends[0].other = ends[1]
  ends[1].other = ends[0]
  return ends
}
let lines = 0
function connect (a, b) {
  const [x, y] = pair()
  const [ka, kb] = ['a', 'b'].map((w) => crypto.createHash('sha256').update(`${w}${++lines}`).digest('hex'))
  a.addConnection(x, { localId: ka, remoteId: kb })
  return b.addConnection(y, { localId: kb, remoteId: ka })
}
const computer = (t) => { const dir = tmp(t); return new SyncEngine({ identity: loadOrCreateIdentity(path.join(dir, 'id')), store: new FileStore(path.join(dir, 'docs')) }) }
const turn = () => new Promise((resolve) => setImmediate(resolve))

test('A frame is put back together however it arrives, and a slow big one costs no more', () => {
  const rnd = random(3)
  const sent = Array.from({ length: 60 }, (_, i) => [1 + i % 16, crypto.createHash('md5').update(String(i)).digest('hex'), i, crypto.randomBytes(Math.floor(rnd() * 400))])
  const all = Buffer.concat(sent.map((f) => encodeFrame(...f)))
  for (let round = 0; round < 50; round++) {
    const got = []
    const reader = frameReader((...f) => got.push(f))
    for (let at = 0; at < all.length;) { const n = 1 + Math.floor(rnd() * rnd() * 300); reader.push(all.subarray(at, at + n)); at += n }
    assert.deepEqual(got.map(([a, b, c, d]) => [a, b, c, d.toString('hex')]), sent.map(([a, b, c, d]) => [a, b, c, d.toString('hex')]))
  }
  let whole = 0
  const reader = frameReader((_t, _d, _e, payload) => { whole = payload.length })
  const big = encodeFrame(2, sent[0][1], 0, Buffer.alloc(32e6))
  const start = performance.now()
  for (let at = 0; at < big.length; at += 1000) reader.push(big.subarray(at, at + 1000))
  assert.equal(whole, 32e6)
  assert.ok(performance.now() - start < 3000, 'took too long')
  assert.throws(() => frameReader(() => {}).push(Buffer.from([255, 255, 255, 255])))
  assert.throws(() => messageReader(() => {}).push(Buffer.from([0, 0, 0, 1, 9, 9, 9, 9])))
})

test('Someone in a file can send nonsense of every kind: it goes on working', async (t) => {
  const rnd = random(11)
  const [ann, mal, bob] = [computer(t), computer(t), computer(t)]
  t.after(() => { for (const c of [ann, mal, bob]) c.destroy() })
  const secret = newDocSecret()
  const at = deriveDocKeys(secret).docId
  ann.openDoc(secret)
  ann.ensureSpace(at)
  ann.addMember(at, { userId: mal.identity.userId, role: 'viewer', enc: mal.identity.encPublic })
  ann.addMember(at, { userId: bob.identity.userId, role: 'editor', enc: bob.identity.encPublic })
  const doc = ann.getDoc(at)
  doc.ydoc.getText('t').insert(0, 'Mine')
  mal.openDoc(secret)
  bob.openDoc(secret)
  let line = connect(ann, mal)
  for (let i = 0; i < 20; i++) await turn()
  assert.equal(mal.getDoc(at).ydoc.getText('t').toString(), 'Mine')
  const theirs = new Y.Doc()
  Y.applyUpdate(theirs, Y.encodeStateAsUpdate(doc.ydoc))
  theirs.getText('t').insert(0, 'NOT ')
  const update = Y.encodeStateAsUpdate(theirs)
  const values = [null, true, 1e308, -1, '', 'x'.repeat(3000), [], {}, [[[]]], '__proto__', { h: 'x' }, { h: [1, null, 'zz', 'a'.repeat(64)] }, { userId: 'f'.repeat(64), sig: 'AA==', enc: 7, ul: [{}, 1, null] }, { ['f'.repeat(64)]: [{ t: 'x' }, 9] }, [{ type: 'grant', role: 'owner', sig: 'x' }], { to: { u: ann.identity.userId }, data: { sdp: {} } }]
  const pick = () => Buffer.from(JSON.stringify(values[Math.floor(rnd() * values.length)]))
  for (let i = 0; i < 6000; i++) {
    if (line.closed) line = connect(ann, mal)
    const type = Math.floor(rnd() * 18)
    const how = rnd()
    let body
    if (how < 0.4) body = pick()
    else if (how < 0.6) body = crypto.randomBytes(Math.floor(rnd() * 200))
    else if (how < 0.8) { body = Buffer.from(update); if (rnd() < 0.8) for (let k = 0; k < 3; k++) body[Math.floor(rnd() * body.length)] = Math.floor(rnd() * 256) } else { const j = pick(); body = Buffer.alloc(4 + j.length); body.writeUInt32BE(rnd() < 0.9 ? j.length : 0xffffffff); j.copy(body, 4) }
    const epoch = mal.getDoc(at).contentEpoch ?? 0
    const key = mal.getDoc(at).keyFor(epoch)
    line.send(type, rnd() < 0.95 ? at : 'ab'.repeat(16), rnd() < 0.95 ? epoch : 0xffffffff, rnd() < 0.95 ? seal(key, body) : body)
    if (i % 10 === 0) await turn()
  }
  // Nothing they could only read has changed, nor what they may do...
  assert.equal(doc.ydoc.getText('t').toString(), 'Mine')
  assert.equal(ann.access(at).role, 'owner')
  assert.equal(ann.getDoc(at).members.list().find((m) => m.userId === mal.identity.userId).role, 'viewer')
  // ...and everyone else goes on.
  connect(ann, bob)
  doc.ydoc.transact(() => doc.ydoc.getText('t').insert(4, ' still'), 'local')
  for (let i = 0; i < 40; i++) await turn()
  assert.equal(bob.getDoc(at).ydoc.getText('t').toString(), 'Mine still')
})

test('Damaged changes are refused or taken in, never a crash or a wait', () => {
  const rnd = random(5)
  const from = new Y.Doc()
  from.getText('t').insert(0, 'Some words to begin with')
  from.getMap('m').set('a', new Y.Map([['b', [1, { c: 'x' }]]]))
  from.getArray('l').push([1, 'two', null])
  from.getText('t').delete(3, 4)
  const good = Buffer.from(Y.encodeStateAsUpdate(from))
  for (let i = 0; i < 4000; i++) {
    let bad = Buffer.from(good)
    for (let k = 0; k < 1 + rnd() * 5; k++) bad[Math.floor(rnd() * bad.length)] = Math.floor(rnd() * 256)
    if (rnd() < 0.2) bad = bad.subarray(0, Math.floor(rnd() * bad.length))
    const to = new Y.Doc()
    const start = performance.now()
    try { Y.applyUpdate(to, bad) } catch {}
    assert.ok(performance.now() - start < 1000)
  }
})

test('A presence says who and where, and no more', () => {
  // (What the engine passes on is made of this: a name, and a color.)
  const doc = new Y.Doc()
  const a = new awareness.Awareness(doc)
  a.setLocalState({ user: { name: 'x'.repeat(999), color: 'red;position:fixed;inset:0', userId: 'f'.repeat(64) }, at: 1 })
  const engine = Object.create(SyncEngine.prototype)
  const seen = new awareness.Awareness(new Y.Doc())
  const link = { contentEpoch: 0, role: 'viewer', user: {} }
  const box = { active: true, docId: 'x', keyFor: () => crypto.createHash('sha256').update('k').digest(), links: new Map(), awareness: seen, _awareness: seen }
  const conn = {}
  box.links.set(conn, link)
  engine.docs = new Map([['x', box]])
  engine._onFrame(conn, MSG.AWARENESS, 'x', 0, seal(box.keyFor(), Buffer.from(awareness.encodeAwarenessUpdate(a, [doc.clientID]))))
  const got = seen.getStates().get(doc.clientID)
  assert.equal(got.at, 1)
  assert.match(got.user.color, /^#[0-9a-f]{6}$/)
  assert.ok(got.user.name.length <= 40)
  a.destroy(); seen.destroy()
})

test('A relay: nonsense, asking without reading, and boxes with nothing in them', async (t) => {
  const relay = new RelayServer({ dir: tmp(t), quotaBytes: 40 * 4096 + 3e6, free: () => 1e12 })
  fs.mkdirSync(path.join(relay.dir, 'boxes'), { recursive: true })
  const rnd = random(7)
  const values = [null, 1, 'x', [], {}, { t: 'get' }, { t: 'get', box: '../../etc' }, { t: 'cget', box: 'a'.repeat(64), name: '../../../etc/passwd' }, { t: 'put', box: 'a'.repeat(64), sig: 'zz' }, { t: 'compact', box: 'a'.repeat(64), upTo: -1 }, { t: 'chas', box: 'a'.repeat(64), names: [null, {}, '../x'] }, { t: 'ask', token: {}, op: 'rm', args: 3 }, { t: 'drop', box: 'a'.repeat(64) }, { t: '__proto__', box: 'a'.repeat(64) }]
  for (let i = 0; i < 500; i++) {
    const [a, b] = pair()
    relay.accept(a)
    b.on('data', () => {})
    b.write(rnd() < 0.8 ? encodeMsg(values[Math.floor(rnd() * values.length)], crypto.randomBytes(Math.floor(rnd() * 50))) : crypto.randomBytes(60))
    await turn()
    b.destroy(); a.destroy()
  }
  assert.equal(relay.usedBytes, 0)
  assert.deepEqual(fs.readdirSync(path.join(relay.dir, 'boxes')), [])
  // Boxes with nothing in them still take room: they run out.
  const [a, b] = pair()
  const said = []
  const reader = messageReader((head) => said.push(head))
  relay.accept(a)
  b.on('data', (d) => reader.push(d))
  const keys = boxKeys(crypto.randomBytes(32))
  const big = crypto.randomBytes(1e6)
  b.write(encodeMsg({ t: 'put', box: keys.box, sig: keys.sign(putProof(keys.box, big)) }, big))
  for (let i = 0; i < 2000; i++) { const k = boxKeys(crypto.randomBytes(32)); b.write(encodeMsg({ t: 'put', box: k.box, sig: k.sign(putProof(k.box, Buffer.alloc(0))) })) }
  for (let i = 0; i < 100 && said.length < 2001; i++) await turn()
  assert.ok(relay.boxes.size < 600, `${relay.boxes.size} boxes`)
  assert.ok(said.some((s) => s.reason === 'full'))
  // One that asks for the same megabyte 2,000 times and reads none of it is
  // sent little, not two gigabytes.
  let waiting = 0
  const deaf = new Duplex({ read () {}, write (chunk) { waiting += chunk.length } }) // (never says it's taken it)
  relay.accept(deaf)
  for (let i = 0; i < 2000; i++) deaf.push(encodeMsg({ t: 'get', box: keys.box, after: 0 }))
  for (let i = 0; i < 20; i++) await turn()
  assert.ok(deaf.writableLength < 10e6, `${deaf.writableLength} bytes waiting`)
  assert.ok(waiting < 10e6)
})
