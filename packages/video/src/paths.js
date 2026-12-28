// Where things in a video go: how the whole picture shakes, or the way of one
// thing in it, as found by follow.js. Kept in the video's file, so it's only
// worked out once and everyone has it. In the time of the file it's from, not
// of a clip, so cutting, moving or slowing a clip changes nothing. No DOM code.
//
//   ydoc.getMap('video.paths')  '<id>.<field>'
//     kind      'whole' or 'thing'     name    what it's called
//     source    '' for this video, or the file it's from
//     x, y      its middle where it's first known, and ratio, the picture's
//               width over its height
//     steps     where it goes: bytes of five numbers a picture (32 bits
//               each): when (milliseconds), how far across and down from
//               there, how much larger (as a logarithm) and how turned
//               (radians)
//
// Lengths are of the picture's width, both ways, so turning is just turning.
//
// What a clip does with them: steadyBy (a 'whole') and steady (0..100). What
// something over it does: follows (a 'thing'), and where that was in the
// frame when it began to: followX, followY (0..1), followK, followTurn; with
// followSize and followSpin, whether it gets larger and turns with it.

import { newId } from '@commonplace/core/ids'
import { drop, gather, put } from '@commonplace/core/fields'
import { similar, undone, through, put as moved } from '@commonplace/core/matrix'

export const PATHS = 'video.paths'
const FIVE = 5
const MOST = 4 * FIVE * 60 * 3600 * 4 // bytes: four hours

// Numbers from bytes someone else may have written.
const opened = new WeakMap()
function open (bytes) {
  if (!(bytes instanceof Uint8Array) || bytes.length < 4 * FIVE || bytes.length > MOST) return null
  if (!opened.has(bytes)) {
    const n = Math.floor(bytes.length / (4 * FIVE)) * FIVE
    const steps = new Float32Array(bytes.slice(0, n * 4).buffer)
    let good = true
    for (let i = 0; i < n && good; i++) good = Number.isFinite(steps[i]) && (i % FIVE || i < FIVE || steps[i] >= steps[i - FIVE])
    opened.set(bytes, good ? steps : null)
  }
  return opened.get(bytes)
}

const num = (x, or, lo, hi) => (Number.isFinite(x) ? Math.max(lo, Math.min(hi, x)) : or)
// Map(id -> { id, kind, name, source, x, y, ratio, steps }).
export function readPaths (ydoc) {
  const out = new Map()
  for (const [id, f] of gather(ydoc.getMap(PATHS), 'steps')) {
    const steps = open(f.steps)
    if (steps) out.set(id, { id, kind: f.kind === 'whole' ? 'whole' : 'thing', name: String(f.name || '').slice(0, 80), source: typeof f.source === 'string' ? f.source : '', x: num(f.x, 0.5, 0, 1), y: num(f.y, 0.28, 0, 10), ratio: num(f.ratio, 16 / 9, 0.05, 20), steps })
  }
  return out
}

// steps: [{ at (microseconds), m: a matrix from the first picture to this
// one }], in the picture's widths. Returns its id.
export function addPath (ydoc, { kind, name = '', source = '', x, y, ratio, steps }) {
  const all = new Float32Array(steps.length * FIVE)
  let turn = 0
  steps.forEach(({ at, m }, i) => {
    const [px, py] = moved(m, [x, y])
    // (On past half a turn, not back round the other way.)
    const a = Math.atan2(m[1], m[0])
    turn = a + Math.round((turn - a) / (2 * Math.PI)) * 2 * Math.PI
    all.set([at / 1000, px - x, py - y, Math.log(Math.max(1e-3, Math.hypot(m[0], m[1]))), turn], i * FIVE)
  })
  const id = newId()
  ydoc.transact(() => put(ydoc.getMap(PATHS), id, { kind, name, source, x, y, ratio, steps: new Uint8Array(all.buffer) }))
  return id
}
export const namePath = (ydoc, id, name) => { if (ydoc.getMap(PATHS).has(`${id}.steps`)) ydoc.getMap(PATHS).set(`${id}.name`, String(name).slice(0, 80)) }
export const removePath = (ydoc, id) => ydoc.transact(() => drop(ydoc.getMap(PATHS), id))

// From when to when it's known, in microseconds of its source.
export const known = ({ steps }) => [steps[0] * 1000, steps[steps.length - FIVE] * 1000]

function stepAt (steps, ms) {
  let [lo, hi] = [0, steps.length / FIVE - 1]
  if (ms <= steps[0]) return steps.subarray(1, FIVE)
  if (ms >= steps[hi * FIVE]) return steps.subarray(hi * FIVE + 1, hi * FIVE + FIVE)
  while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (steps[mid * FIVE] <= ms) lo = mid; else hi = mid }
  const [a, b] = [lo * FIVE, hi * FIVE]
  const k = (ms - steps[a]) / Math.max(1e-6, steps[b] - steps[a])
  return [1, 2, 3, 4].map((i) => steps[a + i] + (steps[b + i] - steps[a + i]) * k)
}
// Where it is at a moment of its source: { x, y, k, turn }.
export function spotOn (path, us) {
  const [x, y, k, turn] = stepAt(path.steps, us / 1000)
  return { x: path.x + x, y: path.y + y, k: Math.exp(k), turn }
}
const matrixOf = (path, [x, y, k, turn]) => similar({ x, y, k: Math.exp(k), turn }, path.x, path.y)

// ---- a steady picture --------------------------------------------------------------

const CLOSEST = 1.6 // it's never made larger than this to hide the edges

// What to do to a clip's picture at a moment of its source, for it to go
// smoothly: a function that gives a matrix (in the picture's widths). much:
// 0..100, and at 100 it stands still. The picture's a little larger
// throughout, by as much as it takes for its edges never to show.
const steadied = new WeakMap() // steps -> Map(how -> function)
export function steadyOf (path, much, from, to) {
  if (!steadied.has(path.steps)) steadied.set(path.steps, new Map())
  const made = steadied.get(path.steps)
  const key = `${much}|${from}|${to}`
  if (made.has(key)) return made.get(key)
  const { steps } = path
  const n = steps.length / FIVE
  let [first, last] = [0, n - 1]
  while (first < last && steps[(first + 1) * FIVE] <= from / 1000) first++
  while (last > first && steps[(last - 1) * FIVE] >= to / 1000) last--
  const smooth = new Float32Array(n * FIVE)
  for (let i = first; i <= last; i++) smooth[i * FIVE] = steps[i * FIVE]
  if (much >= 100) {
    // (Where it is most of the time.)
    const usual = [1, 2, 3, 4].map((f) => { const all = Array.from({ length: last - first + 1 }, (_, i) => steps[(first + i) * FIVE + f]).sort((a, b) => a - b); return all[all.length >> 1] })
    for (let i = first; i <= last; i++) smooth.set(usual, i * FIVE + 1)
  } else {
    const wide = 60 + (much / 100) ** 1.7 * 2400 // ms
    for (let i = first; i <= last; i++) {
      let all = 0
      const sum = [0, 0, 0, 0]
      // (As far to either side, so its ends aren't pulled in.)
      const reach = Math.min(wide * 2.5, steps[i * FIVE] - steps[first * FIVE], steps[last * FIVE] - steps[i * FIVE])
      const take = (j) => {
        const w = Math.exp(-0.5 * ((steps[j * FIVE] - steps[i * FIVE]) / wide) ** 2)
        all += w
        for (let f = 0; f < 4; f++) sum[f] += w * steps[j * FIVE + 1 + f]
      }
      take(i)
      for (let j = i - 1; j >= first && steps[i * FIVE] - steps[j * FIVE] <= reach; j--) take(j)
      for (let j = i + 1; j <= last && steps[j * FIVE] - steps[i * FIVE] <= reach; j++) take(j)
      for (let f = 0; f < 4; f++) smooth[i * FIVE + 1 + f] = sum[f] / all
    }
  }
  const part = smooth.subarray(first * FIVE, (last + 1) * FIVE)
  const right = (us) => through(matrixOf(path, stepAt(part, us / 1000)), undone(matrixOf(path, stepAt(steps, us / 1000))))
  const [mx, my] = [0.5, 0.5 / path.ratio]
  let closer = 1
  for (let i = first; i <= last && closer < CLOSEST; i++) closer = Math.max(closer, Math.min(CLOSEST, coverage(undone(right(steps[i * FIVE] * 1000)), path.ratio)))
  const nearer = similar({ k: closer }, mx, my)
  const fn = Object.assign((us) => through(nearer, right(us)), { closer })
  if (made.size > 12) made.clear()
  made.set(key, fn)
  return fn
}
// How much larger a picture has to be for nothing outside it to show, where
// `back` says what of it is at each corner.
function coverage (back, ratio) {
  const h = 1 / ratio
  const shows = (k) => [[0, 0], [1, 0], [0, h], [1, h]].every(([x, y]) => { const [u, w] = moved(back, [0.5 + (x - 0.5) / k, h / 2 + (y - h / 2) / k]); return u >= -1e-4 && w >= -1e-4 && u <= 1.0001 && w <= h + 1e-4 })
  if (shows(1)) return 1
  let [lo, hi] = [1, CLOSEST]
  if (!shows(hi)) return hi
  for (let i = 0; i < 12; i++) { const mid = (lo + hi) / 2; if (shows(mid)) hi = mid; else lo = mid }
  return hi
}
