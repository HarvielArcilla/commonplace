import test from 'node:test'
import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { LightCopies } from '../apps/desktop/src/light-copies.js'

const setUp = (more = {}) => { const dir = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'light-')), 'light'); const key = randomBytes(32); return { dir, l: new LightCopies({ dir, key: () => key, ...more }) } }
const all = (r) => Buffer.concat([...r.chunks()])

test('a lighter copy reads back from anywhere, and isn’t readable on the disk', () => {
  const { dir, l } = setUp()
  const video = randomBytes(3 * 1024 * 1024 + 123)
  video.write('moov and the rest', 40)
  assert.equal(l.find('cpfile://upload/a/b.mp4?v=1'), null)
  const id = l.begin('cpfile://upload/a/b.mp4?v=1', video.length)
  // (Written out of order, the beginning again at the end.)
  l.write(id, 1000001, video.subarray(1000001))
  l.write(id, 0, Buffer.alloc(100, 7))
  l.write(id, 50, video.subarray(50, 1000001))
  l.write(id, 0, video.subarray(0, 50))
  assert.equal(l.find('cpfile://upload/a/b.mp4?v=1'), null)
  const copy = l.finish(id)
  assert.equal(l.find('cpfile://upload/a/b.mp4?v=1'), copy)
  assert.equal(l.find('cpfile://upload/a/b.mp4?v=2'), null)
  assert.ok(all(l.range(copy, 0, Infinity)).equals(video))
  for (const [a, b] of [[0, 0], [15, 16], [17, 5000], [1048575, 1048577], [2000003, 3000000], [video.length - 3, Infinity]]) assert.ok(all(l.range(copy, a, b)).equals(video.subarray(a, b + 1)), `${a}-${b}`)
  assert.equal(l.range(copy, 0, 0).size, video.length)
  assert.ok(!fs.readFileSync(path.join(dir, copy)).includes('moov'))
  assert.equal(l.range('../../etc/passwd', 0, 1), null)
  fs.rmSync(path.dirname(dir), { recursive: true, force: true })
})

test('the ones used longest ago go first, and what was half made', () => {
  const { dir, l } = setUp({ most: 2500 })
  const make = (src) => { const id = l.begin(src, 1000); l.write(id, 0, randomBytes(1000)); return l.finish(id) }
  const old = (id, days) => { const t = new Date(Date.now() - days * 864e5); fs.utimesSync(path.join(dir, id), t, t) }
  old(make('a'), 3); old(make('b'), 2)
  fs.writeFileSync(path.join(dir, 'left.part'), 'x')
  l.find('a') // (used now)
  const half = l.begin('d', 1000)
  assert.deepEqual([l.find('a') != null, l.find('b') != null], [true, false])
  assert.ok(!fs.existsSync(path.join(dir, 'left.part')))
  l.cancel(half)
  assert.throws(() => l.write(half, 0, Buffer.alloc(1)))
  assert.equal(fs.readdirSync(dir).length, 1)
  fs.rmSync(path.dirname(dir), { recursive: true, force: true })
})
