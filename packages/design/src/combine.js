// Shapes joined, cut out of each other, or kept only where they overlap, as
// one path; and paths from SVG's own way of writing them. The sums are
// path-bool's (MIT), which keeps curves as curves.

import { $t } from '@commonplace/words'
import { arcSegmentToCubics, PathBoolean, pathFromPathData, pathToPathData, FillRule, PathBooleanOperation } from 'path-bool'
import { outlineOf, nodesD, newNode, turnNodes, pathFields } from './path.js'

export const COMBINES = [['join', $t('Join'), $t('Union')], ['cut', $t('Subtract the top shapes'), $t('Difference')], ['overlap', $t('Keep only the overlap'), $t('Intersection')], ['apart', $t('Remove the overlap'), $t('Exclusion')]]

// An SVG path's `d` as points: { nodes, open }. (Every kind of curve becomes
// the one kind points can have.)
export function nodesFrom (d) {
  const nodes = []
  let part = -1
  let first = null
  let last = null
  let joined = 0
  const near = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]) < 1e-3
  const begin = (p) => { part++; first = last = newNode(part, 0, p[0], p[1]); nodes.push(first) }
  const go = (from, h1, h2, to) => {
    if (!last || !near([last.x, last.y], from)) begin(from)
    last.ox = h1[0] - from[0]
    last.oy = h1[1] - from[1]
    if (last !== first && near(to, [first.x, first.y])) { first.ix = h2[0] - to[0]; first.iy = h2[1] - to[1]; joined++; last = null; return }
    last = newNode(part, last.order + 1, to[0], to[1], { ix: h2[0] - to[0], iy: h2[1] - to[1] })
    nodes.push(last)
  }
  for (const s of pathFromPathData(d)) {
    if (s[0] === 'L') { if (!near(s[1], s[2])) go(s[1], s[1], s[2], s[2]) } else if (s[0] === 'C') go(s[1], s[2], s[3], s[4])
    else if (s[0] === 'Q') { const third = (a, b) => [a[0] + (2 / 3) * (b[0] - a[0]), a[1] + (2 / 3) * (b[1] - a[1])]; go(s[1], third(s[1], s[2]), third(s[3], s[2]), s[3]) } else if (s[0] === 'A') for (const c of arcSegmentToCubics(s)) go(...c.slice(1))
  }
  return { nodes: nodes.filter((n) => nodes.some((m) => m !== n && m.part === n.part)), open: joined <= part }
}

// Any shape with an outline, as an SVG path on the canvas, turned as it is.
export function outlineD (s) {
  const nodes = outlineOf(s)
  return nodes && nodesD(turnNodes(nodes, s.turn || 0, s.x + s.w / 2, s.y + s.h / 2))
}

// The shapes (lowest first) as one path's fields, or null when nothing's left.
export function combined (shapes, how) {
  const op = PathBooleanOperation[COMBINES.find(([k]) => k === how)[2]]
  const paths = shapes.map(outlineD).filter(Boolean).map((d) => ({ path: pathFromPathData(d), fillRule: FillRule.EvenOdd }))
  const d = new PathBoolean(paths).get(op).map(pathToPathData).join(' ')
  if (!d.trim()) return null
  const { nodes } = nodesFrom(d)
  return nodes.length ? pathFields(nodes) : null
}
