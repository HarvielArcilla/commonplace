// Moving, resizing and turning shapes by hand: the sums, without the canvas.
// A shape's turn is in degrees about its middle; x, y, w and h are the box it
// would have unturned. No DOM code.

const rad = (deg) => (deg * Math.PI) / 180

export const middle = (s) => ({ x: s.x + s.w / 2, y: s.y + s.h / 2 })

export function around (p, c, deg) {
  if (!deg) return { x: p.x, y: p.y }
  const [cos, sin] = [Math.cos(rad(deg)), Math.sin(rad(deg))]
  const [dx, dy] = [p.x - c.x, p.y - c.y]
  return { x: c.x + cos * dx - sin * dy, y: c.y + sin * dx + cos * dy }
}

// A place on the canvas, as it would be if the shape weren't turned.
export const unturned = (s, p) => around(p, middle(s), -(s.turn || 0))

// The box around a turned shape.
export function turnedBox (s) {
  if (!s.turn) return { x: s.x, y: s.y, w: s.w, h: s.h }
  const c = middle(s)
  const ps = [[s.x, s.y], [s.x + s.w, s.y], [s.x, s.y + s.h], [s.x + s.w, s.y + s.h]].map(([x, y]) => around({ x, y }, c, s.turn))
  const [xs, ys] = [ps.map((p) => p.x), ps.map((p) => p.y)]
  return { x: Math.min(...xs), y: Math.min(...ys), w: Math.max(...xs) - Math.min(...xs), h: Math.max(...ys) - Math.min(...ys) }
}

// A box dragged by a handle ('nw', 'n', 'ne' ...) to p. keep: its shape
// stays the same. The side across from the handle stays where it is, turned
// or not. least: [w, h].
export function resized (s, handle, p, { keep = false, least = [1, 1] } = {}) {
  const q = unturned(s, p)
  const [east, west, south, north] = ['e', 'w', 's', 'n'].map((d) => handle.includes(d))
  let w = east ? q.x - s.x : west ? s.x + s.w - q.x : s.w
  let h = south ? q.y - s.y : north ? s.y + s.h - q.y : s.h
  w = Math.max(least[0], w)
  h = Math.max(least[1], h)
  if (keep && s.w && s.h) {
    const k = (east || west) && (south || north) ? Math.max(w / s.w, h / s.h) : east || west ? w / s.w : h / s.h
    w = s.w * k
    h = s.h * k
  }
  // What must stay put: the far corner, or the middle of a side that didn't move.
  const hold = { x: west ? 1 : east ? 0 : 0.5, y: north ? 1 : south ? 0 : 0.5 }
  const was = around({ x: s.x + s.w * hold.x, y: s.y + s.h * hold.y }, middle(s), s.turn || 0)
  // The new middle, so that the same place on the new box is there.
  const c = around({ x: was.x + w * (0.5 - hold.x), y: was.y + h * (0.5 - hold.y) }, was, s.turn || 0)
  return { x: c.x - w / 2, y: c.y - h / 2, w, h }
}

// The turn for a handle above the shape dragged to p (held to quarters and
// eighths when near one).
export function turnTo (s, p, near = 3) {
  const c = middle(s)
  const a = (Math.atan2(p.x - c.x, c.y - p.y) * 180) / Math.PI
  const held = Math.round(a / 45) * 45
  const deg = Math.abs(a - held) <= near ? held : Math.round(a)
  return deg === -180 ? 180 : deg
}

// Several shapes made larger or smaller together: each one's fields, when
// the box around them all goes from one to another.
export function scaled (s, from, to) {
  const kx = to.w / (from.w || 1)
  const ky = to.h / (from.h || 1)
  const out = { x: to.x + (s.x - from.x) * kx, y: to.y + (s.y - from.y) * ky, w: s.w * kx, h: s.h * ky }
  if (s.points) out.points = s.points.map((n, i) => n * (i % 2 ? ky : kx))
  if (s.type === 'text' && s.size) out.size = s.size * Math.sqrt(Math.abs(kx * ky))
  return out
}

// How far to nudge a box so that an edge or its middle lines up with one of
// the others', when one is within reach: { dx, dy, lines: [{ x1, y1, x2, y2 }] }.
// edges: which of its own count, for a box being resized by a handle.
export function lineUp (box, others, reach, edges = { x: [0, 0.5, 1], y: [0, 0.5, 1] }) {
  const best = { x: null, y: null }
  for (const axis of ['x', 'y']) {
    const size = axis === 'x' ? 'w' : 'h'
    for (const k of edges[axis]) {
      const mine = box[axis] + box[size] * k
      for (const o of others) {
        for (const j of [0, 0.5, 1]) {
          const d = o[axis] + o[size] * j - mine
          if (Math.abs(d) <= reach && (!best[axis] || Math.abs(d) < Math.abs(best[axis].d))) best[axis] = { d, at: mine + d }
        }
      }
    }
  }
  const [dx, dy] = [best.x?.d || 0, best.y?.d || 0]
  const now = { ...box, x: box.x + dx, y: box.y + dy }
  const lines = []
  for (const axis of ['x', 'y']) {
    if (!best[axis]) continue
    const { at } = best[axis]
    const [across, size, far] = axis === 'x' ? ['y', 'h', 'w'] : ['x', 'w', 'h']
    const on = [now, ...others.filter((o) => [0, 0.5, 1].some((j) => Math.abs(o[axis] + o[far] * j - at) < 0.01))]
    const [a, b] = [Math.min(...on.map((o) => o[across])), Math.max(...on.map((o) => o[across] + o[size]))]
    lines.push(axis === 'x' ? { x1: at, y1: a, x2: at, y2: b } : { x1: a, y1: at, x2: b, y2: at })
  }
  return { dx, dy, lines }
}
