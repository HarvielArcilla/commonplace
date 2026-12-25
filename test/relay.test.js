// The always-on relay: files sync between people who are never online at
// the same time, and the relay can't read or forge anything.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import crypto from 'node:crypto'
import createTestnet from 'hyperdht/testnet.js'
import DHT from 'hyperdht'
import * as Y from 'yjs'
import { Drive } from '@commonplace/drive'
import { RelayServer } from '@commonplace/server/relay'
import { docsApp, CONTENT_FIELD } from '@commonplace/docs'

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'cp-relay-'))
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
// Sharing a file on its own moves it into a small space (new keys): before
// going offline, wait for the relay to have both under them.
async function share (drive, docId, role) {
  const at = Date.now()
  const link = drive.invite(docId, role)
  const ids = [docId, drive.shared.accessId(docId)]
  await until(() => ids.every((id) => (drive.relays.status(id) || []).some((h) => h.lastSyncedAt >= at && !drive.relays.sending(id, h.key))), 20000, 'the relay to have the shared file')
  return link
}

async function until (fn, ms = 20000, what = 'condition') {
  const end = Date.now() + ms
  while (Date.now() < end) { if (await fn()) return; await sleep(100) }
  throw new Error(`timed out waiting for ${what}`)
}
const text = (drive, docId) => docsApp.preview(drive.getDoc(docId).ydoc)
function write (drive, docId, str) {
  const ydoc = drive.getDoc(docId).ydoc
  const frag = ydoc.getXmlFragment(CONTENT_FIELD)
  ydoc.transact(() => {
    if (!frag.length) { const p = new Y.XmlElement('paragraph'); p.insert(0, [new Y.XmlText()]); frag.insert(0, [p]) }
    const t = frag.get(0).get(0)
    t.insert(t.length, str)
  }, 'renderer')
}
const allBytes = (dir) => fs.readdirSync(dir, { recursive: true }).map((f) => path.join(dir, f)).filter((f) => fs.statSync(f).isFile()).map((f) => fs.readFileSync(f).toString('latin1')).join('')

test('people who are never online together sync through a relay that can’t read', async (t) => {
  const testnet = await createTestnet(3)
  const swarm = () => ({ dht: new DHT({ bootstrap: testnet.bootstrap, host: '127.0.0.1' }), refreshMs: 500 })
  const relayDir = tmp()
  const relay = new RelayServer({ dir: relayDir, swarm: { dht: new DHT({ bootstrap: testnet.bootstrap, host: '127.0.0.1' }) } })
  await relay.start()
  const aliceDir = tmp()
  const opts = { apps: [docsApp], lan: false }
  let alice = new Drive({ dataDir: aliceDir, swarm: swarm(), ...opts })
  const bob = new Drive({ dataDir: tmp(), swarm: swarm(), ...opts })
  t.after(async () => { await alice.stop(); await bob.stop(); await relay.stop(); await testnet.destroy() })
  alice.setProfile({ name: 'Alice' })
  bob.setProfile({ name: 'Bob' })
  await alice.start()
  await bob.start()

  // Alice's relay keeps every new file she makes.
  alice.addAlwaysOn({ key: relay.key, token: 'none', name: 'Relay' })
  const docId = await alice.create('docs', 'Field journal')
  write(alice, docId, 'Secret heron count: 14.')
  await until(() => alice.describe(docId).kept[0]?.online, 20000, 'alice connected to the relay')
  await until(() => allBytes(relayDir).length > 2000, 20000, 'the relay to hold a copy')
  const link = await share(alice, docId, 'editor')
  await alice.stop()

  // Bob joins while Alice is offline and gets the file from the relay.
  await bob.join(link)
  await until(() => text(bob, docId) === 'Secret heron count: 14.', 30000, 'bob to get the file from the relay')
  assert.equal(bob.describe(docId).title, 'Field journal')
  write(bob, docId, ' Bob saw two more.')
  await until(() => bob.describe(docId).kept[0]?.lastSyncedAt, 20000, 'bob to reach the relay')
  await sleep(500)
  await bob.stop()

  // Alice comes back after Bob has left, and gets his edit.
  alice = new Drive({ dataDir: aliceDir, swarm: swarm(), ...opts })
  await alice.start()
  await until(() => text(alice, docId) === 'Secret heron count: 14. Bob saw two more.', 30000, 'alice to get bob’s edit')

  // Nothing on the relay's disk is readable.
  const stored = allBytes(relayDir)
  for (const secret of ['heron', 'Field journal', 'Alice', 'Bob saw']) assert.ok(!stored.includes(secret), `relay storage contains "${secret}"`)
})

test('only through relays: files still sync, and nobody but the relay is met', async (t) => {
  const testnet = await createTestnet(3)
  const swarm = () => ({ dht: new DHT({ bootstrap: testnet.bootstrap, host: '127.0.0.1' }), refreshMs: 500 })
  const relay = new RelayServer({ dir: tmp(), swarm: { dht: new DHT({ bootstrap: testnet.bootstrap, host: '127.0.0.1' }) } })
  await relay.start()
  const opts = { apps: [docsApp], lan: false }
  const alice = new Drive({ dataDir: tmp(), swarm: swarm(), ...opts })
  const bob = new Drive({ dataDir: tmp(), swarm: swarm(), ...opts })
  t.after(async () => { await alice.stop(); await bob.stop(); await relay.stop(); await testnet.destroy() })
  await alice.start()
  await bob.start()
  alice.addAlwaysOn({ key: relay.key, token: 'none', name: 'Relay' })
  const docId = await alice.create('docs', 'Field journal')
  write(alice, docId, 'One.')
  await bob.join(await share(alice, docId, 'editor'))
  const met = (drive) => [...drive.transport.swarm.connections].map((s) => s.remotePublicKey.toString('hex'))
  const keyOf = (drive) => drive.transport.swarm.keyPair.publicKey.toString('hex')
  await until(() => met(bob).includes(keyOf(alice)), 30000, 'them to meet, as usual')

  // Alice hides: Bob (who looks for her all the time) can't reach her.
  await alice.setNetwork({ relaysOnly: true })
  await until(() => !met(bob).includes(keyOf(alice)), 10000, 'her to leave')
  await until(() => alice.describe(docId).kept[0]?.online && bob.describe(docId).kept[0]?.online, 20000, 'both to reach the relay')
  write(bob, docId, ' Two.')
  await until(() => text(alice, docId) === 'One. Two.', 20000, 'bob’s words, through the relay')
  write(alice, docId, ' Three.')
  await until(() => text(bob, docId) === 'One. Two. Three.', 20000, 'alice’s words, through the relay')
  await sleep(3000)
  assert.deepEqual(met(alice), [relay.key])
  assert.ok(!met(bob).includes(keyOf(alice)))
  // (Nothing of hers is announced any more.)
  assert.ok([...alice.transport.topics.values()].every((x) => x.discovery === null))
  assert.equal(alice.networkInfo().withoutRelay, 0)

  // And back.
  await alice.setNetwork({ relaysOnly: false })
  await until(() => met(bob).includes(keyOf(alice)), 30000, 'them to meet again')
})

test('a folder’s relay carries what’s in it, for people who hide too', async (t) => {
  const testnet = await createTestnet(3)
  const swarm = () => ({ dht: new DHT({ bootstrap: testnet.bootstrap, host: '127.0.0.1' }), refreshMs: 500 })
  const relay = new RelayServer({ dir: tmp(), swarm: { dht: new DHT({ bootstrap: testnet.bootstrap, host: '127.0.0.1' }) } })
  await relay.start()
  const opts = { apps: [docsApp], lan: false }
  const alice = new Drive({ dataDir: tmp(), swarm: swarm(), ...opts })
  const bob = new Drive({ dataDir: tmp(), swarm: swarm(), ...opts })
  t.after(async () => { await alice.stop(); await bob.stop(); await relay.stop(); await testnet.destroy() })
  await alice.start()
  await bob.start()
  alice.addAlwaysOn({ key: relay.key, token: 'none', name: 'Relay' })
  alice.setForNew(relay.key, false)
  await alice.setNetwork({ relaysOnly: true })
  const folder = await alice.createSharedFolder('Harbour')
  const docId = await alice.create('docs', 'Field journal', { folderId: folder })
  const alone = await alice.create('docs', 'On its own')
  write(alice, docId, 'One.')
  write(alice, alone, 'Alone.')
  assert.equal(alice.describe(docId).kept.length, 0)
  alice.setKept(folder, relay.key, 'sealed') // (after the file was made)
  assert.equal(alice.describe(docId).kept.length, 1)
  alice.setKept(alone, relay.key, 'sealed')
  await bob.join(alice.invite(folder, 'editor'))
  await until(() => bob.files.has(docId) && text(bob, docId) === 'One.', 30000, 'bob to get the file in the folder')
  write(bob, docId, ' Two.')
  await until(() => text(alice, docId) === 'One. Two.', 30000, 'bob’s words')
  // A file shared alone, whose relay is on the file.
  await bob.join(alice.invite(alone, 'viewer'))
  await until(() => bob.files.has(alone) && text(bob, alone) === 'Alone.', 30000, 'bob to get the other')
  assert.deepEqual([...alice.transport.swarm.connections].map((s) => s.remotePublicKey.toString('hex')), [relay.key])
  alice.setKept(folder, relay.key, null)
  assert.equal(alice.describe(docId).kept.length, 0)
})

test('an uploaded file downloads from the relay while whoever uploaded it is off', async (t) => {
  const testnet = await createTestnet(3)
  const swarm = () => ({ dht: new DHT({ bootstrap: testnet.bootstrap, host: '127.0.0.1' }), refreshMs: 500 })
  const relayDir = tmp()
  const relay = new RelayServer({ dir: relayDir, swarm: { dht: new DHT({ bootstrap: testnet.bootstrap, host: '127.0.0.1' }) } })
  await relay.start()
  const opts = { apps: [docsApp], lan: false }
  const alice = new Drive({ dataDir: tmp(), swarm: swarm(), ...opts })
  const bob = new Drive({ dataDir: tmp(), swarm: swarm(), ...opts })
  t.after(async () => { await alice.stop(); await bob.stop(); await relay.stop(); await testnet.destroy() })
  await alice.start()
  await bob.start()
  alice.addAlwaysOn({ key: relay.key, token: 'none', name: 'Relay' })

  const bytes = crypto.randomBytes(700 * 1024) // three chunks
  const src = path.join(tmp(), 'survey.pdf')
  fs.writeFileSync(src, bytes)
  const docId = await alice.upload(src)
  const chunksDir = path.join(relayDir, 'chunks')
  const stored = () => (fs.existsSync(chunksDir) ? fs.readdirSync(chunksDir, { recursive: true }).filter((f) => /[0-9a-f]{64}$/.test(path.basename(f)) && f.includes(path.sep)).length : 0)
  await until(() => stored() === 3, 30000, 'the relay to hold the file’s chunks')
  // (Shared, it has new keys and is sent again: it isn't said to be there
  // until all of it is.)
  const link = await share(alice, docId, 'viewer')
  assert.equal(alice.describe(docId).kept[0].sending, false)
  assert.ok(stored() >= 3)
  await alice.stop()

  await bob.join(link)
  await until(() => bob.describe(docId)?.upload?.ready, 30000, 'bob to download the file from the relay')
  const out = path.join(tmp(), 'out.pdf')
  await bob.uploads.saveTo(docId, out)
  assert.deepEqual(fs.readFileSync(out), bytes)

  // The relay holds neither the contents nor the chunks' real hashes.
  const disk = allBytes(chunksDir)
  assert.ok(!disk.includes(bytes.subarray(0, 64).toString('latin1')))
  const real = bob.getDoc(docId).ydoc.getArray('versions').toArray()[0].chunks
  const names = fs.readdirSync(chunksDir, { recursive: true }).map((f) => path.basename(f))
  for (const h of real) assert.ok(!names.includes(h), 'a chunk stored under its hash')
})

test('a computer can be its own relay: its Drive fills it in memory, and others read it over the network', async (t) => {
  const testnet = await createTestnet(3)
  const swarm = () => ({ dht: new DHT({ bootstrap: testnet.bootstrap, host: '127.0.0.1' }), refreshMs: 500 })
  const relay = new RelayServer({ dir: tmp(), swarm: { dht: new DHT({ bootstrap: testnet.bootstrap, host: '127.0.0.1' }) } })
  await relay.start()
  const opts = { apps: [docsApp], lan: false }
  const alice = new Drive({ dataDir: tmp(), swarm: swarm(), ...opts })
  const bob = new Drive({ dataDir: tmp(), swarm: swarm(), ...opts })
  t.after(async () => { await alice.stop(); await bob.stop(); await relay.stop(); await testnet.destroy() })
  await alice.start()
  await bob.start()

  alice.useLocalRelay(relay)
  alice.addAlwaysOn({ key: relay.key, token: 'none', name: 'Relay' })
  const docId = await alice.create('docs', 'Minutes')
  write(alice, docId, 'Kept on my own relay.')
  await until(() => alice.describe(docId).kept[0]?.online, 10000, 'alice’s Drive to reach its relay')
  assert.equal(relay.stats().connections, 1, 'in memory, not over the network')
  await until(() => relay.stats().usedBytes > 0, 10000, 'the relay to hold a copy')
  const link = await share(alice, docId, 'viewer')
  await alice.stop() // the window closed; the relay keeps running

  await bob.join(link)
  await until(() => text(bob, docId) === 'Kept on my own relay.', 30000, 'bob to read it from the relay')
})

test('a relay keeps only one blob per file after compacting, and rejects writes without the box key', async (t) => {
  const testnet = await createTestnet(3)
  const relayDir = tmp()
  const relay = new RelayServer({ dir: relayDir, swarm: { dht: new DHT({ bootstrap: testnet.bootstrap, host: '127.0.0.1' }) } })
  await relay.start()
  const alice = new Drive({ dataDir: tmp(), apps: [docsApp], lan: false, swarm: { dht: new DHT({ bootstrap: testnet.bootstrap, host: '127.0.0.1' }), refreshMs: 500 } })
  t.after(async () => { await alice.stop(); await relay.stop(); await testnet.destroy() })
  await alice.start()
  alice.relays.compactAfter = 5
  alice.addAlwaysOn({ key: relay.key, token: 'none', name: 'Relay' })
  const docId = await alice.create('docs', 'Many edits')
  await until(() => alice.describe(docId).kept[0]?.online, 20000, 'connected')
  for (let i = 0; i < 12; i++) { write(alice, docId, `${i} `); await sleep(30) }
  await sleep(500)
  // Reconnecting catches up, sees a long box, and rewrites it as one.
  for (const link of alice.relays.links.values()) link.socket.destroy()
  await until(() => [...relay.boxes.values()].some((b) => b.count <= 3 && b.last >= 12), 20000, 'compaction')

  // A put signed with the wrong key is refused.
  const [box] = [...relay.boxes.keys()]
  const before = relay.boxes.get(box).last
  assert.throws(() => relay._onMessage({ send: () => {} }, { t: 'put', box, sig: Buffer.alloc(64).toString('base64'), id: 'x' }, Buffer.from('junk')), /bad signature/)
  assert.equal(relay.boxes.get(box).last, before)
})

test('edits from a viewer that arrive through a relay are ignored', async (t) => {
  const testnet = await createTestnet(3)
  const swarm = () => ({ dht: new DHT({ bootstrap: testnet.bootstrap, host: '127.0.0.1' }), refreshMs: 500 })
  const relay = new RelayServer({ dir: tmp(), swarm: { dht: new DHT({ bootstrap: testnet.bootstrap, host: '127.0.0.1' }) } })
  await relay.start()
  const alice = new Drive({ dataDir: tmp(), apps: [docsApp], lan: false, swarm: swarm() })
  const bob = new Drive({ dataDir: tmp(), apps: [docsApp], lan: false, swarm: swarm() })
  t.after(async () => { await alice.stop(); await bob.stop(); await relay.stop(); await testnet.destroy() })
  await alice.start()
  await bob.start()
  alice.addAlwaysOn({ key: relay.key, token: 'none', name: 'Relay' })
  const docId = await alice.create('docs', 'Policy')
  write(alice, docId, 'Version one.')
  await bob.join(alice.invite(docId, 'viewer'))
  await until(() => text(bob, docId) === 'Version one.' && bob.describe(docId).access.role === 'viewer' && !bob.describe(docId).access.pending, 20000, 'viewer synced')
  await until(() => bob.describe(docId).kept[0]?.online, 20000, 'viewer connected to the relay')

  // A tampered viewer writes straight to the relay, and cuts the direct link.
  for (const c of [...bob.engine.connections]) c.destroy()
  bob.engine.setActive(docId, false)
  bob.relays._mayWrite = () => true
  const doc = bob.getDoc(docId)
  const state = [...[...bob.relays.links.values()][0].boxes.values()][0]
  const p = new Y.Doc()
  Y.applyUpdate(p, Y.encodeStateAsUpdate(doc.ydoc))
  const before = Y.encodeStateVector(p)
  p.getXmlFragment(CONTENT_FIELD).get(0).get(0).insert(0, 'Forged. ')
  bob.relays._put([...bob.relays.links.values()][0], doc, state, 'u', Buffer.from(Y.encodeStateAsUpdate(p, before)))
  await sleep(1500)
  assert.equal(text(alice, docId), 'Version one.')
})

test('away while someone is removed: the relay brings the new key', async (t) => {
  const net = await createTestnet(3)
  const swarm = () => ({ dht: new DHT({ bootstrap: net.bootstrap, host: '127.0.0.1' }), refreshMs: 500 })
  const relay = new RelayServer({ dir: tmp(), swarm: { dht: new DHT({ bootstrap: net.bootstrap, host: '127.0.0.1' }) } })
  await relay.start()
  const make = (name, dataDir = tmp()) => { const d = new Drive({ dataDir, apps: [docsApp], swarm: swarm(), lan: false }); d.setProfile({ name }); return d }
  const bobDir = tmp()
  const alice = make('Alice')
  const carol = make('Carol')
  let bob = make('Bob', bobDir)
  t.after(async () => { for (const d of [alice, bob, carol]) await d.stop().catch(() => {}); await relay.stop(); await net.destroy() })
  for (const d of [alice, bob, carol]) await d.start()
  alice.addAlwaysOn({ key: relay.key, token: 'none', name: 'Relay' })
  const folder = await alice.createSharedFolder('Shared')
  const doc = await alice.create('docs', 'Plan', { folderId: folder })
  write(alice, doc, 'One.')
  const link = alice.invite(folder, 'editor')
  await bob.join(link)
  await carol.join(link)
  await until(() => [bob, carol].every((d) => d.files.has(doc) && text(d, doc) === 'One.'), 30000, 'both to have it')
  await until(() => bob.describe(doc).kept[0]?.online, 20000, 'bob on the relay')
  await bob.stop()
  alice.removeMember(folder, carol.identity.userId)
  write(alice, doc, ' Two.')
  await until(() => alice.describe(doc).kept[0]?.online, 20000, 'alice on the new box')
  await until(() => alice.sealedOn(doc, relay.key) && alice.sealedOn(folder, relay.key), 20000, 'the relay to have it all')
  await alice.stop()
  await carol.stop()
  bob = make('Bob', bobDir)
  await bob.start()
  await until(() => text(bob, doc) === 'One. Two.', 25000, 'bob to get what came after the removal')
})

test('a relay cut off halfway through a write goes on where it left off, and one that lost everything gets it back', async (t) => {
  const testnet = await createTestnet(3)
  const swarm = () => ({ dht: new DHT({ bootstrap: testnet.bootstrap, host: '127.0.0.1' }), refreshMs: 500 })
  const dir = tmp()
  const start = async () => { const r = new RelayServer({ dir, swarm: { dht: new DHT({ bootstrap: testnet.bootstrap, host: '127.0.0.1' }) } }); await r.start(); return r }
  let relay = await start()
  const alice = new Drive({ dataDir: tmp(), swarm: swarm(), apps: [docsApp], lan: false })
  t.after(async () => { await alice.stop(); await relay.stop(); await testnet.destroy() })
  await alice.start()
  alice.addAlwaysOn({ key: relay.key, token: 'none', name: 'Relay' })
  const doc = await alice.create('docs', 'Plan')
  write(alice, doc, 'One.')
  await until(() => alice.sealedOn(doc, relay.key), 20000, 'the relay to have it')
  await relay.stop()
  const logs = fs.readdirSync(path.join(dir, 'boxes')).map((b) => path.join(dir, 'boxes', b, 'log.bin'))
  const whole = logs.map((f) => fs.statSync(f).size)
  for (const f of logs) fs.appendFileSync(f, Buffer.from([0, 0, 0, 99, 0, 0, 200, 0, 1, 2, 3])) // half a blob
  relay = await start()
  assert.deepEqual(logs.map((f) => fs.statSync(f).size), whole)
  assert.equal(relay.usedBytes, whole.reduce((a, b) => a + b + 4096, 0)) // (each takes its place on the disk)
  await until(() => alice.describe(doc).kept[0].online, 30000, 'alice to be back on it')
  // Its disk is replaced (its address kept).
  await relay.stop()
  for (const f of logs) fs.rmSync(path.dirname(f), { recursive: true })
  relay = await start()
  assert.equal(relay.usedBytes, 0)
  await until(() => alice.sealedOn(doc, relay.key) && relay.boxes.size >= 1 && relay.usedBytes > 200, 30000, 'the relay to have it again')
})
