// Changes that people who can't edit pass on for those who can: signed by
// whoever made them, so they arrive whole or not at all (signed.js).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import createTestnet from 'hyperdht/testnet.js'
import DHT from 'hyperdht'
import * as Y from 'yjs'
import { Drive } from '@commonplace/drive'
import { docsApp, CONTENT_FIELD } from '@commonplace/docs'

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'cp-pass-'))
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
async function until (fn, what, ms = 40000) {
  const end = Date.now() + ms
  while (Date.now() < end) { if (await fn()) return; await sleep(50) }
  throw new Error(`timed out waiting for ${what}`)
}
const write = (d, id, text) => {
  const { ydoc } = d.getDoc(id)
  ydoc.transact(() => { const p = new Y.XmlElement('paragraph'); p.insert(0, [new Y.XmlText(text)]); ydoc.getXmlFragment(CONTENT_FIELD).push([p]) }, 'renderer')
}
const cut = (d, id) => d.getDoc(id).ydoc.transact(() => d.getDoc(id).ydoc.getXmlFragment(CONTENT_FIELD).delete(0, 1), 'renderer')
const read = (d, id) => d.getDoc(id)?.ydoc.getXmlFragment(CONTENT_FIELD).toString() || ''
const log = (d, id) => { const f = path.join(d.store.dir, id, 'signed.log'); return fs.existsSync(f) ? fs.statSync(f).size : 0 }

async function group (t) {
  const testnet = await createTestnet(3)
  const dirs = {}
  const on = {}
  const open = async (name) => {
    dirs[name] ??= tmp()
    const d = new Drive({ dataDir: dirs[name], apps: [docsApp], lan: false, swarm: { dht: new DHT({ bootstrap: testnet.bootstrap, host: '127.0.0.1' }), refreshMs: 500 } })
    d.setProfile({ name })
    await d.start()
    return (on[name] = d)
  }
  const close = async (...names) => { for (const n of names) { const d = on[n]; delete on[n]; await d.stop() } }
  t.after(async () => { await close(...Object.keys(on)); await testnet.destroy() })
  return { open, close, on }
}

test('someone who can only read brings another reader up to date, and an editor too', async (t) => {
  const { open, close, on } = await group(t)
  await open('Maya'); await open('Vic'); await open('Wes'); await open('Eve')
  const folder = await on.Maya.createSharedFolder('News')
  const id = await on.Maya.create('docs', 'Notice', { folderId: folder })
  write(on.Maya, id, 'one')
  await on.Vic.join(on.Maya.invite(folder, 'viewer'))
  await on.Wes.join(on.Maya.invite(folder, 'viewer'))
  await on.Eve.join(on.Maya.invite(folder, 'editor'))
  await until(() => ['Vic', 'Wes', 'Eve'].every((n) => read(on[n], id).includes('one')), 'everyone to have it')
  assert.equal(on.Vic.describe(id).role, 'viewer')
  await until(() => log(on.Vic, id) > 0, 'Vic to keep it signed')
  assert.equal(log(on.Eve, id), 0, 'an editor has no need to')

  // Wes and Eve are away while Maya writes, cuts, and leaves.
  await close('Wes', 'Eve')
  write(on.Maya, id, 'two')
  cut(on.Maya, id)
  write(on.Maya, id, 'three')
  const second = await on.Maya.create('docs', 'Second', { folderId: folder })
  write(on.Maya, second, 'also new')
  await until(() => read(on.Vic, id).includes('three') && !read(on.Vic, id).includes('one') && read(on.Vic, second).includes('also new'), 'Vic to follow along')
  await close('Maya')
  await open('Wes')
  await until(() => read(on.Wes, id).includes('three') && !read(on.Wes, id).includes('one'), 'Wes to get it from Vic, what was cut too')
  await until(() => read(on.Wes, second).includes('also new'), 'and the new file')
  await close('Vic')

  // Third hand, to someone who can edit; and her edits go on as usual.
  await open('Eve')
  await until(() => read(on.Eve, id).includes('three') && !read(on.Eve, id).includes('one'), 'Eve to get it from Wes')
  write(on.Eve, id, 'four')
  await until(() => read(on.Wes, id).includes('four'), 'Wes to see Eve’s')
  await open('Maya')
  await until(() => read(on.Maya, id).includes('four'), 'Maya to see it as well')
  assert.equal(read(on.Maya, id), read(on.Wes, id))
})

test('a reader can’t change what they pass on, or pass on someone who may no longer edit', async (t) => {
  const { open, close, on } = await group(t)
  await open('Maya'); await open('Vic'); await open('Eve')
  const folder = await on.Maya.createSharedFolder('News')
  const id = await on.Maya.create('docs', 'Notice', { folderId: folder })
  await on.Vic.join(on.Maya.invite(folder, 'viewer'))
  await on.Eve.join(on.Maya.invite(folder, 'editor'))
  await until(() => on.Vic.describe(id)?.role === 'viewer' && on.Eve.describe(id)?.role === 'editor' && on.Eve.engine.status(id).peers.length === 2 && on.Vic.engine.status(id).peers.length === 2, 'everyone to meet')
  const engine = on.Maya.engine
  const doc = engine.getDoc(id)
  const [conn, link] = [...doc.links].find(([, l]) => l.user.name === 'Vic')
  const made = (ydocOf, text) => { const y = new Y.Doc(); const p = new Y.XmlElement('paragraph'); p.insert(0, [new Y.XmlText(text)]); y.getXmlFragment(CONTENT_FIELD).push([p]); return Y.encodeStateAsUpdate(y) }
  const frame = (record) => { const n = Buffer.alloc(4); n.writeUInt32BE(record.length); return Buffer.concat([n, record]) }
  const hand = (record) => { engine._onSigned(doc, conn, link, frame(record)) }

  hand(on.Vic.engine._record(on.Vic.getDoc(id), made(null, 'by a reader')))
  assert.ok(!read(on.Maya, id).includes('by a reader'), 'signed, but by someone who can’t edit')
  const good = on.Eve.engine._record(on.Eve.getDoc(id), made(null, 'by an editor'))
  const bad = Buffer.from(good); const at = bad.indexOf('by an editor'); bad.write('by a cheater', at)
  hand(bad)
  assert.ok(!read(on.Maya, id).includes('cheater'), 'altered on the way')
  hand(Buffer.from('nonsense'))
  hand(good)
  assert.ok(read(on.Maya, id).includes('by an editor'), 'as it was signed: taken from Vic')

  const late = on.Eve.engine._record(on.Eve.getDoc(id), made(null, 'after she left'))
  on.Maya.removeMember(folder, on.Eve.identity.userId)
  await until(() => !on.Maya.engine._accessOf(doc, on.Eve.identity.userId, null)?.role, 'Eve to be out')
  hand(late)
  assert.ok(!read(on.Maya, id).includes('after she left'))
  await close('Eve')
})

test('what a reader keeps stays in proportion to the file', async (t) => {
  const { open, on } = await group(t)
  await open('Maya'); await open('Vic')
  const folder = await on.Maya.createSharedFolder('News')
  const id = await on.Maya.create('docs', 'Notice', { folderId: folder })
  await on.Vic.join(on.Maya.invite(folder, 'viewer'))
  await until(() => log(on.Vic, id) > 0, 'Vic to have it')
  // A megabyte written and cut again, over and over.
  for (let i = 0; i < 24; i++) { write(on.Maya, id, `${i} `.repeat(16000)); cut(on.Maya, id); await sleep(60) }
  write(on.Maya, id, 'the end')
  await until(() => read(on.Vic, id).includes('the end'), 'the end')
  await sleep(1000)
  assert.ok(log(on.Vic, id) < 700e3, `kept ${log(on.Vic, id)} bytes`)
})

test('what is on its way while someone is made an editor, or a reader, still arrives', async (t) => {
  const { open, on } = await group(t)
  await open('Maya'); await open('Vic')
  const folder = await on.Maya.createSharedFolder('News')
  const id = await on.Maya.create('docs', 'Notice', { folderId: folder })
  await on.Vic.join(on.Maya.invite(folder, 'viewer'))
  const link = () => [...on.Maya.engine.getDoc(id).links.values()][0]
  await until(() => on.Vic.describe(id)?.role === 'viewer' && link()?.contentEpoch != null, 'them to meet')
  // Readers get changes signed a few times a second: 'two' waits for the
  // next round, and by then she edits.
  const turn = async (role, first, second) => {
    await sleep(300)
    write(on.Maya, id, first)
    write(on.Maya, id, second)
    on.Maya.setMemberRole(folder, on.Vic.me().userId, role)
    await until(() => on.Vic.describe(id)?.role === role, `Vic to be made ${role}`)
    await until(() => read(on.Vic, id) === read(on.Maya, id), `“${second}” to arrive`, 15000)
  }
  await turn('editor', 'one', 'two')
  await turn('viewer', 'three', 'four')
  await turn('editor', 'five', 'six')
  // Both ways again from here.
  write(on.Vic, id, 'seven')
  await until(() => read(on.Maya, id).includes('seven'), 'Maya to see it')
})
