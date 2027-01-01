// A film plays while it arrives (Files.stream): what's being watched is
// fetched before the rest, going elsewhere in it changes that, and the
// whole of it still gets here.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { Ahead, BlobStore, CHUNK_SIZE, sha256 } from '@commonplace/core'
import { Files } from '../packages/drive/src/files.js'

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'cp-stream-'))
const tick = () => new Promise((resolve) => setImmediate(resolve))

test('who asked last comes first, and then the rest', () => {
  const a = new Ahead()
  a.at('one', 0)
  a.at('two', 90)
  assert.deepEqual([...a.first(100)].slice(0, 12), [90, 91, 92, 93, 94, 95, 96, 97, 98, 99, 0, 1])
  a.at('one', 50)
  assert.equal([...a.first(100)][0], 50)
  a.done('one')
  assert.equal([...a.first(100)][0], 90)
})

// Files, with the network in the test's hands.
function files (count) {
  const pieces = Array.from({ length: count }, () => crypto.randomBytes(CHUNK_SIZE))
  const all = Buffer.concat(pieces)
  const v = { id: 'v', size: all.length, sha256: sha256(all), chunks: pieces.map(sha256) }
  const f = Object.create(Files.prototype)
  const soonest = new Map()
  let pumps = 0
  Object.assign(f, { reading: new Map(), awaited: new Map(), blobs: new BlobStore(tmp()), _current: () => v, engine: { chunks: { soonest, pump: () => { pumps++ } } } })
  const arrives = (i) => { f.blobs.write(v.chunks[i], pieces[i]); f._arrived(v.chunks[i]) }
  const next = () => v.chunks.indexOf([...soonest.get('film')()].find((h) => !f.blobs.has(h)))
  return { f, all, arrives, next, soonest, pumps: () => pumps }
}

test('reading waits for each piece, and asks for it first', async () => {
  const { f, all, arrives, next, soonest, pumps } = files(40)
  const r = f.stream('film', CHUNK_SIZE * 10 + 5, CHUNK_SIZE * 12 + 9)
  assert.equal(r.size, all.length)
  const got = []
  const reading = (async () => { for await (const b of r.chunks()) got.push(b) })()
  while (got.length < 3) { await tick(); if (soonest.size) arrives(next()) }
  await reading
  assert.ok(Buffer.concat(got).equals(all.subarray(CHUNK_SIZE * 10 + 5, CHUNK_SIZE * 12 + 10)))
  assert.ok(pumps() >= 3)
  assert.equal(soonest.size, 0, 'nobody reads it any more')
})

test('gone elsewhere: the wait ends, and the new place is first', async () => {
  const { f, next, soonest, arrives } = files(40)
  const first = f.stream('film', 0)
  const a = first.chunks().next()
  await tick()
  const second = f.stream('film', CHUNK_SIZE * 30)
  const b = second.chunks().next()
  await tick()
  assert.equal(next(), 30)
  first.stop()
  assert.equal((await a).done, true)
  arrives(30)
  assert.equal((await b).value.length, CHUNK_SIZE)
  second.stop()
  assert.equal(f.awaited.size, 0)
  assert.ok(soonest.size <= 1)
})
