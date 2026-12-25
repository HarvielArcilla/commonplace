// Works out a model from its steps, with a kernel (occt-wasm: OpenCascade).
// Each step takes the bodies there are and leaves them changed.
//
// Two things make it quick to change something early on:
//
// - A step is only done again if what it's given has changed: its own fields
//   (worked out, so `width` counts as what it comes to), its sketch, and the
//   bodies it touches. What it made last time is kept under a hash of those.
//   (proofs/Steps.lean: that gives what doing them all would.)
// - Faces have names that say what made them ('<step>.<what's drawn>', say),
//   carried through every step by the kernel's own record of what became of
//   what. An edge is named by the two faces it's between. So "the edges
//   rounded in step 5" are still those when step 1 is a different size.
//
// Lengths are in the file's unit in the plan, and in millimeters here.

import { $t } from '@commonplace/words'
import { UNITS, work, workAll } from './sums.js'
import { STEPS } from './steps.js'
import { names, short } from './names.js'
import { finding } from './finding.js'
import { shaping } from './shaping.js'
import { after, doing } from './doing.js'
import { looking } from './looking.js'

const KEPT = 500 // steps' results held on to

export function createBuilder (k) {
  const kept = new Map() // key -> what a step made
  const t = { k, ...names(k) }
  Object.assign(t, finding(t))
  Object.assign(t, shaping(t))
  const { DO } = doing({ ...t, build: (plan, o) => build(plan, o) })
  const { pinned, pin, sweepUp, find, edgesOf, facesOf } = t

  // ---- all of them, in order ------------------------------------------------------------

  // The bodies a step is worked out from: ids, or null for any of them. (It
  // has to be all it looks at: what it made is kept under these.)
  function reads (s, ctx) {
    const out = new Set()
    const ref = (r) => { if (!r || typeof r === 'string') return true; if (r.line) return true; if (ctx.bodies.get(r.b)?.solids.some((x) => (r.n.includes('|') ? edgesOf(x) : facesOf(x)).some((y) => y.name === r.n))) { out.add(r.b); return true } return false }
    let known = true
    for (const [key, kind] of STEPS[s.type].fields) {
      const v = s[key]
      if (v == null) continue
      if (kind === 'faces' || kind === 'edges') { for (const r of v) known = ref(r) && known } else if (['face', 'plane', 'axis'].includes(kind)) known = ref(v) && known
      else if (kind === 'path') for (const r of v.edges || []) known = ref(r) && known
      else if (kind === 'bodies' || kind === 'body') for (const b of [v].flat()) out.add(b)
    }
    if (s.type === 'sketch') for (const e of Object.values(ctx.plan.sketches[s.id] || {})) if (e.from) known = ref(e.from) && known
    if (s.how && s.how !== 'new' && s.type !== 'combine' && !s.into?.length) known = false
    if (s.type === 'hole' && !s.into?.length) known = false
    if (s.type === 'split' && !s.bodies?.length) known = false
    if (['mirror', 'row', 'ring'].includes(s.type) && s.of === 'steps') known = false
    return known ? out : null
  }

  // plan: model.js readPlan, with letters: { '<face>|<text>': curves at size 1 }.
  // upTo: a step to stop after. files: Map(id -> bytes).
  // -> { steps: { id: { error?, note? } }, bodies: Map(id -> { ver, solids }),
  //      sketches: Map, planes: Map, values, wrong }
  function build (plan, { upTo = null, files = new Map(), deep = 0 } = {}) {
    const unit = plan.unit || 'mm'
    const mm = UNITS[unit]
    const { values, wrong } = workAll(plan.values || [], unit)
    const value = (n) => values[n]
    const ctx = { plan, unit, mm, value, files, deep, bodies: new Map(), sketches: new Map(), planes: new Map(), made: new Map(), letters: (e) => plan.letters?.[`${e.face || ''}|${e.text}`] || [] }
    const vers = new Map() // steps' own: what's in a sketch, or where a plane is
    const report = {}
    let stopped = upTo === '-' // (before the first)
    for (const raw of plan.steps) {
      if (stopped) break
      if (raw.id === upTo) stopped = true
      if (raw.skip) { report[raw.id] = { skipped: true }; continue }
      const mark = k.checkpoint()
      try {
        const s = worked(raw, { unit, mm, value })
        const needs = reads(s, ctx)
        const from = [...ctx.bodies].filter(([id]) => !needs || needs.has(id)).map(([id, b]) => `${id}=${b.ver}`)
        const others = [...linked(raw)].map((id) => `${id}=${vers.get(id) || ''}`)
        const own = s.type === 'sketch' ? [plan.sketches[s.id], sizesIn(plan.sketches[s.id], value, unit), lettersIn(plan, s.id)] : s.type === 'bring' && s.file?.id ? files.has(s.file.id) : null
        const { order, name, ...rest } = s
        void order; void name
        const key = short(JSON.stringify([rest, from, others, own, unit]))
        let made = kept.get(key)
        if (made) { kept.delete(key); kept.set(key, made) } else {
          // (What can't be made is remembered too: finding that out can be slow.)
          try { made = DO[s.type](ctx, s) } catch (err) { kept.set(key, { error: said(err) }); throw err }
          made.how ??= s.how
          made.into = s.into
          for (const [id, b] of made.set || []) { b.ver = short(`${key}/${id}`); for (const x of b.solids) pin(x.shape) }
          for (const t of made.tools || []) pin(t.shape)
          kept.set(key, made)
        }
        if (made.error) { report[s.id] = { error: made.error }; continue }
        ctx.made.set(s.id, made)
        vers.set(s.id, key)
        ctx.bodies = after(ctx.bodies, made)
        if (made.sketch) ctx.sketches.set(s.id, made.sketch)
        if (made.plane) ctx.planes.set(s.id, made.plane)
        report[s.id] = made.note ? { note: made.note } : {}
      } catch (err) { report[raw.id] = { error: said(err) } } finally { sweepUp(mark) }
    }
    if (!deep) tidy(ctx)
    return { steps: report, bodies: ctx.bodies, sketches: ctx.sketches, planes: ctx.planes, values, wrong }
  }
  const said = (err) => (err?.name === 'OcctError' || err?.operation || !err?.message ? $t('This shape can’t be created. Try other dimensions.') : err.message)

  // A step's sizes, worked out: lengths in millimeters.
  function worked (raw, { unit, mm, value }) {
    const s = { ...raw }
    for (const [key, kind, label] of STEPS[raw.type].fields) {
      if (!['size', 'angle', 'count'].includes(kind)) continue
      if (raw[key] == null || raw[key] === '') { delete s[key]; continue }
      try { s[key] = work(raw[key], { unit, value }) * (kind === 'size' ? mm : 1) } catch (err) { throw new Error(`${label}: ${err.message}`) }
    }
    return s
  }
  const sizesIn = (map, value, unit) => Object.values(map || {}).filter((e) => e.t === 'size').map((e) => { try { return work(e.value, { unit, value }) } catch { return null } })
  const lettersIn = (plan, id) => Object.values(plan.sketches[id] || {}).filter((e) => e.t === 'text').map((e) => plan.letters?.[`${e.face || ''}|${e.text}`]?.length || 0)
  // The sketches, planes and steps a step is made from.
  function linked (s) {
    const out = new Set()
    for (const v of Object.values(s)) {
      if (typeof v === 'string') out.add(v)
      else if (Array.isArray(v)) for (const x of v) typeof x === 'string' ? out.add(x) : x?.sketch && out.add(x.sketch)
      else if (v?.sketch) out.add(v.sketch)
    }
    out.delete(s.id)
    for (const x of [...out]) if (x.length < 2) out.delete(x)
    return out
  }

  // Lets go of what hasn't been wanted for longest. (Not what the model
  // that's up now is made of.)
  function tidy (ctx) {
    if (kept.size <= KEPT) return
    const live = new Set()
    const hold = (m) => { for (const [, b] of m.set || []) for (const x of b.solids) live.add(x); for (const t of m.tools || []) live.add(t) }
    for (const m of ctx.made.values()) hold(m)
    const spare = []
    for (const [key, m] of kept) { if (kept.size - spare.length <= KEPT * 0.8) break; if (![...ctx.made.values()].includes(m)) spare.push([key, m]) }
    for (const [key] of spare) kept.delete(key)
    for (const m of kept.values()) hold(m)
    for (const [, m] of spare) for (const x of [...(m.set || []).flatMap(([, b]) => b.solids), ...(m.tools || [])]) {
      if (live.has(x)) continue
      for (const h of [x.shape, ...(x.edges || []).map((e) => e.h), ...(x.faces || []).map((f) => f.h)]) { pinned.delete(h); try { k.release(h) } catch {} }
    }
  }

  const { drawn, seen, facts, exactBox, clashes, apart, together3 } = looking(t)
  return { build, drawn, seen, facts, box: exactBox, clashes, apart, together: together3, sweepUp, kernel: k, find: (bodies, ref, kind) => find({ bodies }, ref, kind), get kept () { return kept.size } }
}
