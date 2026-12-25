// From a sketch to a solid: closed shapes as faces, pushed out, turned round
// or cut to a thread, and joined to what's there. (build.js)

import { $t } from '@commonplace/words'
import { curvesOf } from './sketch.js'
import { at as along, far, reversed } from './curves.js'
import { findRegion, together } from './regions.js'
import { V, add, cross, dot, facing, from, gap, into, less, onto, times, unit as one } from './space.js'
import { pitchFor } from './hardware.js'
import { ANY, FUSE, CUT, COMMON } from './names.js'

export function shaping ({ k, hashes, track, solidsOf, plainly, boolean, ends, facesOf, centerOf, boxOf, near, boundsOf, find, bodiesOf }) {
  function regionsFor (ctx, want) {
    const s = ctx.sketches.get(want?.sketch)
    if (!s) throw new Error($t('Select a sketch, or shapes in one.'))
    if (!s.regions.length) throw new Error($t('This sketch has no closed shapes.'))
    let list = s.regions
    if (want.of?.length) {
      list = [...new Set(want.of.map((w) => findRegion(s.regions, w)))]
      if (list.includes(null)) throw new Error($t('A shape used by this step is no longer in the sketch.'))
    } else list = outsides(s.regions)
    return { sketch: s, list: together(list) }
  }
  // (With nothing picked: everything drawn, but for what's drawn inside it.
  // A ring stays a ring.)
  function outsides (regions) {
    const deep = (r) => regions.filter((o) => o !== r && o.area > r.area && o.loops.slice(1).some((l) => l.some((c) => r.loops[0].some((d) => (d.way ^ 1) === c.way)))).length
    const depth = new Map(regions.map((r) => [r, deep(r)]))
    const under = (r) => { const o = regions.find((x) => x !== r && x.loops.slice(1).some((l) => l.some((c) => r.loops[0].some((d) => (d.way ^ 1) === c.way)))); return o ? 1 + under(o) : 0 }
    return regions.filter((r) => !depth.get(r) || under(r) % 2 === 0)
  }

  // Curves in a row that are parts of one thing, as one again.
  function runs (loop) {
    const out = []
    for (const c of loop) {
      const p = out.at(-1)
      if (p && p.of === c.of && p.k === c.k && c.k === 'line' && Math.abs(cross2(p, c)) < 1e-9) out[out.length - 1] = { ...p, b: c.b }
      else if (p && p.of === c.of && c.k === 'arc' && p.k === 'arc' && far(p.c, c.c) < 1e-9) out[out.length - 1] = { ...p, turn: p.turn + c.turn }
      else out.push(c)
    }
    const [a, z] = [out[0], out.at(-1)]
    if (out.length > 1 && a.of === z.of && a.k === z.k && ((a.k === 'line' && Math.abs(cross2(z, a)) < 1e-9) || (a.k === 'arc' && far(a.c, z.c) < 1e-9 && Math.sign(a.turn) === Math.sign(z.turn)))) { out[0] = a.k === 'line' ? { ...z, b: a.b } : { ...z, turn: z.turn + a.turn }; out.pop() }
    return out
  }
  const cross2 = (a, b) => { const [p, q] = [less2(a.b, a.a), less2(b.b, b.a)]; return (p[0] * q[1] - p[1] * q[0]) / (Math.hypot(...p) * Math.hypot(...q) || 1) }
  const less2 = (a, b) => [a[0] - b[0], a[1] - b[1]]

  function edge (c, frame, mm) {
    const at = (p) => V(onto(frame, [p[0] * mm, p[1] * mm]))
    if (c.k === 'line') return k.makeLineEdge(at(c.a), at(c.b))
    if (c.k === 'bend') return k.makeBezierEdge(c.p.map(at))
    if (c.k === 'pts') return k.interpolatePoints(c.pts.map(at))
    if (Math.abs(c.turn) > 2 * Math.PI - 1e-9) return k.makeCircleEdge(at(c.c), V(frame.n), c.r * mm)
    return k.makeArcEdge(at(along(c, 0)), at(along(c, 0.5)), at(along(c, 1)))
  }
  const wire = (loop, frame, mm) => k.makeWire(loop.map((c) => edge(c, frame, mm)))
  const middle2 = (c) => (c.k === 'pts' ? c.pts[c.pts.length >> 1] : along(c, 0.5))

  // A region as a face, and which of the sketch's things each of its edges is.
  function faceOf (loops, frame, mm) {
    const run = loops.map(runs)
    const outer = k.makeFace(wire(run[0], frame, mm))
    const shape = run.length > 1 ? k.addHolesInFace(outer, run.slice(1).map((l) => wire(l, frame, mm))) : outer
    return { shape, marks: () => named(shape, run.flat(), frame, mm) }
  }
  function named (shape, curves, frame, mm) {
    const mids = curves.map((c) => ({ of: c.of, at: onto(frame, middle2(c).map((n) => n * mm)), c }))
    return k.getSubShapes(shape, 'edge').map((h) => {
      const { first, last } = ends(h)
      const p = from(k.curvePointAtParam(h, (first + last) / 2))
      let best = null
      for (const m of mids) { const d = gap(m.at, p); if (!best || d < best.d) best = { d, of: m.of } }
      return best?.of
    })
  }

  // ---- what a step makes, before it's joined on ---------------------------------------

  // A shape pushed straight out. from, to: how far along the way out.
  function pushed (step, shape, frame, from0, to, { taper = 0 } = {}) {
    const base = from0 ? k.translate(shape.shape, ...times(frame.n, from0)) : shape.shape
    const d = times(frame.n, to - from0)
    if (taper) {
      const s = k.draftPrism(base, ...d, taper)
      const solids = solidsOf(s, [], step)
      const base2 = { ...frame, o: add(frame.o, frame.n, from0) }
      const marks = shape.marks()
      const lines = k.getSubShapes(base, 'edge').map((h, i) => { const { first, last } = ends(h); return { of: marks[i], at: from(k.curvePointAtParam(h, (first + last) / 2)) } })
      for (const x of solids) {
        x.names = facesOf(x).map((f) => {
          if (k.surfaceType(f.h) === 'plane') { const w = into(base2, centerOf(f))[2]; const uv = k.uvBounds(f.h); const n = from(k.surfaceNormal(f.h, uv.uMin, uv.vMin)); if (Math.abs(dot(n, frame.n)) > 0.9999) return $t('{step}.{isAbs, select, true {start} other {end}}', { step, isAbs: Math.abs(w) < 1e-6 }) }
          const mids = k.getSubShapes(f.h, 'edge').map((h) => { const { first, last } = ends(h); return from(k.curvePointAtParam(h, (first + last) / 2)) })
          const best = lines.map((l) => [Math.min(...mids.map((m) => gap(m, l.at))), l.of]).sort((a, b) => a[0] - b[0])[0]
          return `${step}.${best?.[1]}`
        })
        delete x.faces
      }
      return solids
    }
    const ev = k.extrudeWithHistory(base, ...d, hashes(base), ANY)
    return track(ev, [{ shape: base, marks: shape.marks }], step)
  }
  function spun (step, shape, axis, angle) {
    const ev = k.revolveWithHistory(shape.shape, { point: V(axis.at), direction: V(axis.way) }, angle * Math.PI / 180, hashes(shape.shape), ANY)
    return track(ev, [{ shape: shape.shape, marks: shape.marks }], step)
  }
  // Round an axis, from half its outline: [[out, up, name of the line to the next]].
  function lathe (step, at, way, outline) {
    const side = one(cross(way, Math.abs(way[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0]))
    const frame = { o: at, x: side, y: way, n: cross(side, way) }
    const loop = outline.map(([x, y, of], i) => { const [u, v] = outline[(i + 1) % outline.length]; return { k: 'line', a: [x, y], b: [u, v], of } }).filter((c) => far(c.a, c.b) > 1e-9)
    return spun(step, faceOf([loop], frame, 1), { at, way }, 360)
  }

  // Joined on, or cut away: { set: [[id, body]], drop: [ids] }.
  function put (ctx, step, tools, how, only) {
    if (!tools.length) throw new Error($t('This creates nothing.'))
    const id = step.id
    if (how === 'new') return { set: [[id, { solids: tools }]] }
    const box = boundsOf(tools)
    const among = bodiesOf(ctx, only?.length ? only : [...ctx.bodies.keys()], { must: false }).filter((b) => ctx.bodies.get(b).solids.some((s) => near(boxOf(s), box)))
    if (how === 'add') {
      const touching = among.filter((b) => ctx.bodies.get(b).solids.some((s) => tools.some((t) => near(boxOf(s), boxOf(t)) && k.distanceBetween(s.shape, t.shape) < 1e-5)))
      if (!touching.length) return { set: [[id, { solids: tools }]] }
      const solids = boolean(FUSE, touching.flatMap((b) => ctx.bodies.get(b).solids), tools, id)
      return { set: [[touching[0], { solids }]], drop: touching.slice(1) }
    }
    const set = []
    const drop = []
    if (how === 'keep' && only?.length !== 0) for (const b of only?.length ? only : ctx.bodies.keys()) if (ctx.bodies.has(b) && !among.includes(b)) drop.push(b)
    let touched = 0
    for (const b of among) {
      const was = ctx.bodies.get(b).solids
      const solids = boolean(how === 'cut' ? CUT : COMMON, was, tools, id)
      if (how === 'cut' && !solids.touched) continue
      touched++
      if (solids.length) set.push([b, { solids }]); else drop.push(b)
    }
    if (!touched) throw new Error(how === 'cut' ? $t('There’s nothing here to cut.') : $t('There’s nothing here to keep.'))
    return { set, drop }
  }

  // How far there is to go to be through everything, and which side it's on.
  function reach (ctx, frame, only) {
    const solids = bodiesOf(ctx, only?.length ? only : [...ctx.bodies.keys()], { must: false }).flatMap((b) => ctx.bodies.get(b).solids)
    if (!solids.length) return { up: 0, down: 0 }
    const b = boundsOf(solids)
    const ws = [0, 1, 2, 3, 4, 5, 6, 7].map((i) => into(frame, [b[i & 1 ? 3 : 0], b[i & 2 ? 4 : 1], b[i & 4 ? 5 : 2]])[2])
    return { up: Math.max(0, ...ws), down: Math.max(0, ...ws.map((w) => -w)) }
  }

  function thread (step, solid, face, { pitch, length, far: other }) {
    const s = k.surfaceData(face.h)
    if (s.kind !== 'cylinder') throw new Error($t('Threads need a cylindrical face, such as a hole or shaft.'))
    const uv = k.uvBounds(face.h)
    const axis = one(from(s.axis))
    const [lo, hi] = [Math.min(uv.vMin, uv.vMax), Math.max(uv.vMin, uv.vMax)]
    const p0 = from(k.pointOnSurface(face.h, uv.uMin, lo))
    const base = add(from(s.location), axis, dot(less(p0, from(s.location)), axis))
    const outside = dot(from(k.surfaceNormal(face.h, uv.uMin, lo)), less(p0, base)) > 0
    const p = pitch || pitchFor(s.radius * 2)
    const long = Math.min(hi - lo, length || hi - lo)
    if (long / p > 200) throw new Error($t('The limit is 200 turns of thread. Reduce the length or increase the pitch.'))
    const deep = 0.5413 * p
    if (deep >= s.radius) throw new Error($t('This pitch is too coarse for this diameter.'))
    const [at, way] = other ? [add(base, axis, hi - lo), times(axis, -1)] : [base, axis]
    const groove = k.threadGroove(V(at), V(way), { pitch: p, length: long, coverRadius: s.radius, rootRadius: s.radius + (outside ? -deep : deep), coverHalfWidth: 0.4375 * p, rootHalfWidth: 0.125 * p })
    return boolean(CUT, [solid], plainly(groove, step, `${step}.thread`), step)
  }
  // Everything on one side of a plane, as a block big enough.
  function half (at, n, ctx, solids, step) {
    const b = boundsOf(solids)
    const r = Math.max(b[3] - b[0], b[4] - b[1], b[5] - b[2], ...b.map(Math.abs).map((x) => x + gap(at, [0, 0, 0]))) * 2 + 10
    const f = facing(at, n)
    const o = into(f, at)
    const pts = [[-r, -r], [r, -r], [r, r], [-r, r]].map(([x, y]) => [x + o[0], y + o[1]])
    return pushed(step, faceOf([pts.map((p, i) => ({ k: 'line', a: p, b: pts[(i + 1) % 4], of: `cut${i}` }))], f, 1), f, 0, r * 2)
  }
  function seat (x) {
    const s = k.surfaceData(x.h)
    if (s.kind === 'plane') { const uv = k.uvBounds(x.h); return { round: false, at: centerOf(x), n: from(k.surfaceNormal(x.h, (uv.uMin + uv.uMax) / 2, (uv.vMin + uv.vMax) / 2)) } }
    if (!s.axis) throw new Error($t('Select two flat faces, or two round faces.'))
    const [o, a] = [from(s.location), one(from(s.axis))]
    return { round: true, at: add(o, a, dot(less(centerOf(x), o), a)), n: a }
  }
  function pathOf (ctx, path) {
    if (path?.edges?.length) return k.makeWire(path.edges.map((r) => find(ctx, r, 'edge').x.h))
    const s = ctx.sketches.get(path?.sketch)
    if (!s) throw new Error($t('Select a path: a sketch or edges.'))
    const want = path.of?.length ? new Set(path.of) : null
    const curves = curvesOf(s.all).filter((c) => !want || want.has(c.of))
    if (!curves.length) throw new Error($t('This sketch contains no path.'))
    try { return k.makeWire(chained(curves).map((c) => edge(c, s.frame, ctx.mm))) } catch { throw new Error($t('The path must be a single continuous line.')) }
  }
  // Curves end to end, starting from a loose end if there is one.
  function chained (curves) {
    const left = [...curves]
    const alone = (p, me) => !left.some((c) => c !== me && (far(along(c, 0), p) < 1e-5 || far(along(c, 1), p) < 1e-5))
    let first = left.find((c) => alone(along(c, 0), c))
    if (!first) { first = left.find((c) => alone(along(c, 1), c)); if (first) { left[left.indexOf(first)] = first = reversed(first) } }
    first ??= left[0]
    const out = [first]
    left.splice(left.indexOf(first), 1)
    while (left.length) {
      const end = along(out.at(-1), 1)
      const i = left.findIndex((c) => far(along(c, 0), end) < 1e-5 || far(along(c, 1), end) < 1e-5)
      if (i < 0) break
      const [c] = left.splice(i, 1)
      out.push(far(along(c, 0), end) < 1e-5 ? c : reversed(c))
    }
    return out
  }

  return { regionsFor, runs, wire, faceOf, named, pushed, spun, lathe, put, reach, thread, half, seat, pathOf }
}
