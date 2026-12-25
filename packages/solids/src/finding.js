// Finds the faces, edges, planes and lines a step names, on the bodies as they
// are when it's its turn. (build.js)

import { $t } from '@commonplace/words'
import { AXES, PLANES, facing, from, gap, less, onto, unit as one } from './space.js'

export function finding ({ k, edgesOf, middleOf, facesOf, kindOf, centerOf, boxOf }) {
  function find (ctx, ref, kind) {
    const spots = []
    const bodies = ref.b && ctx.bodies.has(ref.b) ? [[ref.b, ctx.bodies.get(ref.b)], ...[...ctx.bodies].filter(([id]) => id !== ref.b)] : [...ctx.bodies]
    const [list, mid] = kind === 'face' ? [facesOf, centerOf] : [edgesOf, middleOf]
    for (const [id, body] of bodies) {
      for (const s of body.solids) for (const x of list(s)) if (x.name === ref.n) spots.push({ body: id, solid: s, x })
      if (spots.length && id === ref.b) break
    }
    if (!spots.length && ref.at) for (const [id, body] of bodies) for (const s of body.solids) if (inBox(boxOf(s), ref.at)) for (const x of list(s)) if (gap(mid(x), ref.at) < 1e-3) spots.push({ body: id, solid: s, x })
    if (!spots.length) throw new Error(kind === 'face' ? $t('A face used by this step no longer exists.') : $t('An edge used by this step no longer exists.'))
    return ref.at && spots.length > 1 ? spots.sort((a, b) => gap(mid(a.x), ref.at) - gap(mid(b.x), ref.at))[0] : spots[0]
  }
  const inBox = (b, p) => [0, 1, 2].every((i) => p[i] >= b[i] - 1e-3 && p[i] <= b[i + 3] + 1e-3)
  // Several, by the solid they're on: Map(solid -> { body, list }).
  function findAll (ctx, refs, kind) {
    const out = new Map()
    if (!refs?.length) throw new Error(kind === 'face' ? $t('Select faces.') : $t('Select edges.'))
    for (const ref of refs) {
      const got = find(ctx, ref, kind)
      if (!out.has(got.solid)) out.set(got.solid, { body: got.body, list: new Set() })
      out.get(got.solid).list.add(got.x)
    }
    return out
  }
  function flat (ctx, ref) {
    const { x } = find(ctx, ref, 'face')
    if (kindOf(x) !== 'plane') throw new Error($t('Select a flat face.'))
    const uv = k.uvBounds(x.h)
    return { at: centerOf(x), n: from(k.surfaceNormal(x.h, (uv.uMin + uv.uMax) / 2, (uv.vMin + uv.vMax) / 2)) }
  }
  function planeOf (ctx, on) {
    if (on == null || typeof on === 'string') {
      const f = PLANES[on || 'xy'] || ctx.planes.get(on)
      if (!f) throw new Error($t('The plane for this step no longer exists.'))
      return f
    }
    const { at, n } = flat(ctx, on)
    return facing(at, n)
  }
  function axisOf (ctx, axis) {
    if (typeof axis === 'string' && AXES[axis]) return { at: [0, 0, 0], way: AXES[axis] }
    if (axis?.line) {
      const s = ctx.sketches.get(axis.sketch)
      const l = s?.all.get(axis.line)
      if (l?.t !== 'line') throw new Error($t('The axis for this step no longer exists.'))
      const [a, b] = [l.a, l.b].map((id) => { const p = s.all.get(id); return onto(s.frame, [p.x * ctx.mm, p.y * ctx.mm]) })
      return { at: a, way: one(less(b, a)) }
    }
    if (axis?.n?.includes('|')) {
      const { x } = find(ctx, axis, 'edge')
      const c = k.curveData(x.h)
      if (c.kind === 'line') return { at: from(c.point), way: one(from(c.direction)) }
      if (c.kind === 'circle') return { at: from(c.center), way: one(from(c.axis)) }
      throw new Error($t('This edge isn’t straight or circular.'))
    }
    if (axis?.n) {
      const { x } = find(ctx, axis, 'face')
      const s = k.surfaceData(x.h)
      if (s.kind === 'plane') { const f = flat(ctx, axis); return { at: f.at, way: f.n } }
      if (s.axis) return { at: from(s.location), way: one(from(s.axis)) }
      throw new Error($t('This face has no axis.'))
    }
    throw new Error($t('Select an axis.'))
  }
  const bodiesOf = (ctx, ids, { must = true } = {}) => {
    const out = (ids || []).filter((id) => ctx.bodies.has(id))
    if (must && !out.length) throw new Error($t('Select bodies.'))
    return out
  }

  return { find, findAll, flat, planeOf, axisOf, bodiesOf }
}
