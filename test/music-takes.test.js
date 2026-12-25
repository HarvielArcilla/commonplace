import test from 'node:test'
import assert from 'node:assert/strict'
import * as Y from 'yjs'
import { addTrack, readSong, splitClip, trimClip } from '@commonplace/music/model'
import { chooseTake, readTakes, record } from '@commonplace/music/takes'
import { TPQ } from '@commonplace/music/time'

const S = 1e6
const setUp = () => { const doc = new Y.Doc(); return { doc, track: addTrack(doc, 'audio') } } // (120 bpm: a beat is half a second)
const clips = (doc) => readSong(doc).tracks[0].clips
const told = (doc) => clips(doc).map((c) => [c.source, c.start / TPQ, c.in / S, c.out / S])

test('going round a loop makes a take each time, in one recording', () => {
  const { doc, track } = setUp()
  // Four seconds round, begun 0.5 s into the recording.
  for (let i = 0; i < 3; i++) record(doc, track, { source: 'r', name: `Round ${i + 1}`, start: 8 * TPQ, in: (0.5 + i * 4) * S, out: (4.5 + i * 4) * S })
  assert.deepEqual(told(doc), [['r', 8, 8.5, 12.5]])
  const [c] = clips(doc)
  const takes = readTakes(doc, c.set)
  assert.deepEqual(takes.map((t) => [t.name, t.into / S]), [['Round 1', 0.5], ['Round 2', 4.5], ['Round 3', 8.5]])
  // The best of each: cut in two, the first half from the first time round.
  splitClip(doc, c.id, 12 * TPQ)
  chooseTake(doc, clips(doc)[0], takes[0].id)
  assert.deepEqual(told(doc), [['r', 8, 0.5, 2.5], ['r', 12, 10.5, 12.5]])
  // Trimmed, then another: the same place in it.
  trimClip(doc, clips(doc)[0].id, { start: 10 * TPQ })
  chooseTake(doc, clips(doc)[0], takes[1].id)
  assert.deepEqual(told(doc)[0], ['r', 10, 5.5, 6.5])
})

test('recorded over a part of a recording, only that part is the new one', () => {
  const { doc, track } = setUp()
  record(doc, track, { source: 'long', name: 'Long', start: 0, in: 0, out: 10 * S })
  record(doc, track, { source: 'fix', name: 'Fix', start: 8 * TPQ, in: 0.2 * S, out: 2.2 * S })
  assert.deepEqual(told(doc), [['long', 0, 0, 4], ['fix', 8, 0.2, 2.2], ['long', 12, 6, 10]])
  const [, fixed] = clips(doc)
  const [long, fix] = readTakes(doc, fixed.set)
  assert.equal(fix.into / S, -3.8)
  chooseTake(doc, fixed, long.id)
  assert.deepEqual(told(doc)[1], ['long', 8, 4, 6])
  // Asked for where it has nothing: what there is of it, or no change.
  assert.equal(chooseTake(doc, clips(doc)[0], fix.id), false)
  assert.deepEqual(told(doc)[0], ['long', 0, 0, 4])
  splitClip(doc, clips(doc)[0].id, 7 * TPQ)
  chooseTake(doc, clips(doc)[2], fix.id, () => 1.2 * S)
  assert.deepEqual(told(doc)[2], ['fix', 8, 0.2, 1.2])
  // Somewhere else on the track it's a clip of its own.
  record(doc, track, { source: 'other', name: 'Other', start: 40 * TPQ, in: 0, out: S })
  assert.equal(clips(doc).at(-1).set, null)
})

test('two people recording takes of the same place keep both', () => {
  const { doc: a, track } = setUp()
  record(a, track, { source: 'first', name: 'First', start: 0, in: 0, out: 4 * S })
  record(a, track, { source: 'second', name: 'Second', start: 0, in: 0, out: 4 * S })
  const b = new Y.Doc()
  Y.applyUpdate(b, Y.encodeStateAsUpdate(a))
  record(a, track, { source: 'maya', name: 'Maya', start: 0, in: 0, out: 4 * S })
  record(b, track, { source: 'tom', name: 'Tom', start: 0, in: 0, out: 4 * S })
  Y.applyUpdate(b, Y.encodeStateAsUpdate(a)); Y.applyUpdate(a, Y.encodeStateAsUpdate(b))
  assert.deepEqual(told(a), told(b))
  assert.equal(clips(a).length, 1)
  assert.deepEqual(readTakes(a, clips(a)[0].set).map((t) => t.source).sort(), ['first', 'maya', 'second', 'tom'])
})
