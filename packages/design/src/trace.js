// A picture as shapes: its colors made few, each color's areas outlined, and
// the outlines as curves. No DOM code; it runs in a thread (trace-worker.js).
//
// The largest areas come first and the rest lie over them, each with a line of
// its own color just wide enough that nothing shows between two.

import { cornersOf, fitted } from './fit.js'

const MOST_POINTS = 5000

// px: RGBA, w by h. colors: how many at most. detail: 0..1, how small an area
// can be, and how closely it's followed. Returns [{ color, nodes, area }],
// the lowest first, in the picture's pixels.
export function traced (px, w, h, { colors = 8, detail = 0.5 } = {}) {
  const [palette, of] = fewer(px, w, h, colors)
  let least = Math.max(3, Math.round((w * h * 0.0006) * (1 - detail) ** 2 + 4))
  for (;;) {
    const labels = tidied(of, w, h, least)
    const out = palette.map((color, i) => ({ color, area: labels.reduce((n, l) => n + (l === i), 0), nodes: outlines(labels, i, w, h, least, 1.1 - detail * 0.7) })).filter((s) => s.nodes.length)
    // (Too many points to work with: only what's larger.)
    if (out.reduce((n, s) => n + s.nodes.length, 0) <= MOST_POINTS || least > w * h * 0.02) return out.sort((a, b) => b.area - a.area)
    least = Math.ceil(least * 1.8)
  }
}

// The colors nearest to what's there (k-means, begun with the farthest from
// each other), and which one each pixel has: 255 for none (see-through).
function fewer (px, w, h, most) {
  const count = new Map() // colors, five bits each -> [n, r, g, b]
  for (let i = 0; i < px.length; i += 4) {
    if (px[i + 3] < 128) continue
    const key = ((px[i] >> 3) << 10) | ((px[i + 1] >> 3) << 5) | (px[i + 2] >> 3)
    const c = count.get(key)
    if (c) { c[0]++; c[1] += px[i]; c[2] += px[i + 1]; c[3] += px[i + 2] } else count.set(key, [1, px[i], px[i + 1], px[i + 2]])
  }
  const all = [...count.values()].map(([n, r, g, b]) => ({ n, c: [r / n, g / n, b / n] })).sort((a, b) => b.n - a.n)
  const far = (a, b) => 2 * (a[0] - b[0]) ** 2 + 4 * (a[1] - b[1]) ** 2 + 3 * (a[2] - b[2]) ** 2
  let mids = all.length ? [all[0].c] : []
  while (mids.length < Math.min(most, all.length)) {
    let best = null
    for (const x of all) { const d = Math.min(...mids.map((m) => far(m, x.c))); if (d > 400 && !(best?.[0] >= d * Math.sqrt(x.n))) best = [d * Math.sqrt(x.n), x.c] }
    // (Hardly different from those there are.)
    if (!best) break
    mids.push(best[1])
  }
  const nearest = (c) => { let [b, at] = [Infinity, 0]; mids.forEach((m, i) => { const d = far(m, c); if (d < b) { b = d; at = i } }); return at }
  for (let r = 0; r < 12; r++) {
    const sums = mids.map(() => [0, 0, 0, 0])
    for (const x of all) { const s = sums[nearest(x.c)]; s[0] += x.n; for (const k of [0, 1, 2]) s[k + 1] += x.c[k] * x.n }
    const next = sums.map((s, i) => (s[0] ? [s[1] / s[0], s[2] / s[0], s[3] / s[0]] : mids[i]))
    const still = next.every((m, i) => far(m, mids[i]) < 1)
    mids = next
    if (still) break
  }
  const by = new Map([...count.keys()].map((key) => { const [n, r, g, b] = count.get(key); return [key, nearest([r / n, g / n, b / n])] }))
  const of = new Uint8Array(w * h)
  for (let i = 0, j = 0; j < of.length; i += 4, j++) of[j] = px[i + 3] < 128 ? 255 : by.get(((px[i] >> 3) << 10) | ((px[i + 1] >> 3) << 5) | (px[i + 2] >> 3))
  return [mids.map((c) => `#${c.map((n) => Math.round(n).toString(16).padStart(2, '0')).join('')}`), of]
}

// Areas smaller than `least` pixels given to what's most around them.
function tidied (of, w, h, least) {
  // (First each pixel as most of those round it are: edges in a photo fray.)
  let out = of.slice()
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const i = y * w + x
      const near = [of[i - w - 1], of[i - w], of[i - w + 1], of[i - 1], of[i + 1], of[i + w - 1], of[i + w], of[i + w + 1]]
      let same = 0
      for (const l of near) if (l === of[i]) same++
      if (same < 3) { let [best, n] = [of[i], 0]; for (const l of near) { let k = 0; for (const m of near) if (m === l) k++; if (k > n) { n = k; best = l } } out[i] = best }
    }
  }
  for (let r = 0; r < 3; r++) {
    const seen = new Uint8Array(w * h)
    const stack = new Int32Array(w * h)
    let changed = false
    for (let s = 0; s < out.length; s++) {
      if (seen[s]) continue
      const l = out[s]
      let [n, top] = [0, 1]
      stack[0] = s
      seen[s] = 1
      const beside = new Map()
      const mine = []
      while (top) {
        const i = stack[--top]
        n++
        if (mine.length < least) mine.push(i)
        const x = i % w
        for (const j of [x ? i - 1 : -1, x < w - 1 ? i + 1 : -1, i - w, i + w]) {
          if (j < 0 || j >= out.length) continue
          if (out[j] !== l) { if (n <= least) beside.set(out[j], (beside.get(out[j]) || 0) + 1) } else if (!seen[j]) { seen[j] = 1; stack[top++] = j }
        }
      }
      if (n < least && beside.size) { const to = [...beside].sort((a, b) => b[1] - a[1])[0][0]; for (const i of mine) out[i] = to; changed = true }
    }
    if (!changed) break
  }
  return out
}

// Round every area of one color, along the edges between pixels: what's inside
// is on the right. Holes go round the other way.
function outlines (labels, l, w, h, least, within) {
  const has = (x, y) => x >= 0 && y >= 0 && x < w && y < h && labels[y * w + x] === l
  // Edges by where they begin, and the way they go: 0 right, 1 down, 2 left, 3 up.
  const done = new Uint8Array((w + 1) * (h + 1))
  const [DX, DY] = [[1, 0, -1, 0], [0, 1, 0, -1]]
  const nodes = []
  let part = 0
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (!has(x, y) || has(x, y - 1) || done[y * (w + 1) + x] & 1) continue
      let [cx, cy, way] = [x, y, 0]
      const steps = []
      do {
        done[cy * (w + 1) + cx] |= 1 << way
        steps.push([cx, cy, way])
        cx += DX[way]; cy += DY[way]
        // What's ahead, to the left and to the right of the way it's going.
        const ahead = [[0, -1], [0, 0], [-1, 0], [-1, -1]][way]
        const beside = [[0, 0], [-1, 0], [-1, -1], [0, -1]][way]
        const [left, right] = [has(cx + ahead[0], cy + ahead[1]), has(cx + beside[0], cy + beside[1])]
        if (left && right) way = (way + 3) % 4
        else if (!right) way = (way + 1) % 4
      } while (cx !== x || cy !== y || way !== 0)
      if (steps.length < 6) continue
      const { points, corners } = smoothed(steps, w, h)
      const list = fitted(points, { closed: true, within, corners: [...new Set([...corners, ...cornersOf(points, true, 48, 3)])], part })
      if (list.length > 1) { nodes.push(...list); part++ }
    }
  }
  return nodes
}
// Halfway along each edge, so a slant is a slant and not stairs, and evened
// out a little; but where it goes straight to a turn and straight on after it,
// that's a corner, and stays. steps: [x, y, way] of each edge.
function smoothed (steps, w, h) {
  const n = steps.length
  const at = (i) => steps[(i + n) % n]
  const HALF = [[0.5, 0], [0, 0.5], [-0.5, 0], [0, -0.5]]
  const mid = (i) => { const [x, y, way] = at(i); return [x + HALF[way][0], y + HALF[way][1]] }
  // (steps[i] begins at one.)
  const turns = (i) => at(i)[2] !== at(i - 1)[2] && [1, 2].every((k) => at(i + k)[2] === at(i)[2] && at(i - 1 - k)[2] === at(i - 1)[2])
  const edge = ([x, y]) => x <= 0 || y <= 0 || x >= w || y >= h
  const points = []
  const corners = []
  for (let i = 0; i < n; i++) {
    const [here, after] = [turns(i), turns(i + 1)]
    if (here) { corners.push(points.length); points.push(at(i).slice(0, 2)) }
    const p = mid(i)
    if (here || after || edge(p)) { points.push(p); continue }
    const [a, b] = [mid(i - 1), mid(i + 1)]
    points.push([(a[0] + p[0] * 2 + b[0]) / 4, (a[1] + p[1] * 2 + b[1]) / 4])
  }
  return { points, corners }
}
