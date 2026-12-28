// Lines that aren't the same width all along, and what's at their ends. Any
// shape's outline as points along it. No DOM code.
//
// On a shape:
//   profile            how wide the line is along the way: one of PROFILES
//   headStart, headEnd what's at its ends: one of HEADS
//   cap, corner        'butt', 'round' or 'square'; 'miter', 'round', 'bevel'
//   dashOn, dashOff    a dash of its own, in the line's widths

import { $t } from '@commonplace/words'
import { curvesOf, outlineOf, partsOf, pointOn } from './path.js'

export const PROFILES = [['', $t('Even')], ['end', $t('Tapered end')], ['start', $t('Tapered start')], ['both', $t('Tapered at both ends')], ['swell', $t('Swelling')], ['brush', $t('Brush')], ['pen', $t('Broad pen')]]
export const HEADS = [['', $t('None')], ['arrow', $t('Arrow')], ['triangle', $t('Triangle')], ['dot', $t('Circle')], ['square', $t('Square')], ['bar', $t('Bar')]]
export const CAPS = [['', $t('Automatic')], ['butt', $t('Flat')], ['round', $t('Round')], ['square', $t('Square')]]
export const CORNERS = [['', $t('Round')], ['miter', $t('Sharp')], ['bevel', $t('Beveled')]]

// A shape's outline as points on the canvas, a list for each piece of it:
// [{ points: [[x, y], ...], closed }].
export function tracesOf (s) {
  if (s.type === 'line') return [{ points: [[s.x, s.y], [s.x + s.w, s.y + s.h]], closed: false }]
  if (s.type === 'pen') { const points = []; for (let i = 0; i + 1 < (s.points?.length || 0); i += 2) points.push([s.x + s.points[i], s.y + s.points[i + 1]]); return points.length > 1 ? [{ points, closed: false }] : [] }
  const nodes = outlineOf(s)
  return nodes ? partsOf(nodes).map((list) => trace(list, Boolean(s.open))).filter((t) => t.points.length > 1) : []
}
export function trace (nodes, open) {
  const points = []
  for (const { c } of curvesOf(nodes, open)) {
    const bent = Math.hypot(c[1][0] - c[0][0], c[1][1] - c[0][1]) + Math.hypot(c[2][0] - c[3][0], c[2][1] - c[3][1]) > 1e-6
    // (As many as it takes for each to be short.)
    const long = Math.hypot(c[1][0] - c[0][0], c[1][1] - c[0][1]) + Math.hypot(c[2][0] - c[1][0], c[2][1] - c[1][1]) + Math.hypot(c[3][0] - c[2][0], c[3][1] - c[2][1])
    const n = bent ? Math.max(8, Math.min(64, Math.ceil(long / 6))) : 1
    for (let i = points.length ? 1 : 0; i <= n; i++) points.push(pointOn(c, i / n))
  }
  if (!open && points.length > 2) points.pop()
  return { points, closed: !open }
}

const lengths = (points) => { const far = [0]; for (let i = 1; i < points.length; i++) far.push(far[i - 1] + Math.hypot(points[i][0] - points[i - 1][0], points[i][1] - points[i - 1][1])); return far }

// How wide, for a part of the way along (0..1), of the whole width.
const WIDE = {
  end: (t) => 1 - t,
  start: (t) => t,
  both: (t) => Math.sin(Math.PI * t) ** 0.8,
  swell: (t) => 0.3 + 0.7 * Math.sin(Math.PI * t),
  brush: (t) => Math.min(1, t * 9 + 0.12, (1 - t) * 5 + 0.03) * (0.8 + 0.12 * Math.sin(t * 17 + 1) + 0.08 * Math.sin(t * 41))
}
const SLANT = Math.PI / 4 // a broad pen's

const r2 = (n) => Math.round(n * 100) / 100
const dOf = (points) => `M${points.map(([x, y]) => `${r2(x)} ${r2(y)}`).join('L')}Z`

// The part of a trace from `from` to `to` (0..1 of the way), with more
// points where there are few, so that its width can change along it.
function partOf ({ points, closed }, from, to, step) {
  const all = closed ? [...points, points[0]] : points
  const far = lengths(all)
  const long = far.at(-1)
  const [a, b] = [from * long, to * long]
  const out = []
  const put = (d) => {
    let i = 1
    while (i < far.length - 1 && far[i] < d) i++
    const k = (d - far[i - 1]) / (far[i] - far[i - 1] || 1)
    out.push({ p: [all[i - 1][0] + (all[i][0] - all[i - 1][0]) * k, all[i - 1][1] + (all[i][1] - all[i - 1][1]) * k], t: d / (long || 1) })
  }
  const stops = new Set([a, b, ...far.filter((d) => d > a && d < b)])
  const n = Math.min(400, Math.ceil((b - a) / step))
  for (let i = 1; i < n; i++) stops.add(a + ((b - a) * i) / n)
  for (const d of [...stops].sort((p, q) => p - q)) put(d)
  return out
}

// A line as a shape of its own: `d`, filled the nonzero way.
export function ribbonD (s, width, from = 0, to = 1) {
  if (!(width > 0) || to <= from) return ''
  const wide = WIDE[s.profile]
  return tracesOf(s).map((t) => {
    const list = partOf(t, from, to, Math.max(2, width / 2))
    const [left, right] = [[], []]
    list.forEach(({ p, t: k }, i) => {
      const [a, b] = [list[Math.max(0, i - 1)].p, list[Math.min(list.length - 1, i + 1)].p]
      const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1
      let n = [-(b[1] - a[1]) / l, (b[0] - a[0]) / l]
      let half = (width / 2) * (wide ? Math.max(0.02, wide(k)) : 1)
      // (Held at a slant: broad across it, thin along it.)
      if (s.profile === 'pen') { const across = Math.abs(n[0] * Math.cos(SLANT) + n[1] * Math.sin(SLANT)); half *= 0.18 + 0.82 * across; n = unitOr([n[0] * 0.6 + Math.sign(n[0] * Math.cos(SLANT) + n[1] * Math.sin(SLANT) || 1) * Math.cos(SLANT) * 0.4, n[1] * 0.6 + Math.sign(n[0] * Math.cos(SLANT) + n[1] * Math.sin(SLANT) || 1) * Math.sin(SLANT) * 0.4], n) }
      left.push([p[0] + n[0] * half, p[1] + n[1] * half])
      right.push([p[0] - n[0] * half, p[1] - n[1] * half])
    })
    return dOf([...left, ...right.reverse()])
  }).join('')
}
const unitOr = (a, or) => { const l = Math.hypot(a[0], a[1]); return l > 1e-6 ? [a[0] / l, a[1] / l] : or }

// What's at the ends of an open line, w wide: [{ d, open }], open ones
// stroked and the rest filled.
export function headsOf (s, w) {
  const [start, end] = [s.headStart, s.headEnd]
  if (!start && !end) return []
  return tracesOf(s).filter((t) => !t.closed).flatMap(({ points }) => {
    const back = [...points].reverse()
    return [[start, back], [end, points]].filter(([how]) => how).map(([how, list]) => head(how, list, w)).filter(Boolean)
  })
}
function head (how, points, w) {
  const tip = points.at(-1)
  // (Which way it's going, a little before the end: the very last bit of
  // something drawn by hand goes anywhere.)
  const from = points.findLast((p) => Math.hypot(p[0] - tip[0], p[1] - tip[1]) >= w * 2.2) || points[0]
  const l = Math.hypot(tip[0] - from[0], tip[1] - from[1])
  if (!l) return null
  const [u, v] = [(tip[0] - from[0]) / l, (tip[1] - from[1]) / l]
  const p = (along, across) => [tip[0] + (u * along - v * across) * w, tip[1] + (v * along + u * across) * w]
  if (how === 'arrow') return { open: true, d: `M${[p(-3.2, -2.4), p(0, 0), p(-3.2, 2.4)].map((q) => q.map(r2).join(' ')).join('L')}` }
  if (how === 'bar') return { open: true, d: `M${[p(0, -2.4), p(0, 2.4)].map((q) => q.map(r2).join(' ')).join('L')}` }
  if (how === 'triangle') return { d: dOf([p(1.6, 0), p(-2.9, -2.1), p(-2.9, 2.1)]) }
  if (how === 'square') return { d: dOf([p(1.5, -1.5), p(1.5, 1.5), p(-1.5, 1.5), p(-1.5, -1.5)]) }
  if (how === 'dot') { const r = r2(w * 1.7); const [x, y] = tip.map(r2); return { d: `M${r2(x - r)} ${y}a${r} ${r} 0 1 0 ${r * 2} 0a${r} ${r} 0 1 0 ${-r * 2} 0Z` } }
  return null
}
