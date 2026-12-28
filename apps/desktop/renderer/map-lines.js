// Lines and outlines on a map that may be a globe: made ready once, then
// drawn at any size with only the points that make a difference at it.
// Closer in, the globe opens out into a flat map (`flat`, 0 to 1), which is
// where the streets take over. No DOM code.

import { RAD, X, Y, latOf, lonOf } from './map-math.js'

const TAU = Math.PI * 2
const FINE = 0.6 // px: a point that moves a line less than this is left out
const LONGEST = 3 * RAD // a longer stretch gets points between, to bend with the globe

// How it's looked at. view: { x, y: the middle, in map measure; k: px across
// the whole world, flat }.
export function camera (view, W, H, flat = 1) {
  const [lon, lat] = [lonOf(view.x) * RAD, latOf(view.y) * RAD]
  const [sl, cl, sp, cp] = [Math.sin(lon), Math.cos(lon), Math.sin(lat), Math.cos(lat)]
  return { ...view, W, H, flat, R: view.k / TAU / cp, sl, cl, sp, cp }
}

// How far each point of a line is from where the line would go without it,
// and without all that matter less (Douglas-Peucker, all the way down).
function weigh (ux, uy, uz) {
  const n = ux.length
  const matters = new Float32Array(n)
  matters[0] = matters[n - 1] = Infinity
  const todo = [[0, n - 1, Infinity]]
  while (todo.length) {
    const [a, b, most] = todo.pop()
    if (b - a < 2) continue
    const [dx, dy, dz] = [ux[b] - ux[a], uy[b] - uy[a], uz[b] - uz[a]]
    const len = dx * dx + dy * dy + dz * dz
    let far = -1
    let at = a + 1
    for (let i = a + 1; i < b; i++) {
      const [px, py, pz] = [ux[i] - ux[a], uy[i] - uy[a], uz[i] - uz[a]]
      const t = len ? Math.max(0, Math.min(1, (px * dx + py * dy + pz * dz) / len)) : 0
      const d = (px - t * dx) ** 2 + (py - t * dy) ** 2 + (pz - t * dz) ** 2
      if (d > far) { far = d; at = i }
    }
    const m = matters[at] = Math.min(most, Math.sqrt(far))
    todo.push([a, at, m], [at, b, m])
  }
  return matters
}

// pts: [[x, y], …] in map measure, or with `degrees`, [[lon, lat], …].
// closed: an outline to fill, not a line.
export function lineOf (pts, { closed = false, degrees = false } = {}) {
  let turns = 0
  let flat = pts.map(([a, b], i) => {
    if (!degrees) return [a, b, latOf(b)]
    // (Across the date line, in one piece.)
    if (i) { const d = a - pts[i - 1][0]; if (d > 180) turns--; else if (d < -180) turns++ }
    return [X(a) + turns, Y(b), b]
  })
  if (closed && !degrees) {
    const [a, b] = [flat[0], flat.at(-1)]
    if (a[0] !== b[0] || a[1] !== b[1]) flat.push(a)
  }
  if (!degrees) {
    flat = flat.flatMap((p, i) => {
      const q = flat[i - 1]
      if (!q) return [p]
      const parts = Math.min(120, Math.ceil(Math.max(Math.abs(p[0] - q[0]) * TAU, Math.abs(p[2] - q[2]) * RAD) / LONGEST))
      return parts < 2 ? [p] : Array.from({ length: parts }, (_, j) => { const t = (j + 1) / parts; const y = q[1] + (p[1] - q[1]) * t; return [q[0] + (p[0] - q[0]) * t, y, latOf(y)] })
    })
  }
  const n = flat.length
  const l = { n, closed, foot: closed && turns !== 0, mx: new Float64Array(n), my: new Float64Array(n), ux: new Float64Array(n), uy: new Float64Array(n), uz: new Float64Array(n), x0: Infinity, x1: -Infinity, y0: Infinity, y1: -Infinity }
  const mid = [0, 0, 0]
  flat.forEach(([x, y, lat], i) => {
    const [lon, c] = [lonOf(x) * RAD, Math.cos(lat * RAD)]
    l.mx[i] = x; l.my[i] = y
    mid[0] += l.ux[i] = c * Math.cos(lon)
    mid[1] += l.uy[i] = c * Math.sin(lon)
    mid[2] += l.uz[i] = Math.sin(lat * RAD)
    if (x < l.x0) l.x0 = x
    if (x > l.x1) l.x1 = x
    if (y < l.y0) l.y0 = y
    if (y > l.y1) l.y1 = y
  })
  // (All of it is within `reach` of its middle: to tell when it's behind.)
  const len = Math.hypot(...mid) || 1
  l.mid = mid.map((v) => v / len)
  let least = 1
  for (let i = 0; i < n; i++) least = Math.min(least, l.ux[i] * l.mid[0] + l.uy[i] * l.mid[1] + l.uz[i] * l.mid[2])
  l.reach = Math.acos(Math.max(-1, least))
  l.matters = weigh(l.ux, l.uy, l.uz)
  return l
}

// Where a place is: [x, y] on the sheet, or null round the back of the globe.
export function placed (cam, x, y) {
  let dx = x - cam.x
  dx -= Math.round(dx)
  const [fx, fy] = [cam.W / 2 + dx * cam.k, cam.H / 2 + (y - cam.y) * cam.k]
  if (cam.flat === 1) return [fx, fy]
  const [lon, lat] = [lonOf(x) * RAD, latOf(y) * RAD]
  const c = Math.cos(lat)
  const [ux, uy, uz] = [c * Math.cos(lon), c * Math.sin(lon), Math.sin(lat)]
  const near = ux * cam.cl + uy * cam.sl
  if (uz * cam.sp + near * cam.cp < 0.02) return null
  const [gx, gy] = [cam.W / 2 + cam.R * (uy * cam.cl - ux * cam.sl), cam.H / 2 - cam.R * (uz * cam.cp - near * cam.sp)]
  return [gx + (fx - gx) * cam.flat, gy + (fy - gy) * cam.flat]
}

// What's at a spot on the sheet: [x, y] in map measure, or null beside the
// globe.
export function spotAt (cam, a, b) {
  const [px, py] = [a - cam.W / 2, b - cam.H / 2]
  if (cam.flat === 1) return [cam.x + px / cam.k, cam.y + py / cam.k]
  const [gx, gy] = [px / cam.R, -py / cam.R]
  const d = gx * gx + gy * gy
  if (d > 0.999 && cam.flat === 0) return null
  const z = Math.sqrt(Math.max(0, 1 - d))
  const near = z * cam.cp - gy * cam.sp
  const lon = Math.atan2(gx * cam.cl + near * cam.sl, near * cam.cl - gx * cam.sl)
  let at = [X(lon / RAD), Y(Math.asin(Math.max(-1, Math.min(1, gy * cam.cp + z * cam.sp))) / RAD)]
  // (Part globe, part flat: closer and closer to what's drawn there.)
  for (let i = 0; cam.flat > 0 && i < 8; i++) {
    const was = placed(cam, ...at)
    if (!was) return null
    at = [at[0] + (a - was[0]) / cam.k, at[1] + (b - was[1]) / cam.k]
  }
  return at
}

// Puts a line into the path being made on g. (Outlines end where they began,
// and are never closed with closePath(): Chromium looks over the whole path
// each time, which with a world of islands took longer than all the rest.)
export function trace (g, l, cam) {
  if (cam.flat === 1) onFlat(g, l, cam); else onGlobe(g, l, cam)
}

function onFlat (g, l, cam) {
  const { W, H, k } = cam
  const [left, right, top, bottom] = [cam.x - W / 2 / k, cam.x + W / 2 / k, cam.y - H / 2 / k, cam.y + H / 2 / k]
  if (l.y1 < top || (l.y0 > bottom && !l.foot)) return
  const least = FINE / cam.R
  for (let by = Math.ceil(left - l.x1); by <= Math.floor(right - l.x0); by++) {
    // (A stretch that's all off the same side is as good as its two ends.)
    let side = 0
    let held = -1
    let begun = false
    let start = null
    for (let i = 0; i < l.n; i++) {
      if (l.matters[i] < least) continue
      const [x, y] = [l.mx[i] + by, l.my[i]]
      const s = x < left ? 1 : x > right ? 2 : y < top ? 3 : y > bottom ? 4 : 0
      if (s && s === side && i < l.n - 1) { held = i; continue }
      if (held >= 0) { g.lineTo(W / 2 + (l.mx[held] + by - cam.x) * k, H / 2 + (l.my[held] - cam.y) * k); held = -1 }
      side = s
      const [a, b] = [W / 2 + (x - cam.x) * k, H / 2 + (y - cam.y) * k]
      if (begun) g.lineTo(a, b); else { g.moveTo(a, b); start = [a, b] }
      begun = true
    }
    // (Antarctica goes all the way around: closed along the bottom.)
    if (l.foot) { g.lineTo(W / 2 + (l.mx[l.n - 1] + by - cam.x) * k, H / 2 + (1 - cam.y) * k); g.lineTo(W / 2 + (l.mx[0] + by - cam.x) * k, H / 2 + (1 - cam.y) * k) }
    if (l.closed && start) g.lineTo(...start)
  }
}

// Only the side towards us. What's behind is brought out to the edge, which
// leaves everything in front on the side of the outline it was on; or on the
// other, if the outline goes around the point furthest from us. Then the
// whole globe is taken in once more (outlines are filled even-odd).
function onGlobe (g, l, cam) {
  const { W, H, k, R, flat, sl, cl, sp, cp } = cam
  const toMiddle = Math.acos(Math.max(-1, Math.min(1, l.mid[0] * cp * cl + l.mid[1] * cp * sl + l.mid[2] * sp)))
  // (Round the back, or far off to the side of what's on the sheet.)
  const half = Math.hypot(W, H) / 2
  const seen = half > R * 0.9 ? Math.PI / 2 : Math.asin(half / R) * 1.3 + 0.1
  if (toMiddle > seen + l.reach) return
  const least = FINE / R
  const rim = R * (1 + 2 * flat) // (out of sight, once it starts to open out)
  const [mx, my] = [W / 2, H / 2]
  let begun = false
  let start = null
  // (As on the flat one: of a stretch that's off one side, only its ends.)
  let side = 0
  let held = null
  const to = (a, b) => {
    if (!begun) { g.moveTo(a, b); start = [a, b]; begun = true; side = 0; held = null; return }
    const s = a < 0 ? 1 : a > W ? 2 : b < 0 ? 3 : b > H ? 4 : 0
    if (s && s === side) { held = [a, b]; return }
    if (held) { g.lineTo(held[0], held[1]); held = null }
    side = s
    g.lineTo(a, b)
  }
  let angle = 0 // along the edge
  const along = (next) => {
    let turn = next - angle
    turn -= Math.round(turn / TAU) * TAU
    const steps = Math.ceil(Math.abs(turn) / 0.05)
    for (let i = 1; i <= steps; i++) to(mx + rim * Math.cos(angle + turn * i / steps), my + rim * Math.sin(angle + turn * i / steps))
    angle = next
  }
  let [X0, Y0, Z0] = [0, 0, 0]
  let first = true
  let behind = false
  for (let i = 0; i < l.n; i++) {
    if (l.matters[i] < least) continue
    const near = l.ux[i] * cl + l.uy[i] * sl
    const x = l.uy[i] * cl - l.ux[i] * sl
    const y = l.uz[i] * cp - near * sp
    const z = l.uz[i] * sp + near * cp
    if (!first && (z > 0) !== (Z0 > 0)) {
      // (Over the edge, just where it crosses it.)
      const t = Z0 / (Z0 - z)
      const at = Math.atan2(-(Y0 + (y - Y0) * t), X0 + (x - X0) * t)
      if (z > 0 && l.closed) along(at)
      angle = at
      to(mx + rim * Math.cos(at), my + rim * Math.sin(at))
    }
    if (z > 0) {
      let a = R * x
      let b = -R * y
      if (flat) {
        let dx = l.mx[i] - cam.x
        dx -= Math.round(dx)
        a += (dx * k - a) * flat
        b += ((l.my[i] - cam.y) * k - b) * flat
      }
      to(mx + a, my + b)
    } else {
      behind = true
      const at = Math.atan2(-y, x)
      if (!l.closed) { if (held) g.lineTo(held[0], held[1]); begun = false }
      else if (first) { angle = at; to(mx + rim * Math.cos(at), my + rim * Math.sin(at)) } else if (Math.abs(Math.sin((at - angle) / 2)) > 0.01) along(at)
    }
    X0 = x; Y0 = y; Z0 = z; first = false
  }
  if (held) g.lineTo(held[0], held[1])
  if (!l.closed || !start) return
  g.lineTo(...start)
  if (behind && around(l, cam.x + 0.5, 1 - cam.y)) { g.moveTo(mx + rim, my); g.arc(mx, my, rim, 0, TAU) }
}

// Whether an outline goes around a place.
export function around (l, x, y) {
  let odd = false
  if (y < l.y0 || (y > l.y1 && !l.foot)) return false
  for (let at = x + Math.ceil(l.x0 - x); at <= l.x1; at++) {
    for (let i = 0, j = l.n - 1; i < l.n; j = i++) {
      if (l.foot && !i) continue // (it has no way back but along the bottom)
      if ((l.my[i] > y) !== (l.my[j] > y) && at < (l.mx[j] - l.mx[i]) * (y - l.my[i]) / (l.my[j] - l.my[i]) + l.mx[i]) odd = !odd
    }
    if (l.foot) for (const i of [0, l.n - 1]) if ((l.my[i] < y) && at < l.mx[i]) odd = !odd
  }
  return odd
}
