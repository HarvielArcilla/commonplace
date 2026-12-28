// Curves through points: as few as follow them closely enough (Schneider's
// way, from Graphics Gems). For smoothing what's drawn by hand, taking points
// out of a path, and turning a picture into shapes. No DOM code.

import { newNode } from './path.js'

const sub = (a, b) => [a[0] - b[0], a[1] - b[1]]
const dot = (a, b) => a[0] * b[0] + a[1] * b[1]
const unit = (a) => { const l = Math.hypot(a[0], a[1]) || 1; return [a[0] / l, a[1] / l] }
const plus = (a, v, k) => [a[0] + v[0] * k, a[1] + v[1] * k]
const at = ([a, b, c, d], t) => { const u = 1 - t; const [p, q, r, s] = [u * u * u, 3 * u * u * t, 3 * u * t * t, t * t * t]; return [a[0] * p + b[0] * q + c[0] * r + d[0] * s, a[1] * p + b[1] * q + c[1] * r + d[1] * s] }

// One curve from the first point to the last, leaving and arriving in these
// directions: as near as it gets (least squares).
function one (points, us, out, into) {
  const [first, last] = [points[0], points.at(-1)]
  let [aa, ab, bb, x, y] = [0, 0, 0, 0, 0]
  for (let i = 0; i < points.length; i++) {
    const t = us[i]
    const u = 1 - t
    const [b0, b1, b2, b3] = [u * u * u, 3 * u * u * t, 3 * u * t * t, t * t * t]
    const [p, q] = [[out[0] * b1, out[1] * b1], [into[0] * b2, into[1] * b2]]
    aa += dot(p, p); ab += dot(p, q); bb += dot(q, q)
    const rest = [points[i][0] - first[0] * (b0 + b1) - last[0] * (b2 + b3), points[i][1] - first[1] * (b0 + b1) - last[1] * (b2 + b3)]
    x += dot(p, rest); y += dot(q, rest)
  }
  const d = aa * bb - ab * ab
  const far = Math.hypot(last[0] - first[0], last[1] - first[1])
  let [k, l] = Math.abs(d) > 1e-12 ? [(x * bb - y * ab) / d, (aa * y - ab * x) / d] : [0, 0]
  if (k < far * 1e-3 || l < far * 1e-3 || k > far * 4 || l > far * 4) k = l = far / 3
  return [first, plus(first, out, k), plus(last, into, l), last]
}

function lengthsOf (points) {
  const us = [0]
  for (let i = 1; i < points.length; i++) us.push(us[i - 1] + Math.hypot(points[i][0] - points[i - 1][0], points[i][1] - points[i - 1][1]))
  const all = us.at(-1) || 1
  return us.map((u) => u / all)
}

function nearer (c, p, t) {
  const q = sub(at(c, t), p)
  const u = 1 - t
  const [d1, d2] = [[0, 0], [0, 0]]
  for (const k of [0, 1]) {
    d1[k] = 3 * (u * u * (c[1][k] - c[0][k]) + 2 * u * t * (c[2][k] - c[1][k]) + t * t * (c[3][k] - c[2][k]))
    d2[k] = 6 * (u * (c[2][k] - 2 * c[1][k] + c[0][k]) + t * (c[3][k] - 2 * c[2][k] + c[1][k]))
  }
  const under = dot(d1, d1) + dot(q, d2)
  return Math.abs(under) < 1e-12 ? t : Math.max(0, Math.min(1, t - dot(q, d1) / under))
}

function fit (points, out, into, within, curves, deep = 0) {
  if (points.length === 2) { const [a, b] = points; curves.push([a, plus(a, sub(b, a), 1 / 3), plus(b, sub(a, b), 1 / 3), b]); return }
  let us = lengthsOf(points)
  let worst, where, c
  for (let r = 0; r < 5; r++) {
    c = one(points, us, out, into);
    [worst, where] = [0, points.length >> 1]
    for (let i = 1; i < points.length - 1; i++) { const d = Math.hypot(...sub(at(c, us[i]), points[i])); if (d > worst) { worst = d; where = i } }
    if (worst <= within) { curves.push(c); return }
    if (worst > within * 6) break
    us = us.map((t, i) => nearer(c, points[i], t))
  }
  if (deep > 40) { curves.push(c); return }
  const through = unit(sub(points[Math.max(0, where - 2)], points[Math.min(points.length - 1, where + 2)]))
  const way = through[0] || through[1] ? through : unit(sub(points[where - 1], points[where]))
  fit(points.slice(0, where + 1), out, way, within, curves, deep + 1)
  fit(points.slice(where), [-way[0], -way[1]], into, within, curves, deep + 1)
}

// Where a line turns sharply: places in `points`. sharp: from how many
// degrees; reach: how far to either side to look, in points.
export function cornersOf (points, closed, sharp = 50, reach = 1) {
  const n = points.length
  const turn = (i) => {
    const [a, b] = closed ? [points[(i - reach + n) % n], points[(i + reach) % n]] : [points[Math.max(0, i - reach)], points[Math.min(n - 1, i + reach)]]
    const [p, q] = [unit(sub(points[i], a)), unit(sub(b, points[i]))]
    return Math.acos(Math.max(-1, Math.min(1, dot(p, q)))) * 180 / Math.PI
  }
  const all = points.map((_, i) => (closed || (i > 0 && i < n - 1) ? turn(i) : 0))
  // (The sharpest of those near each other.)
  return all.map((d, i) => i).filter((i) => all[i] >= sharp && Array.from({ length: reach * 2 + 1 }, (_, k) => i + k - reach).every((j) => { const m = closed ? (j + n) % n : j; return m === i || !(all[m] > all[i] || (all[m] === all[i] && m < i)) }))
}

// Points ([x, y]) as a path's nodes, no further than `within` from them.
// corners: places that stay sharp.
export function fitted (points, { closed = false, within = 1, corners = [], part = 0 } = {}) {
  const list = points.filter((p, i) => !i || Math.hypot(p[0] - points[i - 1][0], p[1] - points[i - 1][1]) > 1e-6)
  if (list.length < 2) return []
  const sharp = new Set(corners.map((i) => points[i]))
  const curves = []
  let run = list
  const next = (i) => list[(i + 1) % list.length]
  const steps = list.slice(0, closed ? undefined : -1).map((p, i) => Math.hypot(next(i)[0] - p[0], next(i)[1] - p[1]))
  const usual = [...steps].sort((p, q) => p - q)[steps.length >> 1]
  const isLong = (l) => l > within * 12 && l > Math.min(usual * 5, within * 60)
  if (closed) {
    // (Begun at a corner, if there is one, or where something straight does.)
    const start = Math.max(0, sharp.size ? list.findIndex((p) => sharp.has(p)) : steps.findIndex(isLong))
    run = [...list.slice(start), ...list.slice(0, start), list[start]]
  }
  // A long way with no points along it is straight, and what comes before and
  // after goes on from it.
  const long = run.slice(1).map((p, i) => isLong(Math.hypot(p[0] - run[i][0], p[1] - run[i][1])))
  const last = run.length - 1
  const cuts = [...run.keys()].filter((i) => !i || i === last || sharp.has(run[i]) || long[i - 1] || long[i])
  const seam = closed && !sharp.has(run[0]) && run.length > 3 && !long[0] && !long.at(-1) && unit(sub(run[1], run.at(-2)))
  const ways = (i, by) => (sharp.has(run[i]) ? null : by < 0 ? (i ? long[i - 1] && unit(sub(run[i], run[i - 1])) : closed && long.at(-1) && unit(sub(run[last], run[last - 1]))) : i < last ? long[i] && unit(sub(run[i], run[i + 1])) : closed && long[0] && unit(sub(run[0], run[1])))
  for (let c = 1; c < cuts.length; c++) {
    const [from, to] = [cuts[c - 1], cuts[c]]
    const some = run.slice(from, to + 1)
    const far = Math.min(2, some.length - 1)
    fit(some, (from === 0 && seam) || ways(from, -1) || unit(sub(some[far], some[0])), (to === last && seam && [-seam[0], -seam[1]]) || ways(to, 1) || unit(sub(some.at(-1 - far), some.at(-1))), within, curves)
  }
  const flat = ([a, b, c, d]) => { const l = Math.hypot(...sub(d, a)); const off = (p) => Math.abs((d[0] - a[0]) * (a[1] - p[1]) - (a[0] - p[0]) * (d[1] - a[1])) / (l || 1); return off(b) < within * 0.15 && off(c) < within * 0.15 }
  const nodes = curves.map((c, i) => newNode(part, i, c[0][0], c[0][1]))
  if (!closed) nodes.push(newNode(part, curves.length, ...curves.at(-1)[3]))
  curves.forEach((c, i) => {
    if (flat(c)) return
    const b = nodes[(i + 1) % nodes.length]
    Object.assign(nodes[i], { ox: c[1][0] - c[0][0], oy: c[1][1] - c[0][1] })
    Object.assign(b, { ix: c[2][0] - c[3][0], iy: c[2][1] - c[3][1] })
  })
  return nodes
}
