// Messages (drive/parts/messages.js): one person, groups, what's said about
// how a message stands, and an always-on computer between two people who are
// never online together.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import createTestnet from 'hyperdht/testnet.js'
import DHT from 'hyperdht'
import { Drive } from '@commonplace/drive'
import { docsApp } from '@commonplace/docs'
import { AlwaysOn } from '@commonplace/server'

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'cp-talk-'))
async function until (fn, ms = 40000, what = 'condition') {
  const end = Date.now() + ms
  while (Date.now() < end) { if (await fn()) return; await new Promise((resolve) => setTimeout(resolve, 100)) }
  throw new Error(`timed out waiting for ${what}`)
}
async function setUp (t) {
  const testnet = await createTestnet(3)
  const net = () => ({ dht: new DHT({ bootstrap: testnet.bootstrap, host: '127.0.0.1' }) })
  const all = []
  t.after(async () => { for (const x of all) await x.stop().catch(() => {}); await testnet.destroy() })
  const person = async (name, dataDir = tmp()) => { const d = new Drive({ dataDir, apps: [docsApp], swarm: { ...net(), refreshMs: 500 }, lan: false }); d.dir = dataDir; all.push(d); d.on('error', (err) => { d.failed = err }); d.setProfile({ name }); await d.start(); return d }
  const box = async () => { const b = new AlwaysOn({ dir: tmp(), name: 'office-pi', reads: true, swarm: net, lan: false, apps: [docsApp] }); all.push(b); await b.start(); return b }
  const pair = (drive, b) => drive.pairAlwaysOn(b.showCode(), { swarm: net, lan: false, confirm: async () => { await until(() => b.code?.met, 5000, 'the words there'); return true } })
  return { person, box, pair }
}
const to = (d) => `p:${d.identity.userId}`
const said = (d, id) => (d.readTalk(id)?.messages || []).map((m) => m.text)
const know = async (a, b) => { const f = await a.createSharedFolder('Garden club'); await b.join(a.invite(f, 'viewer')); await until(() => b.listFolders().some((x) => x.id === f) && a.peopleToMessage().length && b.peopleToMessage().length, 40000, 'them to know each other'); return f }

test('writing to someone I share a folder with, both ways, with what arrived and was read', async (t) => {
  const { person } = await setUp(t)
  const maya = await person('Maya')
  const tom = await person('Tom')
  assert.throws(() => maya._pairFile(tom.identity.userId), /share a file, folder or organization/)
  await know(maya, tom)
  assert.deepEqual(maya.peopleToMessage().map((p) => p.name), ['Tom'])
  const news = []
  tom.on('message', (m) => news.push(m))
  const first = await maya.sendMessage(to(tom), 'Lunch?')
  assert.equal(maya.readTalk(to(tom)).messages[0].state, 'waiting')
  await until(() => said(tom, to(maya)).length === 1, 40000, 'Tom to get it, without being asked')
  await until(() => news.length === 1, 5000, 'the news')
  assert.deepEqual([news[0].name, news[0].text, tom.talks()[0].unread, tom.talks()[0].title], ['Maya', 'Lunch?', 1, 'Maya'])
  await until(() => maya.readTalk(to(tom)).messages[0].state === 'delivered', 20000, 'delivered')
  assert.deepEqual(tom.list().map((f) => f.kind), ['folder'], 'not a file')
  await tom.sendMessage(to(maya), 'Sure')
  await until(() => said(maya, to(tom)).length === 2, 20000, 'the answer')
  assert.equal(maya.ofType('talk').length, 1, 'one conversation, not one each')
  // Read only shows once Tom lets it.
  tom.markTalkRead(to(maya))
  assert.equal(tom.talks()[0].unread, 0)
  assert.equal(maya.readTalk(to(tom)).messages[0].state, 'delivered')
  tom.setReadReceipts(true)
  tom.markTalkRead(to(maya))
  await until(() => maya.readTalk(to(tom)).messages[0].state === 'read', 20000, 'read')
  // Changed and deleted for everyone.
  await maya.sendMessage(to(tom), 'Lunch at one?', { replaces: first })
  await until(() => said(tom, to(maya))[0] === 'Lunch at one?', 20000, 'the change')
  await maya.sendMessage(to(tom), '', { replaces: first })
  await until(() => said(tom, to(maya)).length === 1, 20000, 'it to go')
  // A file sent is there, and in Tom's Drive once he opens it.
  const doc = await maya.create('docs', 'Menu')
  await maya.sendMessage(to(tom), '', { file: { docId: doc, role: 'editor' } })
  await until(() => tom.readTalk(to(maya)).messages.some((m) => m.file), 20000, 'the file')
  const m = tom.readTalk(to(maya)).messages.find((x) => x.file)
  assert.equal(m.file.title, 'Menu')
  assert.equal(tom.files.has(doc), false)
  assert.equal(await tom.openSentFile(to(maya), m.id), doc)
  await until(() => tom.getDoc(doc) && tom.files.get(doc)?.title === 'Menu', 40000, 'the file itself')
  // Blocked: nothing more, and out of the list.
  tom.block(maya.identity.userId, 'Maya')
  await maya.sendMessage(to(tom), 'Hello?')
  await new Promise((resolve) => setTimeout(resolve, 2500))
  assert.equal(tom.talks().length, 0)
  assert.ok(!said(maya, to(tom)).includes('x') && maya.readTalk(to(tom)).messages.at(-1).state === 'waiting')
  assert.equal(tom._messagesIn(tom._talkFiles(to(maya))).some((x) => x.text === 'Hello?'), false)
  assert.equal(maya.failed || tom.failed, undefined)
})

test('never online together: an always-on computer of either one is enough', async (t) => {
  const { person, box, pair } = await setUp(t)
  const maya = await person('Maya')
  let tom = await person('Tom')
  const pi = await box()
  await pair(maya, pi)
  const folder = await know(maya, tom)
  maya.setKept(folder, pi.relay.key, 'sealed')
  await until(() => tom.relays.isConnected(pi.relay.key), 40000, 'Tom to use it too')
  await tom.stop()
  await maya.sendMessage(to(tom), 'Are you there?')
  await until(() => maya.readTalk(to(tom)).messages[0].state === 'held', 20000, 'the always-on computer to have it')
  assert.equal(maya.readTalk(to(tom)).messages[0].by, 'office-pi')
  const dir = maya.dir
  await maya.stop()
  tom = await person('Tom', tom.dir)
  await until(() => said(tom, to(maya)).length === 1, 40000, 'Tom to get it with Maya away')
  await tom.sendMessage(to(maya), 'Now I am')
  await until(() => tom.readTalk(to(maya)).messages.at(-1).state === 'held', 20000, 'his answer to be held')
  await tom.stop()
  const again = await person('Maya', dir)
  await until(() => said(again, to(tom)).length === 2, 40000, 'Maya to get the answer with Tom away')
  await until(() => again.readTalk(to(tom)).messages[0].state === 'delivered', 20000, 'and that hers arrived')
  assert.ok(!fs.readdirSync(pi.relay.dir || pi.dir, { recursive: true }).some((f) => { const p = path.join(pi.relay.dir || pi.dir, f); return fs.statSync(p).isFile() && fs.readFileSync(p).includes('Are you there') }), 'sealed there')
})

test('a group: added without a link, passed on by anyone in it, and left', async (t) => {
  const { person } = await setUp(t)
  const maya = await person('Maya')
  const tom = await person('Tom')
  const ana = await person('Ana')
  await know(maya, tom)
  const f = await maya.createSharedFolder('Boats')
  await ana.join(maya.invite(f, 'viewer'))
  await until(() => maya.peopleToMessage().length === 2 && ana.peopleToMessage().length === 1, 40000, 'Ana')
  const id = maya.createGroup('Picnic', [tom.identity.userId, ana.identity.userId])
  await maya.sendMessage(id, 'Saturday?')
  for (const d of [tom, ana]) await until(() => said(d, id).length === 1, 40000, `${d.identity.name} to be in it`)
  assert.equal(tom.talks().find((x) => x.id === id).title, 'Picnic')
  assert.throws(() => tom.addToGroup(id, [ana.identity.userId]), /Only the person who started/)
  await until(() => maya.readTalk(id).messages[0].state === 'delivered', 20000, 'both to have it')
  await tom.sendMessage(id, 'Yes')
  await until(() => said(ana, id).length === 2 && said(maya, id).length === 2, 40000, 'Tom’s to reach both')
  // Tom's signed message is with Ana as he signed it, for anyone who comes later.
  assert.ok(ana.engine._signedLog(ana.engine.getDoc(id)).size > 0)
  await tom.leaveGroup(id)
  await until(() => maya.readTalk(id).left.length === 1 && maya.readTalk(id).people.length === 1, 20000, 'Tom to be out')
  await maya.sendMessage(id, 'Just us then')
  await until(() => said(ana, id).includes('Just us then'), 40000, 'Ana to go on getting them')
  assert.equal(tom.talks().some((x) => x.id === id), false)
  await new Promise((resolve) => setTimeout(resolve, 1500))
  assert.equal(tom.files.has(id), false, 'and Tom isn’t put back in')
})
