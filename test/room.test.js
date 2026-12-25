// The storage limit (drive/src/room.js, proofs/Room.lean): what's moved off
// is only ever what an always-on computer has all of, and nothing is lost
// when lines go dead, folders change or somebody stops keeping it.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import createTestnet from 'hyperdht/testnet.js'
import DHT from 'hyperdht'
import { Drive } from '@commonplace/drive'
import { docsApp } from '@commonplace/docs'
import { AlwaysOn } from '@commonplace/server'

const MB = 1024 ** 2
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'cp-room-'))
async function until (fn, what, ms = 30000) {
  const end = Date.now() + ms
  while (Date.now() < end) { if (await fn()) return; await new Promise((resolve) => setTimeout(resolve, 50)) }
  throw new Error(`timed out waiting for ${what}`)
}

async function setUp (t) {
  const testnet = await createTestnet(3)
  const net = () => ({ dht: new DHT({ bootstrap: testnet.bootstrap, host: '127.0.0.1' }) })
  const all = []
  t.after(async () => { for (const x of all) await x.stop().catch(() => {}); await testnet.destroy() })
  const person = async (name, more = {}) => { const d = new Drive({ dataDir: tmp(), apps: [docsApp], swarm: { ...net(), refreshMs: 500 }, lan: false, ...more }); all.push(d); d.on('error', () => {}); d.setProfile({ name }); await d.start(); return d }
  const box = async (more = {}) => { const b = new AlwaysOn({ dir: tmp(), name: 'Home', reads: false, swarm: net, lan: false, apps: [docsApp], ...more }); all.push(b); await b.start(); return b }
  const pair = (drive, b) => drive.pairAlwaysOn(b.showCode(), { swarm: net, lan: false, confirm: async () => true })
  return { person, box, pair }
}
// A file on disk of so many MB that nothing else is the same as.
const film = (name, mb) => { const file = path.join(tmp(), name); fs.writeFileSync(file, crypto.randomBytes(mb * MB)); return file }
const add = async (d, name, mb, folderId = null) => { const file = film(name, mb); const id = await d.upload(file, { folderId }); return { id, bytes: fs.readFileSync(file) } }
// (Limits in the app begin at 1 GB.)
const limit = (d, mb) => { d.policy.set({ limitBytes: mb * MB }); return d.uploads.room.tidy() }
const here = (d, id) => d.uploads.status(id).ready

test('near the limit, what’s not been opened for longest goes, once it’s all on the always-on computer, and comes back', async (t) => {
  const { person, box, pair } = await setUp(t)
  const pi = await box()
  const d = await person('Alice')
  const key = await pair(d, pi)
  const files = []
  for (const n of ['a', 'b', 'c', 'd']) files.push(await add(d, `${n}.mp4`, 3))
  const [a, b, c, e] = files
  // Opened: a last of all, then d, c, b.
  for (const [f, at] of [[b, 1], [c, 2], [e, 3], [a, 4]]) d._patch(f.id, { lastOpenedAt: at })
  await until(() => files.every((f) => d.sealedOn(f.id, key)), 'it all to be there')
  const { room } = d.uploads
  room.setPinned(b.id, true)

  assert.equal(await limit(d, 10), true)
  assert.deepEqual(files.map((f) => here(d, f.id)), [true, true, false, false], 'b is always kept, and a was opened last')
  assert.ok(room.used() <= 10 * MB * 0.8)
  assert.deepEqual([d.describe(c.id).upload.hold, d.describe(c.id).upload.movedTo], ['moved', 'Home'])
  assert.equal(room.status().moved.files, 2)

  // Opened, it's back, the same.
  d.setOpen(c.id, true)
  await until(() => here(d, c.id), 'it to come back')
  assert.deepEqual(d.uploads.read(c.id), c.bytes)
  assert.ok(room.used() <= 10 * MB)
  // While it's open it stays.
  assert.equal(await room.moveOff(c.id), 0)

  // Into a shared folder it gets new keys: it has to be here first.
  const team = await d.createSharedFolder('Team')
  assert.throws(() => d.moveFile(e.id, team), (err) => err.code === 'AWAY' && err.ids[0] === e.id)
  d.setOpen(c.id, false)
  await room.bringBack([e.id])
  d.moveFile(e.id, team)
  await until(() => d.sealedOn(e.id, key), 'it to be there under its new keys')
  await room.moveOff(e.id)
  assert.equal(here(d, e.id), false)
  // The computer can't be let go of while it alone has something.
  await assert.rejects(d.removeAlwaysOn(key), (err) => err.code === 'AWAY')
  assert.throws(() => d.setKept(team, key, null), (err) => err.code === 'AWAY')
  await room.bringBack([e.id])
  assert.deepEqual(d.uploads.read(e.id), e.bytes)
})

test('with no always-on computer nothing goes by itself: what doesn’t fit waits, and what’s chosen says what it means', async (t) => {
  const { person } = await setUp(t)
  let cleared = 0
  const d = await person('Alice', { clearTemp: async () => { cleared++; return 0 } })
  const bob = await person('Bob')
  const a = await add(d, 'a.mp4', 4)
  const b = await add(d, 'b.mp4', 4)
  await limit(d, 8.5)
  assert.deepEqual([here(d, a.id), here(d, b.id)], [true, true])
  assert.ok(cleared > 0, 'what can be made again went first')
  await assert.rejects(d.upload(film('c.mp4', 3)), (err) => err.code === 'NO_ROOM')
  assert.equal(d.uploads.room.status().level, 'full')
  // Words always fit.
  await d.create('docs', 'Still writing')

  // From somebody else: it waits.
  const theirs = await add(bob, 'theirs.jpg', 2)
  await d.join(bob.invite(theirs.id))
  await until(() => d.describe(theirs.id)?.upload?.hold === 'full', 'it to wait')
  assert.deepEqual(d.uploads.room.choices().map((c) => c.how), ['only', 'only'])
  await d.uploads.room.remove([a.id])
  assert.ok(!d.files.has(a.id))
  await until(() => here(d, theirs.id), 'it to arrive, now there’s room')
  assert.deepEqual(d.uploads.room.choices().find((c) => c.docId === theirs.id).how, 'other')
  assert.equal(d.uploads.room.status().level, 'ok')
  assert.ok(d.uploads.room.used() <= 8.5 * MB)
  assert.throws(() => d.uploads.room.setLimit(1000), /lowest limit/)
})

test('cut off at any moment, nothing is lost', async (t) => {
  const { person, box, pair } = await setUp(t)
  const pi = await box()
  const d = await person('Alice')
  const key = await pair(d, pi)
  await until(() => d.alwaysOn()[0].online, 'it to be there')
  const files = [await add(d, 'a.mp4', 2), await add(d, 'b.mp4', 2)]
  await d.uploads.room.tidy()
  d.policy.set({ limitBytes: 3 * MB }) // (more than there's room for, from the start)
  const everywhere = () => {
    for (const { id } of files) {
      const v = d.uploads._current(id)
      const store = d.relays._store(d.getDoc(id))
      for (const h of v.chunks) assert.ok(d.uploads.blobs.has(h) || fs.existsSync(path.join(pi.dir, 'relay', 'chunks', store.box, d.relays._chunkName(store, h))), 'a piece that’s nowhere')
    }
  }
  for (let i = 0; i < 25; i++) {
    const round = d.uploads.room.tidy()
    await new Promise((resolve) => setTimeout(resolve, (i * 37) % 160))
    d.relays.links.get(key)?.socket.destroy() // the line goes dead
    if (i === 10) { // changed while it's going
      const next = film('a.mp4', 1)
      d.policy.set({ limitBytes: 0 })
      await d.uploadVersion(files[0].id, next)
      files[0].bytes = fs.readFileSync(next)
      d.policy.set({ limitBytes: 3 * MB })
    }
    if (i === 15) { // one piece of it lost there: it isn't believed to be there
      const store = d.relays._store(d.getDoc(files[1].id))
      const dir = path.join(pi.dir, 'relay', 'chunks', store.box)
      if (here(d, files[1].id) && fs.existsSync(dir)) { const [one] = fs.readdirSync(dir); if (one) fs.rmSync(path.join(dir, one)) }
    }
    await round
    everywhere()
  }
  d.policy.set({ limitBytes: 0 })
  for (const f of files) {
    if (!here(d, f.id)) await d.uploads.room.bringBack([f.id])
    assert.deepEqual(d.uploads.read(f.id), f.bytes)
  }
})

test('commonplace’s own folders on disk let go of it too; a folder you chose doesn’t', async (t) => {
  const { person, box, pair } = await setUp(t)
  const pi = await box()
  const root = path.join(tmp(), 'commonplace')
  const d = await person('Alice', { filesRoot: root })
  const key = await pair(d, pi)
  const a = await add(d, 'a.mp4', 2)
  await d.openFolders.syncAll()
  const file = path.join(root, 'My Drive', 'a.mp4')
  await until(() => fs.existsSync(file), 'the file')
  await until(() => d.sealedOn(a.id, key), 'it to be there')
  assert.ok(d.uploads.room.used() >= 4 * MB, 'both copies count')
  assert.ok(await d.uploads.room.moveOff(a.id) > 0)
  assert.ok(!fs.existsSync(file))
  await d.openFolders.syncAll()
  assert.ok(!d.files.get(a.id).trashedAt, 'going off this computer isn’t deleting it')
  await d.uploads.room.bringBack([a.id])
  await d.openFolders.syncAll()
  assert.deepEqual(fs.readFileSync(file), a.bytes)

  const mine = tmp()
  const team = await d.createSharedFolder('Mine')
  await d.openFolders.close(team, { byChoice: true })
  await d.openFolder(team, mine)
  const b = await add(d, 'b.mp4', 2, team)
  await d.openFolders.syncAll()
  await until(() => d.sealedOn(b.id, key), 'that to be there')
  assert.equal(await d.uploads.room.moveOff(b.id), 0)
  assert.ok(here(d, b.id) && fs.existsSync(path.join(mine, 'b.mp4')))
})
