// commonSolids data model: a model is the steps it's made by. Its shapes
// aren't kept: every computer works them out from the steps (build.js), so
// changing a size near the start changes everything after it, two people can
// work on different steps at once, and a file is a few kilobytes.
//
//   ydoc.getMap('solid')           unit; thumb: a small picture for the Drive
//   ydoc.getMap('solid.steps')     fields (core/fields.js): '<id>.<field>'.
//                                  order, type, name, skip, and what
//                                  that kind of step has (steps.js)
//   ydoc.getMap('solid.sketch')    '<step>/<id>' -> what's drawn (sketch.js)
//   ydoc.getMap('solid.values')    fields: order, name, value, note
//   ydoc.getMap('solid.bodies')    fields, by body: name, color, material,
//                                  hidden, clear (see-through)
//   ydoc.getMap('solid.drawings')  fields: order, name, paper, wide, scale, by, note
//   ydoc.getMap('solid.marks')     '<drawing>/<id>' -> a view or a size on it
//
// A body's id is the step that made it. No DOM code.

import { $t } from '@commonplace/words'
import { drop, gather, inOrder, put, reorder } from '@commonplace/core/fields'
import { newId } from '@commonplace/core/ids'
import { UNIT_NAMES, nameFits } from './sums.js'
import { STEPS } from './steps.js'

export const SOLID = 'solid'
export const STEP = 'solid.steps'
export const SKETCH = 'solid.sketch'
export const VALUES = 'solid.values'
export const BODIES = 'solid.bodies'
export const DRAWINGS = 'solid.drawings'
export const MARKS = 'solid.marks'
export const ROOTS = [SOLID, STEP, SKETCH, VALUES, BODIES, DRAWINGS, MARKS]

const num = (n) => (Number.isFinite(n) ? n : 0)
const list = (map, whole) => inOrder([...gather(map, whole)].map(([id, r]) => ({ ...r, id, order: num(r.order) })))

export const unitOf = (ydoc) => { const u = ydoc.getMap(SOLID).get('unit'); return Object.hasOwn(UNIT_NAMES, u) ? u : 'mm' }
export const setUnit = (ydoc, unit) => ydoc.getMap(SOLID).set('unit', unit)

// ---- steps ---------------------------------------------------------------------

export const readSteps = (ydoc) => list(ydoc.getMap(STEP), 'type').filter((s) => Object.hasOwn(STEPS, s.type))
export function addStep (ydoc, type, fields = {}, { before = null } = {}) {
  const id = newId()
  ydoc.transact(() => {
    const map = ydoc.getMap(STEP)
    const steps = readSteps(ydoc)
    put(map, id, { type, order: (steps.at(-1)?.order ?? 0) + 1, ...STEPS[type].make, ...fields })
    if (before) reorder(map, [...steps, { id, order: 0 }], id, before)
  })
  return id
}
export const setStep = (ydoc, id, fields) => ydoc.transact(() => { if (ydoc.getMap(STEP).has(`${id}.type`)) put(ydoc.getMap(STEP), id, fields) })
export function removeStep (ydoc, id) {
  ydoc.transact(() => { drop(ydoc.getMap(STEP), id); forget(ydoc.getMap(SKETCH), id) })
}
export const moveStep = (ydoc, id, before) => ydoc.transact(() => reorder(ydoc.getMap(STEP), readSteps(ydoc), id, before))
const forget = (map, id) => { for (const k of [...map.keys()]) if (k.startsWith(`${id}/`)) map.delete(k) }

// What a step is worked out from: the other steps it names. (To say what
// goes wrong if one's taken out, or moved.)
export function uses (s) {
  const out = new Set()
  const ref = (r) => { if (r?.n) for (const part of String(r.n).split('|')) out.add(part.split(/[.:@~]/)[0]); if (r?.b) out.add(r.b) }
  for (const v of Object.values(s)) {
    if (Array.isArray(v)) for (const x of v) typeof x === 'string' ? out.add(x) : (ref(x), x?.sketch && out.add(x.sketch))
    else if (v && typeof v === 'object') { ref(v); if (v.sketch) out.add(v.sketch) } else if (typeof v === 'string' && /^[0-9a-z]{10}$/.test(v)) out.add(v)
  }
  return out
}

// ---- sketches ------------------------------------------------------------------

export function readSketches (ydoc) {
  const out = new Map()
  for (const [key, e] of ydoc.getMap(SKETCH).entries()) {
    const i = key.indexOf('/')
    if (i < 1 || !e || typeof e !== 'object' || typeof e.t !== 'string') continue
    const s = key.slice(0, i)
    if (!out.has(s)) out.set(s, new Map())
    out.get(s).set(key.slice(i + 1), e)
  }
  // (Everybody's in one order: which rule gives way is by it.)
  for (const [s, m] of out) out.set(s, new Map([...m].sort((a, b) => (a[0] < b[0] ? -1 : 1))))
  return out
}
export const readSketch = (ydoc, id) => readSketches(ydoc).get(id) || new Map()
// changes: { id: element, or null to take it out }
export function setSketch (ydoc, sketch, changes) {
  ydoc.transact(() => {
    const map = ydoc.getMap(SKETCH)
    for (const [id, e] of Object.entries(changes)) {
      const key = `${sketch}/${id}`
      if (!e) map.delete(key); else if (JSON.stringify(map.get(key)) !== JSON.stringify(e)) map.set(key, e)
    }
  })
}

// ---- values --------------------------------------------------------------------

export const readValues = (ydoc) => list(ydoc.getMap(VALUES), 'name').map((v) => ({ ...v, name: String(v.name), value: v.value ?? '0' }))
export function addValue (ydoc, name, value, note = null) {
  const all = readValues(ydoc)
  let n = name
  for (let i = 2; all.some((v) => v.name === n); i++) n = `${name}${i}`
  const id = newId()
  ydoc.transact(() => put(ydoc.getMap(VALUES), id, { order: (all.at(-1)?.order ?? 0) + 1, name: n, value: String(value), note }))
  return id
}
export const setValue = (ydoc, id, fields) => ydoc.transact(() => { if (ydoc.getMap(VALUES).has(`${id}.name`)) put(ydoc.getMap(VALUES), id, fields) })
export const removeValue = (ydoc, id) => ydoc.transact(() => drop(ydoc.getMap(VALUES), id))
// A new name, everywhere it's written.
export function renameValue (ydoc, id, name) {
  const all = readValues(ydoc)
  const was = all.find((v) => v.id === id)
  if (!was || was.name === name) return null
  if (!nameFits(name)) return $t('Use letters, numbers and _, starting with a letter.')
  if (all.some((v) => v.name === name)) return $t('There’s already a “{name}”.', { name })
  const word = new RegExp(`(?<![\\w.])${was.name}(?!\\w)`, 'g')
  const swap = (v) => (typeof v === 'string' ? v.replace(word, name) : v)
  ydoc.transact(() => {
    put(ydoc.getMap(VALUES), id, { name })
    for (const v of all) if (v.id !== id) put(ydoc.getMap(VALUES), v.id, { value: swap(v.value) })
    for (const s of readSteps(ydoc)) for (const [key, kind] of STEPS[s.type].fields) if (['size', 'angle', 'count'].includes(kind) && s[key] != null) put(ydoc.getMap(STEP), s.id, { [key]: swap(s[key]) })
    const map = ydoc.getMap(SKETCH)
    for (const [key, e] of [...map.entries()]) if (e?.t === 'size' && swap(e.value) !== e.value) map.set(key, { ...e, value: swap(e.value) })
  })
  return null
}

// ---- bodies, drawings --------------------------------------------------------------

export const readBodies = (ydoc) => gather(ydoc.getMap(BODIES))
export const setBody = (ydoc, id, fields) => ydoc.transact(() => put(ydoc.getMap(BODIES), id, fields))

export const readDrawings = (ydoc) => list(ydoc.getMap(DRAWINGS), 'paper')
export function addDrawing (ydoc, fields) {
  const id = newId()
  const all = readDrawings(ydoc)
  ydoc.transact(() => put(ydoc.getMap(DRAWINGS), id, { order: (all.at(-1)?.order ?? 0) + 1, name: $t('Drawing {allCount}', { allCount: all.length + 1 }), paper: 'A4', wide: true, ...fields }))
  return id
}
export const setDrawing = (ydoc, id, fields) => ydoc.transact(() => { if (ydoc.getMap(DRAWINGS).has(`${id}.paper`)) put(ydoc.getMap(DRAWINGS), id, fields) })
export const removeDrawing = (ydoc, id) => ydoc.transact(() => { drop(ydoc.getMap(DRAWINGS), id); forget(ydoc.getMap(MARKS), id) })
export function readMarks (ydoc, drawing) {
  const out = new Map()
  for (const [key, m] of ydoc.getMap(MARKS).entries()) if (key.startsWith(`${drawing}/`) && m && typeof m === 'object') out.set(key.slice(drawing.length + 1), m)
  return new Map([...out].sort((a, b) => (a[0] < b[0] ? -1 : 1)))
}
export const setMark = (ydoc, drawing, id, mark) => { const map = ydoc.getMap(MARKS); const key = `${drawing}/${id}`; if (mark) map.set(key, mark); else map.delete(key) }

// ---- all of it, to build ---------------------------------------------------------------

// Plain, so it can be handed to another thread, or kept in another file that
// brings this one in.
export const readPlan = (ydoc) => ({ unit: unitOf(ydoc), values: readValues(ydoc).map(({ name, value }) => ({ name, value })), steps: readSteps(ydoc), sketches: Object.fromEntries([...readSketches(ydoc)].map(([id, m]) => [id, Object.fromEntries(m)])) })

// Puts a plan's steps into a file (a template, or parts copied across), under
// ids of their own.
export function writePlan (ydoc, plan) {
  const ids = new Map(plan.steps.map((s) => [s.id, newId()]))
  const swap = (v) => (typeof v === 'string' ? v.replace(/[0-9a-z]{2,10}/g, (w) => ids.get(w) || w) : Array.isArray(v) ? v.map(swap) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, k === 'n' && typeof x === 'string' ? swap(x).split('|').sort().join('|') : swap(x)])) : v)
  // (An edge is named by its two faces, in the order of their names.)
  // (A sum may have a value's name in it that's a step's too: those aren't ids.)
  const sums = (type) => new Set(['name', 'type', ...STEPS[type].fields.filter(([, kind]) => ['size', 'angle', 'count'].includes(kind)).map(([key]) => key)])
  ydoc.transact(() => {
    if (!readSteps(ydoc).length && plan.unit) setUnit(ydoc, plan.unit)
    const last = readSteps(ydoc).at(-1)?.order ?? 0
    plan.steps.forEach((s, i) => { const { id, ...rest } = s; const free = sums(s.type); put(ydoc.getMap(STEP), ids.get(id), { ...Object.fromEntries(Object.entries(rest).map(([k, v]) => [k, free.has(k) ? v : swap(v)])), order: last + i + 1 }) })
    for (const [id, all] of Object.entries(plan.sketches || {})) if (ids.has(id)) setSketch(ydoc, ids.get(id), all)
    const have = new Set(readValues(ydoc).map((v) => v.name))
    for (const v of plan.values || []) if (!have.has(v.name)) addValue(ydoc, v.name, v.value)
    for (const [id, b] of Object.entries(plan.bodies || {})) if (ids.has(id)) setBody(ydoc, ids.get(id), b)
  })
  return ids
}

export function preview (ydoc) {
  const steps = readSteps(ydoc)
  const names = [...readBodies(ydoc).values()].map((b) => b.name).filter(Boolean)
  return names.length ? names.join(', ').slice(0, 200) : steps.length ? $t('Model with {stepsCount, plural, one {# step} other {# steps}}', { stepsCount: steps.length }) : $t('No bodies yet')
}
export const thumbnail = (ydoc) => { const t = ydoc.getMap(SOLID).get('thumb'); return { image: /^data:image\/webp;base64,/.test(t || '') ? t : null } }
