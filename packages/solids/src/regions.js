// What a sketch encloses. Its curves are cut wherever they meet; what's left
// hanging is taken off; and the way round each space between them is found by
// always turning the same way at a corner. A space with others inside it has
// holes where they are.
//
// A region: { id, by: [ids of what goes round it], loops: [[piece, ...], ...],
// area, spot: [x, y] a point inside }. A piece is a curve (curves.js) with
// `of`: the id of what it's part of. The first loop goes round the outside,
// against the clock, and the rest round its holes, with it.

import { at, bendAt, bounds, far, heading, meets, points, reversed, part, sweep } from './curves.js'

// curves: [{ ...curve, of }]. -> regions, biggest first.
export function regionsOf (curves, slack = 1e-5) {
  const pieces = cut(curves, slack)
  const { nodes, ends } = joined(pieces, slack)
  const live = pruned(pieces, ends, nodes.length)
  // Each piece is walked both ways: way 2i along it, and 2i + 1 back.
  const start = (w) => ends[w >> 1][w & 1]
  const ways = nodes.map(() => [])
  for (const i of live) { ways[ends[i][0]].push(2 * i); ways[ends[i][1]].push(2 * i + 1) }
  const curveOf = (w) => (w & 1 ? reversed(pieces[w >> 1]) : pieces[w >> 1])
  const angle = new Map()
  for (const list of ways) {
    for (const w of list) { const c = curveOf(w); const d = heading(c, 0); angle.set(w, [Math.atan2(d[1], d[0]), bendAt(c)]) }
    list.sort((a, b) => { const [p, q] = [angle.get(a), angle.get(b)]; return Math.abs(p[0] - q[0]) > 1e-7 && Math.abs(Math.abs(p[0] - q[0]) - 2 * Math.PI) > 1e-7 ? p[0] - q[0] : p[1] - q[1] })
    list.forEach((w, i) => angle.get(w).push(i))
  }
  const seen = new Set()
  const [outer, inner] = [[], []]
  for (const i of live) {
    for (const w0 of [2 * i, 2 * i + 1]) {
      if (seen.has(w0)) continue
      const loop = []
      for (let w = w0; !seen.has(w);) {
        seen.add(w)
        loop.push({ ...curveOf(w), way: w })
        const back = w ^ 1
        const list = ways[start(back)]
        w = list[(angle.get(back)[2] + list.length - 1) % list.length]
      }
      const area = loop.reduce((n, c) => n + sweep(c), 0) / 2
      if (Math.abs(area) > slack * slack) (area > 0 ? outer : inner).push({ loop, area })
    }
  }
  // An inside-out loop goes round the outside of something: a hole in the
  // smallest region it's in.
  outer.sort((a, b) => a.area - b.area)
  for (const o of outer) { o.lines = outline(o.loop); o.box = boxOf(o.loop); o.holes = [] }
  for (const h of inner) {
    const mine = new Set(h.loop.map((c) => c.way ^ 1))
    const p = at(h.loop[0], 0.5)
    const o = outer.find((x) => x.area > -h.area * (1 + 1e-9) && !x.loop.some((c) => mine.has(c.way)) && inBox(x.box, p) && inside(x.lines, p))
    if (o) o.holes.push(h)
  }
  return outer.reverse().map((o) => region([o.loop, ...o.holes.map((h) => h.loop)]))
}

function region (loops) {
  const area = loops.reduce((n, l) => n + l.reduce((m, c) => m + sweep(c), 0), 0) / 2
  const by = [...new Set(loops.flat().map((c) => c.of))].sort()
  const spot = spotIn(loops)
  return { id: `${by.join('+')}@${spot.map((n) => n.toFixed(2))}`, by, loops, area, spot }
}

// Several regions as one: what's between two of them goes.
export function together (regions, slack = 1e-5) {
  if (regions.length < 2) return regions
  const all = regions.flatMap((r) => r.loops.flat())
  const has = new Set(all.map((c) => c.way))
  const edge = all.filter((c) => !has.has(c.way ^ 1))
  const { nodes, ends } = joined(edge, slack)
  const from = nodes.map(() => [])
  edge.forEach((c, i) => from[ends[i][0]].push(i))
  const [used, loops] = [new Set(), []]
  for (let i = 0; i < edge.length; i++) {
    if (used.has(i)) continue
    const loop = []
    for (let j = i; j != null && !used.has(j);) {
      used.add(j)
      loop.push(edge[j])
      const back = heading(edge[j], 1)
      const free = from[ends[j][1]].filter((n) => !used.has(n))
      // (Two of them touching at a corner stay two: turn hardest left.)
      j = free.sort((a, b) => turn(back, heading(edge[b], 0)) - turn(back, heading(edge[a], 0)))[0]
    }
    loops.push(loop)
  }
  const sized = loops.map((loop) => ({ loop, area: loop.reduce((n, c) => n + sweep(c), 0) / 2 }))
  const outs = sized.filter((l) => l.area > 0).sort((a, b) => a.area - b.area).map((o) => ({ ...o, lines: outline(o.loop), holes: [] }))
  for (const h of sized) if (h.area < 0) outs.find((o) => o.area > -h.area && inside(o.lines, at(h.loop[0], 0.5)))?.holes.push(h.loop)
  return outs.map((o) => region([o.loop, ...o.holes]))
}
const turn = (a, b) => Math.atan2(a[0] * b[1] - a[1] * b[0], a[0] * b[0] + a[1] * b[1])

// Finds a region again after the sketch has changed: the one with the same
// things round it, or else the one its spot is in now. want: { by, spot }.
export function findRegion (regions, want) {
  const by = new Set(want.by)
  const same = regions.filter((r) => r.by.length === by.size && r.by.every((id) => by.has(id)))
  if (same.length) return same.sort((a, b) => far(a.spot, want.spot) - far(b.spot, want.spot))[0]
  const around = regions.find((r) => holds(r, want.spot))
  if (around) return around
  const share = (r) => r.by.filter((id) => by.has(id)).length / Math.max(r.by.length, by.size)
  const best = [...regions].sort((a, b) => share(b) - share(a))[0]
  return best && share(best) > 0.5 ? best : null
}
export const holds = (r, p) => r.loops.reduce((n, l) => n + (inside(outline(l), p) ? 1 : 0), 0) % 2 === 1

// ---- the steps ---------------------------------------------------------------

function cut (curves, slack) {
  const boxes = curves.map(bounds)
  const cuts = curves.map(() => [])
  // (Left to right, so each is only tried against what's beside it.)
  const order = curves.map((_, i) => i).sort((a, b) => boxes[a][0] - boxes[b][0])
  for (let x = 0; x < order.length; x++) {
    const i = order[x]
    for (let y = x + 1; y < order.length && boxes[order[y]][0] <= boxes[i][2] + slack; y++) {
      const j = order[y]
      if (boxes[j][1] > boxes[i][3] + slack || boxes[i][1] > boxes[j][3] + slack) continue
      for (const [s, t] of meets(curves[i], curves[j], slack)) { cuts[i].push(s); cuts[j].push(t) }
    }
  }
  const out = []
  const there = new Map()
  curves.forEach((c, i) => {
    // (A whole circle nothing crosses is cut in two, so it has ends.)
    if (c.k === 'arc' && Math.abs(c.turn) > 2 * Math.PI - 1e-9 && !cuts[i].length) cuts[i].push(0.5)
    const ts = [0, ...cuts[i].sort((a, b) => a - b), 1]
    for (let n = 1, from = 0; n < ts.length; n++) {
      if (far(at(c, from), at(c, ts[n])) < slack && (ts[n] - from) * (c.r || 1) < slack * 4 && n < ts.length - 1) continue
      if (ts[n] - from < 1e-12) continue
      const p = part(c, from, ts[n])
      from = ts[n]
      if (far(at(p, 0), at(p, 1)) < slack && far(at(p, 0), at(p, 0.5)) < slack) continue
      // (One drawn over another counts once.)
      const m = at(p, 0.5)
      const key = `${Math.round(m[0] / slack / 8)},${Math.round(m[1] / slack / 8)}`
      const twin = there.get(key)?.find((q) => (far(at(q, 0), at(p, 0)) < slack * 2 && far(at(q, 1), at(p, 1)) < slack * 2) || (far(at(q, 1), at(p, 0)) < slack * 2 && far(at(q, 0), at(p, 1)) < slack * 2))
      if (twin) continue
      there.set(key, [...(there.get(key) || []), p])
      out.push(p)
    }
  })
  return out
}

// Ends that are in the same place are one.
function joined (pieces, slack) {
  const nodes = []
  const cells = new Map()
  const find = (p) => {
    const [x, y] = [Math.floor(p[0] / slack / 4), Math.floor(p[1] / slack / 4)]
    for (let i = x - 1; i <= x + 1; i++) for (let j = y - 1; j <= y + 1; j++) for (const n of cells.get(`${i},${j}`) || []) if (far(nodes[n], p) <= slack * 3) return n
    const key = `${x},${y}`
    if (!cells.has(key)) cells.set(key, [])
    cells.get(key).push(nodes.length)
    return nodes.push(p) - 1
  }
  return { ends: pieces.map((c) => [find(at(c, 0)), find(at(c, 1))]), nodes }
}

// What goes nowhere encloses nothing.
function pruned (pieces, ends, many) {
  const count = new Array(many).fill(0)
  const near = Array.from({ length: many }, () => [])
  ends.forEach(([a, b], i) => { count[a]++; count[b]++; near[a].push(i); near[b].push(i) })
  const gone = new Set()
  const queue = count.map((n, i) => (n === 1 ? i : -1)).filter((i) => i >= 0)
  while (queue.length) {
    const n = queue.pop()
    const i = near[n].find((x) => !gone.has(x))
    if (i == null) continue
    gone.add(i)
    for (const e of ends[i]) if (--count[e] === 1) queue.push(e)
  }
  return pieces.map((_, i) => i).filter((i) => !gone.has(i))
}

const outline = (loop) => { const fine = Math.max(1e-4, spanOf(loop) / 2000); return loop.flatMap((c) => points(c, fine).slice(0, -1)) }
const boxOf = (loop) => loop.map(bounds).reduce((a, b) => [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[2], b[2]), Math.max(a[3], b[3])])
const spanOf = (loop) => { const b = boxOf(loop); return Math.max(b[2] - b[0], b[3] - b[1]) }
const inBox = (b, p) => p[0] >= b[0] && p[0] <= b[2] && p[1] >= b[1] && p[1] <= b[3]
export function inside (poly, p) {
  let odd = false
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [a, b] = [poly[i], poly[j]]
    if ((a[1] > p[1]) !== (b[1] > p[1]) && p[0] < (b[0] - a[0]) * (p[1] - a[1]) / (b[1] - a[1]) + a[0]) odd = !odd
  }
  return odd
}

// Somewhere well inside: the middle of the longest stretch across it, of a
// few lines tried.
function spotIn (loops) {
  const lines = loops.map(outline)
  const b = boxOf(loops[0])
  let best = [0, [(b[0] + b[2]) / 2, (b[1] + b[3]) / 2]]
  for (const f of [0.5, 0.31, 0.69, 0.13, 0.87, 0.04, 0.96]) {
    const y = b[1] + (b[3] - b[1]) * f
    const xs = []
    for (const poly of lines) for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) if ((poly[i][1] > y) !== (poly[j][1] > y)) xs.push((poly[j][0] - poly[i][0]) * (y - poly[i][1]) / (poly[j][1] - poly[i][1]) + poly[i][0])
    xs.sort((p, q) => p - q)
    for (let i = 0; i + 1 < xs.length; i += 2) if (xs[i + 1] - xs[i] > best[0] * 1.2) best = [xs[i + 1] - xs[i], [(xs[i] + xs[i + 1]) / 2, y]]
  }
  return best[1]
}
