// An upload that's also a file in a folder on this computer is on the disk
// once (core/kept-files.js): verified, counted once, never mistaken for
// something else, and there again whenever it's needed.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { Drive } from '@commonplace/drive'
import { BlobStore, CHUNK_SIZE, sha256 } from '@commonplace/core'
import { codeApp } from '@commonplace/code'

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'cp-once-'))
const MB = 1024 ** 2
const chunksOf = (b) => { const out = []; for (let i = 0; i < b.length; i += CHUNK_SIZE) out.push(sha256(b.subarray(i, i + CHUNK_SIZE))); return out }
const versionOf = (b) => ({ sha256: sha256(b), size: b.length, chunks: chunksOf(b) })
const piecesIn = (dir) => fs.readdirSync(path.join(dir, 'blobs')).filter((n) => n.length === 2).flatMap((n) => fs.readdirSync(path.join(dir, 'blobs', n))).length

async function computer (t, { filesRoot = tmp(), dataDir = tmp() } = {}) {
  const drive = new Drive({ dataDir, filesRoot, storageKey: crypto.randomBytes(32), apps: [codeApp], swarm: false, transport: false, lan: false })
  await drive.start()
  t.after(() => drive.stop())
  const root = () => drive.openFolders.state[drive.indexId].root
  const round = async () => { await drive.openFolders.sync(drive.indexId); await drive.openFolders.syncAll() }
  return { drive, dataDir, root, round, whole: (id) => Buffer.concat([...drive.uploads.range(id).chunks()]) }
}

test('a file in the folder is kept once, and reads the same', async (t) => {
  const { drive, dataDir, root, round, whole } = await computer(t)
  const bytes = crypto.randomBytes(3 * MB + 77)
  const from = path.join(tmp(), 'film.mp4')
  fs.writeFileSync(from, bytes)
  const before = drive.uploads.room.used()
  const id = await drive.upload(from)
  await round(); await round()
  assert.ok(fs.readFileSync(path.join(root(), 'film.mp4')).equals(bytes))
  assert.equal(piecesIn(dataDir), 0, 'no pieces beside it')
  assert.ok(whole(id).equals(bytes))
  const used = drive.uploads.room.used() - before
  assert.ok(used >= bytes.length && used < bytes.length * 1.2, `counted once (${used})`)

  // The same after starting again.
  const again = new BlobStore(path.join(dataDir, 'blobs'))
  for (const h of chunksOf(bytes)) assert.ok(again.check(h))

  // Deleted from the folder: in the Trash, and whole when it's put back.
  fs.rmSync(path.join(root(), 'film.mp4'))
  await round(); await round()
  assert.ok(drive.files.get(id).trashedAt)
  assert.ok(piecesIn(dataDir) > 0, 'sealed pieces again')
  assert.equal(drive.uploads.blobs.kept.files.size, 0)
  drive.untrash(id)
  await round()
  assert.ok(fs.readFileSync(path.join(root(), 'film.mp4')).equals(bytes))
})

test('changed in place, it’s a new version, never taken for the old one', async (t) => {
  const { drive, root, round, whole } = await computer(t)
  const bytes = crypto.randomBytes(2 * MB)
  const from = path.join(tmp(), 'photo.psd')
  fs.writeFileSync(from, bytes)
  const id = await drive.upload(from)
  await round(); await round()
  const file = path.join(root(), 'photo.psd')
  const fd = fs.openSync(file, 'r+')
  fs.writeSync(fd, Buffer.from('changed'), 0, 7, 100)
  fs.closeSync(fd)
  const now = fs.readFileSync(file)
  const first = chunksOf(bytes)[0]
  const shared = drive.uploads.blobs
  if (shared.has(first)) assert.ok(!shared.check(first) || sha256(shared.read(first)) === first)
  await round(); await round()
  assert.ok(whole(id).equals(now))
  assert.equal(drive.uploads.status(id).versions, 2)
  assert.ok(drive.uploads.status(id).ready)
})

test('no longer kept as files: it’s all still here', async (t) => {
  const { drive, dataDir, root, round, whole } = await computer(t)
  const bytes = crypto.randomBytes(2 * MB)
  const from = path.join(tmp(), 'a.bin')
  fs.writeFileSync(from, bytes)
  const id = await drive.upload(from)
  await round(); await round()
  const where = root()
  await drive.openFolders.close(drive.indexId, { byChoice: true })
  await drive.openFolders.syncAll()
  assert.ok(whole(id).equals(bytes), where)
  assert.equal(piecesIn(dataDir), chunksOf(bytes).length)
})

test('two files that say the same: changing one leaves the other', async (t) => {
  const { drive, root, round, whole } = await computer(t)
  const bytes = crypto.randomBytes(2 * MB)
  const at = tmp()
  for (const n of ['one.bin', 'two.bin']) fs.writeFileSync(path.join(at, n), bytes)
  const one = await drive.upload(path.join(at, 'one.bin'))
  const two = await drive.upload(path.join(at, 'two.bin'))
  await round(); await round()
  const other = crypto.randomBytes(2 * MB)
  for (const [n, id, rest] of [['one.bin', one, two], ['two.bin', two, one]]) {
    fs.writeFileSync(path.join(root(), n), other)
    await round(); await round()
    assert.ok(whole(id).equals(other), n)
    assert.ok(whole(rest).equals(n === 'one.bin' ? bytes : other), 'the other one')
  }
})

test('pieces two files share, and files that aren’t what they should be', async () => {
  const dir = tmp()
  const store = new BlobStore(dir)
  const same = crypto.randomBytes(CHUNK_SIZE)
  const a = Buffer.concat([same, crypto.randomBytes(1000)])
  const b = Buffer.concat([same, same, crypto.randomBytes(2000)])
  const put = (n, x) => { const f = path.join(dir, n); fs.writeFileSync(f, x); return f }
  const [fa, fb] = [put('a', a), put('b', b)]
  assert.equal(await store.keepFile(fa, versionOf(a), { link: true }), false, 'its pieces were let go of')
  for (const x of [a, b]) for (let i = 0; i < x.length; i += CHUNK_SIZE) store.write(sha256(x.subarray(i, i + CHUNK_SIZE)), x.subarray(i, i + CHUNK_SIZE))
  assert.equal(await store.keepFile(fa, versionOf(b), { link: true }), false, 'not that file')
  assert.ok(await store.keepFile(fa, versionOf(a), { link: true }))
  assert.ok(await store.keepFile(fb, versionOf(b), { link: true }))
  const shared = sha256(same)
  // One is changed: the other still has it.
  fs.writeFileSync(fa, Buffer.alloc(a.length, 1))
  assert.ok(store.read(shared).equals(same))
  fs.writeFileSync(fb, Buffer.alloc(b.length, 1))
  assert.equal(store.whole(shared), null)
  assert.equal(store.check(shared), false)
  assert.equal(store.has(shared), false)
  for (const h of store.all()) store.remove(h)
  assert.equal(store.totalBytes(), 0)
  assert.deepEqual(fs.readdirSync(path.join(dir, 'files')), [])
})
