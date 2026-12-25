// A model to look at: its triangles and lines, how big it is, what runs into
// what, and how it looks flat, for drawings. (build.js)

import { bounds, far } from './curves.js'
import { V, add, cross, dot, from, gap, size, times, unit as one } from './space.js'
import { COMMON } from './names.js'

const boundsOf2 = (c) => (c.k === 'pts' ? c.pts.reduce((b, p) => [Math.min(b[0], p[0]), Math.min(b[1], p[1]), Math.max(b[2], p[0]), Math.max(b[3], p[1])], [Infinity, Infinity, -Infinity, -Infinity]) : bounds(c))

export function looking ({ k, pinned, boolean, edgesOf, middleOf, ends, facesOf, centerOf, boxOf, near, boundsOf, find, half, many }) {
  // ---- to look at ---------------------------------------------------------------------

  const together3 = (solids) => (solids.length === 1 ? solids[0].shape : k.makeCompound(solids.map((s) => s.shape)))

  // A body as triangles and lines, with what each face and edge is.
  function drawn (body) {
    const mark = k.checkpoint()
    try {
      const parts = body.solids.map((s) => {
        const b = boxOf(s)
        const span = gap(b.slice(0, 3), b.slice(3))
        const m = k.meshShape(s.shape, { linearDeflection: Math.max(0.002, Math.min(0.5, span / 800)), angularDeflection: 0.25 })
        const w = k.wireframe(s.shape, { source: 'triangulation' })
        const groups = spread(m, s.names.length)
        const faces = facesOf(s).map((f, i) => ({ n: s.names[i], ...faceFacts(f, () => areaOf(m, groups[i])) }))
        const edges = edgesOf(s).map((e) => ({ n: e.name, ...edgeFacts(e) }))
        return { positions: m.positions, normals: m.normals, indices: m.indices, groups, lines: w.points, lineGroups: Int32Array.from(w.edgeGroups, (n, i) => (i % 3 === 2 ? w.edgeGroupsIndexed[(i / 3) | 0] : n)), faces, edges }
      })
      return parts
    } finally { sweepUp(mark) }
  }
  function sweepUp (mark) { const now = k.checkpoint(); for (let h = mark; h < now; h++) if (!pinned.has(h)) try { k.release(h) } catch {} }
  // Which triangles are which face's: [[first index, how many]], by face.
  const spread = (m, n) => { const out = Array.from({ length: n }, () => [0, 0]); for (let i = 0; i + 2 < m.faceGroups.length; i += 3) out[m.faceGroupsIndexed[i / 3]] = [m.faceGroups[i], m.faceGroups[i + 1]]; return out }
  function areaOf ({ positions: p, indices }, [from0, many]) {
    let sum = 0
    for (let i = from0; i < from0 + many; i += 3) {
      const [a, b, c] = [indices[i] * 3, indices[i + 1] * 3, indices[i + 2] * 3]
      sum += size(cross([p[b] - p[a], p[b + 1] - p[a + 1], p[b + 2] - p[a + 2]], [p[c] - p[a], p[c + 1] - p[a + 1], p[c + 2] - p[a + 2]])) / 2
    }
    return sum
  }
  // (The area of a face that isn't a simple shape is its triangles'.)
  function faceFacts (f, meshArea) {
    if (f.facts) return f.facts
    const s = k.surfaceData(f.h)
    const at = centerOf(f)
    f.facts = { at, kind: s.kind, area: ['plane', 'cylinder', 'cone', 'sphere', 'torus'].includes(s.kind) ? k.getSurfaceArea(f.h) : meshArea() }
    if (s.kind === 'plane') { const uv = k.uvBounds(f.h); f.facts.way = from(k.surfaceNormal(f.h, (uv.uMin + uv.uMax) / 2, (uv.vMin + uv.vMax) / 2)) }
    if (s.axis) { f.facts.way = one(from(s.axis)); f.facts.o = from(s.location); f.facts.r = s.radius ?? s.refRadius ?? s.majorRadius }
    return f.facts
  }
  function edgeFacts (e) {
    if (e.facts) return e.facts
    const c = k.curveData(e.h)
    e.facts = { at: middleOf(e), kind: c.kind, long: k.curveLength(e.h), ends: [from(k.curvePointAtParam(e.h, c.first)), from(k.curvePointAtParam(e.h, c.last))] }
    if (c.kind === 'circle') Object.assign(e.facts, { o: from(c.center), r: c.radius, way: one(from(c.axis)) })
    if (c.kind === 'line') e.facts.way = one(from(c.direction))
    return e.facts
  }

  // How big a body is, exactly: volume, area, middle, box. (Millimeters.)
  function facts (body) {
    if (body.facts) return body.facts
    let [volume, area, center] = [0, 0, [0, 0, 0]]
    for (const s of body.solids) { const v = k.getVolume(s.shape); volume += v; area += k.getSurfaceArea(s.shape); center = add(center, from(k.getCenterOfMass(s.shape)), v) }
    return (body.facts = { volume, area, center: times(center, 1 / (volume || 1)), box: exactBox(body) })
  }
  const exactBox = (body) => (body.box ??= body.solids.map((s) => { const b = k.getBoundingBox(s.shape, { precise: true }); return [b.xmin, b.ymin, b.zmin, b.xmax, b.ymax, b.zmax] }).reduce((a, b) => [0, 1, 2, 3, 4, 5].map((i) => (i < 3 ? Math.min : Math.max)(a[i], b[i]))))
  // Where bodies run into each other: [{ a, b, volume, at }].
  function clashes (bodies) {
    const mark = k.checkpoint()
    const list = [...bodies]
    const out = []
    for (let i = 0; i < list.length; i++) {
      for (let j = i + 1; j < list.length; j++) {
        for (const p of list[i][1].solids) for (const q of list[j][1].solids) {
          if (!near(boxOf(p), boxOf(q), -1e-6)) continue
          const both = k.common(p.shape, q.shape)
          const v = k.subShapeCount(both, 'solid') ? k.getVolume(both) : 0
          if (v > 1e-6) out.push({ a: list[i][0], b: list[j][0], volume: v, at: from(k.getCenterOfMass(both)) })
        }
      }
    }
    sweepUp(mark)
    return out
  }
  function apart (bodies, a, b) {
    const pick = (r) => (r.n ? find({ bodies }, r, r.n.includes('|') ? 'edge' : 'face').x.h : together3(bodies.get(r.b).solids))
    return k.distanceBetween(pick(a), pick(b))
  }

  // ---- seen flat (drawing.js) ---------------------------------------------------------

  // Bodies from one side: { lines, smooth, hidden, cut, box, middle }, as
  // curves on the view, in millimeters. sight: { n: toward who's looking,
  // x: their right }. cut: how far toward them from the middle it's cut open.
  function seen (bodies, sight, { cut = null } = {}) {
    const mark = k.checkpoint()
    try {
      let solids = bodies.flatMap((b) => b.solids)
      if (!solids.length) return null
      const b = boundsOf(solids)
      const y = cross(sight.n, sight.x)
      const cuts = []
      if (cut != null) {
        const mid = [0, 1, 2].map((i) => (b[i] + b[i + 3]) / 2)
        solids = boolean(COMMON, solids, half(add(mid, sight.n, cut), times(sight.n, -1), null, solids, 'section'), 'section')
        for (const s of solids) for (const f of facesOf(s)) if (f.name === 'section.start') cuts.push(...outlinesOf(f.h).map((l) => l.map((p) => [dot(p, sight.x), dot(p, y)])))
      }
      const p = k.projectEdges(together3(solids), V([0, 0, 0]), V(sight.n), V(sight.x))
      const curves = (...hs) => hs.flatMap((h) => (h ? k.getSubShapes(h, 'edge').map(flatCurve).filter(Boolean) : []))
      const out = { lines: curves(p.visibleSharp, p.visibleOutline), smooth: curves(p.visibleSmooth), hidden: curves(p.hiddenSharp, p.hiddenOutline), cut: cuts }
      const ends = [...out.lines, ...out.hidden].map(boundsOf2)
      out.box = ends.length ? [Math.min(...ends.map((e) => e[0])), Math.min(...ends.map((e) => e[1])), Math.max(...ends.map((e) => e[2])), Math.max(...ends.map((e) => e[3]))] : [0, 0, 0, 0]
      // (The middle of the whole thing, cut or not, so views line up.)
      const mid = [0, 1, 2].map((i) => (b[i] + b[i + 3]) / 2)
      out.middle = [dot(mid, sight.x), dot(mid, y)]
      return out
    } finally { sweepUp(mark) }
  }
  function flatCurve (h) {
    const c = k.curveData(h)
    const at = (t) => { const p = k.curvePointAtParam(h, t); return [p.x, p.y] }
    const [a, m, b] = [at(c.first), at((c.first + c.last) / 2), at(c.last)]
    if (c.kind === 'line') return far(a, b) > 1e-6 ? { k: 'line', a, b } : null
    if (c.kind === 'circle') {
      const o = [c.center.x, c.center.y]
      const [f, g, e] = [a, m, b].map((p) => Math.atan2(p[1] - o[1], p[0] - o[0]))
      const round = (d) => d - Math.floor(d / (2 * Math.PI)) * 2 * Math.PI
      const whole = far(a, b) < 1e-7
      const turn = whole ? 2 * Math.PI : round(g - f) <= round(e - f) ? round(e - f) : round(e - f) - 2 * Math.PI
      return { k: 'arc', c: o, r: c.radius, from: f, turn }
    }
    return { k: 'pts', pts: Array.from({ length: 25 }, (_, i) => at(c.first + (c.last - c.first) * i / 24)) }
  }
  // Round a face's edge, and round each of its holes: [[points]].
  function outlinesOf (h) {
    return k.getSubShapes(h, 'wire').map((w) => {
      const left = k.getSubShapes(w, 'edge').map((e) => { const c = k.curveData(e); const n = c.kind === 'line' ? 1 : 32; return Array.from({ length: n + 1 }, (_, i) => from(k.curvePointAtParam(e, c.first + (c.last - c.first) * i / n))) })
      const out = left.shift() || []
      while (left.length) {
        const end = out.at(-1)
        const near = left.map((l, i) => [Math.min(gap(l[0], end), gap(l.at(-1), end)), i]).sort((a, b) => a[0] - b[0])[0]
        const [l] = left.splice(near[1], 1)
        out.push(...(gap(l[0], end) <= gap(l.at(-1), end) ? l : l.reverse()).slice(1))
      }
      return out
    })
  }

  return { drawn, seen, facts, exactBox, clashes, apart, together3 }
}
