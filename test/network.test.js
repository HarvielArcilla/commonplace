// The network keeping itself going: remembered DHT nodes, and bootstrap
// addresses a group can set for itself.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import createTestnet from 'hyperdht/testnet.js'
import { Drive, NetworkSettings, parseNodes } from '@commonplace/drive'
import { PUBLIC_BOOTSTRAP, checkNetwork } from '@commonplace/core'
import { docsApp } from '@commonplace/docs'

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'cp-net-'))
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

test('bootstrap addresses: checked, saved, and the public ones can be left out only with another way in', () => {
  assert.deepEqual(parseNodes('a.example.org:49737\n10.0.0.2:1000, 1.2.3.4@b.example.org:5 a.example.org:49737'), { nodes: ['a.example.org:49737', '10.0.0.2:1000', '1.2.3.4@b.example.org:5'], bad: [] })
  assert.deepEqual(parseNodes('no-port nothing:99999').bad, ['no-port', 'nothing:99999'])
  const dir = tmp()
  const n = new NetworkSettings(dir)
  assert.deepEqual(n.swarmOptions(), { nodesFile: path.join(dir, 'dht-nodes.json') }, 'by default, hyperswarm’s own list')
  assert.throws(() => n.set({ publicBootstrap: false }), /Add a bootstrap address/)
  assert.throws(() => n.set({ bootstrap: 'not an address' }), /Not a bootstrap address/)
  n.set({ bootstrap: 'boot.example.org:49737' })
  assert.deepEqual(n.swarmOptions().bootstrap, ['boot.example.org:49737', ...PUBLIC_BOOTSTRAP])
  n.set({ publicBootstrap: false })
  const again = new NetworkSettings(dir)
  assert.deepEqual(again.swarmOptions().bootstrap, ['boot.example.org:49737'], 'saved')
})

test('a computer remembers the DHT nodes it met, and rejoins from them when the bootstrap node is gone', async (t) => {
  const testnet = await createTestnet(4)
  t.after(() => testnet.destroy())
  const dir = tmp()
  const first = new Drive({ dataDir: dir, apps: [docsApp], lan: false, swarm: { bootstrap: testnet.bootstrap } })
  await first.start()
  await first.transport.swarm.dht.fullyBootstrapped()
  await first.stop()
  const saved = JSON.parse(fs.readFileSync(path.join(dir, 'dht-nodes.json'), 'utf8')).nodes
  assert.ok(saved.length >= 2, 'remembered the nodes it met')
  assert.ok(saved.every((n) => n.host && n.port))

  // Start again with a bootstrap address that answers nothing: the
  // remembered nodes are enough to join.
  const second = new Drive({ dataDir: dir, apps: [docsApp], lan: false, swarm: { bootstrap: [{ host: '127.0.0.1', port: 1 }] } })
  t.after(() => second.stop())
  await second.start()
  await second.transport.swarm.dht.fullyBootstrapped()
  await sleep(200)
  assert.ok(second.transport.swarm.dht.toArray().length >= 2, 'found the network from memory')
  assert.equal(second.networkInfo().overridden, true)
  second.forgetNetworkNodes()
  assert.equal(fs.existsSync(path.join(dir, 'dht-nodes.json')), false)
})

test('why aren’t we connected: the network, then a file’s people, tried for real', async (t) => {
  const testnet = await createTestnet(4)
  t.after(() => testnet.destroy())
  const start = async (name) => { const d = new Drive({ dataDir: tmp(), apps: [docsApp], lan: false, swarm: { bootstrap: testnet.bootstrap } }); await d.start(); d.setProfile({ name }); return d }
  const [maya, tom] = [await start('Maya'), await start('Tom')]
  t.after(() => maya.stop())
  const id = await maya.create('docs', 'Plan')
  await tom.join(maya.invite(id))
  for (let i = 0; i < 100 && !maya.describe(id).members.some((m) => m.name === 'Tom' && m.online); i++) await sleep(100)
  await maya.transport.swarm.flush()

  const now = await maya.checkConnection(id)
  assert.equal(now.network.state, 'good')
  assert.ok(now.network.answered >= 1 && now.network.ms != null)
  assert.deepEqual(now.file.people, [{ name: 'Tom', online: true }])
  assert.equal(now.file.connected, 1)
  assert.equal((await maya.checkConnection()).file, null)

  // Gone without a word (its computer lost power): listed, and not there.
  const key = tom.transport.key
  await tom.transport.swarm.dht.destroy({ force: true })
  await tom.stop().catch(() => {})
  for (let i = 0; i < 100 && maya.transport.isConnected(key); i++) await sleep(300)
  const later = await maya.checkConnection(id)
  assert.equal(later.file.people[0].online, false)
  assert.deepEqual([later.file.connected, later.file.reached, later.file.unreachable], [0, 0, 0])
  assert.equal(later.file.away, later.file.found)

  // Hiding this computer's address: nobody is looked for.
  await maya.setNetwork({ relaysOnly: true })
  const hidden = await maya.checkConnection(id)
  assert.deepEqual([hidden.relaysOnly, hidden.file.found], [true, 0])
})

test('a network with internet that lets none of this through, and one without internet', async () => {
  const deaf = { bootstrapNodes: [{ host: '127.0.0.1', port: 9 }], toArray: () => [], ping: async () => { throw new Error('timeout') } }
  assert.equal((await checkNetwork(deaf, { resolve: async () => ({}) })).state, 'blocked')
  assert.equal((await checkNetwork(deaf, { resolve: async () => { throw new Error('ENOTFOUND') } })).state, 'offline')
  const strict = { ...deaf, ping: async () => {}, firewalled: true, randomized: true }
  assert.equal((await checkNetwork(strict)).state, 'strict')
})
