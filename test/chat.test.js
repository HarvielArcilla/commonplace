// Chat in shared folders (core/chat.js, drive/parts/chat.js): everyone in
// the folder writes, viewers too; nobody writes as someone else.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import * as Y from 'yjs'
import createTestnet from 'hyperdht/testnet.js'
import DHT from 'hyperdht'
import { Drive } from '@commonplace/drive'
import { docsApp } from '@commonplace/docs'
import { CHAT, initChat, addChatMessage, isChatUpdate, readChat, chatPicture, chatReaction, readReactions } from '@commonplace/core/chat'
import { mayApply } from '../packages/core/src/gate.js'

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'cp-chat-'))
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
async function until (fn, ms = 40000, what = 'condition') {
  const end = Date.now() + ms
  while (Date.now() < end) { if (await fn()) return; await sleep(100) }
  throw new Error(`timed out waiting for ${what}`)
}
const A = 'a'.repeat(64)
const B = 'b'.repeat(64)

test('only new messages of your own, and edits to them', () => {
  const ydoc = new Y.Doc()
  initChat(ydoc)
  const client = ydoc.clientID
  const first = addChatMessage(ydoc, A, { text: 'Hello', name: 'Ann' })
  assert.ok(isChatUpdate(first.update, A))
  assert.ok(!isChatUpdate(first.update, B), 'not as someone else')
  const theirs = new Y.Doc()
  initChat(theirs)
  assert.ok(mayApply(theirs, { role: 'viewer', userId: A, update: first.update }), 'a viewer may')
  const second = addChatMessage(ydoc, A, { text: 'again' })
  assert.equal(ydoc.clientID, client, 'one client for all my messages')
  addChatMessage(ydoc, A, { text: 'Hello!', replaces: first.id })
  addChatMessage(ydoc, A, { text: '', replaces: second.id })
  assert.throws(() => addChatMessage(ydoc, B, { text: 'mine now', replaces: first.id }), /own messages/)
  assert.throws(() => addChatMessage(ydoc, A, { text: '  ' }), /Enter a message/)
  // A forged replacement (written straight into the map) is ignored.
  ydoc.getMap(CHAT).set(`${B}.0123456789abcdef`, { text: 'hacked', at: Date.now() + 1, replaces: first.id })
  const msgs = readChat(ydoc)
  assert.deepEqual(msgs.map((m) => m.text), ['Hello!'])
  assert.ok(msgs[0].editedAt)

  // Not in a file that isn't a chat; never anything else.
  const plain = new Y.Doc()
  assert.ok(!mayApply(plain, { role: 'viewer', userId: A, update: first.update }))
  const other = new Y.Doc()
  other.getMap('content').set('x', 1)
  assert.ok(!mayApply(ydoc, { role: 'viewer', userId: A, update: Y.encodeStateAsUpdate(other) }))
})

test('a shared folder’s chat, viewers included', async (t) => {
  const testnet = await createTestnet(3)
  const swarm = () => ({ dht: new DHT({ bootstrap: testnet.bootstrap, host: '127.0.0.1' }), refreshMs: 500 })
  const make = async (name) => { const d = new Drive({ dataDir: tmp(), apps: [docsApp], swarm: swarm(), lan: false }); d.setProfile({ name }); await d.start(); return d }
  const maya = await make('Maya')
  const lee = await make('Lee')
  t.after(async () => { await maya.stop(); await lee.stop(); await testnet.destroy() })

  const folderId = await maya.createSharedFolder('Garden club')
  await lee.join(maya.invite(folderId, 'viewer'))
  await until(() => lee.listFolders().some((f) => f.id === folderId), 40000, 'Lee to get the folder')
  assert.deepEqual(lee.chatInfo(folderId), { exists: false, canStart: false, canWrite: true })
  await assert.rejects(lee.sendChat(folderId, 'hi'), /No one has started/)

  const events = []
  lee.on('chat', (id) => events.push(id))
  await maya.sendChat(folderId, 'Seeds arrive Tuesday')
  assert.equal(maya.list().filter((f) => f.type === 'chat').length, 0, 'the chat isn’t listed as a file')
  await until(() => lee.readChat(folderId).length === 1, 40000, 'Lee to get the message')
  assert.equal(lee.readChat(folderId)[0].name, 'Maya')
  assert.ok(events.includes(folderId))

  // Lee only views the folder, and still chats.
  const id = await lee.sendChat(folderId, 'I’ll bring the trowels')
  await until(() => maya.readChat(folderId).length === 2, 40000, 'Maya to get Lee’s message')
  const [, theirs] = maya.readChat(folderId)
  assert.equal(theirs.name, 'Lee')
  assert.equal(theirs.userId, lee.identity.userId)
  assert.ok(lee.readChat(folderId)[1].mine)

  await lee.sendChat(folderId, 'I’ll bring the gloves', { replaces: id })
  await until(() => maya.readChat(folderId)[1]?.text === 'I’ll bring the gloves', 40000, 'the edit')
  await assert.rejects(maya.sendChat(folderId, 'no', { replaces: id }), /own messages/)
  // Lee still can't change the folder's files.
  await assert.rejects(lee.create('docs', 'Mine', { folderId }), /only view/)
})

test('a message’s picture is a small JPEG and nothing else', () => {
  const jpeg = `data:image/jpeg;base64,${Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 4, 0, 0, 0xff, 0xc2, 0, 17, 8, 0, 9, 0, 16, 3, 1, 0x22, 0]).toString('base64')}`
  assert.deepEqual(chatPicture(jpeg), { src: jpeg, w: 16, h: 9 })
  for (const no of [null, '', 'data:image/svg+xml;base64,PHN2Zz4=', 'data:image/jpeg;base64,AAAA', 'https://example.org/a.jpg', `${jpeg}${'A'.repeat(50000)}`]) assert.equal(chatPicture(no), null)
  const doc = new Y.Doc()
  initChat(doc)
  let bad = 0
  for (const picture of [{ src: 'https://example.org/track.gif', w: 1, h: 1 }, { src: jpeg, w: 1e9, h: 1 }, { src: jpeg, w: '16"', h: 9 }]) doc.getMap(CHAT).set(`${A}.${String(bad++).padStart(16, '0')}`, { text: 'x', at: 1, name: '', file: { invite: 'cp3.x', title: 't', type: 'file', picture } })
  assert.ok(readChat(doc).every((m) => m.file && !m.file.picture))
})

test('a reaction is a mark and nothing else, and the last word on it counts', () => {
  const d = new Y.Doc()
  const [me, other] = ['a'.repeat(64), 'b'.repeat(64)]
  const m = `${me}.0123456789abcdef`
  for (const bad of ['ok', '<b>👍</b>', '👍'.repeat(20), '', '👍 hi', null]) assert.throws(() => chatReaction(m, bad))
  assert.throws(() => chatReaction('x', '👍'))
  const put = (who, n, v) => d.getMap('chat').set(`${who}.${String(n).padStart(16, '0')}`, v)
  put(other, 1, { on: m, mark: '👍', at: 10 })
  put(other, 2, { on: m, mark: '👍', off: true, at: 20 })
  put(other, 3, { on: m, mark: '❤️', at: 15 })
  put(me, 4, { on: m, mark: '❤️', at: 12 })
  put(me, 5, { on: m, mark: 'nope', at: 12 })
  assert.deepEqual(readReactions([d]).get(m), [{ mark: '❤️', by: [me, other] }])
  assert.equal(readChat(d).length, 0, 'none of them is a message')
})
