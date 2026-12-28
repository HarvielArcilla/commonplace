// Browser links (@commonplace/weblink, drive/parts/web-links.js, desktop
// src/web-links.js): what a link gives, and everything it must not. The
// introduction server here is hostile: it keeps, changes, repeats and
// invents what it can.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import { WebSocketServer } from 'ws'
import { checkAnswer, fromText, INTRODUCERS, newId, newLink, readLink, roomOf, signAnswer, toText } from '@commonplace/weblink'
import { Introducer } from '@commonplace/weblink/introducer'
import { MOST_PAGE, WebHost } from '../apps/desktop/src/web-links.js'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import createTestnet from 'hyperdht/testnet.js'
import DHT from 'hyperdht'
import * as Y from 'yjs'
import { Drive } from '@commonplace/drive'
import { docsApp, CONTENT_FIELD } from '@commonplace/docs'

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'cp-web-links-'))
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
const swarmOpts = (testnet) => ({ dht: new DHT({ bootstrap: testnet.bootstrap, host: '127.0.0.1' }), refreshMs: 500 })

async function until (fn, ms = 20000, what = 'condition') {
  const end = Date.now() + ms
  while (Date.now() < end) {
    if (await fn()) return
    await sleep(100)
  }
  throw new Error(`timed out waiting for ${what}`)
}

function editorFor (drive, docId) {
  const view = new Y.Doc()
  Y.applyUpdate(view, Y.encodeStateAsUpdate(drive.getDoc(docId).ydoc))
  drive.engine.registerLocalClient(docId, view.clientID)
  view.on('update', (u, origin) => { if (origin !== 'engine') drive.engine.applyLocalUpdate(docId, u, 'renderer') })
  drive.engine.on('update', (id, u, origin) => { if (id === docId && origin !== 'renderer') Y.applyUpdate(view, u, 'engine') })
  return {
    type (str) {
      const frag = view.getXmlFragment(CONTENT_FIELD)
      if (!frag.length) { const p = new Y.XmlElement('paragraph'); p.insert(0, [new Y.XmlText()]); frag.insert(0, [p]) }
      const t = frag.get(0).get(0)
      t.insert(t.length, str)
    }
  }
}

async function people (t, names) {
  const testnet = await createTestnet(3)
  const out = {}
  for (const name of names) {
    out[name] = new Drive({ dataDir: tmp(), apps: [docsApp], swarm: swarmOpts(testnet) })
    out[name].setProfile({ name })
    await out[name].start()
  }
  t.after(async () => { for (const d of Object.values(out)) await d.stop().catch(() => {}); await testnet.destroy() })
  return { ...out, testnet }
}


const FINGER = 'a=fingerprint:sha-256 AA:BB\r\n'
const OFFER = `v=0\r\n${FINGER}m=application 9 UDP/DTLS/SCTP webrtc-datachannel\r\n`
const ANSWER = `v=0\r\n${FINGER}a=setup:active\r\n`

// A host with a line that's only a list of what was sent.
function hostFor (t, drive, made = () => ({ title: 'T', by: 'A', html: '<p>page</p>' })) {
  const sent = []
  const host = new WebHost({ drive, makePage: made, makeIntroducer: ({ addresses }) => ({ addresses, rooms: [], online: 1, listen (r) { this.rooms = r }, send: async (room, text) => { sent.push([room, text]) }, close () {} }) })
  t.after(() => host.close())
  return { host, sent }
}
const tailOf = (drive, id) => drive.webLinkText(id).split('#')[1]
// A browser that says hello, and what came of it.
async function visit ({ host, sent }, tail, { id = newId(), offer = OFFER } = {}) {
  const link = readLink(tail)
  const room = await roomOf(link.secret)
  const met = new Promise((resolve) => { const on = ({ session }) => done(session); const done = (x) => { host.off('offer', on); resolve(x) }; host.on('offer', on); setTimeout(() => done(null), 150) })
  await host.greet(room.room, await room.seal('hello', { t: 'hello', id, offer }))
  const session = await met
  if (!session) return null
  await host.answered(session, ANSWER)
  return { session, id, link, room, note: await room.open('answer', sent.at(-1)[1]) }
}

test('a link says what it holds, and nothing else passes for one', async () => {
  const l = await newLink()
  assert.deepEqual(readLink(`#${l.tail}`).introducers, INTRODUCERS)
  assert.equal(readLink(l.tail).secret, l.secret)
  assert.ok(l.tail.length < 50)
  const own = await newLink({ introducers: ['wss://relay.example.org/x'] })
  assert.deepEqual(readLink(own.tail).introducers, ['wss://relay.example.org/x'])
  const naming = (list) => `${l.tail}.${toText(new TextEncoder().encode(list))}`
  for (const bad of ['', null, 'x', l.tail.slice(1), l.tail + 'AA', `${l.tail}.`+'x', naming('http://a.example'), naming('ws://a.example'), naming('wss://user:pw@a.example'), naming('javascript:alert(1)'), '<script>']) assert.equal(readLink(bad), null, String(bad))
})

test('notes can be read only with the link, one way each, and not changed', async () => {
  const [a, b] = [await newLink(), await newLink()]
  const [room, other] = [await roomOf(a.secret), await roomOf(b.secret)]
  assert.notEqual(room.room, other.room)
  const text = await room.seal('hello', { t: 'hello', id: 'x', offer: OFFER })
  assert.equal((await room.open('hello', text)).offer, OFFER)
  assert.equal(await other.open('hello', text), null)
  assert.equal(await room.open('answer', text), null, 'a hello sent back isn’t an answer')
  const bytes = fromText(text)
  for (let i = 0; i < bytes.length; i += 37) { const c = bytes.slice(); c[i] ^= 1; assert.equal(await room.open('hello', toText(c)), null) }
  for (const junk of ['', '!', 'A'.repeat(100), 'A'.repeat(60000)]) assert.equal(await room.open('hello', junk), null)
  assert.ok(!text.includes(room.room) && !Buffer.from(fromText(text)).includes('fingerprint'))
})

test('only the computer that made a link can answer for it, not others who have the link', async () => {
  const [l, thief] = [await newLink(), await newLink()]
  const { room } = await roomOf(l.secret)
  const said = { room, id: 'one', offer: OFFER, answer: ANSWER }
  const { print } = readLink(l.tail)
  const by = await signAnswer(l.key, said)
  assert.equal(await checkAnswer(print, { ...said, ...by }), true)
  // Someone who has the link signs with a key of their own.
  assert.equal(await checkAnswer(print, { ...said, ...await signAnswer(thief.key, said) }), false)
  // The key it was for, over something else.
  const theirs = await signAnswer(thief.key, said)
  assert.equal(await checkAnswer(print, { ...said, key: by.key, sign: theirs.sign }), false)
  for (const change of [{ answer: ANSWER.replace('AA', 'CC') }, { offer: OFFER.replace('AA', 'CC') }, { id: 'two' }, { room: 'elsewhere' }, { sign: '' }, { key: '' }]) assert.equal(await checkAnswer(print, { ...said, ...by, ...change }), false, JSON.stringify(change))
})

test('what a link holds has nothing to do with the file’s keys', async (t) => {
  const { alice } = await people(t, ['alice'])
  const docId = await alice.create('docs', 'Plans')
  editorFor(alice, docId).type('Hello')
  alice.invite(docId, 'viewer') // (so it has a key of its own)
  const before = JSON.stringify(alice.accessLog(docId))
  const id = await alice.makeWebLink(docId, {})
  const bytes = Buffer.from(fromText(tailOf(alice, id).split('.')[0]))
  const secrets = [alice.files.get(alice.files.get(docId).space).secret, docId, alice.identity.userId].flatMap((x) => (typeof x === 'string' ? [Buffer.from(x, 'hex'), Buffer.from(x, 'base64')] : [Buffer.from(x)])).filter((b) => b.length >= 16)
  assert.ok(secrets.length >= 3)
  for (const s of secrets) for (let i = 0; i + 8 <= s.length; i++) assert.equal(bytes.indexOf(s.subarray(i, i + 8)), -1)
  await assert.rejects(async () => alice.join(alice.webLinkText(id)), 'it’s not an invite')
  assert.equal(JSON.stringify(alice.accessLog(docId)), before, 'who has the file is as it was')
  // The Share dialog isn't given what's secret either.
  const shown = JSON.stringify(alice.webLinks(docId))
  assert.ok(!shown.includes(alice.index.getMap('webLinks').get(id).secret) && !/"d":|key/.test(shown))
})

test('a browser is let in, and given a page and nothing about the file', async (t) => {
  const { alice } = await people(t, ['alice'])
  const docId = await alice.create('docs', 'Plans')
  editorFor(alice, docId).type('Hello')
  const h = hostFor(t, alice)
  const id = await alice.makeWebLink(docId, {})
  await h.host.reconcile()
  const v = await visit(h, tailOf(alice, id))
  assert.equal(await checkAnswer(v.link.print, { ...v.note, room: v.room.room, offer: OFFER }), true)
  assert.deepEqual(h.host.hello(v.session), { locked: false, ask: false })
  assert.throws(() => h.host.fileFor(v.session), /not let in/)
  await assert.rejects(h.host.page(v.session, {}), /not let in/)
  assert.deepEqual(await h.host.admit(v.session, {}), { ok: true })
  const page = await h.host.page(v.session, {})
  assert.deepEqual(Object.keys(page).sort(), ['by', 'bytes', 'title'])
  assert.equal(alice.webLinks(docId)[0].opens, 1)
  // It's told when the file changes, once.
  let newer = 0
  h.host.on('newer', () => newer++)
  editorFor(alice, docId).type(' again')
  await until(() => newer === 1, 8000, 'word of the change')
  // Everything ever sent through the servers: sealed notes and a room.
  for (const [room, text] of h.sent) { assert.match(room, /^[0-9a-f]{64}$/); assert.match(text, /^[\w-]+$/); assert.ok(!text.includes(docId)) }
})

test('turned off, expired, moved to Trash, or no longer mine to share: it ends at once', async (t) => {
  const { alice, bob } = await people(t, ['alice', 'bob'])
  const docId = await alice.create('docs', 'Plans')
  const h = hostFor(t, alice)
  const over = []
  h.host.on('over', (session, why) => over.push([session, why]))
  const make = async (options) => { const id = await alice.makeWebLink(docId, options); await h.host.reconcile(); const tail = tailOf(alice, id); const v = await visit(h, tail); await h.host.admit(v.session); return { id, tail, v } }

  const off = await make({})
  alice.stopWebLink(off.id)
  await h.host.reconcile()
  assert.deepEqual(over.at(-1), [off.v.session, 'off'])
  await assert.rejects(h.host.page(off.v.session, {}))
  assert.equal(await visit(h, off.tail), null, 'no answer, so nobody learns it was one')
  assert.equal(alice.webLinkText(off.id), null)
  const kept = alice.index.getMap('webLinks').get(off.id)
  assert.ok(!kept.secret && !kept.key && !kept.tail)

  const short = await make({ expiresIn: 700 })
  await sleep(750)
  assert.throws(() => h.host.fileFor(short.v.session), /off/)
  assert.equal(await visit(h, short.tail), null)

  const trashed = await make({})
  alice.trash(docId)
  assert.throws(() => h.host.fileFor(trashed.v.session), /off|over/)
  alice.untrash(docId)

  // Copying turned off for viewers: no browser link, and those there stop.
  const taken = await make({})
  alice.setTakeAllowed(docId, false)
  assert.throws(() => h.host.fileFor(taken.v.session), /off|over/)
  await assert.rejects(alice.makeWebLink(docId, {}), /allowed to copy/)
  alice.setTakeAllowed(docId, true)

  // Someone who may only edit can't make one.
  await bob.join(alice.invite(docId, 'editor'))
  await until(() => bob.describe(docId)?.access.role === 'editor' && !bob.describe(docId).access.pending, 20000, 'bob to be in')
  await assert.rejects(bob.makeWebLink(docId, {}), /Only the owner/)
  // Nor while addresses are hidden, since a browser would see mine.
  await alice.setNetwork({ relaysOnly: true })
  await assert.rejects(alice.makeWebLink(docId, {}), /IP address is hidden/)
  await alice.setNetwork({ relaysOnly: false })

  // Locked: nothing is answered.
  const last = await make({})
  await h.host.pause(true)
  assert.equal(await visit(h, last.tail), null)
  assert.throws(() => h.host.fileFor(last.v.session))
})

test('a password is guessed slowly, by one browser or many', async (t) => {
  const { alice } = await people(t, ['alice'])
  const docId = await alice.create('docs', 'Plans')
  const h = hostFor(t, alice)
  await assert.rejects(alice.makeWebLink(docId, { password: 'short' }), /at least 8/)
  const id = await alice.makeWebLink(docId, { password: 'correct horse' })
  assert.ok(!JSON.stringify(alice.index.getMap('webLinks').get(id)).includes('correct'))
  await h.host.reconcile()
  const tail = tailOf(alice, id)
  const v = await visit(h, tail)
  assert.deepEqual(await h.host.admit(v.session, {}), { no: 'password' })
  assert.deepEqual(await h.host.admit(v.session, { password: 'wrong horse' }), { no: 'password' })
  assert.deepEqual(await h.host.admit(v.session, { password: 'correct horse' }), { ok: true })
  // Many at once from one browser count as many.
  const w = await visit(h, tail)
  await Promise.all(Array.from({ length: 12 }, (_, i) => h.host.admit(w.session, { password: `guess ${i} ....` }).catch(() => {})))
  assert.equal(h.host.sessions.has(w.session), false)
  // And from many browsers, all together; then even the right one waits.
  for (let n = 0; n < 10 && h.host.wrong.get(id).length < 30; n++) { const x = await visit(h, tail); for (let i = 0; i < 6; i++) await h.host.admit(x.session, { password: `more ${n} ${i} ..` }).catch(() => {}) }
  const x = await visit(h, tail)
  assert.deepEqual(await h.host.admit(x.session, { password: 'correct horse' }), { no: 'wait' })
})

test('with approval on, nobody sees anything until I say yes', async (t) => {
  const { alice } = await people(t, ['alice'])
  const docId = await alice.create('docs', 'Plans')
  const h = hostFor(t, alice)
  const id = await alice.makeWebLink(docId, { ask: true })
  await h.host.reconcile()
  const asked = []
  h.host.on('asking', (x) => asked.push(x))
  const v = await visit(h, tailOf(alice, id))
  const first = h.host.admit(v.session, { name: '  Bob\u202e\u0000\n of   Sales ' + 'x'.repeat(200) })
  await until(() => asked.length === 1, 2000, 'the question')
  assert.ok(asked[0].name.startsWith('Bob of Sales') && asked[0].name.length <= 60)
  assert.throws(() => h.host.fileFor(v.session), /not let in/)
  assert.deepEqual(await h.host.admit(v.session, {}), { no: 'wait' }, 'asking twice is asking once')
  h.host.decide(v.session, true)
  assert.deepEqual(await first, { ok: true })
  const w = await visit(h, tailOf(alice, id))
  const second = h.host.admit(w.session, { name: 'Eve' })
  await until(() => asked.length === 2, 2000, 'the question')
  h.host.decide(w.session, false)
  assert.deepEqual(await second, { no: 'declined' })
  assert.equal(h.host.sessions.has(w.session), false)
})

test('repeats, floods and offers of other things get no answer', async (t) => {
  const { alice } = await people(t, ['alice'])
  const docId = await alice.create('docs', 'Plans')
  const h = hostFor(t, alice)
  const id = await alice.makeWebLink(docId, {})
  await h.host.reconcile()
  const tail = tailOf(alice, id)
  const v = await visit(h, tail, { id: 'again' })
  assert.ok(v)
  assert.equal(await visit(h, tail, { id: 'again' }), null, 'the same hello, sent again')
  for (const offer of ['', 'v=0\r\n', OFFER.replace('application', 'audio'), OFFER + 'x'.repeat(30000), { sdp: OFFER }]) assert.equal(await visit(h, tail, { offer }), null)
  await h.host.greet('f'.repeat(64), 'AAAA')
  let got = 1
  for (let i = 0; i < 12; i++) if (await visit(h, tail)) got++
  assert.equal(got, 8, 'so many at once on one link')
  for (let i = 0; i < 60; i++) { for (const s of [...h.host.sessions.keys()]) h.host.end(s); if (await visit(h, tail)) got++ }
  assert.ok(got <= 40, 'and so many in ten minutes')
  await assert.rejects(hostPage(t, alice, id), /too large/)
})
async function hostPage (t, drive, id) {
  const h = hostFor(t, drive, () => ({ title: '', by: '', html: 'x'.repeat(MOST_PAGE + 1) }))
  await h.host.reconcile()
  const v = await visit(h, tailOf(drive, id))
  await h.host.admit(v.session)
  return h.host.page(v.session, {})
}

test('through introduction servers: found over any that work, and quiet when no link is on', async (t) => {
  const relay = () => {
    const wss = new WebSocketServer({ port: 0, host: '127.0.0.1' })
    const heard = []
    const subs = new Map()
    wss.on('connection', (ws) => ws.on('message', (data) => {
      const m = JSON.parse(data)
      heard.push(m)
      if (m[0] === 'REQ') { subs.set(ws, m[2]); ws.send(JSON.stringify(['EOSE', m[1]])) }
      if (m[0] === 'EVENT') {
        ws.send(JSON.stringify(['OK', m[1].id, true, '']))
        for (const [to, f] of subs) if (f['#x'].includes(m[1].tags[0][1])) { to.send('junk'); to.send('{}'); to.send(JSON.stringify(['EVENT', 'rooms', { ...m[1], content: 7 }])); for (let i = 0; i < 3; i++) to.send(JSON.stringify(['EVENT', 'rooms', m[1]])) }
      }
    }))
    t.after(() => { for (const c of wss.clients) c.terminate(); wss.close() })
    return new Promise((resolve) => wss.on('listening', () => resolve({ at: `ws://127.0.0.1:${wss.address().port}`, heard, wss })))
  }
  const [one, two] = [await relay(), await relay()]
  const { alice } = await people(t, ['alice'])
  await alice.setNetwork({ introducers: `${one.at}\nws://127.0.0.1:1\n${two.at}` })
  const docId = await alice.create('docs', 'Secret plans')
  const host = new WebHost({ drive: alice, makePage: () => ({ title: '', by: '', html: '' }) })
  t.after(() => host.close())
  await sleep(300)
  assert.equal(one.wss.clients.size + two.wss.clients.size, 0, 'no link, no connection')
  const offers = []
  host.on('offer', (o) => { offers.push(o); host.answered(o.session, ANSWER) })
  const id = await alice.makeWebLink(docId, {})
  await until(() => host.online === 2, 5000, 'both servers')
  const link = readLink(tailOf(alice, id))
  assert.equal(link.introducers.length, 3)
  const room = await roomOf(link.secret)
  const answers = []
  const line = new Introducer({ addresses: link.introducers, onNote: async (_r, text) => { const n = await room.open('answer', text); if (n) answers.push(n) } })
  t.after(() => line.close())
  line.listen([room.room])
  await line.send(room.room, await room.seal('hello', { t: 'hello', id: 'v', offer: OFFER }))
  await until(() => answers.length > 0, 5000, 'an answer')
  await sleep(200)
  assert.equal(offers.length, 1, 'heard six times, met once')
  assert.equal(await checkAnswer(link.print, { ...answers[0], room: room.room, offer: OFFER }), true)
  // What a server could write down.
  const all = JSON.stringify([one.heard, two.heard])
  for (const word of [docId, 'Secret', 'plans', link.secret, link.print, alice.identity.userId, alice.identity.name, 'fingerprint']) assert.ok(!all.includes(word), word)
  // An event's id and signature are as relays check them.
  const e = one.heard.find((m) => m[0] === 'EVENT')[1]
  assert.equal(e.id, crypto.createHash('sha256').update(JSON.stringify([0, e.pubkey, e.created_at, e.kind, e.tags, e.content])).digest('hex'))
  const { schnorr } = await import('@noble/curves/secp256k1.js')
  assert.ok(schnorr.verify(Buffer.from(e.sig, 'hex'), Buffer.from(e.id, 'hex'), Buffer.from(e.pubkey, 'hex')))
  line.close()
  alice.stopWebLink(id)
  await until(() => one.wss.clients.size + two.wss.clients.size === 0, 5000, 'to hang up')
})
