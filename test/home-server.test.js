// The home server (drive/src/parts/home.js, whether.js; proofs/Room.lean):
// one of my own computers that keeps everything, and what the others may let
// go of because of it.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import createTestnet from 'hyperdht/testnet.js'
import DHT from 'hyperdht'
import * as Y from 'yjs'
import { newMeetingCode } from '@commonplace/core'
import { Drive, sendDrive, receiveDrive, newRecoveryKey } from '@commonplace/drive'
import { docsApp, CONTENT_FIELD } from '@commonplace/docs'
import { AlwaysOn } from '@commonplace/server'

const MB = 1024 ** 2
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'cp-home-'))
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
  const open = async (deviceName, dataDir = tmp(), name = null) => { const d = new Drive({ dataDir, apps: [docsApp], swarm: { ...net(), refreshMs: 500 }, lan: false, deviceName }); all.push(d); d.on('error', () => {}); if (name) d.setProfile({ name }); await d.start(); return d }
  // Another computer of theirs, linked as the app does it.
  const link = async (drive, deviceName) => {
    const code = newMeetingCode()
    const dataDir = tmp()
    await Promise.all([sendDrive({ code, drive, swarm: net, lan: false, confirm: async () => true }), receiveDrive({ code, dataDir, isEmpty: () => true, swarm: net, lan: false, confirm: async () => true })])
    const other = await open(deviceName, dataDir)
    await until(() => drive.devices().some((d) => d.name === deviceName && d.online), `${deviceName} to connect`)
    return other
  }
  const box = async () => { const b = new AlwaysOn({ dir: tmp(), name: 'Pi', reads: false, swarm: net, lan: false, apps: [docsApp] }); all.push(b); await b.start(); return b }
  const pair = (drive, b) => drive.pairAlwaysOn(b.showCode(), { swarm: net, lan: false, confirm: async () => true })
  return { open, link, box, pair }
}
const film = (name, mb) => { const file = path.join(tmp(), name); fs.writeFileSync(file, crypto.randomBytes(Math.round(mb * MB))); return file }
const add = async (d, name, mb, folderId = null) => { const file = film(name, mb); return { id: await d.upload(file, { folderId }), bytes: fs.readFileSync(file) } }
const here = (d, id) => Boolean(d.files.get(id)) && d.uploads.status(id).ready
const hold = (d, id) => d.files.get(id) && d.uploads.status(id).hold
// (Limits in the app begin at 1 GB.)
const limit = (d, mb) => { d.policy.set({ limitBytes: mb * MB }); return d.uploads.room.tidy() }
const pieces = (d, id) => d.uploads._current(id).chunks
const spoil = (d, hash) => { const p = d.uploads.blobs._path(hash); const b = fs.readFileSync(p); b[b.length - 5] ^= 1; fs.writeFileSync(p, b) }

test('what’s added on one of my computers gets to the home server by itself, whatever its size', async (t) => {
  const { open, link } = await setUp(t)
  const laptop = await open('Laptop', tmp(), 'Alice')
  const studio = await link(laptop, 'Studio')
  studio.setHomeServer(true)
  await until(() => laptop.homes()[0]?.online, 'the laptop to hear of it')
  assert.deepEqual([laptop.homes()[0].name, studio.homes(), studio.isHome, laptop.isHome], ['Studio', [], true, false])

  // Bigger than what's taken from others by itself, and than what's taken at all.
  studio.policy.set({ autoBytes: MB, maxFileBytes: 2 * MB, dailyBytes: 0 })
  const big = await add(laptop, 'film.mp4', 5)
  await until(() => here(studio, big.id), 'the film to get there')
  assert.deepEqual(studio.uploads.read(big.id), big.bytes)

  // It's called what I call it, on every one of my computers.
  laptop.nameDevice(laptop.homes()[0].id, 'Attic')
  await until(() => studio.devices().some((d) => d.thisComputer && d.name === 'Attic'), 'its name')
  assert.equal(laptop.homes()[0].name, 'Attic')

  // Someone else's file still has the home server's limits, until one of my
  // own computers has taken it.
  const bob = await open('Bob’s', tmp(), 'Bob')
  const theirs = await add(bob, 'theirs.mp4', 5)
  await laptop.join(bob.invite(theirs.id, 'editor'))
  await until(() => hold(studio, theirs.id) === 'limit', 'it to wait')
  laptop.uploads.approve(theirs.id)
  await until(() => here(laptop, theirs.id) && here(studio, theirs.id), 'it to be taken there too')
})

test('a computer with a limit lets go of what the home server has, and gets it back when it’s opened', async (t) => {
  const { open, link } = await setUp(t)
  const laptop = await open('Laptop', tmp(), 'Alice')
  const studio = await link(laptop, 'Studio')
  studio.setHomeServer(true)
  const files = []
  for (const n of ['a', 'b', 'c', 'd']) files.push(await add(laptop, `${n}.mp4`, 3))
  const doc = await laptop.create('docs', 'Notes')
  for (const [i, f] of files.entries()) laptop._patch(f.id, { lastOpenedAt: i + 1 })
  await until(() => laptop.homes()[0]?.online && files.every((f) => here(studio, f.id)), 'it all to be there')
  await limit(laptop, 9)
  assert.deepEqual(files.map((f) => here(laptop, f.id)), [false, false, true, true])
  assert.deepEqual([hold(laptop, files[0].id), laptop.uploads.status(files[0].id).movedTo], ['moved', 'Studio'])
  assert.ok(laptop.getDoc(doc))
  await until(() => studio.homeStatus().counting[0]?.files === 2, 'the home server to hear how many')

  laptop.setOpen(files[0].id, true)
  await until(() => here(laptop, files[0].id), 'it to come back')
  assert.deepEqual(laptop.uploads.read(files[0].id), files[0].bytes)

  // Something big added at home is listed on the laptop, and stays there.
  const big = await add(studio, 'big.mp4', 12)
  await until(() => hold(laptop, big.id) === 'moved', 'it to be listed')
  // What’s always kept here comes, however big.
  const trip = laptop.createFolder('Trip')
  await until(() => studio.listFolders().some((f) => f.id === trip), 'the folder')
  laptop.uploads.room.setPinned(trip, true)
  await limit(laptop, 40)
  const map = await add(studio, 'map.mp4', 11, trip)
  await until(() => here(laptop, map.id), 'it to come')
  assert.equal(await laptop.uploads.room.moveOff(map.id) > 0, true)
  laptop.uploads.bring(map.id)

  // The home server itself never lets go of anything, whatever its limit was.
  await limit(studio, 5)
  assert.ok(files.every((f) => here(studio, f.id)))
})

test('a home server that’s damaged, out of date, out of reach or not one isn’t counted on', async (t) => {
  const { open, link } = await setUp(t)
  const laptop = await open('Laptop', tmp(), 'Alice')
  const studio = await link(laptop, 'Studio')
  const f = await add(laptop, 'a.mp4', 3)
  await until(() => here(studio, f.id), 'it to be there')
  const { room } = laptop.uploads
  // A computer that merely has it.
  assert.equal(await room.moveOff(f.id), 0)
  studio.setHomeServer(true)
  await until(() => laptop.homes()[0]?.online, 'the laptop to hear of it')

  // A piece on its disk has gone bad: it finds out, says no, and gets it again.
  spoil(studio, pieces(laptop, f.id)[4])
  assert.equal(await room.moveOff(f.id), 0)
  assert.ok(here(laptop, f.id))
  await until(() => here(studio, f.id), 'the piece to be fetched again')
  // A piece that's gone.
  fs.rmSync(studio.uploads.blobs._path(pieces(laptop, f.id)[2]))
  assert.equal(await room.moveOff(f.id), 0)
  await until(() => here(studio, f.id), 'that one too')

  // It has the version before.
  const has = studio.uploads._decide
  studio.uploads._decide = () => {}
  await laptop.uploads.uploadVersion(f.id, film('a.mp4', 3))
  assert.equal(await room.moveOff(f.id), 0)
  studio.uploads._decide = has
  studio.uploads.decideAll()
  await until(() => here(studio, f.id), 'the new version')

  // Full.
  studio.policy.set({ keepFreeBytes: 1024 ** 4 })
  const more = await add(laptop, 'more.mp4', 1)
  await until(() => hold(studio, more.id) === 'space', 'it to have no room')
  studio.uploads.decideAll()
  await until(() => laptop.homes()[0]?.full, 'the laptop to be told')
  assert.equal(await room.moveOff(more.id), 0)

  assert.ok(await room.moveOff(f.id) > 0, 'and once it has it all, it is')
  await studio.stop()
  await until(() => !laptop.homes()[0].online, 'it to be off')
  assert.equal(await room.moveOff(more.id), 0)
  assert.ok(here(laptop, more.id))
})

test('two computers letting go of the same files at once, with the line cut now and then, lose nothing', async (t) => {
  const { open, link } = await setUp(t)
  const laptop = await open('Laptop', tmp(), 'Alice')
  const studio = await link(laptop, 'Studio')
  const tablet = await link(laptop, 'Tablet')
  studio.setHomeServer(true)
  const files = []
  for (let i = 0; i < 8; i++) files.push(await add([laptop, tablet][i % 2], `${i}.mp4`, 1.5))
  await until(() => laptop.homes().length && tablet.homes().length, 'both to hear of it')
  const cut = setInterval(() => { for (const d of [laptop, tablet, studio]) for (const s of d.transport.swarm.connections) if (Math.random() < 0.3) s.destroy() }, 700)
  for (let round = 0; round < 6; round++) {
    await Promise.all([limit(laptop, 5), limit(tablet, 5)])
    for (const f of files) {
      const v = [laptop, tablet, studio].map((d) => d.files.get(f.id) && d.uploads._current(f.id)).find(Boolean)
      for (const h of v.chunks) assert.ok([laptop, tablet, studio].some((d) => d.uploads.blobs.whole(h)), 'every piece is somewhere, undamaged')
    }
    const f = files[round]
    laptop.setOpen(f.id, true); tablet.setOpen(files[7 - round].id, true)
    await new Promise((resolve) => setTimeout(resolve, 400))
    laptop.setOpen(f.id, false); tablet.setOpen(files[7 - round].id, false)
  }
  clearInterval(cut)
  await until(() => files.every((f) => here(studio, f.id)), 'the home server to have everything', 60000)
  for (const f of files) assert.deepEqual(studio.uploads.read(f.id), f.bytes)
})

test('turning it off, on again and somewhere else keeps every file, and takes nothing back that isn’t needed', async (t) => {
  const { open, link } = await setUp(t)
  const laptop = await open('Laptop', tmp(), 'Alice')
  const studio = await link(laptop, 'Studio')
  studio.setHomeServer(true)
  const files = [await add(laptop, 'a.mp4', 3), await add(laptop, 'b.mp4', 3)]
  await until(() => laptop.homes()[0]?.online && files.every((f) => here(studio, f.id)), 'it all to be there')
  await limit(laptop, 4)
  assert.ok(files.some((f) => !here(laptop, f.id)))

  // Off: its files stay, and are the laptop's again as far as there's room.
  studio.setHomeServer(false)
  await until(() => !laptop.homes().length, 'the laptop to hear')
  assert.ok(files.every((f) => here(studio, f.id)))
  laptop.policy.set({ limitBytes: 0 })
  await laptop.uploads.room.tidy()
  await until(() => files.every((f) => here(laptop, f.id)), 'them to come back')

  // Another one in its place.
  studio.setHomeServer(true)
  await until(() => laptop.homes().length, 'the laptop to hear')
  laptop.setHomeServer(true)
  await until(() => studio.homes()[0]?.name === 'Laptop' && !studio.isHome, 'there to be one')
})

test('a home server that may have the only copy isn’t taken off the list without saying so', async (t) => {
  const { open, link } = await setUp(t)
  const laptop = await open('Laptop', tmp(), 'Alice')
  const studio = await link(laptop, 'Studio')
  studio.setHomeServer(true)
  const f = await add(laptop, 'a.mp4', 3)
  await until(() => laptop.homes()[0]?.online && here(studio, f.id), 'it to be there')
  assert.ok(await laptop.uploads.room.moveOff(f.id) > 0)
  const { id } = laptop.homes()[0]
  // (Also when it has only just stopped being it.)
  studio.setHomeServer(false)
  await until(() => !laptop.homes().length, 'the laptop to hear')
  assert.equal(laptop.onlyOn(id).length, here(laptop, f.id) ? 0 : 1)
  studio.setHomeServer(true)
  await until(() => laptop.homes().length, 'the laptop to hear')
  if (here(laptop, f.id)) await until(async () => await laptop.uploads.room.moveOff(f.id) > 0, 'it to go again')
  assert.throws(() => laptop.removeComputer(id), (err) => err.code === 'AWAY' && err.ids[0] === f.id && /only copy of 1 file/.test(err.message))
  // Lost or stolen, it's taken off all the same.
  laptop.protect(newRecoveryKey())
  await until(() => laptop.devices().every((d) => d.status === 'confirmed'), 'protection')
  laptop.removeComputer(id, { anyway: true })
  assert.deepEqual(laptop.homes(), [])
  laptop.uploads.room.setPinned(f.id, true)
})

test('people get in and edit through it while my laptop is off', async (t) => {
  const { open, link } = await setUp(t)
  const dir = tmp()
  let laptop = await open('Laptop', dir, 'Alice')
  const studio = await link(laptop, 'Studio')
  studio.setHomeServer(true)
  const team = await laptop.createSharedFolder('Team')
  const plan = await laptop.create('docs', 'Plan', { folderId: team })
  const film = await add(laptop, 'film.mp4', 12, team)
  await until(() => here(studio, film.id) && studio.getDoc(plan), 'it all to be there')
  const invite = laptop.invite(team, 'editor')
  await until(() => studio.engine.status(team)?.devices?.length, 'the folder to be in step')
  await new Promise((resolve) => setTimeout(resolve, 1000))
  await laptop.stop()
  const sam = await open('Sam’s', tmp(), 'Sam')
  await sam.join(invite)
  await until(() => sam.getDoc(plan)?.meta.get('title') === 'Plan', 'Sam to be let in')
  sam.getDoc(plan).ydoc.transact(() => { const p = new Y.XmlElement('paragraph'); p.insert(0, [new Y.XmlText('From Sam')]); sam.getDoc(plan).ydoc.getXmlFragment(CONTENT_FIELD).insert(0, [p]) }, 'renderer')
  await until(() => /From Sam/.test(docsApp.preview(studio.getDoc(plan).ydoc)), 'the edit to get there')
  await sam.stop()
  laptop = await open('Laptop', dir)
  await until(() => /From Sam/.test(docsApp.preview(laptop.getDoc(plan).ydoc)), 'the edit to reach the laptop')
})

test('a relay whose disk went bad isn’t counted on either, and is given the piece again', async (t) => {
  const { open, box, pair } = await setUp(t)
  const pi = await box()
  const d = await open('Laptop', tmp(), 'Alice')
  const key = await pair(d, pi)
  const f = await add(d, 'a.mp4', 2)
  await until(() => d.sealedOn(f.id, key), 'it to be there')
  const chunks = path.join(pi.relay.dir, 'chunks')
  const file = fs.readdirSync(chunks).flatMap((b) => fs.readdirSync(path.join(chunks, b)).map((n) => path.join(chunks, b, n)))[3]
  const bytes = fs.readFileSync(file)
  bytes[100] ^= 1
  fs.writeFileSync(file, bytes)
  assert.equal(await d.uploads.room.moveOff(f.id), 0)
  await until(() => d.sealedOn(f.id, key), 'the piece to be given again')
  assert.ok(await d.uploads.room.moveOff(f.id) > 0)
  await d.uploads.room.bringBack([f.id])
  assert.deepEqual(d.uploads.read(f.id), f.bytes)
})

test('a computer that meets only always-on ones still meets the home server, also once that has started again', async (t) => {
  const { open, link } = await setUp(t)
  const laptop = await open('Laptop', tmp(), 'Alice')
  const dir = tmp()
  let studio = await link(laptop, 'Studio')
  fs.cpSync(studio.dataDir, dir, { recursive: true })
  await studio.stop()
  studio = await open('Studio', dir)
  studio.setHomeServer(true)
  await until(() => laptop.homes()[0]?.online, 'the laptop to hear of it')
  await laptop.setNetwork({ relaysOnly: true })
  const bob = await open('Bob’s', tmp(), 'Bob')
  const plan = await laptop.create('docs', 'Plan')
  await studio.stop()
  studio = await open('Studio', dir)
  await until(() => studio.files.has(plan), 'them to meet again')
  // Bob gets it from the home server, and never meets the laptop.
  await bob.join(laptop.invite(plan, 'editor'))
  await until(() => bob.getDoc(plan)?.meta.get('title') === 'Plan', 'Bob to have it')
  assert.equal(laptop.transport.peerCount, 1)
})

test('two computers taking a version of a file at once, and an entry changed on both, still get it to the home server', async (t) => {
  const { open, link } = await setUp(t)
  const laptop = await open('Laptop', tmp(), 'Alice')
  const studio = await link(laptop, 'Studio')
  studio.setHomeServer(true)
  studio.policy.set({ autoBytes: 0 })
  await until(() => laptop.homes()[0]?.online, 'the laptop to hear of it')
  const f = await add(laptop, 'a.mp4', 1)
  // (Whoever writes the entry last wins all of it: what one says may go.)
  studio._patch(f.id, { starred: true, have: undefined })
  laptop.uploads.decideAll()
  await until(() => here(studio, f.id), 'it to be there')
})

test('a relay from before pieces were checked goes on passing them on, and is given them again before it’s counted on', async (t) => {
  const { open, box, pair } = await setUp(t)
  const pi = await box()
  const d = await open('Laptop', tmp(), 'Alice')
  const key = await pair(d, pi)
  const f = await add(d, 'a.mp4', 2)
  await until(() => d.sealedOn(f.id, key), 'it to be there')
  const chunks = path.join(pi.relay.dir, 'chunks')
  for (const b of fs.readdirSync(chunks)) for (const n of fs.readdirSync(path.join(chunks, b))) { const p = path.join(chunks, b, n); fs.writeFileSync(p, fs.readFileSync(p).subarray(0, -32)) }
  d.uploads.removeCopy(f.id)
  d.uploads.approve(f.id)
  await until(() => here(d, f.id), 'it to come from there')
  assert.deepEqual(d.uploads.read(f.id), f.bytes)
  assert.equal(await d.uploads.room.moveOff(f.id), 0)
  await until(async () => await d.uploads.room.moveOff(f.id) > 0, 'it to be given again')
})

const readAll = async (parts) => { const out = []; for await (const b of parts) out.push(b); return Buffer.concat(out) }

test('folders chosen at the home server open from my other computers, and nothing else does', async (t) => {
  const { open, link } = await setUp(t)
  const laptop = await open('Laptop', tmp(), 'Alice')
  const studio = await link(laptop, 'Studio')
  const disk = tmp()
  const downloads = path.join(disk, 'Downloads')
  fs.mkdirSync(path.join(downloads, 'Trip'), { recursive: true })
  fs.mkdirSync(path.join(downloads, '.ssh'))
  const bytes = crypto.randomBytes(Math.round(5.3 * MB))
  fs.writeFileSync(path.join(downloads, 'Trip', 'film.mp4'), bytes)
  fs.writeFileSync(path.join(downloads, 'empty.txt'), '')
  fs.writeFileSync(path.join(downloads, '.ssh', 'id'), 'secret')
  fs.writeFileSync(path.join(disk, 'private.txt'), 'secret')
  fs.symlinkSync(path.join(disk, 'private.txt'), path.join(downloads, 'way out.txt'))

  // Only a home server has any.
  studio.far.offer(downloads)
  studio.setHomeServer(true)
  await until(() => laptop.far.folders().length === 1, 'the folder to be listed')
  const [f] = laptop.far.folders()
  assert.deepEqual([f.name, f.computer, f.online], ['Downloads', 'Studio', true])

  const { entries } = await laptop.far.list(f.device, f.root, '')
  assert.deepEqual(entries.map((e) => e.name), ['Trip', 'empty.txt', 'way out.txt'])
  const st = await laptop.far.stat(f.device, f.root, 'Trip/film.mp4')
  assert.equal(st.size, bytes.length)
  const film = { mtime: st.mtime, size: st.size }
  assert.ok((await readAll(laptop.far.read(f.device, f.root, 'Trip/film.mp4', film))).equals(bytes))
  assert.ok((await readAll(laptop.far.read(f.device, f.root, 'Trip/film.mp4', film, MB + 3, 2 * MB))).equals(bytes.subarray(MB + 3, 2 * MB + 1)))
  const none = await laptop.far.stat(f.device, f.root, 'empty.txt')
  assert.equal((await readAll(laptop.far.read(f.device, f.root, 'empty.txt', none))).length, 0)

  // Nothing outside it, by any name.
  for (const rel of ['../private.txt', '.ssh/id', 'way out.txt', 'Trip/../../private.txt', '..\\private.txt']) {
    await assert.rejects(laptop.far.stat(f.device, f.root, rel), undefined, rel)
    await assert.rejects(readAll(laptop.far.read(f.device, f.root, rel, { mtime: 1, size: 6 })), undefined, rel)
  }
  await assert.rejects(laptop.far.list(f.device, 'somewhere', ''))

  // Changed halfway: an error, never half of each.
  fs.appendFileSync(path.join(downloads, 'Trip', 'film.mp4'), 'more')
  await assert.rejects(readAll(laptop.far.read(f.device, f.root, 'Trip/film.mp4', film)), /changed/)

  // Put into my Drive there, it gets here like any file.
  const id = await laptop.far.copy(f.device, f.root, 'Trip/film.mp4')
  await until(() => here(laptop, id), 'the copy')
  assert.equal(laptop.uploads.read(id).length, bytes.length + 4)

  // Not chosen any more, or not the home server any more.
  studio.far.stopOffering(f.root)
  await until(() => !laptop.far.folders().length, 'it to go from the list')
  await assert.rejects(laptop.far.list(f.device, f.root, ''))
  studio.far.offer(downloads)
  await until(() => laptop.far.folders().length === 1, 'it again')
  studio.setHomeServer(false)
  await until(() => !laptop.far.folders().length, 'none')
  await assert.rejects(laptop.far.list(f.device, f.root, ''), /isn’t your home server/)
})

test('a home server’s folders are for my own computers only, and say so when it’s off', async (t) => {
  const { open, link } = await setUp(t)
  const laptop = await open('Laptop', tmp(), 'Alice')
  const studio = await link(laptop, 'Studio')
  const folder = tmp()
  fs.writeFileSync(path.join(folder, 'a.txt'), 'a')
  studio.far.offer(folder)
  studio.setHomeServer(true)
  await until(() => laptop.far.folders().length === 1, 'the folder')
  const [f] = laptop.far.folders()

  // Someone in a file with us gets nothing through it.
  const bob = await open('Bob’s', tmp(), 'Bob')
  const doc = await laptop.create('docs', 'Together')
  await bob.join(laptop.invite(doc, 'editor'))
  await until(() => bob.engine.status(doc)?.peers.length, 'Bob to be in it')
  const heard = []
  for (const d of [laptop, studio, bob]) d.engine.on('mine', (...a) => heard.push(a))
  assert.equal(bob.engine.toMine(doc, Buffer.from('x')), 0)
  assert.deepEqual(heard, [])

  await studio.stop()
  await until(() => !laptop.homes()[0].online, 'it to go off')
  assert.equal(laptop.far.folders()[0].online, false)
  await assert.rejects(laptop.far.list(f.device, f.root, ''), /Studio can’t be reached/)
})
