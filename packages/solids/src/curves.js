// The curves a sketch is made of, on their own: straight, round or bent.
//
//   { k: 'line', a: [x, y], b: [x, y] }
//   { k: 'arc', c: [x, y], r, from, turn }   radians; turn is how far round,
//                                            and which way (+: against the clock)
//   { k: 'bend', p: [p0, p1, p2, p3] }       a cubic Bézier
//
// Along any of them, t goes from 0 to 1. Cut, turned round, measured, and
// where two of them meet. Used to find what a sketch encloses (regions.js).

const TURN = Math.PI * 2
const mix = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]
export const far = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1])

export function at (c, t) {
  if (c.k === 'line') return mix(c.a, c.b, t)
  if (c.k === 'arc') { const a = c.from + c.turn * t; return [c.c[0] + c.r * Math.cos(a), c.c[1] + c.r * Math.sin(a)] }
  const [p, q, r, s] = c.p
  const u = 1 - t
  const [a, b, d, e] = [u * u * u, 3 * u * u * t, 3 * u * t * t, t * t * t]
  return [a * p[0] + b * q[0] + d * r[0] + e * s[0], a * p[1] + b * q[1] + d * r[1] + e * s[1]]
}

// Which way it's going there (not of length 1).
export function heading (c, t) {
  if (c.k === 'line') return [c.b[0] - c.a[0], c.b[1] - c.a[1]]
  if (c.k === 'arc') { const a = c.from + c.turn * t; const s = Math.sign(c.turn) * c.r; return [-s * Math.sin(a), s * Math.cos(a)] }
  const [p, q, r, s] = c.p
  const u = 1 - t
  const d = [0, 1].map((i) => 3 * (u * u * (q[i] - p[i]) + 2 * u * t * (r[i] - q[i]) + t * t * (s[i] - r[i])))
  if (Math.hypot(...d) > 1e-12) return d
  // (Where a handle has no length, the next point says.)
  const [x, y] = t < 0.5 ? [at(c, t), at(c, t + 1e-3)] : [at(c, t - 1e-3), at(c, t)]
  return [y[0] - x[0], y[1] - x[1]]
}

export function reversed (c) {
  if (c.k === 'line') return { ...c, a: c.b, b: c.a }
  if (c.k === 'arc') return { ...c, from: c.from + c.turn, turn: -c.turn }
  return { ...c, p: [...c.p].reverse() }
}

function halves (p, t) {
  const [a, b, c] = [mix(p[0], p[1], t), mix(p[1], p[2], t), mix(p[2], p[3], t)]
  const [d, e] = [mix(a, b, t), mix(b, c, t)]
  const m = mix(d, e, t)
  return [[p[0], a, d, m], [m, e, c, p[3]]]
}
// The part from one place along it to another.
export function part (c, t0, t1) {
  if (c.k === 'line') return { ...c, a: at(c, t0), b: at(c, t1) }
  if (c.k === 'arc') return { ...c, from: c.from + c.turn * t0, turn: c.turn * (t1 - t0) }
  const right = t0 > 0 ? halves(c.p, t0)[1] : c.p
  return { ...c, p: t1 < 1 ? halves(right, (t1 - t0) / (1 - t0))[0] : right }
}

export function bounds (c) {
  const pts = c.k === 'line' ? [c.a, c.b] : c.k === 'bend' ? c.p : [at(c, 0), at(c, 1)]
  if (c.k === 'arc') {
    const [lo, hi] = c.turn > 0 ? [c.from, c.from + c.turn] : [c.from + c.turn, c.from]
    for (let q = Math.ceil(lo / (Math.PI / 2) - 1e-9); q * Math.PI / 2 <= hi + 1e-9; q++) pts.push([c.c[0] + c.r * Math.cos(q * Math.PI / 2), c.c[1] + c.r * Math.sin(q * Math.PI / 2)])
  }
  const [xs, ys] = [pts.map((p) => p[0]), pts.map((p) => p[1])]
  return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)]
}

export function lengthOf (c) {
  if (c.k === 'line') return far(c.a, c.b)
  if (c.k === 'arc') return Math.abs(c.turn) * c.r
  let [sum, was] = [0, c.p[0]]
  for (let i = 1; i <= 64; i++) { const p = at(c, i / 64); sum += far(p, was); was = p }
  return sum
}

// Twice the area between it and the origin: what a closed chain of them adds
// up to is twice the area inside, and below zero if it goes with the clock.
export function sweep (c) {
  if (c.k === 'line') return c.a[0] * c.b[1] - c.b[0] * c.a[1]
  if (c.k === 'arc') {
    const [p, q] = [at(c, 0), at(c, 1)]
    return c.r * c.r * c.turn + c.c[0] * (q[1] - p[1]) - c.c[1] * (q[0] - p[0])
  }
  // (Exact, for a cubic.)
  const [a, b, d, e] = c.p
  const x = (p, q) => p[0] * q[1] - p[1] * q[0]
  return (6 * x(a, b) + 3 * x(a, d) + x(a, e) + 3 * x(b, d) + 3 * x(b, e) + 6 * x(d, e)) / 10
}

// How hard it turns as it sets off: what tells apart two curves that leave a
// point the same way.
export function bendAt (c) {
  if (c.k === 'line') return 0
  if (c.k === 'arc') return Math.sign(c.turn) / c.r
  const [d, e] = [heading(c, 0), heading(c, 1e-3)]
  const l = Math.hypot(...d)
  return (d[0] * (e[1] - d[1]) - d[1] * (e[0] - d[0])) / (1e-3 * l * l * l)
}

// Points along it, close enough to draw: a sagitta under `fine`.
export function points (c, fine = 0.05) {
  if (c.k === 'line') return [c.a, c.b]
  const n = c.k === 'arc'
    ? Math.max(4, Math.min(360, Math.ceil(Math.abs(c.turn) / (2 * Math.acos(Math.max(0, 1 - Math.min(1, fine / c.r)))) || 4)))
    : Math.max(4, Math.min(64, Math.ceil(Math.sqrt(lengthOf(c) / fine))))
  return Array.from({ length: n + 1 }, (_, i) => at(c, i / n))
}

// ---- where two meet --------------------------------------------------------

// The way along an arc to an angle, or null if it doesn't go there.
function along (c, angle, slack) {
  let d = (angle - c.from) * Math.sign(c.turn)
  d -= Math.floor(d / TURN) * TURN
  const [whole, s] = [Math.abs(c.turn), slack / c.r]
  if (d > TURN - s && whole < TURN) d -= TURN
  return d >= -s && d <= whole + s ? Math.max(0, Math.min(1, d / whole)) : null
}
// The way along a curve to a point on it, or null.
export function whereOn (c, p, slack) {
  if (c.k === 'line') {
    const d = [c.b[0] - c.a[0], c.b[1] - c.a[1]]
    const l2 = d[0] * d[0] + d[1] * d[1]
    if (l2 < 1e-24) return null
    const t = Math.max(0, Math.min(1, ((p[0] - c.a[0]) * d[0] + (p[1] - c.a[1]) * d[1]) / l2))
    return far(at(c, t), p) <= slack ? t : null
  }
  if (c.k === 'arc') return Math.abs(far(p, c.c) - c.r) <= slack ? along(c, Math.atan2(p[1] - c.c[1], p[0] - c.c[0]), slack) : null
  const t = nearestOn(c, p)
  return far(at(c, t), p) <= slack ? t : null
}
// The way along to the place nearest a point.
export function nearestOn (c, p) {
  if (c.k === 'line') {
    const d = [c.b[0] - c.a[0], c.b[1] - c.a[1]]
    return Math.max(0, Math.min(1, ((p[0] - c.a[0]) * d[0] + (p[1] - c.a[1]) * d[1]) / (d[0] * d[0] + d[1] * d[1] || 1)))
  }
  if (c.k === 'arc') {
    const t = along(c, Math.atan2(p[1] - c.c[1], p[0] - c.c[0]), 0)
    return t ?? (far(p, at(c, 0)) < far(p, at(c, 1)) ? 0 : 1)
  }
  let [best, d] = [0, Infinity]
  for (let i = 0; i <= 32; i++) { const n = far(at(c, i / 32), p); if (n < d) [best, d] = [i / 32, n] }
  for (let step = 1 / 32; step > 1e-10; step /= 2) for (const t of [best - step, best + step]) if (t >= 0 && t <= 1) { const n = far(at(c, t), p); if (n < d) [best, d] = [t, n] }
  return best
}

function bySplitting (a, b, slack) {
  const out = []
  let budget = 20000
  const go = (c, s0, s1, d, t0, t1, deep) => {
    if (budget-- < 0) return
    const [p, q] = [bounds(c), bounds(d)]
    if (p[0] > q[2] + slack || q[0] > p[2] + slack || p[1] > q[3] + slack || q[1] > p[3] + slack) return
    if (deep > 24 || Math.max(p[2] - p[0], p[3] - p[1], q[2] - q[0], q[3] - q[1]) < slack / 2) {
      const [s, t] = [(s0 + s1) / 2, (t0 + t1) / 2]
      const here = at(a, s)
      if (!out.some((o) => far(at(a, o[0]), here) < slack * 4)) out.push([s, t])
      return
    }
    const [sm, tm] = [(s0 + s1) / 2, (t0 + t1) / 2]
    for (const [c2, x0, x1] of [[part(c, 0, 0.5), s0, sm], [part(c, 0.5, 1), sm, s1]]) for (const [d2, y0, y1] of [[part(d, 0, 0.5), t0, tm], [part(d, 0.5, 1), tm, t1]]) go(c2, x0, x1, d2, y0, y1, deep + 1)
  }
  go(a, 0, 1, b, 0, 1, 0)
  return out
}

// Everywhere two curves meet: [[t on a, t on b]]. Where one lies along the
// other, that's where each of them ends on the other.
export function meets (a, b, slack = 1e-6) {
  const [p, q] = [bounds(a), bounds(b)]
  if (p[0] > q[2] + slack || q[0] > p[2] + slack || p[1] > q[3] + slack || q[1] > p[3] + slack) return []
  const out = []
  const add = (s, t) => { if (s != null && t != null && !out.some((o) => Math.abs(o[0] - s) < 1e-9 && Math.abs(o[1] - t) < 1e-9)) out.push([s, t]) }
  const ends = () => { for (const t of [0, 1]) { add(whereOn(a, at(b, t), slack), t); add(t, whereOn(b, at(a, t), slack)) } }
  ends()
  const spot = (x) => add(whereOn(a, x, slack), whereOn(b, x, slack))
  if (a.k === 'line' && b.k === 'line') {
    const [d, e] = [heading(a, 0), heading(b, 0)]
    const x = d[0] * e[1] - d[1] * e[0]
    if (Math.abs(x) > 1e-9 * Math.hypot(...d) * Math.hypot(...e)) {
      const s = ((b.a[0] - a.a[0]) * e[1] - (b.a[1] - a.a[1]) * e[0]) / x
      if (s >= 0 && s <= 1) spot(at(a, s))
    }
  } else if (a.k === 'bend' || b.k === 'bend') {
    if (out.length < 2 || !alongside(a, b, slack)) for (const [s, t] of bySplitting(a, b, slack)) if (!out.some((o) => far(at(a, o[0]), at(a, s)) < slack * 8)) out.push([s, t])
  } else if (a.k === 'line' || b.k === 'line') {
    const [l, c] = a.k === 'line' ? [a, b] : [b, a]
    const d = heading(l, 0)
    const len = Math.hypot(...d)
    const u = [d[0] / len, d[1] / len]
    const m = (c.c[0] - l.a[0]) * u[0] + (c.c[1] - l.a[1]) * u[1]
    const off = (c.c[0] - l.a[0]) * u[1] - (c.c[1] - l.a[1]) * u[0]
    const h = c.r * c.r - off * off
    if (h > -2 * c.r * slack) for (const w of h < 2 * c.r * slack ? [0] : [-Math.sqrt(h), Math.sqrt(h)]) spot([l.a[0] + u[0] * (m + w), l.a[1] + u[1] * (m + w)])
  } else {
    const d = far(a.c, b.c)
    if (d > 1e-9 && d <= a.r + b.r + slack && d >= Math.abs(a.r - b.r) - slack) {
      const x = (d * d + a.r * a.r - b.r * b.r) / (2 * d)
      const h = a.r * a.r - x * x
      const u = [(b.c[0] - a.c[0]) / d, (b.c[1] - a.c[1]) / d]
      for (const w of h < 2 * a.r * slack ? [0] : [-Math.sqrt(h), Math.sqrt(h)]) spot([a.c[0] + u[0] * x - u[1] * w, a.c[1] + u[1] * x + u[0] * w])
    }
  }
  return out
}
// (Two bends that are the same bend.)
const alongside = (a, b, slack) => [0.3, 0.5, 0.7].every((t) => whereOn(b, at(a, t), slack * 4) != null) || [0.3, 0.5, 0.7].every((t) => whereOn(a, at(b, t), slack * 4) != null)

// Four bends that are an ellipse, to a ten-thousandth of its size... and
// eight, to a millionth.
export function ellipse (c, a, b, turned = 0, n = 8) {
  const k = 4 / 3 * Math.tan(Math.PI / 2 / n)
  const put = (x, y) => [c[0] + x * a * Math.cos(turned) - y * b * Math.sin(turned), c[1] + x * a * Math.sin(turned) + y * b * Math.cos(turned)]
  return Array.from({ length: n }, (_, i) => {
    const [s, e] = [i * TURN / n, (i + 1) * TURN / n]
    return { k: 'bend', p: [put(Math.cos(s), Math.sin(s)), put(Math.cos(s) - k * Math.sin(s), Math.sin(s) + k * Math.cos(s)), put(Math.cos(e) + k * Math.sin(e), Math.sin(e) - k * Math.cos(e)), put(Math.cos(e), Math.sin(e))] }
  })
}

// A smooth curve through points (each bend's handles from the points either
// side of it), as bends.
export function through (pts, closed = false) {
  const n = pts.length
  if (n < 2) return []
  if (n === 2) return [{ k: 'line', a: pts[0], b: pts[1] }]
  // (The second derivative is the same on both sides of every point: a
  // natural cubic, solved along the chord so uneven points don't kink it.)
  const m = closed ? n : n - 1
  const h = Array.from({ length: m }, (_, i) => Math.max(1e-9, Math.sqrt(far(pts[i], pts[(i + 1) % n]))))
  const slopes = [0, 1].map((x) => slopesOf(pts.map((p) => p[x]), h, closed))
  return h.map((w, i) => {
    const j = (i + 1) % n
    const [p, q] = [pts[i], pts[j]]
    return { k: 'bend', p: [p, [p[0] + slopes[0][i] * w / 3, p[1] + slopes[1][i] * w / 3], [q[0] - slopes[0][j] * w / 3, q[1] - slopes[1][j] * w / 3], q] }
  })
}
function slopesOf (v, h, closed) {
  const n = v.length
  const rows = Array.from({ length: n }, () => new Array(n + 1).fill(0))
  for (let i = 0; i < n; i++) {
    const r = rows[i]
    if (!closed && (i === 0 || i === n - 1)) {
      const [o, w] = i ? [i - 1, h[i - 1]] : [1, h[0]]
      r[i] = 2; r[o] = 1; r[n] = 3 * (i ? v[i] - v[o] : v[o] - v[i]) / w
      continue
    }
    const [a, b] = [(i + n - 1) % n, (i + 1) % n]
    const [ha, hb] = [h[(i + h.length - 1) % h.length], h[i]]
    r[a] += hb; r[i] += 2 * (ha + hb); r[b] += ha
    r[n] = 3 * (hb * (v[i] - v[a]) / ha + ha * (v[b] - v[i]) / hb)
  }
  return solveRows(rows)
}
// (Small, and always solvable: the middle of each row outweighs its sides.)
function solveRows (m) {
  const n = m.length
  for (let c = 0; c < n; c++) {
    let p = c
    for (let r = c + 1; r < n; r++) if (Math.abs(m[r][c]) > Math.abs(m[p][c])) p = r
    ;[m[c], m[p]] = [m[p], m[c]]
    for (let r = c + 1; r < n; r++) { const f = m[r][c] / m[c][c]; if (f) for (let k = c; k <= n; k++) m[r][k] -= f * m[c][k] }
  }
  const x = new Array(n).fill(0)
  for (let r = n - 1; r >= 0; r--) { let s = m[r][n]; for (let k = r + 1; k < n; k++) s -= m[r][k] * x[k]; x[r] = s / m[r][r] }
  return x
}
