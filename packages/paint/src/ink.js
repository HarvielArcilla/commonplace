// Laying down a stroke: a brush's tip, again and again along it, turned,
// sized and shaded as the hand and the brush say. The same stroke comes out
// the same everywhere, so what looks like chance is worked out from it.

import { unpackPoints } from './model.js'
import { fromHsv, hsvOf } from './colors.js'

export const make = (w, h) => new OffscreenCanvas(Math.max(1, Math.ceil(w)), Math.max(1, Math.ceil(h)))

const chance = (seed) => { let s = seed >>> 0; return () => { s = s + 0x6D2B79F5 >>> 0; let t = Math.imul(s ^ s >>> 15, 1 | s); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296 } }

// Points along a stroke, close enough together to look like a line. (Not
// more than that many: one that crosses the page thousands of times is
// drawn with wider gaps.) state goes on from where the last call left off,
// up to the last piece, which isn't settled till the stroke is.
const DABS = 120000
function along (pts, step, state, done, each) {
  if (!state.i) { state.i = 1; state.left = 0; state.gone = 0; state.turn = pts.length > 1 ? Math.atan2(pts[1][1] - pts[0][1], pts[1][0] - pts[0][0]) : 0; each(pts[0], state) }
  const end = done ? pts.length : pts.length - 1
  for (; state.i < end; state.i++) {
    const i = state.i
    // (Curved through the middles of what was drawn, so corners are round.)
    const [a, b, c] = [pts[Math.max(0, i - 2)], pts[i - 1], pts[i]]
    const mid = (p, q) => p.map((n, j) => (n + q[j]) / 2)
    const from = i > 1 ? mid(a, b) : b
    const to = i < pts.length - 1 ? mid(b, c) : c
    const long = Math.hypot(b[0] - from[0], b[1] - from[1]) + Math.hypot(to[0] - b[0], to[1] - b[1])
    if (!long) continue
    // Every step along, however the points fall.
    let at = step - state.left
    for (; at <= long; at += step) {
      const t = at / long
      const [p, q, r] = [(1 - t) * (1 - t), 2 * (1 - t) * t, t * t]
      const [dx, dy] = [(1 - t) * (b[0] - from[0]) + t * (to[0] - b[0]), (1 - t) * (b[1] - from[1]) + t * (to[1] - b[1])]
      if (dx || dy) state.turn = Math.atan2(dy, dx)
      state.now = state.gone + at
      each(from.map((n, j) => p * n + q * b[j] + r * to[j]), state)
    }
    state.left = long - (at - step)
    state.gone += long
  }
}
const lengthOf = (pts) => { let far = 0; for (let i = 1; i < pts.length; i++) far += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]); return far }

// ---- tips --------------------------------------------------------------------------------

const TIP = 128
const spots = (n, seed, put) => { const r = chance(seed); for (let i = 0; i < n; i++) put(r, i) }
const TIPS = {
  square: (g) => g.fillRect(2, 2, TIP - 4, TIP - 4),
  // Across the way it goes, so the hairs draw lines.
  bristle: (g) => spots(210, 7, (r) => { const [y, x] = [(r() * 2 - 1) * 0.94, (r() * 2 - 1) * 0.2]; g.globalAlpha = 0.35 + 0.65 * r(); g.beginPath(); g.arc(TIP / 2 * (1 + x), TIP / 2 * (1 + y * Math.sqrt(1 - x * x)), 0.8 + 2.6 * r() * r(), 0, 7); g.fill() }),
  chalk: (g) => {
    spots(1500, 3, (r) => { const [d, a] = [Math.sqrt(r()), r() * 7]; g.globalAlpha = (0.25 + 0.75 * r()) * (d > 0.75 ? (1 - d) * 4 : 1); g.beginPath(); g.arc(TIP / 2 * (1 + d * Math.cos(a) * 0.96), TIP / 2 * (1 + d * Math.sin(a) * 0.96), 1 + 3 * r(), 0, 7); g.fill() })
  },
  splatter: (g) => spots(90, 11, (r) => { const [d, a, big] = [r() ** 0.8, r() * 7, r() ** 5]; g.beginPath(); g.arc(TIP / 2 * (1 + d * 0.9 * Math.cos(a)), TIP / 2 * (1 + d * 0.9 * Math.sin(a)), 0.7 + 9 * big, 0, 7); g.fill() })
}

const kept = new Map() // what tips came out as, the ones used last
function keep (key, made) {
  let c = kept.get(key)
  if (c) kept.delete(key); else c = made()
  kept.set(key, c)
  if (kept.size > 90) kept.delete(kept.keys().next().value)
  return c
}

// A tip as big as it's needed, in a color.
function tipOf (b, size, color) {
  const px = Math.min(512, 2 ** (Math.ceil(Math.log2(Math.max(4, size)) * 2) / 2))
  const shape = b.tip === 'image' ? b.img.a : `${b.tip}${b.tip === 'round' ? b.hard : ''}`
  return keep(`${shape} ${Math.round(px)} ${color}`, () => {
    const from = b.tip === 'round' ? null : keep(shape, () => (b.tip === 'image' ? pictureTip(b.img) : drawnTip(b.tip)))
    const long = from ? Math.max(from.width, from.height) : 1
    const c = make(from ? px * from.width / long : px, from ? px * from.height / long : px)
    const g = c.getContext('2d')
    g.fillStyle = color
    if (from) {
      g.imageSmoothingQuality = 'high'
      g.drawImage(from, 0, 0, c.width, c.height)
      g.globalCompositeOperation = 'source-in'
      g.fillRect(0, 0, c.width, c.height)
      return c
    }
    // (Soft from the middle out, or only at the very edge.)
    const r = px / 2
    const soft = g.createRadialGradient(r, r, 0, r, r, r)
    const from1 = Math.min(b.hard, 1 - 1.5 / r)
    for (let i = 0; i <= 10; i++) soft.addColorStop(from1 + (1 - from1) * i / 10, `rgba(0,0,0,${(0.5 + 0.5 * Math.cos(Math.PI * i / 10)).toFixed(3)})`)
    g.fillStyle = soft
    g.fillRect(0, 0, c.width, c.height)
    g.globalCompositeOperation = 'source-in'
    g.fillStyle = color
    g.fillRect(0, 0, c.width, c.height)
    return c
  })
}
function drawnTip (tip) { const c = make(TIP, TIP); TIPS[tip](c.getContext('2d')); return c }
function pictureTip ({ w, h, a }) {
  const c = make(w, h)
  const g = c.getContext('2d')
  const d = g.createImageData(w, h)
  const s = atob(a)
  for (let i = 0; i < w * h; i++) d.data[i * 4 + 3] = s.charCodeAt(i)
  g.putImageData(d, 0, 0)
  return c
}

// ---- grain -------------------------------------------------------------------------------

const GRAIN = 256
// Where the surface doesn't take paint (0..1 at x, y). It goes round at the
// edges, so it can be laid side by side.
const SURFACES = {
  paper: () => { const [a, b] = [noise(64, 5), noise(128, 6)]; return (x, y) => Math.max(0, Math.min(1, (0.62 * a(x, y) + 0.38 * b(x, y) - 0.42) * 3.4)) },
  rough: () => { const [a, b] = [noise(32, 8), noise(128, 9)]; return (x, y) => Math.max(0, Math.min(1, (0.55 * a(x, y) + 0.45 * b(x, y) - 0.44) * 6)) },
  canvas: () => { const a = noise(64, 4); return (x, y) => { const [u, v] = [x / GRAIN * 48 * Math.PI, y / GRAIN * 48 * Math.PI]; const over = Math.sin(u) * Math.sin(v) > 0 ? Math.abs(Math.sin(u)) : Math.abs(Math.sin(v)); return Math.max(0, Math.min(1, 1 - over ** 0.6 + 0.35 * (a(x, y) - 0.5))) } }
}
function noise (n, seed) {
  const r = chance(seed)
  const at = Float32Array.from({ length: n * n }, r)
  const s = (t) => t * t * (3 - 2 * t)
  return (x, y) => {
    const [u, v] = [x / GRAIN * n, y / GRAIN * n]
    const [i, j] = [Math.floor(u), Math.floor(v)]
    const [p, q] = [s(u - i), s(v - j)]
    const g = (a, b) => at[(b % n) * n + a % n]
    return (g(i, j) * (1 - p) + g(i + 1, j) * p) * (1 - q) + (g(i, j + 1) * (1 - p) + g(i + 1, j + 1) * p) * q
  }
}
const surfaces = new Map()
function surface (kind) {
  if (!surfaces.has(kind)) {
    const c = make(GRAIN, GRAIN)
    const g = c.getContext('2d')
    const d = g.createImageData(GRAIN, GRAIN)
    const f = SURFACES[kind]()
    for (let y = 0; y < GRAIN; y++) for (let x = 0; x < GRAIN; x++) d.data[(y * GRAIN + x) * 4 + 3] = 255 * f(x, y)
    g.putImageData(d, 0, 0)
    surfaces.set(kind, c)
  }
  return surfaces.get(kind)
}
// Takes the grain out of a stroke that's been laid down; g's origin is the
// painting's, so the grain stays where it is.
export function takeGrain (g, b, box) {
  if (b.grain === 'none' || !b.depth) return
  g.save()
  g.globalCompositeOperation = 'destination-out'
  g.globalAlpha = b.depth
  const p = g.createPattern(surface(b.grain), 'repeat')
  if (b.grainSize !== 1) p.setTransform(new DOMMatrix().scale(b.grainSize))
  g.fillStyle = p
  g.fillRect(box.x, box.y, box.w, box.h)
  g.restore()
}

// ---- a stroke ----------------------------------------------------------------------------

// How far from its points a stroke can reach.
export const reachOf = (b, size) => size * (0.5 + b.scatter) * (1 + b.tilt) * (1 + b.varySize) * 1.45 + 3

const plain = (b) => b.tip === 'round' && b.hard === 1 && b.flow === 1 && !b.pressFlow && !b.varyFlow && !b.varyHue && !b.varyLight && !b.tilt

// Lays a stroke down on g (whose origin is the painting's). ways: the ways
// it's drawn, mirrored or not, each [a, b, c, d, e, f]. state: {} to go on
// from later with more of the same stroke; done: whether this is all of it.
export function layDown (g, m, b, ways, state = {}, done = true) {
  const pts = unpackPoints(m.points, m.lean)
  if (!pts.length) return
  const size = m.size
  const far = b.taper && done ? lengthOf(pts) : 0
  const ends = b.taper * size * 6
  const step = Math.max(0.35, size * b.gap, lengthOf(pts) * b.count / DABS)
  state.roll ||= chance(Math.imul(m.points[0] | 0, 73856093) ^ Math.imul(m.points[1] | 0, 19349663) ^ Math.round(size * 10))
  const roll = state.roll
  const [h, s, v] = b.varyHue || b.varyLight ? hsvOf(m.color) : []
  // (A few shades to pick from, not a new one each time.)
  state.shades ||= h == null ? null : Array.from({ length: 14 }, () => fromHsv(h + (roll() - 0.5) * 360 * b.varyHue, s, Math.max(0, Math.min(1, v + (roll() - 0.5) * b.varyLight))))
  const base = g.getTransform()
  const flat = plain(b)
  const color = m.erase ? '#000000' : m.color
  g.fillStyle = color
  if (flat) g.beginPath()
  g.imageSmoothingQuality = 'medium'
  along(pts, step, state, done, ([x0, y0, press, lean = 0, way = 0], { turn, now = 0 }) => {
    for (let k = 0; k < b.count; k++) {
      const p = 2 * press
      let across = size * (1 - b.pressSize + b.pressSize * (p <= 1 ? p : 1 + (p - 1) * 0.45))
      if (b.varySize) across *= 1 - b.varySize * roll()
      if (ends) across *= Math.min(1, 0.06 + 0.94 * Math.min(now, far ? far - now : Infinity) / ends)
      const leans = b.tilt * lean / 90
      across = Math.max(0.6, across * (1 + leans))
      let angle = b.angle * Math.PI / 180 + (b.follow ? turn : 0)
      if (leans > 0.1 && !b.follow) angle = way * Math.PI / 180
      if (b.varyAngle) angle += (roll() - 0.5) * 2 * Math.PI * b.varyAngle
      let [x, y] = [x0, y0]
      if (b.scatter) { const [far, a] = [Math.sqrt(roll()) * b.scatter * size, roll() * 2 * Math.PI]; x += far * Math.cos(a); y += far * Math.sin(a) }
      const thin = b.round * (1 - 0.55 * leans)
      if (flat) {
        const r = across / 2
        for (const [a, bb, c, d, e, f] of ways) {
          // (Mirrored, it leans the other way.)
          const at = [a * x + c * y + e, bb * x + d * y + f, a * d < 0 ? -angle : angle]
          g.moveTo(at[0] + r * Math.cos(at[2]), at[1] + r * Math.sin(at[2]))
          if (thin === 1) g.arc(at[0], at[1], r, at[2], at[2] + Math.PI * 2); else g.ellipse(at[0], at[1], r, r * thin, at[2], 0, Math.PI * 2)
        }
        continue
      }
      let flow = b.flow * (1 - b.pressFlow + b.pressFlow * Math.min(1.6, p)) * (1 - 0.45 * leans)
      if (b.varyFlow) flow *= 1 - b.varyFlow * roll()
      const tip = tipOf(b, across, state.shades ? state.shades[Math.floor(roll() * 14)] : color)
      const long = Math.max(tip.width, tip.height)
      const [w, hh] = [across * tip.width / long, across * tip.height / long * thin]
      g.globalAlpha = Math.max(0, Math.min(1, flow))
      for (const way of ways) {
        g.setTransform(base)
        g.transform(...way)
        g.translate(x, y)
        g.rotate(angle)
        g.drawImage(tip, -w / 2, -hh / 2, w, hh)
      }
    }
  })
  g.setTransform(base)
  g.globalAlpha = 1
  if (flat) g.fill()
}

// The ways a mirrored mark is drawn: as it is, and across each axis.
export function waysOf (mirror) {
  const out = [[1, 0, 0, 1, 0, 0]]
  const { x = null, y = null } = mirror || {}
  if (x != null) out.push([-1, 0, 0, 1, 2 * x, 0])
  if (y != null) out.push([1, 0, 0, -1, 0, 2 * y])
  if (x != null && y != null) out.push([-1, 0, 0, -1, 2 * x, 2 * y])
  return out
}
