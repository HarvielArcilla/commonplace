import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import * as Y from 'yjs'
import { VideoSaves } from '../apps/desktop/src/video-save.js'
import { LocalFolders } from '@commonplace/drive/local-folders'
import { CUTOUTS, addCutout, covered, cutAt, readCutouts, removeCutout, unpack } from '@commonplace/video/cutout'
import {
  readClips, readTitles, readSounds, lengthOf, showingAt, loudnessAt, splitAt, trimClip, setClip, moveClip, removeClip, addClip,
  addTitle, addSound, setSound, setTitle, readOvers, addOver, setOver, freezeAt, setKey, removeKey, readKeys, nowOf, movedAt, KEYS, TRANSITIONS, setCaptions, readCaptions, setCaption, viewAt, frameSize, setFrame, readFrame, isEdited, resetAll, lookOf, SECOND, FIRST
} from '@commonplace/video/model'
import { setAdjust, readAdjust } from '@commonplace/photos/model'
import { talkIn, PEAKS } from '@commonplace/video/talk'
import { parseSubtitles, writeSrt } from '@commonplace/formats/subtitles'
import { atRate, atSpeed, mix, toned } from '@commonplace/video/sound'

const S = SECOND
const LONG = 20 * S
const spans = (doc) => readClips(doc, LONG).map((c) => [c.in / S, c.out / S, c.start / S])

test('a video is one clip until it is cut; cutting, trimming and moving', () => {
  const doc = new Y.Doc()
  assert.deepEqual(spans(doc), [[0, 20, 0]])
  assert.equal(isEdited(doc), false)
  setAdjust(lookOf(doc, FIRST), 'exposure', 1)
  const b = splitAt(doc, LONG, 5 * S)
  const c = splitAt(doc, LONG, 12 * S)
  assert.deepEqual(spans(doc), [[0, 5, 0], [5, 12, 5], [12, 20, 12]])
  assert.equal(readAdjust(lookOf(doc, c)).exposure, 1, 'a cut keeps the color on both sides')
  assert.equal(splitAt(doc, LONG, 5 * S), null, 'nothing to cut at a cut')
  trimClip(doc, LONG, b, { from: 6 * S, to: 10 * S }, LONG)
  assert.deepEqual(spans(doc), [[0, 5, 0], [6, 10, 5], [12, 20, 9]])
  moveClip(doc, LONG, c, FIRST)
  assert.deepEqual(spans(doc), [[12, 20, 0], [0, 5, 8], [6, 10, 13]])
  moveClip(doc, LONG, c, null)
  setClip(doc, LONG, b, { speed: 2 })
  assert.deepEqual(spans(doc), [[0, 5, 0], [6, 10, 5], [12, 20, 7]])
  assert.ok(removeClip(doc, LONG, FIRST))
  assert.deepEqual(spans(doc), [[6, 10, 0], [12, 20, 2]])
  removeClip(doc, LONG, b)
  assert.equal(removeClip(doc, LONG, c), false, 'the last one stays')
  resetAll(doc, LONG)
  assert.deepEqual(spans(doc), [[0, 20, 0]])
  assert.equal(isEdited(doc), false)
})

test('many moves between the same two clips never run out of room', () => {
  const doc = new Y.Doc()
  const b = splitAt(doc, LONG, 5 * S)
  const c = splitAt(doc, LONG, 12 * S)
  for (let i = 0; i < 300; i++) { moveClip(doc, LONG, c, b); moveClip(doc, LONG, b, c) }
  assert.deepEqual(readClips(doc, LONG).map((x) => x.id), [FIRST, b, c])
})

test('titles stay with their picture; sounds stay where they are', () => {
  const doc = new Y.Doc()
  const b = splitAt(doc, LONG, 5 * S)
  const on = addTitle(doc, { text: 'Hello', start: 7 * S, end: 9 * S })
  const off = addTitle(doc, { text: 'Gone', start: 1 * S, end: 2 * S })
  addSound(doc, { source: 'x', start: 3 * S, in: 0, out: 4 * S })
  removeClip(doc, LONG, FIRST)
  assert.deepEqual(readTitles(doc).map((t) => [t.id, t.start / S, t.end / S]), [[on, 2, 4]])
  setTitle(doc, off, { text: 'late' })
  assert.equal(readTitles(doc).length, 1, 'changing what was taken out doesn’t bring it back')
  setClip(doc, LONG, b, { speed: 2 })
  assert.deepEqual(readTitles(doc).map((t) => t.start / S), [1])
  assert.equal(readSounds(doc)[0].start, 3 * S)
})

test('two people editing at once: both changes stay', () => {
  const [a, b] = [new Y.Doc(), new Y.Doc()]
  trimClip(a, LONG, FIRST, { from: 2 * S })
  setClip(b, LONG, FIRST, { volume: 0.5 })
  const swap = () => { Y.applyUpdate(a, Y.encodeStateAsUpdate(b)); Y.applyUpdate(b, Y.encodeStateAsUpdate(a)) }
  swap()
  assert.deepEqual(readClips(a, LONG), readClips(b, LONG))
  assert.deepEqual([readClips(a, LONG)[0].in, readClips(a, LONG)[0].volume], [2 * S, 0.5])
  // One takes a clip out while the other trims it: it's out.
  const id = splitAt(a, LONG, 8 * S)
  swap()
  removeClip(a, LONG, id)
  trimClip(b, LONG, id, { to: 15 * S }, LONG)
  swap()
  assert.deepEqual(readClips(a, LONG), readClips(b, LONG))
  assert.equal(readClips(a, LONG).length, 1)
})

test('dissolves overlap, fades go to black, and what is heard follows', () => {
  const doc = new Y.Doc()
  const b = splitAt(doc, LONG, 10 * S)
  setClip(doc, LONG, b, { dissolve: 2 * S, fadeOut: S })
  const clips = readClips(doc, LONG)
  assert.equal(lengthOf(clips), 18 * S)
  const mid = showingAt(clips, 9 * S)
  assert.deepEqual(mid.map((x) => [x.from / S, x.over]), [[9, 1], [11, 0.5]])
  assert.equal(loudnessAt(clips[0], 9 * S, clips[1]) + loudnessAt(clips[1], 9 * S), 1)
  assert.equal(showingAt(clips, 17.5 * S)[0].light, 0.5)
  assert.equal(showingAt(clips, 99 * S).length, 1, 'past the end, the last picture')
  addClip(doc, LONG, { source: 'p', name: 'Photo', kind: 'picture', length: 4 * S }, FIRST)
  assert.deepEqual(readClips(doc, LONG).map((c) => c.kind), ['video', 'picture', 'video'])
})

test('the finished size', () => {
  assert.deepEqual(frameSize({ shape: 'own', size: 0 }, 1921, 1081), { width: 1922, height: 1082 })
  assert.deepEqual(frameSize({ shape: '9:16', size: 0 }, 1920, 1080), { width: 1080, height: 1920 })
  assert.deepEqual(frameSize({ shape: '1:1', size: 720 }, 3840, 2160), { width: 720, height: 720 })
  assert.deepEqual(frameSize({ shape: 'own', size: 1080 }, 640, 480), { width: 640, height: 480 })
  assert.deepEqual(frameSize({ shape: '2.39:1', size: 0 }, 1920, 1080), { width: 1920, height: 804 })
  assert.deepEqual(frameSize({ shape: '1080:1350', size: 0 }, 1920, 1080), { width: 1080, height: 1350 })
  assert.deepEqual(frameSize({ shape: '1:2', size: 0 }, 1080, 1920), { width: 960, height: 1920 })
  const doc = new Y.Doc()
  setFrame(doc, { shape: '1.85:1', size: 2160 })
  assert.deepEqual(readFrame(doc), { shape: '1.85:1', size: 2160 })
  setFrame(doc, { shape: '0:9', size: 3 })
  assert.deepEqual(readFrame(doc), { shape: 'own', size: 0 }, 'no shape at all: as filmed')
})

// A steady tone, in uneven pieces.
const RATE = 48000
async function * tone (hz, seconds, rate) {
  const n = Math.round(seconds * rate)
  for (let at = 0, k = 700; at < n; at += k, k = 300 + ((k * 7) % 1900)) {
    const l = Float32Array.from({ length: Math.min(k, n - at) }, (_, i) => Math.sin((2 * Math.PI * hz * (at + i)) / rate) * 0.5)
    yield [l, l.slice()]
  }
}
async function whole (pieces) { const all = []; for await (const [l] of pieces) all.push(...l); return Float32Array.from(all) }
// (By how often it crosses nothing.)
const pitch = (x, rate) => { let n = 0; for (let i = 1; i < x.length; i++) if (x[i - 1] < 0 && x[i] >= 0) n++; return n / (x.length / rate) }
const loud = (x) => Math.sqrt(x.reduce((s, y) => s + y * y, 0) / x.length)

test('sound at another rate and speed keeps its length and pitch', async () => {
  const up = await whole(atRate(tone(440, 2, 44100), 44100, RATE))
  assert.ok(Math.abs(up.length - 2 * RATE) <= 3, `${up.length}`)
  let off = 0
  for (let i = 100; i < up.length - 100; i++) off = Math.max(off, Math.abs(up[i] - Math.sin((2 * Math.PI * 440 * i) / RATE) * 0.5))
  assert.ok(off < 0.002, `${off}`)
  for (const speed of [0.5, 1.5, 4]) {
    const out = await whole(atSpeed(tone(440, 4, RATE), speed))
    assert.ok(Math.abs(out.length / RATE - 4 / speed) < 0.05, `${speed}: ${out.length / RATE}s`)
    const body = out.slice(4096, -8192)
    assert.ok(Math.abs(pitch(body, RATE) - 440) < 8, `${speed}: ${pitch(body, RATE)} Hz`)
    assert.ok(Math.abs(loud(body) - 0.3535) < 0.03, `${speed}: ${loud(body)}`)
  }
})

test('the mix: each in its place, at its loudness', async () => {
  const doc = new Y.Doc()
  const b = splitAt(doc, 4 * S, 2 * S)
  setClip(doc, 4 * S, b, { volume: 0 })
  addSound(doc, { source: 'music', start: 3 * S, in: 0, out: S, volume: 0.5 })
  const clips = readClips(doc, 4 * S)
  const all = await whole(mix({ clips, sounds: readSounds(doc), length: lengthOf(clips), rate: RATE, open: (x) => tone(x.kind === 'sound' ? 880 : 440, (x.out - x.in) / S, RATE) }))
  assert.equal(all.length, 4 * RATE)
  const part = (a, z) => all.slice(a * RATE, z * RATE)
  assert.ok(Math.abs(loud(part(0, 2)) - 0.3535) < 0.005)
  assert.equal(loud(part(2.01, 2.99)), 0)
  assert.ok(Math.abs(pitch(part(3, 4), RATE) - 880) < 5)
  assert.ok(Math.abs(loud(part(3, 4)) - 0.177) < 0.005)
})

// ---- onto the disk ----

const temp = (t) => { const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'video-test-')); t.after(() => fs.rmSync(dir, { recursive: true, force: true })); return dir }

test('a video being saved: whole or not at all', async (t) => {
  const dir = temp(t)
  const saves = new VideoSaves()
  const begin = (name) => saves.begin({ dir, name, done: (file, clean) => { fs.renameSync(file, path.join(dir, clean)); return { name: clean } } })
  const id = begin('a/b: film.mp4')
  saves.write(id, 4, Buffer.from('5678'))
  saves.write(id, 0, Buffer.from('1234'))
  assert.deepEqual(await saves.finish(id), { size: 8, name: 'a-b- film.mp4' })
  assert.equal(fs.readFileSync(path.join(dir, 'a-b- film.mp4'), 'utf8'), '12345678')
  const stopped = begin('no.mp4')
  saves.write(stopped, 0, Buffer.from('x'))
  saves.cancel(stopped)
  assert.throws(() => saves.write(stopped, 1, Buffer.from('y')))
  assert.deepEqual(fs.readdirSync(dir), ['a-b- film.mp4'])
  assert.throws(() => new VideoSaves({ free () { throw new Error('full') } }).begin({ dir, name: 'x.mp4', done () {} }), /full/)
  assert.equal(fs.readdirSync(dir).length, 1)
})

test('saving over a file on this computer keeps how it was', async (t) => {
  const dir = temp(t)
  const films = path.join(dir, 'films')
  fs.mkdirSync(films)
  fs.mkdirSync(path.join(dir, 'data'))
  fs.writeFileSync(path.join(films, 'a.mp4'), 'before')
  const folders = new LocalFolders({ dataDir: path.join(dir, 'data'), trash: async () => assert.fail('small enough to keep') })
  const { id } = folders.add(films)
  fs.writeFileSync(path.join(films, '.new'), 'after')
  assert.equal(await folders.replaceWith(id, 'a.mp4', path.join(films, '.new')), false)
  assert.equal(fs.readFileSync(path.join(films, 'a.mp4'), 'utf8'), 'after')
  assert.equal(folders.history(id, 'a.mp4').length, 1)
  fs.writeFileSync(path.join(films, '.new'), 'another')
  assert.equal(folders.moveIn(id, '', 'a.mp4', path.join(films, '.new')), 'a (2).mp4')
})

// ---- captions, the camera, and music under talk ----

test('subtitles of what was filmed go where it is now, and move with it', () => {
  const doc = new Y.Doc()
  const cues = [{ start: 1, end: 3, text: 'One' }, { start: 6, end: 8, text: 'Two' }, { start: 12, end: 14, text: 'Three' }]
  const b = splitAt(doc, LONG, 7 * S)
  const c = splitAt(doc, LONG, 10 * S)
  removeClip(doc, LONG, b) // 7 to 10 is gone
  setClip(doc, LONG, c, { speed: 2 })
  assert.equal(setCaptions(doc, LONG, cues), 3)
  const now = () => readCaptions(doc).map((x) => [x.text, x.start / S, x.end / S])
  assert.deepEqual(now(), [['One', 1, 3], ['Two', 6, 7], ['Three', 8, 9]])
  assert.ok(isEdited(doc))
  trimClip(doc, LONG, FIRST, { from: 0.5 * S })
  assert.deepEqual(now(), [['One', 0.5, 2.5], ['Two', 5.5, 6.5], ['Three', 7.5, 8.5]])
  removeClip(doc, LONG, c)
  assert.deepEqual(now().map((x) => x[0]), ['One', 'Two'])
  const [one] = readCaptions(doc)
  setCaption(doc, one.id, { text: 'Won', end: 0 })
  assert.equal(readCaptions(doc)[0].text, 'Won')
  assert.ok(readCaptions(doc)[0].end > one.start, 'never backwards')
  assert.deepEqual(parseSubtitles(writeSrt([{ start: 3661.5, end: 3662.25, text: 'A\n\nB' }]), 'srt'), [{ start: 3661.5, end: 3662.25, text: 'A\nB' }])
})

test('the camera: steady, never past the edge, and on across a cut', () => {
  const doc = new Y.Doc()
  setClip(doc, LONG, FIRST, { camera: 'in', reach: 2, aimX: 0.8, aimY: 0.25 })
  const view = (t) => viewAt(readClips(doc, LONG).find((c) => t >= c.start && t < c.end), t)
  assert.deepEqual(view(0), { x: 0, y: 0, w: 1 })
  const end = view(20 * S - 1)
  assert.ok(Math.abs(end.w - 0.5) < 1e-3 && Math.abs(end.x - 0.4) < 1e-3 && Math.abs(end.y - 0.125) < 1e-3)
  const before = [3, 7, 8, 15].map((s) => view(s * S))
  splitAt(doc, LONG, 7.5 * S)
  splitAt(doc, LONG, 12 * S)
  ;[3, 7, 8, 15].forEach((s, i) => { const v = view(s * S); for (const k of ['x', 'y', 'w']) assert.ok(Math.abs(v[k] - before[i][k]) < 1e-6, `${s} s: ${k}`) })
  for (const camera of ['in', 'out', 'left', 'right', 'up', 'down']) {
    for (let t = 0; t < 100; t += 10) {
      const v = viewAt({ start: 0, end: 100, camera, reach: 3, aimX: 1, aimY: 0, legFrom: 0, legTo: 1 }, t)
      assert.ok(v.x >= 0 && v.y >= 0 && v.x + v.w <= 1 + 1e-9 && v.y + v.w <= 1 + 1e-9, camera)
    }
  }
})

test('music dips while someone talks, a little before and after, and comes back', async () => {
  const doc = new Y.Doc()
  const id = addSound(doc, { source: 'music', start: 0, in: 0, out: LONG, duck: 0.8 })
  // Talk from 5 to 10 s, over a room's hum.
  const values = Float32Array.from({ length: 20 * PEAKS }, (_, i) => (i >= 5 * PEAKS && i < 10 * PEAKS ? (i % 8 < 5 ? 0.5 : 0.02) : 0.04))
  const clips = readClips(doc, LONG)
  const talk = talkIn(clips, () => values)
  const [music] = readSounds(doc)
  const at = (s) => Math.round(loudnessAt(music, s * S, null, talk) * 100) / 100
  assert.deepEqual([at(1), at(4.95), at(7), at(9.9), at(12), at(19)], [1, 0.2, 0.2, 0.2, 1, 1])
  assert.equal(loudnessAt(music, 7 * S), 1, 'when nothing is known')
  setSound(doc, id, { duck: 0 })
  assert.equal(loudnessAt(readSounds(doc)[0], 7 * S, null, talk), 1)
  assert.equal(talkIn(clips, () => null)(3 * S), 0)
  const mixed = await whole(mix({ clips: [], sounds: [music], length: LONG, rate: RATE, talk, open: (x) => tone(880, (x.out - x.in) / S, RATE) }))
  assert.ok(Math.abs(loud(mixed.slice(6 * RATE, 9 * RATE)) / loud(mixed.slice(RATE, 3 * RATE)) - 0.2) < 0.01)
})

test('values that change over time: pinned to the picture, through trims and cuts', () => {
  const doc = new Y.Doc()
  const clip = () => readClips(doc, LONG)[0]
  setKey(doc, clip(), 'size', 2 * S, 1)
  setKey(doc, clip(), 'size', 6 * S, 2)
  assert.deepEqual([1, 2, 4, 6, 9].map((t) => nowOf(clip(), 'size', t * S)), [1, 1, 1.5, 2, 2])
  assert.equal(nowOf(clip(), 'turn', 3 * S), 0)
  setKey(doc, clip(), 'size', 2 * S, 1, 'hold')
  assert.equal(nowOf(clip(), 'size', 5.9 * S), 1)
  setKey(doc, clip(), 'size', 2 * S, 1.2)
  assert.equal(readKeys(doc).get(FIRST).size[0].ease, 'hold', 'changing a value keeps how it goes')
  // Trimmed from the front, each stays on the frame it was put on.
  trimClip(doc, LONG, FIRST, { from: S })
  assert.equal(nowOf(clip(), 'size', 5 * S), 2)
  // Cut in two, both halves go on as they were.
  setKey(doc, clip(), 'size', S, 1, 'even')
  const second = splitAt(doc, LONG, 3 * S)
  const [a, b] = readClips(doc, LONG)
  assert.equal(b.id, second)
  assert.equal(nowOf(a, 'size', 3 * S - 1).toFixed(4), nowOf(b, 'size', 3 * S).toFixed(4))
  assert.equal(movedAt(b, 5 * S).size, 2)
  removeClip(doc, LONG, second)
  assert.equal(readKeys(doc).has(second), false)
  // Two people pinning the same moment make one pin.
  const [x, y] = [new Y.Doc(), new Y.Doc()]
  setKey(x, readClips(x, LONG)[0], 'opacity', S, 0.2)
  setKey(y, readClips(y, LONG)[0], 'opacity', S, 0.8)
  Y.applyUpdate(x, Y.encodeStateAsUpdate(y)); Y.applyUpdate(y, Y.encodeStateAsUpdate(x))
  assert.equal(readKeys(x).get(FIRST).opacity.length, 1)
  assert.deepEqual(readKeys(x), readKeys(y))
  removeKey(x, FIRST, 'opacity', S)
  assert.equal(isEdited(x), false)
  // What isn't a pin isn't one.
  for (const [k, val] of [['first.size.nope', [1]], ['first.what.5', [1]], ['first.size.5', 'x'], ['first.size.6', [NaN]]]) x.getMap(KEYS).set(k, val)
  assert.equal(readKeys(x).size, 0)
})

test('over the clips: in order, staying with their picture, and gone with it', () => {
  const doc = new Y.Doc()
  const cut = splitAt(doc, LONG, 10 * S)
  const one = addOver(doc, { kind: 'video', source: 'v', name: 'Face', start: 2 * S, in: 0, out: 4 * S, x: 0.8, y: 0.8, size: 0.3 })
  const two = addOver(doc, { kind: 'grade', source: '', start: 12 * S, in: 0, out: 3 * S })
  assert.deepEqual(readOvers(doc).map((o) => [o.id, o.lane, o.size]), [[one, 0, 0.3], [two, 1, 1]])
  setOver(doc, one, { speed: 2 })
  assert.equal(readOvers(doc)[0].end, 4 * S)
  trimClip(doc, LONG, FIRST, { from: S })
  assert.deepEqual(readOvers(doc).map((o) => o.start / S), [1, 11])
  setAdjust(lookOf(doc, two), 'exposure', 1)
  removeClip(doc, LONG, cut)
  assert.deepEqual(readOvers(doc).map((o) => o.id), [one])
  assert.equal(readAdjust(lookOf(doc, two)).exposure, 0)
  assert.equal(isEdited(doc), true)
})

test('a picture that stands still, and what comes after goes on', () => {
  const doc = new Y.Doc()
  const title = addTitle(doc, { text: 'Later', start: 8 * S, end: 9 * S })
  const id = freezeAt(doc, LONG, 5 * S, 2 * S)
  const clips = readClips(doc, LONG)
  assert.deepEqual(clips.map((c) => [c.start / S, c.end / S, c.hold == null ? null : c.hold / S]), [[0, 5, null], [5, 7, 5], [7, 22, null]])
  assert.equal(clips[1].id, id)
  assert.deepEqual([5, 6, 6.9, 7, 8].map((t) => showingAt(clips, t * S)[0].from / S), [5, 5, 5, 5, 6])
  assert.equal(readTitles(doc).find((t) => t.id === title).start, 10 * S)
  // A still made from a still stands on the same moment.
  const half = splitAt(doc, LONG, 6 * S)
  assert.equal(readClips(doc, LONG).find((c) => c.id === half).hold, 5 * S)
})

test('how one clip becomes the next is one of those there are', () => {
  const doc = new Y.Doc()
  const b = splitAt(doc, LONG, 10 * S)
  for (const [how] of TRANSITIONS) { setClip(doc, LONG, b, { how, dissolve: S }); assert.equal(readClips(doc, LONG)[1].how, how) }
  setClip(doc, LONG, b, { how: 'explode' })
  assert.equal(readClips(doc, LONG)[1].how, 'dissolve')
})

test('bass, treble and rumble do what they say, and nothing else', async () => {
  const heard = async (hz, tone) => loud((await whole(toned(tone_(hz), tone, RATE))).slice(RATE / 4)) / 0.3535
  const tone_ = (hz) => tone(hz, 1, RATE)
  const db = (x) => 20 * Math.log10(x)
  assert.ok(Math.abs(db(await heard(1000, {}))) < 0.01)
  assert.ok(Math.abs(db(await heard(50, { bass: 1 })) - 15) < 1)
  assert.ok(Math.abs(db(await heard(9000, { treble: -1 })) + 15) < 1.5)
  assert.ok(Math.abs(db(await heard(1000, { bass: 1 }))) < 1.5)
  assert.ok(db(await heard(25, { rumble: true })) < -18)
  assert.ok(Math.abs(db(await heard(1000, { rumble: true }))) < 0.3)
})

test('a comment about a moment stays with what it’s about', async () => {
  const { noteAt, timeOfNote } = await import('@commonplace/video/notes')
  const doc = new Y.Doc()
  const long = 20 * SECOND
  const clips = () => readClips(doc, long)
  const a = noteAt(clips(), 12 * SECOND)
  assert.deepEqual(a, { kind: 'time', at: 12 * SECOND, clip: 'first', own: 12 * SECOND })
  const second = splitAt(doc, long, 10 * SECOND)
  assert.equal(timeOfNote(clips(), a), 12 * SECOND)
  // The part with it goes first, at twice the speed.
  moveClip(doc, long, second, 'first')
  setClip(doc, long, second, { speed: 2 })
  assert.equal(timeOfNote(clips(), a), SECOND)
  // Cut out altogether: about where it was.
  removeClip(doc, long, second)
  assert.equal(timeOfNote(clips(), a), 10 * SECOND)
  assert.equal(timeOfNote(null, { at: 5 }), 5)
  assert.equal(timeOfNote(clips(), {}), 0)
})

test('a cutout: kept small, right between its pictures, and nothing from nonsense', () => {
  const ydoc = new Y.Doc()
  const [w, h] = [320, 180]
  const disc = (x0) => Uint8Array.from({ length: w * h }, (_, i) => Math.max(0, Math.min(255, (60 - Math.hypot((i % w) - x0, Math.floor(i / w) - 90)) * 60)))
  const masks = Array.from({ length: 11 }, (_, i) => ({ at: i * 1e5, mask: disc(100 + i * 10) }))
  const id = addCutout(ydoc, { source: '', w, h, masks })
  const other = new Y.Doc()
  Y.applyUpdate(other, Y.encodeStateAsUpdate(ydoc))
  const cut = readCutouts(other).get(id)
  assert.deepEqual(covered(cut), [0, 1e6])
  assert.ok(ydoc.getMap(CUTOUTS).get(`${id}.frames`).length < 11 * 2500)
  const at = (us, x) => cutAt(cut, us)[90 * w + x]
  assert.deepEqual([at(0, 100), at(0, 250), at(1e6, 200), at(-5e6, 100), at(9e6, 200)], [255, 0, 255, 255, 255])
  assert.ok(Math.abs(at(5e4, 164) - 127) < 20, 'half of each, halfway')
  for (const { at: us, mask } of masks) { const got = cutAt(cut, us); assert.ok(mask.every((v, i) => Math.abs(v - got[i]) <= 9)) }

  // From someone who writes what they like.
  const m = ydoc.getMap(CUTOUTS)
  const good = m.get(`${id}.frames`)
  for (const [field, value] of [['frames', 'x'], ['frames', new Uint8Array(20).fill(255)], ['frames', good.slice(0, 900)], ['w', 1e9], ['w', -1], ['h', 'tall']]) {
    const was = m.get(`${id}.${field}`)
    m.set(`${id}.${field}`, value)
    assert.equal(readCutouts(ydoc).size, 0, field)
    m.set(`${id}.${field}`, was)
  }
  const wild = unpack(new Uint8Array(1e5).fill(255), 100)
  assert.equal(wild.length, 100)
  removeCutout(ydoc, id)
  assert.equal(m.size, 0)
})
