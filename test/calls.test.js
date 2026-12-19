// Calls are set up through a file's own sealed connections (engine.signal):
// everyone with access gets a message to all, one computer gets a message
// to it, and each knows who sent it.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import createTestnet from 'hyperdht/testnet.js'
import DHT from 'hyperdht'
import { Drive } from '@commonplace/drive'
import { docsApp } from '@commonplace/docs'

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'cp-calls-'))
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
async function until (fn, ms = 40000, what = 'condition') {
  const end = Date.now() + ms
  while (Date.now() < end) { if (await fn()) return; await sleep(100) }
  throw new Error(`timed out waiting for ${what}`)
}

test('call messages: to everyone in the folder, or to one computer', async (t) => {
  const testnet = await createTestnet(3)
  const swarm = () => ({ dht: new DHT({ bootstrap: testnet.bootstrap, host: '127.0.0.1' }), refreshMs: 500 })
  const make = async (name) => { const d = new Drive({ dataDir: tmp(), apps: [docsApp], swarm: swarm(), lan: false }); d.setProfile({ name }); await d.start(); return d }
  const maya = await make('Maya')
  const lee = await make('Lee')
  t.after(async () => { await maya.stop(); await lee.stop(); await testnet.destroy() })

  const folderId = await maya.createSharedFolder('Garden club')
  await lee.join(maya.invite(folderId, 'viewer'))
  await until(() => lee.listFolders().some((f) => f.id === folderId) && maya.engine.signal(folderId, { t: 'ping' }) > 0, 40000, 'a connection')

  const got = []
  lee.engine.on('signal', (docId, from, data) => got.push({ docId, from, data }))
  const seen = []
  maya.engine.on('signal', (docId, from, data) => seen.push({ from, data }))

  maya.engine.signal(folderId, { t: 'join', title: 'Garden club' })
  await until(() => got.some((g) => g.data.t === 'join'), 20000, 'the join')
  const join = got.find((g) => g.data.t === 'join')
  assert.equal(join.docId, folderId)
  assert.equal(join.from.userId, maya.identity.userId)
  assert.equal(join.from.name, 'Maya')
  assert.equal(join.from.deviceId, maya.device.id)

  // To one computer: Lee's gets it; a message for another computer of his doesn't arrive.
  maya.engine.signal(folderId, { t: 'desc', n: 1 }, { userId: lee.identity.userId, deviceId: lee.device.id })
  maya.engine.signal(folderId, { t: 'desc', n: 2 }, { userId: lee.identity.userId, deviceId: 'f'.repeat(16) })
  await until(() => got.some((g) => g.data.n === 1), 20000, 'the addressed message')
  await sleep(500)
  assert.ok(!got.some((g) => g.data.n === 2))

  // Lee only views the folder and can still call.
  lee.engine.signal(folderId, { t: 'here' }, { userId: maya.identity.userId, deviceId: maya.device.id })
  await until(() => seen.some((s) => s.data.t === 'here' && s.from.userId === lee.identity.userId), 20000, 'Lee’s answer')

  assert.throws(() => maya.engine.signal(folderId, { big: 'x'.repeat(70000) }), /too large/)
  assert.equal(maya.engine.signal('0'.repeat(32), { t: 'join' }), 0, 'nothing for a file I don’t have')
})
