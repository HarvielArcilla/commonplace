// Browser links (@commonplace/weblink, drive/parts/web-links.js, desktop
// src/web-links.js): what a link gives, and everything it must not. The
// introduction server here is hostile: it keeps, changes, repeats and
// invents what it can.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import { WebSocketServer } from 'ws'
import { checkAnswer, fromPassword, fromText, INTRODUCERS, newId, newLink, noteKeys, openBack, openHead, openPiece, pageKey, PIECE, readLink, roomOf, sealBack, sealHead, sealPiece, signAnswer, toText } from '@commonplace/weblink'
import { Introducer } from '@commonplace/weblink/introducer'
import { LinkHost } from '@commonplace/weblink/host'
import { MOST_PAGE, WebLinkPages } from '../apps/desktop/src/web-links.js'
import { LeftPages } from '../apps/desktop/src/web-links-away.js'
import { AlwaysOn } from '@commonplace/server'
import { KeptLinks } from '../packages/server/src/links.js'
import { shareResponseKey } from '@commonplace/core'
import { readThreads, addThread, reply } from '@commonplace/core/threads'
import { formsApp } from '@commonplace/forms'
import { addQuestion, answersIn, deleteQuestion, readQuestions, updateQuestion } from '@commonplace/forms/model'
import { readResponses } from '@commonplace/forms/responses'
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
    out[name] = new Drive({ dataDir: tmp(), apps: [docsApp, formsApp], swarm: swarmOpts(testnet) })
    out[name].setProfile({ name })
    await out[name].start()
  }
  t.after(async () => { for (const d of Object.values(out)) await d.stop().catch(() => {}); await testnet.destroy() })
  return { ...out, testnet }
}


const FINGER = 'a=fingerprint:sha-256 AA:BB\r\n'
const OFFER = `v=0\r\n${FINGER}m=application 9 UDP/DTLS/SCTP webrtc-datachannel\r\n`
const ANSWER = `v=0\r\n${FINGER}a=setup:active\r\n`

// Connections and introduction servers that are only lists of what was sent.
const pretend = (sent, pipes) => (o) => new LinkHost({
  ...o,
  answer: async () => { const pipe = { answer: ANSWER, said: [], send: async (x) => { pipe.said.push(x) }, close () { pipe.closed = true } }; pipes.push(pipe); return pipe },
  makeIntroducer: ({ addresses }) => ({ addresses, rooms: [], online: 1, listen (r) { this.rooms = r }, send: async (room, text) => { sent.push([room, text]) }, close () {} })
})
function hostFor (t, drive, draw = async () => ({ html: '<p>page</p>' })) {
  const [sent, pipes] = [[], []]
  const pages = new WebLinkPages({ drive, draw, setUpForm: (docId) => shareResponseKey(drive.getDoc(docId).ydoc, drive.identity, [{ userId: drive.identity.userId, enc: drive.identity.encPublic }], { isOwner: true }), makeHost: pretend(sent, pipes) })
  t.after(() => pages.close())
  return { pages, host: pages.host, sent, pipes }
}
const tailOf = (drive, id) => drive.webLinkText(id).split('#')[1]

// A browser that says hello, or null when it gets no answer. What the page
// does with what comes (weblink/page/open.js), in a few lines.
async function visit ({ host, sent, pipes }, tail, { id = newId(), offer = OFFER, turn = 0 } = {}) {
  const link = readLink(tail)
  const room = await roomOf(await noteKeys(link.secret))
  const before = pipes.length
  await host.greet(room.room, await room.seal('hello', { t: 'hello', id, offer, turn }))
  if (pipes.length === before) return null
  const pipe = pipes.at(-1)
  const v = {
    link,
    room,
    pipe,
    id,
    session: [...host.sessions.keys()].at(-1),
    note: await room.open('answer', sent.at(-1)[1]),
    part: '',
    say: (m) => pipe.onText(JSON.stringify(m)),
    heard: (what) => pipe.said.filter((x) => typeof x === 'string').map((x) => JSON.parse(x)).filter((m) => m.t === what),
    async wait (what, n = 1) { await until(() => v.heard(what).length >= n, 8000, `${what} from the host`); return v.heard(what).at(-1) },
    async enter ({ password, name = '' } = {}) {
      const p = password == null ? {} : await fromPassword(link.secret, password)
      if (p.part) v.part = p.part
      v.say({ t: 'in', proof: p.proof, name })
    },
    async page () {
      const said = pipe.said
      const at = said.findLastIndex((x) => typeof x === 'string' && JSON.parse(x).t === 'page')
      const key = await pageKey(link.secret, v.part)
      const head = await openHead(key, JSON.parse(said[at]).head)
      if (!head) return null
      const bytes = []
      const pieces = said.slice(at + 1).filter((x) => typeof x !== 'string')
      for (const [n, p] of pieces.entries()) { const o = await openPiece(key, head.stream, n, p); bytes.push(o.bytes); if (o.last) return { head, text: Buffer.concat(bytes).toString(), key } }
      return null
    },
    async back (value, id = newId()) { v.say({ t: 'back', id, sealed: await sealBack(link.secret, (await v.page()).head.post, { ...value, id }) }); await until(() => [...v.heard('got'), ...v.heard('not')].some((m) => m.id === id), 8000, 'word of it'); return [...v.heard('got'), ...v.heard('not')].find((m) => m.id === id) }
  }
  return v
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
  const [room, other] = [await roomOf(await noteKeys(a.secret)), await roomOf(await noteKeys(b.secret))]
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
  const { room } = await noteKeys(l.secret)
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
  assert.ok(!shown.includes(alice.index.getMap('webLinks').get(id).secret) && !/"d":|key|tail|post|proof/.test(shown))
})

test('a browser is let in, and given a page, sealed, and nothing about the file', async (t) => {
  const { alice } = await people(t, ['alice'])
  const docId = await alice.create('docs', 'Plans')
  editorFor(alice, docId).type('Hello')
  let text = 'x'.repeat(PIECE * 2 + 5)
  const h = hostFor(t, alice, async () => ({ html: text }))
  const id = await alice.makeWebLink(docId, {})
  await h.host.reconcile()
  const v = await visit(h, tailOf(alice, id))
  assert.equal(await checkAnswer(v.link.print, { ...v.note, room: v.room.room, offer: OFFER }), true)
  v.say({ t: 'hi' })
  assert.deepEqual(await v.wait('need'), { t: 'need', locked: false, ask: false })
  assert.equal(v.heard('page').length, 0, 'nothing before it asks')
  await v.enter()
  await v.wait('page')
  await until(async () => await v.page(), 5000, 'all of it')
  const p = await v.page()
  assert.equal(p.text, text)
  assert.deepEqual(Object.keys(p.head).sort(), ['at', 'by', 'hash', 'kind', 'post', 'stream', 'talk', 'title'])
  assert.equal(p.head.title, 'Plans')
  assert.equal(alice.webLinks(docId)[0].opens, 1)
  // What goes over the line can't be read without the link.
  assert.ok(!Buffer.concat(v.pipe.said.map((x) => Buffer.from(x))).includes('xxxx') && !JSON.stringify(v.heard('page')).includes('Plans'))
  // It's shown again when the file changes, and not when it only seems to.
  text = 'new'
  editorFor(alice, docId).type(' again')
  await v.wait('page', 2)
  await until(async () => (await v.page())?.text === 'new', 5000, 'the change')
  editorFor(alice, docId).type(' more')
  await sleep(2500)
  assert.equal(v.heard('page').length, 2)
  for (const [room, note] of h.sent) { assert.match(room, /^[0-9a-f]{64}$/); assert.match(note, /^[\w-]+$/); assert.ok(!note.includes(docId)) }
})

test('a page can’t be changed, cut short, or put in another order on its way', async () => {
  const l = await newLink()
  const [key, other] = [await pageKey(l.secret), await pageKey((await newLink()).secret)]
  const stream = '0123456789abcdef'
  const a = await sealPiece(key, stream, 0, Buffer.from('one'), false)
  const b = await sealPiece(key, stream, 1, Buffer.from('two'), true)
  assert.equal((await openPiece(key, stream, 0, a)).last, false, 'a page that stops here is seen not to be all of it')
  assert.equal((await openPiece(key, stream, 1, b)).last, true)
  await assert.rejects(openPiece(key, stream, 0, b), 'another place')
  await assert.rejects(openPiece(key, 'fedcba9876543210', 0, a), 'another page')
  await assert.rejects(openPiece(other, stream, 0, a), 'another link')
  for (let i = 0; i < a.length; i++) { const c = a.slice(); c[i] ^= 1; await assert.rejects(openPiece(key, stream, 0, c)) }
  const head = await sealHead(key, { title: 'T' })
  assert.equal(await openHead(other, head), null)
  // With a password, having the link isn't enough to open what was sent.
  const { part } = await fromPassword(l.secret, 'correct horse')
  assert.equal(await openHead(key, await sealHead(await pageKey(l.secret, part), { title: 'T' })), null)
})

test('turned off, expired, moved to Trash, or no longer mine to share: it ends at once', async (t) => {
  const { alice, bob } = await people(t, ['alice', 'bob'])
  const docId = await alice.create('docs', 'Plans')
  const h = hostFor(t, alice)
  const make = async (options) => { const id = await alice.makeWebLink(docId, options); await h.host.reconcile(); const tail = tailOf(alice, id); const v = await visit(h, tail); await v.enter(); await v.wait('page'); return { id, tail, v } }
  const shownOut = async (x, why = 'off') => { h.host.look(); await until(() => x.v.heard('over').length, 3000, 'to be shown out'); assert.equal(x.v.heard('over')[0].why, why); assert.equal(h.host.sessions.has(x.v.session), false) }

  const off = await make({})
  alice.stopWebLink(off.id)
  await h.host.reconcile()
  await shownOut(off)
  assert.equal(await visit(h, off.tail), null, 'no answer, so nobody learns it was one')
  assert.equal(alice.webLinkText(off.id), null)
  const kept = alice.index.getMap('webLinks').get(off.id)
  for (const k of ['secret', 'key', 'post', 'tail', 'hello', 'answer', 'proof', 'part']) assert.equal(kept[k], null, k)

  const short = await make({ expiresIn: 1500 })
  await sleep(1550)
  await shownOut(short)
  assert.equal(await visit(h, short.tail), null)

  const trashed = await make({})
  alice.trash(docId)
  await shownOut(trashed)
  alice.untrash(docId)

  // Copying turned off for viewers: no browser link, and those there stop.
  const taken = await make({})
  alice.setTakeAllowed(docId, false)
  await shownOut(taken)
  await assert.rejects(alice.makeWebLink(docId, {}), /allowed to copy/)
  alice.setTakeAllowed(docId, true)

  // Someone who may only edit can't make one.
  await bob.join(alice.invite(docId, 'editor'))
  await until(() => bob.describe(docId)?.access.role === 'editor' && !bob.describe(docId).access.pending, 20000, 'bob to be in')
  await assert.rejects(bob.makeWebLink(docId, {}), /Only the owner/)
  // Nor while addresses are hidden, since a browser would see mine.
  await alice.setNetwork({ relaysOnly: true })
  await assert.rejects(alice.makeWebLink(docId, {}), /IP address is hidden/)
  assert.deepEqual(alice.webLinksOn({ here: true }), [])
  await alice.setNetwork({ relaysOnly: false })

  // Locked: nothing is answered.
  const last = await make({})
  await h.host.pause(true)
  assert.equal(await visit(h, last.tail), null)
  assert.equal(h.host.sessions.size, 0)
})

test('a password is guessed slowly, by one browser or many', async (t) => {
  const { alice } = await people(t, ['alice'])
  const docId = await alice.create('docs', 'Plans')
  const h = hostFor(t, alice)
  await assert.rejects(alice.makeWebLink(docId, { password: 'short' }), /at least 8/)
  const id = await alice.makeWebLink(docId, { password: 'correct horse' })
  const kept = alice.webLink(id)
  const right = await fromPassword(kept.secret, 'correct horse')
  assert.ok(!JSON.stringify(kept).includes('correct') && !JSON.stringify(kept).includes(right.proof), 'neither is kept, the proof only hashed')
  assert.notEqual(right.proof, right.part)
  assert.notEqual((await fromPassword((await newLink()).secret, 'correct horse')).proof, right.proof, 'each link’s is its own')
  await h.host.reconcile()
  const tail = tailOf(alice, id)
  const v = await visit(h, tail)
  assert.deepEqual(await h.host.admit(v.session, {}), { no: 'password' })
  assert.deepEqual(await h.host.admit(v.session, { proof: kept.proof }), { no: 'password' }, 'what’s kept isn’t what lets you in')
  await v.enter({ password: 'correct horse' })
  await v.wait('page')
  await until(async () => (await v.page())?.text.includes('page'), 5000, 'the page')
  v.part = ''
  assert.equal(await v.page(), null, 'the page needs the password too')
  // Many at once from one browser count as many.
  const w = await visit(h, tail)
  await Promise.all(Array.from({ length: 12 }, (_, i) => h.host.admit(w.session, { proof: `guess ${i}` }).catch(() => {})))
  assert.equal(h.host.sessions.has(w.session), false)
  // And from many browsers, all together; then even the right one waits.
  for (let n = 0; n < 10 && h.host.wrong.get(id).length < 30; n++) { const x = await visit(h, tail); for (let i = 0; i < 6; i++) await h.host.admit(x.session, { proof: `more ${n} ${i}` }).catch(() => {}) }
  const x = await visit(h, tail)
  assert.deepEqual(await h.host.admit(x.session, { proof: right.proof }), { no: 'wait' })
})

test('with approval on, nobody sees anything until I say yes', async (t) => {
  const { alice } = await people(t, ['alice'])
  const docId = await alice.create('docs', 'Plans')
  const h = hostFor(t, alice)
  const id = await alice.makeWebLink(docId, { ask: true, away: true })
  assert.equal(alice.webLink(id).away, false, 'nobody’s there to ask when my computers are off')
  await h.host.reconcile()
  const asked = []
  h.pages.on('asking', (x) => asked.push(x))
  const v = await visit(h, tailOf(alice, id))
  await v.enter({ name: '  Bob\u202e\u0000\n of   Sales ' + 'x'.repeat(200) })
  await until(() => asked.length === 1, 2000, 'the question')
  assert.ok(asked[0].name.startsWith('Bob of Sales') && asked[0].name.length <= 60)
  assert.equal(asked[0].title, 'Plans')
  assert.deepEqual(await h.host.admit(v.session, {}), { no: 'wait' }, 'asking twice is asking once')
  assert.equal(v.heard('page').length, 0)
  h.pages.decide(v.session, true)
  await v.wait('page')
  // The same browser, back after losing its connection, isn't asked about again. Anyone else is.
  const { pass } = v.heard('ok')[0]
  const again = await visit(h, tailOf(alice, id))
  again.say({ t: 'in', pass })
  await again.wait('page')
  assert.equal(asked.length, 1)
  const w = await visit(h, tailOf(alice, id))
  w.say({ t: 'in', pass: 'made up', name: 'Eve' })
  await until(() => asked.length === 2, 2000, 'the question')
  h.pages.decide(w.session, false)
  assert.equal((await w.wait('over')).why, 'declined')
  assert.equal(w.heard('page').length, 0)
  assert.equal(h.host.sessions.has(w.session), false)
})

test('repeats, floods and offers of other things get no answer', async (t) => {
  const { alice } = await people(t, ['alice'])
  const docId = await alice.create('docs', 'Plans')
  const h = hostFor(t, alice, async () => ({ html: 'x'.repeat(MOST_PAGE + 1) }))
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
  await v.enter()
  assert.equal((await v.wait('over')).why, 'trouble', 'too large a page isn’t sent')
  for (let i = 0; i < 60; i++) { for (const s of [...h.host.sessions.keys()]) h.host.end(s); if (await visit(h, tail)) got++ }
  assert.ok(got <= 40, 'and so many in ten minutes')
})

// ---- what's sent back ---------------------------------------------------------------

async function formOf (drive) {
  const docId = await drive.create('form', 'Lunch')
  const { ydoc } = drive.getDoc(docId)
  for (const q of readQuestions(ydoc)) deleteQuestion(ydoc, q.id)
  const add = (type, patch) => { const id = addQuestion(ydoc, { type, title: patch.title, after: readQuestions(ydoc).at(-1)?.id }); updateQuestion(ydoc, id, patch); return id }
  const [name, meal, day] = [add('short', { title: 'Name', required: true }), add('choice', { title: 'Meal', options: ['Soup', 'Pie'] }), add('checkboxes', { title: 'Days', options: ['Mon', 'Tue'] })]
  drive.changedFor(docId)
  return { docId, ydoc, name, meal, day }
}

test('a form is answered in a browser: checked, sealed, and once', async (t) => {
  const { alice } = await people(t, ['alice'])
  const { docId, ydoc, name, meal, day } = await formOf(alice)
  const h = hostFor(t, alice)
  const id = await alice.makeWebLink(docId, { name: 'Parents', talk: true, ask: true })
  assert.deepEqual([alice.webLink(id).talk, alice.webLink(id).ask], [false, false], 'a form is only filled in')
  await h.host.reconcile()
  const v = await visit(h, tailOf(alice, id))
  await v.enter()
  await v.wait('page')
  await until(() => v.page(), 5000, 'the form')
  const { head } = await v.page()
  assert.deepEqual([head.kind, head.questions.map((q) => q.title), head.accepting], ['form', ['Name', 'Meal', 'Days'], true])
  assert.ok(!JSON.stringify(head).includes(docId) && !('responses' in head))
  const mine = () => readResponses(ydoc, alice.identity)
  // Options that aren't there, questions that aren't, and other things for a value.
  assert.equal((await v.back({ k: 'answer', answers: { [name]: 'Zed', [meal]: 'Caviar', [day]: ['Tue', 'Sun', 7], other: 'x', __proto__: { [name]: 'P' } } }, 'one')).t, 'got')
  await until(() => mine().length === 1, 3000, 'the answer')
  const [r] = mine()
  assert.deepEqual([r.name, r.answers], ['Parents', { [name]: 'Zed', [day]: ['Tue'] }])
  await v.back({ k: 'answer', answers: { [name]: 'Zed again' } }, 'one')
  assert.equal(mine().length, 1, 'the same one sent twice is one')
  assert.equal((await v.back({ k: 'answer', answers: { [meal]: 'Soup' } })).why, 'missing')
  assert.equal((await v.back({ k: 'answer', answers: { [name]: { toString: 'x' } } })).why, 'missing')
  assert.equal((await v.back({ k: 'comment', text: 'hello' })).why, 'trouble')
  assert.equal((await v.back({ k: 'delete' })).why, 'trouble')
  // What it sends is for whoever has the form, not for others with the link.
  const sealed = await sealBack(v.link.secret, head.post, { k: 'answer', id: 'two', answers: { [name]: 'Private' } })
  assert.equal(await openBack(v.link.secret, (await newLink()).post, sealed), null)
  assert.equal((await openBack(v.link.secret, alice.webLink(id).post, sealed)).answers[name], 'Private')
  // Passed on under another name, it isn't taken as another.
  v.say({ t: 'back', id: 'three', sealed })
  await until(() => v.heard('not').some((m) => m.id === 'three'), 3000, 'a no')
  // A long answer is cut, and too much at once isn't heard at all.
  await v.back({ k: 'answer', answers: { [name]: 'y'.repeat(50000) } })
  assert.equal(mine().find((x) => x.answers[name][0] === 'y').answers[name].length, 10000)
  v.say({ t: 'back', id: 'big', sealed: 'A'.repeat(200000) })
  ydoc.getMap('form').set('accepting', false)
  assert.equal((await v.back({ k: 'answer', answers: { [name]: 'Late' } })).why, 'closed')
  for (let i = 0; i < 30; i++) v.back({ k: 'answer', answers: { [name]: `n${i}` } }).catch(() => {})
  await until(() => v.heard('not').some((m) => m.why === 'slow'), 5000, 'enough')
  assert.ok(!v.heard('got').concat(v.heard('not')).some((m) => m.id === 'big'))
  assert.equal(alice.webLinks(docId)[0].name, 'Parents')
})

test('answers from outside are only what a question can be answered with', () => {
  const q = [{ id: 'a', type: 'scale', low: 1, high: 5, required: true }, { id: 'b', type: 'date' }, { id: 'c', type: 'long' }]
  assert.deepEqual(answersIn(q, { a: 3, b: '2026-12-28', c: ' hi ' }), { a: 3, b: '2026-12-28', c: 'hi' })
  for (const a of [0, 6, 2.5, '3', NaN, null]) assert.equal(answersIn(q, { a }), null, String(a))
  assert.deepEqual(answersIn(q, { a: 1, b: '<b>', c: ['x'] }), { a: 1 })
  for (const junk of [null, 'x', 7, []]) assert.equal(answersIn(q, junk), null)
})

test('comments through a link: from those I let in, only its own threads, and marked as theirs', async (t) => {
  const { alice } = await people(t, ['alice'])
  const docId = await alice.create('docs', 'Plans')
  const { ydoc } = alice.getDoc(docId)
  addThread(ydoc, { userId: alice.identity.userId, text: 'Between us: too dear', anchor: { kind: 'file' } })
  const h = hostFor(t, alice)
  const plain = await alice.makeWebLink(docId, {})
  const id = await alice.makeWebLink(docId, { talk: true })
  assert.equal(alice.webLink(id).ask, true, 'whoever comments is approved')
  await h.host.reconcile()
  h.pages.on('asking', ({ session }) => h.pages.decide(session, true))
  const threads = async (v) => (await openHead(await pageKey(v.link.secret), (await v.wait('talk')).sealed)).threads

  const v = await visit(h, tailOf(alice, id))
  await v.enter({ name: 'Sam' })
  assert.deepEqual(await threads(v), [], 'none of ours')
  assert.equal((await v.back({ k: 'comment', text: ' <img src=x onerror=alert(1)> ' }, 'c1')).t, 'got')
  await v.back({ k: 'comment', text: 'again' }, 'c1')
  // Naming its comment after one of our threads doesn't put it there.
  assert.equal((await v.back({ k: 'comment', text: 'mine now' }, readThreads(ydoc).find((x) => !x.via).id)).t, 'got')
  const [ours, theirs] = [readThreads(ydoc).find((x) => !x.via), readThreads(ydoc).find((x) => x.via === id && x.messages[0].text !== 'mine now')]
  assert.equal(readThreads(ydoc).length, 3)
  assert.equal(ours.messages[0].text, 'Between us: too dear')
  assert.deepEqual([theirs.messages[0].guest, theirs.messages[0].text], ['Sam', '<img src=x onerror=alert(1)>'])
  assert.equal((await v.back({ k: 'comment', text: 'let me in', thread: ours.id })).why, 'missing', 'not in a thread that isn’t the link’s')
  assert.equal((await v.back({ k: 'comment', text: '   ' })).why, 'missing')
  reply(ydoc, theirs.id, { userId: alice.identity.userId, text: 'Thanks' })
  alice.changedFor(docId)
  await until(async () => (await threads(v)).some((x) => x.messages.length === 2), 8000, 'my reply')
  assert.deepEqual((await threads(v)).find((x) => x.messages.length === 2).messages.map((m) => [m.name, m.text]), [['Sam', '<img src=x onerror=alert(1)>'], ['alice', 'Thanks']])
  assert.ok(!JSON.stringify(await threads(v)).includes(alice.identity.userId))
  // It's news to me, though it's kept under my name.
  await until(() => alice.activity.items.some((i) => i.byName === 'Sam'), 4000, 'news of it')
  // A link without comments takes none, and says none.
  const w = await visit(h, tailOf(alice, plain))
  await w.enter()
  await w.wait('page')
  await until(() => w.page(), 5000, 'the page')
  assert.equal((await w.back({ k: 'comment', text: 'hello' })).why, 'trouble')
  assert.equal(w.heard('talk').length, 0)
})

// ---- while my computers are off --------------------------------------------------------

test('an always-on computer shows a link it can’t read, and keeps answers it can’t read', async (t) => {
  const { alice, testnet } = await people(t, ['alice'])
  const [sent, pipes] = [[], []]
  const dir = tmp()
  const box = await new AlwaysOn({ dir, name: 'Attic', swarm: () => swarmOpts(testnet), lan: false }).start()
  t.after(() => box.stop())
  box.links.stop()
  box.links = new KeptLinks({ dir: path.join(dir, 'links'), relay: box.relay, makeHost: pretend(sent, pipes) })
  const key = alice.addAlwaysOn(box.addPerson({ name: 'alice', userId: alice.identity.userId }).given)
  await until(() => alice.relays.isConnected(key), 20000, 'the attic')

  const { docId, ydoc, name } = await formOf(alice)
  const h = hostFor(t, alice)
  const left = new LeftPages({ drive: alice, pages: h.pages, settles: 100 })
  t.after(() => left.close())
  const id = await alice.makeWebLink(docId, { away: true, password: 'correct horse', name: 'Parents' })
  await until(() => left.stateOf(id) === 'ready', 15000, 'it to be left')
  const attic = { host: box.links.host, sent, pipes }
  const tail = tailOf(alice, id)
  const l = alice.webLink(id)
  const { proof, part } = await fromPassword(l.secret, 'correct horse')

  // What's on its disk, all of it.
  const files = fs.readdirSync(path.join(dir, 'links'), { recursive: true, withFileTypes: true }).filter((f) => f.isFile()).map((f) => path.join(f.parentPath, f.name))
  assert.equal(files.length, 2)
  const disk = Buffer.concat(files.map((f) => fs.readFileSync(f))).toString('latin1')
  for (const x of ['Lunch', 'Name', 'Soup', 'alice', l.secret, proof, part, docId, l.post.d]) assert.ok(!disk.includes(x), `it has ${x}`)

  // My own computer goes first; it steps in when that doesn't answer.
  const before = pipes.length
  const theirs = box.links.host.greet(l.room, await (await roomOf(l)).seal('hello', { t: 'hello', id: 'v1', offer: OFFER, turn: 0 }))
  await box.links.host.greet(l.room, await (await roomOf(l)).seal('answer', { t: 'answer', id: 'v1', answer: ANSWER }))
  await theirs
  assert.equal(pipes.length, before, 'it gave way')

  const v = await visit(attic, tail)
  assert.equal(await checkAnswer(v.link.print, { ...v.note, room: v.room.room, offer: OFFER }), true)
  await v.enter({ password: 'wrong one!' })
  await v.wait('no')
  await v.enter({ password: 'correct horse' })
  await v.wait('page')
  await until(() => v.page(), 5000, 'the form')
  assert.equal((await v.page()).head.questions[0].title, 'Name')
  assert.deepEqual(await v.back({ k: 'answer', answers: { [name]: 'Zed' } }, 'a1'), { t: 'got', id: 'a1', held: true })
  await v.back({ k: 'answer', answers: { [name]: 'Zed' } }, 'a1')
  await v.back({ nonsense: true }, 'a2')
  assert.ok(!fs.readFileSync(files[0].replace(/\.\w+$/, '.notes'), 'utf8').includes('Zed'))

  // Collected when I'm back, once, and what isn't an answer goes.
  await left.sync()
  assert.deepEqual(readResponses(ydoc, alice.identity).map((r) => [r.name, r.answers[name]]), [['Parents', 'Zed']])
  assert.equal(alice.webLinks(docId)[0].opens, 1)
  const [there] = box.links.links.values()
  assert.deepEqual([there.notes, there.opens], [0, 0])
  await left.sync()
  assert.equal(readResponses(ydoc, alice.identity).length, 1)

  // Someone else who looks after the attic can't see it, change it or take from it.
  const other = box.addPerson({ name: 'mallory' }).given
  assert.deepEqual(await box._answer(other.token, 'link-list', {}), { links: [] })
  await box._answer(other.token, 'link-drop', { id })
  await box._answer(other.token, 'link-took', { id, ids: ['a1'], opens: 9 })
  assert.equal(box.links.links.size, 1)
  for (const bad of ['../../x', '', 'a/b', null]) await assert.rejects(box._answer(other.token, 'link-put', { id: bad, link: {}, page: {} }))

  // Closed: it's told, and takes no more.
  ydoc.getMap('form').set('accepting', false)
  alice.changedFor(docId)
  left.leftAt.clear()
  await until(async () => { left.leftAt.clear(); await left.sync(); return [...box.links.links.values()][0].takes === false }, 10000, 'it to hear')
  assert.equal((await v.back({ k: 'answer', answers: { [name]: 'Late' } })).why, 'closed')

  // It survives a restart, and turning it off takes it away.
  box.links.stop()
  const used = box.relay.usedBytes
  const again = new KeptLinks({ dir: path.join(dir, 'links'), relay: box.relay, makeHost: pretend(sent, pipes) })
  assert.ok([...again.links.values()][0].stamp && box.relay.usedBytes > used)
  box.links = again
  alice.stopWebLink(id)
  await until(() => again.links.size === 0, 8000, 'it to go')
  assert.equal(await visit({ host: again.host, sent, pipes }, tail), null)
  assert.deepEqual(fs.readdirSync(path.join(dir, 'links')), [])
})

test('an always-on computer keeps so much and no more, and nothing it wasn’t meant to', async (t) => {
  let free = 5e6
  const relay = { usedBytes: 0, makeRoom (n) { if (n > free) throw new Error('full') } }
  const [sent, pipes] = [[], []]
  const dir = tmp()
  const kept = new KeptLinks({ dir, relay, makeHost: pretend(sent, pipes) })
  t.after(() => kept.stop())
  const l = await newLink()
  const link = { ...await noteKeys(l.secret), key: l.key, proof: null, introducers: INTRODUCERS, until: null, takes: true }
  const piece = Buffer.concat([Buffer.from([0, 0, 0, 30]), Buffer.alloc(30, 1)])
  const page = { head: 'AAAA', stamp: 'one', what: 'w', asOf: 1, size: piece.length }
  const put = (more = {}, on = {}) => kept.answer('me', 'link-put', { id: 'linkedabc', link: { ...link, ...on }, page: { ...page, ...more } })
  for (const [more, on] of [[{ size: 1e12 }], [{ size: -1 }], [{ size: 9e6 }], [{ head: '' }], [{}, { introducers: ['http://10.0.0.1/', 'file:///etc/passwd'] }], [{}, { room: 'x'.repeat(200) }], [{}, { key: 'x' }], [{}, { key: { x: 'y'.repeat(9000) } }]]) assert.throws(() => put(more, on))
  assert.deepEqual(put(), { need: true })
  const part = (at, data, stamp = 'one') => kept.answer('me', 'link-part', { id: 'linkedabc', at, stamp, data: data.toString('base64') })
  assert.throws(() => part(5, piece), /Start again/)
  assert.throws(() => part(0, piece, 'other'), /Start again/)
  assert.throws(() => part(0, Buffer.concat([piece, piece])), /Start again/)
  assert.equal(kept.links.size, 0, 'not shown before all of it is here')
  put()
  assert.throws(() => part(0, Buffer.alloc(piece.length, 255)), /Start again/, 'not pieces')
  put()
  assert.deepEqual(part(0, piece), { at: piece.length, done: true })
  assert.deepEqual(put(), { need: false })
  assert.equal(relay.usedBytes, piece.length)
  const mine = kept.links.get('me/linkedabc')
  for (let i = 0; i < 2000; i++) kept._take(mine, `n${i}`, 'A'.repeat(40))
  assert.throws(() => kept._take(mine, 'more', 'AAAA'), /slow/)
  assert.throws(() => kept._take(mine, 'x', 'A'.repeat(200000)))
  free = 0
  mine.notes = 0
  assert.throws(() => kept._take(mine, 'y', 'AAAA'), /slow/, 'no room left')
  kept.forget('me')
  assert.deepEqual([kept.links.size, relay.usedBytes, fs.readdirSync(dir)], [0, 0, []])
})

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
  let met = 0
  const pages = new WebLinkPages({ drive: alice, draw: async () => ({ html: '' }), makeHost: (o) => new LinkHost({ ...o, answer: async () => { met++; return { answer: ANSWER, send: async () => {}, close () {} } } }) })
  t.after(() => pages.close())
  await sleep(300)
  assert.equal(one.wss.clients.size + two.wss.clients.size, 0, 'no link, no connection')
  const id = await alice.makeWebLink(docId, {})
  await until(() => pages.online === 2, 5000, 'both servers')
  const link = readLink(tailOf(alice, id))
  assert.equal(link.introducers.length, 3)
  const room = await roomOf(await noteKeys(link.secret))
  const answers = []
  const line = new Introducer({ addresses: link.introducers, onNote: async (_r, text) => { const n = await room.open('answer', text); if (n) answers.push(n) } })
  t.after(() => line.close())
  line.listen([room.room])
  await line.send(room.room, await room.seal('hello', { t: 'hello', id: 'v', offer: OFFER }))
  await until(() => answers.length > 0, 5000, 'an answer')
  await sleep(200)
  assert.equal(met, 1, 'heard six times, met once')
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
