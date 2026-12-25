// What each kind of step (steps.js) does: given the bodies there are, what it
// leaves changed. (build.js)

import { $t, locale } from '@commonplace/words'
import { curvesOf, settle } from './sketch.js'
import { reversed } from './curves.js'
import { regionsOf } from './regions.js'
import { V, add, cross, dot, facing, from, into, less, matrix, moving, onto, times, turned, turning, unit as one } from './space.js'
import { gearCurves, screw } from './hardware.js'
import { nameOf } from './steps.js'
import { ANY, FUSE, CUT, COMMON, short } from './names.js'

const TOO_MANY = 5000 // copies one step may make

// The bodies there are once a step's been done.
export function after (bodies, { set = [], drop = [] }) {
  const out = new Map(bodies)
  for (const id of drop) out.delete(id)
  for (const [id, b] of set) out.set(id, b)
  return out
}

export function doing ({ k, build, hashes, track, plainly, boolean, edgesOf, ends, facesOf, find, findAll, flat, planeOf, axisOf, bodiesOf, regionsFor, runs, wire, faceOf, named, pushed, spun, lathe, put, reach, thread, half, seat, pathOf }) {
  const DO = {
    sketch (ctx, s) {
      const base = planeOf(ctx, s.on)
      let frame = s.flip ? { ...base, x: times(base.x, -1), n: times(base.n, -1) } : base
      if (s.turn) frame = { ...frame, x: turned(frame.x, frame.n, s.turn), y: turned(frame.y, frame.n, s.turn) }
      const map = new Map(ctx.plan.sketches[s.id] ? Object.entries(ctx.plan.sketches[s.id]) : [])
      const lost = follow(ctx, map, frame)
      const got = settle(map, { unit: ctx.unit, value: ctx.value })
      const curves = curvesOf(got.all, { letters: ctx.letters })
      let regions = []
      try { regions = regionsOf(curves) } catch { /* shown as open */ }
      return { sketch: { frame, ...got, regions }, note: lost ? $t('Projected geometry in this sketch no longer exists.') : got.wrong.length ? $t('Some dimensions and constraints conflict.') : null }
    },
    plane (ctx, s) {
      const f = planeOf(ctx, s.on)
      let { x, y, n } = f
      if (s.tilt) [y, n] = [turned(y, x, s.tilt), turned(n, x, s.tilt)]
      if (s.tilt2) [x, n] = [turned(x, y, s.tilt2), turned(n, y, s.tilt2)]
      return { plane: { o: add(f.o, f.n, s.off || 0), x, y, n } }
    },
    extrude (ctx, s) {
      const { sketch, list } = regionsFor(ctx, s.regions)
      const { frame } = sketch
      const cut = s.how === 'cut' || s.how === 'keep'
      const room = reach(ctx, frame, s.into)
      // Cutting goes into what's there, whichever side of the sketch it's on.
      const way = cut ? (room.down > 1e-6 || room.up <= 1e-6 ? -1 : 1) : 1
      let [a, b] = [0, 0]
      let slice = null
      const off = s.off || 0
      if (s.to === 'through') { b = way * ((way > 0 ? room.up : room.down) + 1); if (s.both) a = -way * ((way > 0 ? room.down : room.up) + 1); if (Math.abs(b) <= 1 && !s.both) throw new Error($t('There’s nothing to cut through.')) }
      else if (s.to === 'face') {
        if (!s.face) throw new Error($t('Select a target face.'))
        const f = flat(ctx, s.face)
        const lean = dot(f.n, frame.n)
        b = dot(less(f.at, onto(frame, [0, 0])), frame.n)
        if (Math.abs(lean) < 0.999999) { if (Math.abs(lean) < 1e-3) throw new Error($t('The target face is parallel to the direction of extrusion.')); slice = { f, up: b > 0 }; const r = Math.max(room.up, room.down) * 2 + Math.abs(b) + 1; b = b > 0 ? r : -r }
      } else { b = way * (s.size || 0); if (s.both) [a, b] = [-b / 2, b / 2] }
      if (Math.abs(b - a) < 1e-7) throw new Error($t('Enter a distance.'))
      let tools = list.flatMap((r) => pushed(s.id, faceOf(r.loops, frame, ctx.mm), frame, a + off * way, b + off * way, { taper: s.to === 'size' ? s.taper : 0 }))
      if (s.wall) tools = tools.flatMap((t) => { const caps = facesOf(t).filter((f) => /\.(start|end)$/.test(f.name)).map((f) => f.h); return track(k.shellWithHistory(t.shape, caps, s.wall, 1e-6, hashes(t.shape), ANY, 2), [t], s.id) })
      if (slice) { const side = (slice.f.n[0] * frame.n[0] + slice.f.n[1] * frame.n[1] + slice.f.n[2] * frame.n[2] > 0) === slice.up ? -1 : 1; tools = boolean(COMMON, tools, half(slice.f.at, times(slice.f.n, side), ctx, tools, s.id), s.id) }
      return { ...put(ctx, s, tools, s.how, s.into), tools }
    },
    revolve (ctx, s) {
      const { sketch, list } = regionsFor(ctx, s.regions)
      const axis = axisOf(ctx, s.axis)
      const angle = Math.max(-360, Math.min(360, s.angle || 0))
      if (Math.abs(angle) < 1e-6) throw new Error($t('Enter an angle.'))
      const whole = Math.abs(angle) > 359.999
      const tools = list.flatMap((r) => {
        const f = faceOf(r.loops, sketch.frame, ctx.mm)
        const start = s.both && !whole ? { shape: k.rotate(f.shape, { point: V(axis.at), direction: V(axis.way) }, -angle * Math.PI / 360), marks: f.marks } : f
        return spun(s.id, start, axis, whole ? 360 : angle)
      })
      return { ...put(ctx, s, tools, s.how, s.into), tools }
    },
    sweep (ctx, s) {
      const { sketch, list } = regionsFor(ctx, s.regions)
      const spine = pathOf(ctx, s.path, sketch.frame)
      const tools = list.flatMap((r) => {
        const f = faceOf(r.loops, sketch.frame, ctx.mm)
        return track(k.pipeWithHistory(f.shape, spine, hashes(f.shape), ANY), [{ shape: f.shape, marks: f.marks }], s.id)
      })
      return { ...put(ctx, s, tools, s.how, s.into), tools }
    },
    loft (ctx, s) {
      if (!(s.through?.length > 1)) throw new Error($t('Select shapes in two or more sketches.'))
      const stages = s.through.map((t) => { const { sketch, list } = regionsFor(ctx, t); const w = wire(runs(list[0].loops[0]), sketch.frame, ctx.mm); return { shape: w, marks: () => named(w, runs(list[0].loops[0]), sketch.frame, ctx.mm) } })
      const wires = stages.map((x) => x.shape)
      const ev = k.loftWithHistory(wires, true, Boolean(s.straight), wires.flatMap(hashes), ANY)
      const tools = track(ev, stages, s.id)
      return { ...put(ctx, s, tools, s.how, s.into), tools }
    },
    hole (ctx, s) {
      const sk = ctx.sketches.get(s.spots?.sketch)
      if (!sk) throw new Error($t('Select a sketch that contains points for the holes.'))
      const ids = s.spots.of?.length ? s.spots.of : lonePoints(sk.all)
      const spots = ids.map((id) => [id, sk.all.get(id)]).filter(([, p]) => p?.t === 'point')
      if (!spots.length) throw new Error($t('This sketch has no standalone points for holes.'))
      const w = s.screw ? screw(s.screw) : null
      const d = w ? w[{ close: 'close', normal: 'normal', loose: 'loose', tap: 'tap' }[s.fit] || 'normal'] : s.size
      if (!(d > 0)) throw new Error($t('Enter a diameter.'))
      const { frame } = sk
      const room = reach(ctx, frame, s.into)
      const way = room.down > 1e-6 || room.up <= 1e-6 ? -1 : 1
      const dir = times(frame.n, way)
      const long = s.to === 'through' ? (way < 0 ? room.down : room.up) + 1 : s.depth
      if (!(long > 0)) throw new Error($t('Enter a depth.'))
      const r = d / 2
      const over = 0.5 // (starts above the face, so nothing's left on it)
      const head = w ? { bore: [w.bore / 2, w.d + 0.4], sink: [w.sink / 2] }[s.kind] : { bore: [(s.head || d * 1.8) / 2, s.deep || d], sink: [(s.head || d * 2) / 2] }[s.kind]
      const tools = spots.flatMap(([id, p]) => {
        const at = onto(frame, [p.x * ctx.mm, p.y * ctx.mm])
        const n = (x) => `${id}-${x}`
        const outline = [[0, -over, n('top')]]
        if (s.kind === 'bore' && head[0] > r) outline.push([head[0], -over, n('head')], [head[0], head[1], n('seat')], [r, head[1], n('wall')])
        else if (s.kind === 'sink' && head[0] > r) outline.push([head[0], -over, n('rim')], [head[0], 0, n('sink')], [r, head[0] - r, n('wall')])
        else outline.push([r, -over, n('wall')])
        outline.push([r, long, n('floor')])
        // (A drill leaves a point.)
        outline.push([0, s.to === 'through' ? long : long + r / Math.tan(59 * Math.PI / 180), n('middle')])
        return lathe(s.id, at, dir, outline)
      })
      const out = put(ctx, s, tools, 'cut', s.into)
      if (s.thread && w && s.fit === 'tap') {
        for (const [, body] of out.set) {
          body.solids = body.solids.flatMap((solid) => {
            let now = [solid]
            for (const [id] of spots) now = now.flatMap((x) => { const f = facesOf(x).find((y) => y.name === `${s.id}.${id}-wall`); return f ? thread(s.id, x, f, { pitch: w.pitch }) : [x] })
            return now
          })
        }
      }
      return { ...out, tools, how: 'cut' }
    },
    fillet: (ctx, s) => onEdges(ctx, s, (solid, hs) => k.filletWithHistory(solid.shape, hs, s.end != null ? { start: s.size, end: s.end } : s.size, hashes(solid.shape), ANY)),
    chamfer: (ctx, s) => onEdges(ctx, s, (solid, hs) => k.chamferWithHistory(solid.shape, hs, s.other != null ? { distance1: s.size, distance2: s.other } : s.size, hashes(solid.shape), ANY)),
    shell (ctx, s) {
      if (!(s.size > 0)) throw new Error($t('Enter a wall thickness.'))
      return onFaces(ctx, s, (solid, hs) => k.shellWithHistory(solid.shape, hs, s.out ? -s.size : s.size, 1e-6, hashes(solid.shape), ANY, 2))
    },
    draft (ctx, s) {
      if (!s.face) throw new Error($t('Select the flat face where the draft starts.'))
      const f = flat(ctx, s.face)
      return onFaces(ctx, s, (solid, hs) => k.draftWithHistory(solid.shape, hs, (s.angle || 0) * Math.PI / 180, V(f.n), hashes(solid.shape), ANY, { origin: V(f.at), normal: V(f.n) }))
    },
    pull: (ctx, s) => onFaces(ctx, s, (solid, hs) => k.offsetFacesWithHistory(solid.shape, hs, s.size || 0, 1e-6, hashes(solid.shape), ANY)),
    thread (ctx, s) {
      const set = new Map()
      for (const ref of s.faces || []) {
        const now = { ...ctx, bodies: new Map([...ctx.bodies, ...set]) }
        const { body, solid, x } = find(now, ref, 'face')
        set.set(body, { solids: now.bodies.get(body).solids.flatMap((y) => (y === solid ? thread(s.id, solid, x, s) : [y])) })
      }
      if (!set.size) throw new Error($t('Select a round face.'))
      return { set: [...set] }
    },
    mirror (ctx, s) {
      const f = planeOf(ctx, s.on)
      return copies(ctx, s, [(shape) => k.mirrorWithHistory(shape, V(f.o), V(f.n), hashes(shape), ANY)])
    },
    row (ctx, s) {
      const [a, b] = [axisOf(ctx, s.along).way, s.count2 > 1 ? axisOf(ctx, s.along2).way : [0, 0, 0]]
      const [n, m] = [many(s.count), many(s.count2 || 1)]
      const shifts = []
      for (let j = 0; j < m; j++) for (let i = 0; i < n; i++) if (i || j) shifts.push(add(times(a, i * (s.size || 0)), b, j * (s.size2 || 0)))
      return copies(ctx, s, shifts.map((t) => moved(matrix([1, 0, 0], [0, 1, 0], [0, 0, 1], t))))
    },
    ring (ctx, s) {
      const axis = axisOf(ctx, s.axis)
      const n = many(s.count)
      const whole = Math.abs(s.angle ?? 360) > 359.999
      const each = whole ? 360 / n : (s.angle || 0) / Math.max(1, n - 1)
      return copies(ctx, s, Array.from({ length: n - 1 }, (_, i) => moved(turning(axis.way, axis.at, each * (i + 1)))))
    },
    combine (ctx, s) {
      const [a] = bodiesOf(ctx, [s.body])
      const others = bodiesOf(ctx, s.bodies).filter((b) => b !== a)
      if (!others.length) throw new Error($t('Select another body.'))
      const solids = boolean({ add: FUSE, cut: CUT, keep: COMMON }[s.how] ?? FUSE, ctx.bodies.get(a).solids, others.flatMap((b) => ctx.bodies.get(b).solids), s.id)
      if (!solids.length) throw new Error($t('This leaves nothing.'))
      return { set: [[a, { solids }]], drop: s.stay ? [] : others }
    },
    split (ctx, s) {
      const f = planeOf(ctx, s.on)
      const ids = s.bodies?.length ? bodiesOf(ctx, s.bodies) : [...ctx.bodies.keys()]
      const set = []
      for (const b of ids) {
        const was = ctx.bodies.get(b).solids
        const block = half(f.o, f.n, ctx, was, s.id)
        const [under, over] = [CUT, COMMON].map((op) => boolean(op, was, block, s.id))
        if (!under.length || !over.length) continue
        set.push([b, { solids: under }], [set.length ? `${s.id}.${set.length / 2}` : s.id, { solids: over }])
      }
      if (!set.length) throw new Error($t('This doesn’t intersect any of the bodies.'))
      return { set }
    },
    move (ctx, s) {
      const axis = s.turn ? axisOf(ctx, s.axis || 'z') : { at: [0, 0, 0], way: [0, 0, 1] }
      const scale = s.scale || 1
      if (!(scale > 0)) throw new Error($t('The scale must be greater than zero.'))
      const by = moved(turning(axis.way, axis.at, s.turn || 0, [s.x || 0, s.y || 0, s.z || 0], scale))
      const set = bodiesOf(ctx, s.bodies).map((b, i) => [s.copy ? (i ? `${s.id}.${i}` : s.id) : b, { solids: ctx.bodies.get(b).solids.flatMap((x) => copied(x, by, s.copy ? `@${s.id}` : '', s.id)) }])
      return { set }
    },
    put (ctx, s) {
      if (!s.face || !s.against) throw new Error($t('Select a face on the moving body, and a face to mate it to.'))
      const [a, b] = [find(ctx, s.face, 'face'), find(ctx, s.against, 'face')]
      if (a.body === b.body) throw new Error($t('Both faces are on the same body.'))
      const [p, q] = [seat(a.x), seat(b.x)]
      if (p.round !== q.round) throw new Error($t('Select two flat faces, or two round faces.'))
      // (Flat: face to face. Round: one middle line on the other.)
      const n = times(q.n, (s.flip ? 1 : -1) * (p.round ? -1 : 1))
      const goal = facing(q.at, n)
      const start = facing(p.at, p.n)
      const spin = (f) => ({ ...f, x: turned(f.x, f.n, s.turn || 0), y: turned(f.y, f.n, s.turn || 0) })
      const landing = p.round || s.middle ? q.at : add(p.at, q.n, dot(less(q.at, p.at), q.n))
      const by = moved(moving({ ...start, o: p.at }, spin({ ...goal, o: add(landing, q.n, s.off || 0) })))
      return { set: [[a.body, { solids: ctx.bodies.get(a.body).solids.flatMap((x) => copied(x, by, '', s.id)) }]] }
    },
    drop: (ctx, s) => ({ set: [], drop: bodiesOf(ctx, s.bodies) }),
    box (ctx, s) {
      const [w, d] = [s.x / 2, s.y / 2]
      if (!(w > 0 && d > 0 && s.z)) throw new Error($t('Enter three dimensions.'))
      const pts = [[-w, -d], [w, -d], [w, d], [-w, d]]
      const f = planeOf(ctx, s.on)
      let tools = pushed(s.id, faceOf([pts.map((p, i) => ({ k: 'line', a: p, b: pts[(i + 1) % 4], of: 'abcd'[i] }))], f, 1), f, 0, s.z)
      if (s.round > 0) tools = tools.flatMap((t) => track(k.filletWithHistory(t.shape, edgesOf(t).map((e) => e.h), s.round, hashes(t.shape), ANY), [{ ...t, marks: () => edgesOf(t).map((e) => short(e.name)) }], s.id))
      return { ...put(ctx, s, tools, s.how), tools }
    },
    cylinder (ctx, s) {
      const f = planeOf(ctx, s.on)
      if (!(s.d > 0 && s.z)) throw new Error($t('Enter a diameter and a height.'))
      const r = s.d / 2
      const tools = s.top != null && s.top !== s.d
        ? lathe(s.id, f.o, f.n, [[0, 0, 'start'], [r, 0, 'side'], ...(s.top > 0 ? [[s.top / 2, s.z, 'end']] : []), [0, s.z, 'middle']])
        : pushed(s.id, faceOf([[{ k: 'arc', c: [0, 0], r, from: 0, turn: 2 * Math.PI, of: 'side' }]], f, 1), f, 0, s.z)
      return { ...put(ctx, s, tools, s.how), tools }
    },
    ball (ctx, s) {
      if (!(s.d > 0)) throw new Error($t('Enter a diameter.'))
      const tools = plainly(k.translate(k.makeSphere(s.d / 2), ...planeOf(ctx, s.on).o), s.id, `${s.id}.skin`)
      return { ...put(ctx, s, tools, s.how), tools }
    },
    torus (ctx, s) {
      const f = planeOf(ctx, s.on)
      if (!(s.w > 0 && s.d > s.w)) throw new Error($t('The tube must be thinner than the ring’s radius.'))
      const side = { o: f.o, x: f.x, y: f.n, n: cross(f.x, f.n) }
      const tools = spun(s.id, faceOf([[{ k: 'arc', c: [s.d / 2, 0], r: s.w / 2, from: 0, turn: 2 * Math.PI, of: 'skin' }]], side, 1), { at: f.o, way: f.n }, 360)
      return { ...put(ctx, s, tools, s.how), tools }
    },
    coil (ctx, s) {
      const f = planeOf(ctx, s.on)
      if (!(s.w > 0 && s.d > s.w && s.turns > 0)) throw new Error($t('The diameter must be larger than the wire, with at least one turn.'))
      if (s.turns > 200) throw new Error($t('The limit is 200 turns.'))
      if (s.pitch < s.w) throw new Error($t('The turns would overlap. Increase the pitch.'))
      const r = s.d / 2
      const helix = k.makeHelixWireHanded(V(f.o), V(f.n), s.pitch, s.pitch * s.turns, r, Boolean(s.left))
      const first = k.getSubShapes(helix, 'edge')[0]
      const { first: t0 } = ends(first)
      const [at, way] = [from(k.curvePointAtParam(first, t0)), one(from(k.curveTangent(first, t0)))]
      const ring = k.makeWire([k.makeCircleEdge(V(at), V(way), s.w / 2)])
      const swept = k.sweepAdvanced(ring, helix, { mode: 2, up: V(f.n) })
      const tools = plainly(k.isSolid(swept) ? swept : k.getSubShapes(swept, 'solid').length ? swept : k.makeSolid(k.isShell(swept) ? swept : k.getSubShapes(swept, 'shell')[0]), s.id)
      return { ...put(ctx, s, tools, s.how), tools }
    },
    gear (ctx, s) {
      const f = planeOf(ctx, s.on)
      const teeth = Math.round(s.teeth)
      if (!(teeth >= 6 && teeth <= 300)) throw new Error($t('Enter 6 to 300 teeth.'))
      if (!(s.module > 0 && s.z)) throw new Error($t('Enter a module and a thickness.'))
      const loops = [gearCurves({ module: s.module, teeth, press: s.press || 20 }).map((c, i) => ({ ...c, of: `t${i}` }))]
      if (s.bore > 0) loops.push([reversed({ k: 'arc', c: [0, 0], r: s.bore / 2, from: 0, turn: 2 * Math.PI, of: 'bore' })])
      const tools = pushed(s.id, faceOf(loops, f, 1), f, 0, s.z)
      return { ...put(ctx, s, tools, s.how), tools }
    },
    part (ctx, s) {
      const w = screw(s.screw)
      if (!w) throw new Error($t('Select a size.'))
      const f = planeOf(ctx, s.on)
      const L = s.length || 0
      const up = f.n
      const hex = (flats, z0, z1, step) => { const r = flats / Math.sqrt(3); const pts = [0, 1, 2, 3, 4, 5].map((i) => [r * Math.cos(i * Math.PI / 3), r * Math.sin(i * Math.PI / 3)]); return pushed(step, faceOf([pts.map((p, i) => ({ k: 'line', a: p, b: pts[(i + 1) % 6], of: `hex${i}` }))], f, 1), f, z0, z1) }
      const cone = (r, z, h) => lathe(s.id, f.o, up, z > 0 ? [[0, z - h - r, 'a'], [r + h + r, z - h - r, 'b'], [r + h + r, z - h - r + 0.001, 'c'], [r - h * 0.2, z, 'd'], [0, z, 'e']] : [])
      let solids
      const r = w.d / 2
      if (s.kind === 'washer') solids = lathe(s.id, f.o, up, [[w.close / 2, 0, 'start'], [w.washer / 2, 0, 'rim'], [w.washer / 2, w.thick, 'end'], [w.close / 2, w.thick, 'bore']])
      else if (s.kind === 'nut') {
        solids = hex(w.flats, 0, w.nut, s.id)
        solids = boolean(CUT, solids, lathe(s.id, add(f.o, up, -1), up, [[0, 0, 'a'], [w.tap / 2, 0, 'bore'], [w.tap / 2, w.nut + 2, 'b'], [0, w.nut + 2, 'c']]), s.id)
      } else {
        if (!(L > 0)) throw new Error($t('Enter a length.'))
        const e = Math.min(w.pitch, r * 0.3)
        const shaft = [[0, -L, 'tip'], [r - e, -L, 'edge'], [r, -L + e, 'shaft'], [r, 0, 'x']]
        if (s.kind === 'cap') {
          solids = lathe(s.id, f.o, up, [...shaft.slice(0, 3), [r, 0, 'under'], [w.head / 2, 0, 'head'], [w.head / 2, w.d - e / 2, 'rim'], [w.head / 2 - e / 2, w.d, 'end'], [0, w.d, 'middle']])
          solids = boolean(CUT, solids, hex(w.key, w.d * 0.45, w.d + 1, s.id), s.id)
        } else if (s.kind === 'sink') {
          const h = w.sink / 2 - r
          solids = lathe(s.id, f.o, up, [[0, -L, 'tip'], [r - e, -L, 'edge'], [r, -L + e, 'shaft'], [r, -h, 'under'], [w.sink / 2, 0, 'end'], [0, 0, 'middle']])
          solids = boolean(CUT, solids, hex(w.key * 0.8, -h * 0.8, 1, s.id), s.id)
        } else {
          const rod = lathe(s.id, f.o, up, [...shaft.slice(0, 3), [r, w.d * 0.3, 'in'], [0, w.d * 0.3, 'middle']])
          solids = boolean(FUSE, hex(w.flats, 0, w.d * 0.65, s.id), rod, s.id)
        }
      }
      void cone
      if (s.thread) solids = solids.flatMap((x) => { const g = facesOf(x).find((y) => /\.(shaft|bore)$/.test(y.name)); return g ? thread(s.id, x, g, { pitch: w.pitch }) : [x] })
      return { set: [[s.id, { solids }]] }
    },
    bring (ctx, s) {
      const file = s.file
      if (!file) throw new Error($t('Select a file.'))
      const named = (n, solids) => solids.map((x) => ({ shape: x.shape, names: x.names.map((m) => `${s.id}:${m}`) }))
      if (file.plan) {
        if (ctx.deep > 6) throw new Error($t('The files are nested too deeply.'))
        const inner = build({ ...file.plan, letters: ctx.plan.letters }, { deep: ctx.deep + 1 })
        const bad = Object.values(inner.steps).find((x) => x.error)
        const set = [...inner.bodies].map(([, b], i) => [i ? `${s.id}.${i}` : s.id, { solids: named(i, b.solids) }])
        if (!set.length) throw new Error($t('This file contains no bodies.'))
        return { set, note: bad ? $t('In the inserted file: {error}', { error: bad.error }) : null }
      }
      const bytes = ctx.files.get(file.id)
      if (!bytes) throw new Error($t('This file isn’t on this computer yet.'))
      const shape = file.ext === 'brep' ? k.fromBREP(new TextDecoder().decode(bytes)) : k.importStep(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength))
      const solids = plainly(shape, s.id)
      if (!solids.length) throw new Error($t('This file contains no solid bodies.'))
      // (What's in it is in bodies of its own, if there aren't hundreds.)
      return { set: solids.length > 200 ? [[s.id, { solids }]] : solids.map((x, i) => [i ? `${s.id}.${i}` : s.id, { solids: [x] }]) }
    }
  }

  const many = (n) => { const m = Math.round(n || 1); if (m < 1) throw new Error($t('Enter at least one.')); if (m > TOO_MANY) throw new Error($t('The limit is {TOOMANY}.', { TOOMANY: TOO_MANY.toLocaleString(locale()) })); return m }
  const moved = (m) => (shape) => k.transformWithHistory(shape, m, hashes(shape), ANY)
  function copied (x, by, mark, step) {
    const ev = by(x.shape)
    return track(ev, [{ shape: x.shape, names: mark ? x.names.map((n) => tag(n, mark)) : x.names }], step)
  }
  // (A copy of a copy of a copy: its name stays a sensible length.)
  const tag = (n, mark) => { const t = `${n}${mark}`; return t.length > 80 ? `${n.split('.')[0]}.${short(t)}` : t }

  function copies (ctx, s, ways) {
    if (ways.length * Math.max(1, (s.of === 'steps' ? s.steps : s.bodies)?.length || 1) > TOO_MANY) throw new Error($t('The limit is {TOOMANY} copies.', { TOOMANY: TOO_MANY.toLocaleString(locale()) }))
    if (s.of === 'steps') {
      if (!s.steps?.length) throw new Error($t('Select the steps to repeat.'))
      // Each step's own shape, before it was joined on or cut away, is what
      // there's more of. All of one kind together: one join for a hundred.
      let now = ctx
      let out = { set: [], drop: [] }
      for (const how of ['new', 'add', 'keep', 'cut']) {
        const tools = []
        let only
        for (const id of s.steps) {
          const made = ctx.made.get(id)
          if (!made?.tools) throw new Error($t('“{nameOf}” can’t be repeated. Select steps that add or cut material.', { nameOf: nameOf(ctx.plan.steps.find((x) => x.id === id) || {}) }))
          if (made.how !== how) continue
          only = made.into
          ways.forEach((by, i) => { for (const t of made.tools) tools.push(...copied(t, by, `@${s.id}~${i}`, s.id)) })
        }
        if (!tools.length) continue
        const got = put(now, s, tools, how, only)
        out = { set: [...out.set, ...got.set], drop: [...out.drop, ...(got.drop || [])] }
        now = { ...now, bodies: after(now.bodies, got) }
      }
      return { ...out, set: [...new Map(out.set)].filter(([id]) => now.bodies.has(id)) }
    }
    const ids = bodiesOf(ctx, s.bodies)
    const set = []
    let n = 0
    for (const b of ids) {
      const { solids } = ctx.bodies.get(b)
      const more = ways.map((by, i) => solids.flatMap((x) => copied(x, by, `@${s.id}~${i}`, s.id)))
      if (s.join) set.push([b, { solids: boolean(FUSE, solids, more.flat(), s.id) }])
      else for (const m of more) set.push([n++ ? `${s.id}.${n - 1}` : s.id, { solids: m }])
    }
    return { set }
  }
  function onEdges (ctx, s, op) {
    if (!(s.size > 0)) throw new Error($t('Enter a size.'))
    const set = new Map()
    for (const [solid, { body, list }] of findAll(ctx, s.edges, 'edge')) {
      let ev
      try { ev = op(solid, [...list].map((e) => e.h)) } catch { throw new Error($t('This size doesn’t fit here. Try a smaller size, or fewer edges.')) }
      const made = track(ev, [{ ...solid, marks: () => edgesOf(solid).map((e) => short(e.name)) }], s.id)
      set.set(body, { solids: (set.get(body) || ctx.bodies.get(body)).solids.flatMap((x) => (x === solid ? made : [x])) })
    }
    return { set: [...set] }
  }
  function onFaces (ctx, s, op) {
    const set = new Map()
    for (const [solid, { body, list }] of findAll(ctx, s.faces, 'face')) {
      let ev
      try { ev = op(solid, [...list].map((f) => f.h)) } catch { throw new Error($t('This operation isn’t possible here. Try a smaller size, or other faces.')) }
      const made = track(ev, [{ ...solid, marks: () => edgesOf(solid).map((e) => short(e.name)) }], s.id)
      set.set(body, { solids: (set.get(body) || ctx.bodies.get(body)).solids.flatMap((x) => (x === solid ? made : [x])) })
    }
    return { set: [...set] }
  }
  const lonePoints = (map) => { const used = new Set(); for (const [id, e] of map) if (e.t !== 'point' && !['x', 'y'].includes(id)) for (const v of [e.a, e.b, e.c, e.at, ...(e.through || [])]) if (v) used.add(v); return [...map].filter(([id, e]) => e.t === 'point' && !e.aux && !used.has(id) && !['o', 'x1', 'y1'].includes(id)).map(([id]) => id) }

  // What's traced from the model goes where that is now.
  function follow (ctx, map, frame) {
    let lost = false
    const flatten = (p) => { const [x, y] = into(frame, p); return { x: x / ctx.mm, y: y / ctx.mm } }
    for (const [id, e] of map) {
      if (!e.from?.n) continue
      try {
        const { x } = find(ctx, e.from, 'edge')
        const d = k.curveData(x.h)
        if (e.t === 'point') {
          const p = e.from.end === 'c' ? from(d.center) : from(k.curvePointAtParam(x.h, e.from.end ? d.last : d.first))
          map.set(id, { ...e, ...flatten(p) })
        } else if (e.t === 'circle' && d.radius) map.set(id, { ...e, r: d.radius / ctx.mm })
      } catch { lost = true }
    }
    return lost
  }

  return { DO }
}
