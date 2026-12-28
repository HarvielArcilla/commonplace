// Following what moves in a video, from one picture to the next: points that
// stand out are found again a moment later (Lucas and Kanade, on smaller and
// smaller copies), and what most of them did is what the whole did: moved,
// turned, came closer. For steadying a shaky video, and for something that
// goes along with a thing in it. Pictures are gray, one byte or number a
// pixel. No DOM code; it runs in a thread (follow-worker.js).

import { ONE, put, through } from '@commonplace/core/matrix'

const REACH = 7 // around a point, in pixels
const ROUNDS = 12

// RGBA to gray.
export function gray (rgba, n = rgba.length / 4) {
  const out = new Float32Array(n)
  for (let i = 0, j = 0; i < n; i++, j += 4) out[i] = 0.299 * rgba[j] + 0.587 * rgba[j + 1] + 0.114 * rgba[j + 2]
  return out
}

// A picture and smaller and smaller copies of it: [{ a, w, h }].
export function shrink (a, w, h) {
  const out = [{ a, w, h }]
  while (out.length < 5 && Math.min(w, h) >= 48) {
    const [W, H] = [w >> 1, h >> 1]
    const b = new Float32Array(W * H)
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const i = y * 2 * w + x * 2; b[y * W + x] = (a[i] + a[i + 1] + a[i + w] + a[i + w + 1]) / 4 }
    out.push({ a: b, w: W, h: H });
    [a, w, h] = [b, W, H]
  }
  return out
}

// The pixels within r of a place that may be between them. Past the edge, the nearest there is; false when
// it's all past it. (Every one of them is as far between, so that's worked
// out once.)
function windowAt ({ a, w, h }, x, y, r, out) {
  const [fx, fy] = [x - Math.floor(x), y - Math.floor(y)]
  const [x0, y0] = [Math.floor(x) - r, Math.floor(y) - r]
  const n = r * 2 + 1
  if (!(x0 + n > 0 && y0 + n > 0 && x0 < w && y0 < h)) return false
  const [p, q, s, t] = [(1 - fx) * (1 - fy), fx * (1 - fy), (1 - fx) * fy, fx * fy]
  let i = 0
  if (x0 >= 0 && y0 >= 0 && x0 + n < w && y0 + n < h) {
    for (let j = 0; j < n; j++) {
      let o = (y0 + j) * w + x0
      for (let k = 0; k < n; k++, o++) out[i++] = a[o] * p + a[o + 1] * q + a[o + w] * s + a[o + w + 1] * t
    }
    return true
  }
  const [X, Y] = [(v) => (v < 0 ? 0 : v >= w ? w - 1 : v), (v) => (v < 0 ? 0 : v >= h ? h - 1 : v)]
  for (let j = 0; j < n; j++) {
    const [o, u] = [Y(y0 + j) * w, Y(y0 + j + 1) * w]
    for (let k = 0; k < n; k++) { const [c, d] = [X(x0 + k), X(x0 + k + 1)]; out[i++] = a[o + c] * p + a[o + d] * q + a[u + c] * s + a[u + d] * t }
  }
  return true
}

// Points that can be told from what's beside them in any direction (Shi and
// Tomasi), spread out: the best of each square. box: { x, y, w, h }, in
// pixels. Returns [[x, y], ...], the best first.
export function corners ({ a, w, h }, box, most = 200) {
  const [x0, y0] = [Math.max(REACH + 1, Math.floor(box.x)), Math.max(REACH + 1, Math.floor(box.y))]
  const [x1, y1] = [Math.min(w - REACH - 2, Math.ceil(box.x + box.w)), Math.min(h - REACH - 2, Math.ceil(box.y + box.h))]
  if (x1 - x0 < 3 || y1 - y0 < 3) return []
  const cell = Math.max(4, Math.sqrt(((x1 - x0) * (y1 - y0)) / most))
  const [cols, rows] = [Math.ceil((x1 - x0) / cell), Math.ceil((y1 - y0) / cell)]
  const best = new Map()
  const [step, R] = [Math.max(1, Math.floor(cell / 6)), 3]
  let top = 0
  for (let y = y0; y < y1; y += step) {
    for (let x = x0; x < x1; x += step) {
      let [xx, xy, yy] = [0, 0, 0]
      for (let j = -R; j <= R; j++) {
        const o = (y + j) * w + x
        for (let i = -R; i <= R; i++) {
          const gx = a[o + i + 1] - a[o + i - 1]
          const gy = a[o + i + w] - a[o + i - w]
          xx += gx * gx; xy += gx * gy; yy += gy * gy
        }
      }
      const least = (xx + yy - Math.sqrt((xx - yy) ** 2 + 4 * xy * xy)) / 2
      if (least > top) top = least
      const key = Math.floor((y - y0) / cell) * cols + Math.floor((x - x0) / cell)
      if (!(best.get(key)?.[2] >= least)) best.set(key, [x, y, least])
    }
  }
  return [...best.values()].filter((p) => p[2] > Math.max(top * 0.004, 60)).sort((p, q) => q[2] - p[2]).slice(0, Math.min(most, cols * rows)).map(([x, y]) => [x, y])
}

const SIDE = REACH * 2 + 1
const WIDE = SIDE + 2
const [patch, dx, dy, is, wide] = [SIDE, SIDE, SIDE, SIDE, WIDE].map((n) => new Float32Array(n * n))

// Where points of one picture (shrunk) are in another, each [x, y] or null.
// near: where they'd be about, if that's known.
export function findAgain (from, to, points, near = points) {
  return points.map((p, n) => {
    const least = Math.min(from.length, to.length) - 1
    let [ux, uy] = [(near[n][0] - p[0]) / 2 ** least, (near[n][1] - p[1]) / 2 ** least]
    for (let l = least; l >= 0; l--) {
      const [A, B] = [from[l], to[l]]
      const [px, py] = [p[0] / 2 ** l, p[1] / 2 ** l]
      let [xx, xy, yy] = [0, 0, 0]
      if (!windowAt(A, px, py, REACH + 1, wide)) return null
      for (let j = 0, i = 0; j < SIDE; j++) {
        for (let o = (j + 1) * WIDE + 1, k = 0; k < SIDE; k++, o++, i++) {
          patch[i] = wide[o]
          const gx = dx[i] = (wide[o + 1] - wide[o - 1]) / 2
          const gy = dy[i] = (wide[o + WIDE] - wide[o - WIDE]) / 2
          xx += gx * gx; xy += gx * gy; yy += gy * gy
        }
      }
      const d = xx * yy - xy * xy
      if (d < 1) { if (!l) return null; ux *= 2; uy *= 2; continue }
      for (let r = 0; r < ROUNDS; r++) {
        let [ex, ey] = [0, 0]
        if (!windowAt(B, px + ux, py + uy, REACH, is)) return null
        for (let i = 0; i < is.length; i++) { const e = patch[i] - is[i]; ex += e * dx[i]; ey += e * dy[i] }
        const [sx, sy] = [(yy * ex - xy * ey) / d, (xx * ey - xy * ex) / d]
        ux += sx; uy += sy
        if (sx * sx + sy * sy < 0.0009) break
      }
      if (l) { ux *= 2; uy *= 2 }
    }
    const [x, y] = [p[0] + ux, p[1] + uy]
    return x >= 0 && y >= 0 && x < to[0].w && y < to[0].h ? [x, y] : null
  })
}

// The matrix that moves, turns and resizes `from` to be nearest `to` (least
// squares), or null.
function fit (from, to, only) {
  let [n, mx, my, Mx, My] = [0, 0, 0, 0, 0]
  for (const i of only) { mx += from[i][0]; my += from[i][1]; Mx += to[i][0]; My += to[i][1]; n++ }
  if (n < 2) return null
  mx /= n; my /= n; Mx /= n; My /= n
  let [a, b, all] = [0, 0, 0]
  for (const i of only) {
    const [x, y, X, Y] = [from[i][0] - mx, from[i][1] - my, to[i][0] - Mx, to[i][1] - My]
    a += x * X + y * Y; b += x * Y - y * X; all += x * x + y * y
  }
  if (all < 1e-6) return null
  a /= all; b /= all
  return [a, b, -b, a, Mx - a * mx + b * my, My - b * mx - a * my]
}

// What most of the points did, whatever the rest did: { m, kept (which) }, or
// null when there's no saying. (The same each time: no dice.)
export function mostDid (from, to, within = 1.5) {
  const n = from.length
  if (n < 3) return null
  let best = []
  const off = (m, i) => { const [x, y] = put(m, from[i]); return Math.hypot(x - to[i][0], y - to[i][1]) }
  const every = Array.from({ length: n }, (_, i) => i)
  let seed = 7
  const next = (k) => { seed = (seed * 48271) % 2147483647; return seed % k }
  for (let r = 0; r < 60 && best.length < n * 0.95; r++) {
    const [i, j] = [next(n), next(n)]
    if (i === j || Math.hypot(from[i][0] - from[j][0], from[i][1] - from[j][1]) < 4) continue
    const m = fit(from, to, [i, j])
    const kept = m && every.filter((k) => off(m, k) < within)
    if (kept?.length > best.length) best = kept
  }
  if (best.length < Math.max(3, n * 0.3)) return null
  let m = fit(from, to, best)
  const kept = every.filter((k) => off(m, k) < within)
  if (kept.length >= 3) m = fit(from, to, kept) || m
  return { m, kept }
}

// Points found again both ways: those that don't come back to where they
// began weren't found.
function step (was, is, points, near) {
  const there = findAgain(was, is, points, near)
  const ok = points.map((p, i) => i).filter((i) => there[i])
  const home = findAgain(is, was, ok.map((i) => there[i]), ok.map((i) => points[i]))
  const good = ok.filter((i, k) => home[k] && Math.hypot(home[k][0] - points[i][0], home[k][1] - points[i][1]) < 0.8)
  return { from: good.map((i) => points[i]), to: good.map((i) => there[i]) }
}

const sizeOf = (m) => Math.hypot(m[0], m[1])

// How the whole picture moves. Give it the pictures in order; it says where
// what was in the first one is in this one: a matrix, in pixels.
export function wholeFollower () {
  let was = null
  let sum = ONE
  return (a, w, h) => {
    const is = shrink(a, w, h)
    if (was) {
      const points = corners(was[0], { x: 0, y: 0, w, h }, 160)
      const { from, to } = step(was, is, points)
      const did = mostDid(from, to)
      // (A cut, a flash or a black frame: as if it stood still.)
      if (did && Math.abs(Math.log(sizeOf(did.m))) < 0.2) sum = through(did.m, sum)
    }
    was = is
    return sum
  }
}

// Follows what's in a box ({ x, y, w, h }, in pixels of the first picture).
// Give it the pictures in order, the first first; it says where the box went:
// a matrix, or null once it's lost.
export function boxFollower (box) {
  let was = null
  let first = null
  let m = ONE
  let lost = false
  const marks = [] // of the first picture, to keep from drifting
  const inside = () => { const c = [[box.x, box.y], [box.x + box.w, box.y], [box.x, box.y + box.h], [box.x + box.w, box.y + box.h]].map((p) => put(m, p)); const [xs, ys] = [c.map((p) => p[0]), c.map((p) => p[1])]; const [x, y] = [Math.min(...xs), Math.min(...ys)]; return { x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y } }
  return (a, w, h) => {
    const is = shrink(a, w, h)
    if (!was) { was = first = is; marks.push(...corners(is[0], box, 90)); lost = marks.length < 4; return lost ? null : m }
    if (lost) return null
    const points = corners(was[0], inside(), 90)
    const { from, to } = step(was, is, points)
    const did = mostDid(from, to, 1.2)
    if (!did || Math.abs(Math.log(sizeOf(did.m))) > 0.3) { lost = true; return null }
    let next = through(did.m, m)
    // Against the first picture, while it still looks about the same.
    if (Math.abs(Math.log(sizeOf(next))) < 0.35 && Math.abs(Math.atan2(next[1], next[0])) < 0.35) {
      const there = findAgain(first, is, marks, marks.map((p) => put(next, p)))
      const ok = marks.map((_, i) => i).filter((i) => there[i] && Math.hypot(there[i][0] - put(next, marks[i])[0], there[i][1] - put(next, marks[i])[1]) < 4)
      const sure = ok.length > marks.length * 0.5 && mostDid(ok.map((i) => marks[i]), ok.map((i) => there[i]), 1)
      if (sure && sure.kept.length > marks.length * 0.4) next = sure.m
    }
    m = next
    was = is
    // (Gone past the edge.)
    const [x, y] = put(m, [box.x + box.w / 2, box.y + box.h / 2])
    if (x < 0 || y < 0 || x >= w || y >= h) lost = true
    return m
  }
}
