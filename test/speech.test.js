import test from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { RATE, cuesFrom, cutter, paragraphs, sensible } from '@commonplace/formats/speech'
import { Speech } from '../apps/desktop/src/speech.js'

// Sound: [seconds, how loud] one after another.
const sound = (...parts) => { const out = []; let seed = 7; for (const [s, loud] of parts) for (let i = 0; i < s * RATE; i++) { seed = (seed * 16807) % 2147483647; out.push((seed / 2147483647 * 2 - 1) * loud) } return Float32Array.from(out) }
const cutUp = (all, step = 4096) => { const got = []; const c = cutter((p) => got.push([+p.start.toFixed(2), +(p.sound.length / RATE).toFixed(2)])); for (let i = 0; i < all.length; i += step) c.push(all.slice(i, i + step)); c.end(); return got }

test('sound is cut where people pause, and quiet is left out', () => {
  const got = cutUp(sound([3, 0.001], [2, 0.2], [0.8, 0.001], [1, 0.2], [5, 0.001], [1, 0.1], [1, 0.001]))
  assert.equal(got.length, 2)
  assert.ok(Math.abs(got[0][0] - 2.75) < 0.1 && Math.abs(got[0][1] - 4.35) < 0.15, JSON.stringify(got))
  assert.ok(Math.abs(got[1][0] - 11.55) < 0.1, JSON.stringify(got))
  // Someone who never pauses, in a noisy room: whole, in order, never too long.
  const long = cutUp(sound([1, 0.01], [70, 0.2], [2, 0.01]), 1000)
  assert.ok(long.length >= 3 && long.every(([, n]) => n <= 28.1))
  long.slice(1).forEach(([at], i) => assert.ok(Math.abs(at - (long[i][0] + long[i][1])) < 0.04))
  // Nothing said, or only a click: nothing to listen to.
  assert.deepEqual(cutUp(sound([20, 0.002])), [])
  assert.deepEqual(cutUp(sound([3, 0.0005], [0.06, 0.5], [3, 0.0005])), [])
})

test('what nobody said is left out', () => {
  const kept = sensible([{ text: ' [BLANK_AUDIO]' }, { text: '(wind blowing) ♪' }, { text: ' Thank you for watching!', noise: 0.6 }, { text: 'Thank you.', noise: 0.1 }, { text: 'the the the the the the the the the the' }, { text: 'Low water (at nine)  is best.' }])
  assert.deepEqual(kept.map((l) => l.text), ['Thank you.', 'Low water (at nine) is best.'])
})

test('what one person says without a break is one paragraph', () => {
  const line = (who, at, end, text) => ({ who, at, end, text })
  assert.deepEqual(paragraphs([line('Maya', 0, 2, 'Nine it is.'), line('Maya', 2.5, 4, 'Bring rope.'), line('Tom', 4, 5, 'I will.'), line('Tom', 9, 10, 'And oars.')]).map((p) => p.text), ['Nine it is. Bring rope.', 'I will.', 'And oars.'])
})

test('subtitles from words and when they were said', () => {
  const words = 'We launch at nine. Bring the rope that is on the quay and the long oars from the shed by the gate, please, all of you. Ready?'.split(' ').map((text, i) => ({ text, start: i * 0.4, end: i * 0.4 + 0.35 }))
  const cues = cuesFrom([{ words }])
  assert.equal(cues[0].text, 'We launch at nine.')
  assert.equal(cues.at(-1).text, 'Ready?')
  assert.ok(cues.every((c, i) => c.end > c.start && c.text.split('\n').every((l) => l.length <= 50) && (!i || c.start >= cues[i - 1].end - 1e-9)))
  assert.equal(cues.map((c) => c.text).join(' ').replace(/\n/g, ' '), words.map((w) => w.text).join(' '))
})

test('the speech model is kept only if it’s exactly the one', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'speech-'))
  const good = Buffer.from('a model, this is')
  const model = { file: 'm.bin', size: good.length, sha256: createHash('sha256').update(good).digest('hex'), from: 'https://models.example/m.bin' }
  let sends = Buffer.from('a model, this iz')
  const s = new Speech({ dir, model, fetch: async () => new Response(sends) })
  await assert.rejects(s.get(), /The downloaded file isn’t the speech model,/)
  sends = Buffer.concat([good, good])
  await assert.rejects(s.get(), /The downloaded file isn’t the speech model,/)
  assert.deepEqual(fs.readdirSync(dir), [])
  await assert.rejects(s.hear(new Float32Array(10)), /isn’t on this computer/)
  sends = good
  assert.equal((await s.get()).have, true)
  assert.equal(s.forget().have, false)
  fs.writeFileSync(path.join(dir, 'other'), 'a model, this iz')
  await assert.rejects(s.take(path.join(dir, 'other')), /The downloaded file isn’t the speech model,/)
  assert.equal(s.state().getting, null)
  fs.rmSync(dir, { recursive: true, force: true })
})
