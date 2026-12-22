// The sound of a finished video: what's in each clip, brought to one rate,
// sped up or slowed down without changing its pitch, and mixed. Everything
// streams, a piece at a time, so a long video never fills the memory. A
// piece is [left, right], two Float32Arrays of the same length.

import { SECOND, loudnessAt } from './model.js'

// Pieces at `from` samples a second, at `to` instead (a cubic through the
// four nearest samples).
export async function * atRate (pieces, from, to) {
  if (from === to) { yield * pieces; return }
  const step = from / to
  let held = [new Float32Array(1), new Float32Array(1)] // (the sample before the next wanted one is always held)
  let at = 1
  for await (const piece of pieces) {
    held = held.map((h, i) => join(h, piece[i]))
    const n = Math.floor((held[0].length - 3 - at) / step) + 1
    if (n <= 0) continue
    yield held.map((h) => cubic(h, at, step, n))
    at += n * step
    const cut = Math.max(0, Math.floor(at) - 1)
    held = held.map((h) => h.slice(cut))
    at -= cut
  }
  const n = Math.max(0, Math.ceil((held[0].length - at) / step))
  if (n) yield held.map((h) => cubic(join(h, new Float32Array(3)), at, step, n))
}

const join = (a, b) => { const out = new Float32Array(a.length + b.length); out.set(a); out.set(b, a.length); return out }

function cubic (h, at, step, n) {
  const out = new Float32Array(n)
  for (let i = 0; i < n; i++) {
    const x = at + i * step
    const k = Math.floor(x)
    const f = x - k
    const [a, b, c, d] = [h[k - 1] || 0, h[k] || 0, h[k + 1] || 0, h[k + 2] || 0]
    out[i] = b + 0.5 * f * (c - a + f * (2 * a - 5 * b + 4 * c - d + f * (3 * (b - c) + d - a)))
  }
  return out
}

// Faster or slower at the same pitch: overlapping windows, each taken from
// where it best continues the one before (WSOLA).
const WINDOW = 2048
const HOP = WINDOW / 2
const REACH = 480
const HANN = Float32Array.from({ length: WINDOW }, (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / WINDOW))

export async function * atSpeed (pieces, speed) {
  if (speed === 1) { yield * pieces; return }
  let held = [new Float32Array(0), new Float32Array(0)]
  let base = 0 // where held begins in the sound
  let turn = 0 // which window is next
  let last = 0 // where the one before was taken from
  let tail = [new Float32Array(HOP), new Float32Array(HOP)]
  const window = (whole) => {
    const want = Math.round(turn * HOP * speed)
    let from = want
    if (turn) {
      // What would have come next, and the nearest thing to it around here.
      const next = last + HOP - base
      let best = -Infinity
      for (let d = -REACH; d <= REACH; d += 4) {
        const at = want + d - base
        if (at < 0 || at + WINDOW > whole[0].length) continue
        let sum = 0
        let power = 1e-6
        for (let i = 0; i < HOP; i += 8) {
          const [x, y] = [whole[0][at + i] + whole[1][at + i], whole[0][next + i] + whole[1][next + i]]
          sum += x * y
          power += x * x
        }
        const score = sum / Math.sqrt(power)
        if (score > best) { best = score; from = want + d }
      }
    }
    const at = from - base
    const out = whole.map((h, c) => {
      const o = new Float32Array(HOP)
      const t = new Float32Array(HOP)
      for (let i = 0; i < HOP; i++) {
        o[i] = tail[c][i] + (h[at + i] || 0) * (turn ? HANN[i] : 1)
        t[i] = (h[at + HOP + i] || 0) * HANN[HOP + i]
      }
      tail[c] = t
      return o
    })
    last = from
    turn++
    return out
  }
  for await (const piece of pieces) {
    held = held.map((h, i) => join(h, piece[i]))
    while (Math.round(turn * HOP * speed) + REACH + WINDOW <= base + held[0].length && last + HOP + HOP <= base + held[0].length) yield window(held)
    const keep = Math.max(0, Math.min(last + HOP, Math.round(turn * HOP * speed) - REACH) - base)
    if (keep > WINDOW * 8) { held = held.map((h) => h.slice(keep)); base += keep }
  }
  const end = base + held[0].length
  held = held.map((h) => join(h, new Float32Array(WINDOW * 2 + REACH)))
  while (turn * HOP * speed < end) yield window(held)
}

// Pieces of any length, taken a number of samples at a time (silence once
// they run out).
function reader (pieces) {
  const from = pieces[Symbol.asyncIterator]()
  let piece = null
  let at = 0
  let done = false
  return {
    async take (n) {
      const out = [new Float32Array(n), new Float32Array(n)]
      let have = 0
      while (have < n && !done) {
        if (!piece || at >= piece[0].length) {
          const next = await from.next()
          if (next.done) { done = true; break }
          piece = next.value
          at = 0
          continue
        }
        const k = Math.min(n - have, piece[0].length - at)
        out.forEach((o, c) => o.set(piece[c].subarray(at, at + k), have))
        have += k
        at += k
      }
      return out
    },
    async stop () { done = true; piece = null; await from.return?.() }
  }
}

// Everything heard, mixed, in pieces of a second. open(item): the sound of
// a clip or a sound from its `in` to its `out`, as pieces at this rate
// (null when it has none). talk: as for loudnessAt.
export async function * mix ({ clips, sounds, length, rate, open, talk = null }) {
  const items = [...clips.map((c, i) => ({ item: c, next: clips[i + 1] })), ...sounds.map((s) => ({ item: s, next: null }))]
    .map((x) => ({ ...x, from: Math.round((x.item.start / SECOND) * rate), to: Math.round((x.item.end / SECOND) * rate) }))
  const total = Math.round((length / SECOND) * rate)
  const reading = new Map()
  try {
    for (let at = 0; at < total; at += rate) {
      const n = Math.min(rate, total - at)
      const out = [new Float32Array(n), new Float32Array(n)]
      for (const x of items) {
        const [a, b] = [Math.max(at, x.from), Math.min(at + n, x.to)]
        if (b <= a) continue
        if (!reading.has(x)) { const pieces = await open(x.item); reading.set(x, pieces && reader(atSpeed(pieces, x.item.speed))) }
        const r = reading.get(x)
        if (!r) continue
        const got = await r.take(b - a)
        for (let i = 0; i < b - a; i++) {
          const g = i % 48 ? null : loudnessAt(x.item, ((a + i) / rate) * SECOND, x.next, talk)
          if (g != null) x.gain = g
          out[0][a - at + i] += got[0][i] * x.gain
          out[1][a - at + i] += got[1][i] * x.gain
        }
        if (x.to <= at + n) { await r.stop(); reading.set(x, null) }
      }
      for (const o of out) for (let i = 0; i < n; i++) if (o[i] > 1) o[i] = 1; else if (o[i] < -1) o[i] = -1
      yield out
    }
  } finally {
    for (const r of reading.values()) await r?.stop()
  }
}
