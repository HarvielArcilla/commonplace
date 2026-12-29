// commonSolids: things to be made, worked out from the steps they're made by.
//
//   solid-scene.js    the model, lit, and what's under the pointer
//   solid-over.js     sketches, planes and sizes drawn over it
//   solid-sketch.js   drawing in a sketch
//   solid-list.js     down the left: values, steps, bodies, drawings
//   solid-panel.js    on the right: what's picked, and each step's settings
//   solid-drawing.js  drawings: views on paper, with sizes
//   solid-kernel.js   the thread that does the geometry
//
// What a model is, is @commonplace/solids.

import { $t } from '@commonplace/words'
import * as Y from 'yjs'
import { ROOTS, SOLID, addStep, addValue, readBodies, readPlan, readSketches, readSteps, readValues, removeStep, setSketch, setStep, unitOf } from '@commonplace/solids/model'
import { STEPS, nameOf, sameRef } from '@commonplace/solids/steps'
import { UNITS, nameFits, shown, work, workAll } from '@commonplace/solids/sums'
import { holds } from '@commonplace/solids/regions'
import { PLANES, dot, facing, into, less, onto } from '@commonplace/solids/space'
import { newId } from '@commonplace/core/ids'
import { META } from '@commonplace/core/container'
import { $, el, openMenu, toast, cleanError } from './ui.js'
import { cp } from './state.js'
import { icons } from './icons.js'
import { setToolbar, toolButton, toolbarGroups } from './toolbar.js'
import { openKernel } from './solid-kernel.js'
import { openScene } from './solid-scene.js'
import { INK, lonePoints, openOver } from './solid-over.js'
import { DRAW_TOOLS, drawDouble, drawDown, drawKeys, drawMove, drawUp, enterSketch, guide, leaveSketch, lookAt, paintSketch, redo, setTool } from './solid-sketch.js'
import { drawPanel } from './solid-panel.js'
import { drawList } from './solid-list.js'
import { closeDrawing, drawingFormats, drawingPayload, refreshDrawing } from './solid-drawing.js'
import { bringFile, filesFor } from './solid-files.js'

const I = (d) => `<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linecap="round" stroke-linejoin="round">${d}</svg>`
const BOX = '<path d="M8 2 13.500 4.800v6.400L8 14l-5.500-2.800V4.800z"/><path d="M2.500 4.800 8 7.600l5.500-2.800M8 7.600V14"/>'
export const STEP_ICONS = {
  sketch: I('<path d="m2.500 13.500.8-3L11 2.800l2.200 2.200-7.700 7.700zM9.500 4.300l2.200 2.200"/>'),
  extrude: I('<path d="M3 9.500 8 12l5-2.500M3 9.500V12l5 2.500L13 12V9.500M3 9.500 8 7l5 2.500"/><path d="M8 7V1.500M6 3.300l2-1.800 2 1.800"/>'),
  revolve: I('<path d="M8 1.500v13" stroke-dasharray="2 1.500"/><path d="M10 3.500h3.500v5H10zM3.500 11.500c0 1.400 2 2.300 4.500 2.300s4.500-.9 4.500-2.300M3.500 11.500l-1 1.300M3.500 11.500l1.400.900"/>'),
  sweep: I('<circle cx="3.500" cy="12" r="1.800"/><path d="M5.300 12H8c2.500 0 2-8 5.500-8"/><path d="m11.700 2.200 1.800 1.800-1.800 1.800"/>'),
  loft: I('<path d="M2.500 12.500h11l-3.200-9H5.700z"/><path d="M4 8h8" opacity=".6"/>'),
  hole: I('<ellipse cx="8" cy="5" rx="5" ry="2.300"/><path d="M3 5v5c0 1.300 2.200 2.300 5 2.300s5-1 5-2.300V5"/><ellipse cx="8" cy="5" rx="2" ry=".9"/>'),
  fillet: I('<path d="M2.500 13.500v-5a6 6 0 0 1 6-6h5"/><path d="M2.500 5.500v-3h3" opacity=".5"/>'),
  chamfer: I('<path d="M2.500 13.500V8L8 2.500h5.500"/><path d="M2.500 5.500v-3h3" opacity=".5"/>'),
  shell: I('<path d="M2.500 4.500v8h11v-8"/><path d="M5 4.500V10h6V4.500"/>'),
  draft: I('<path d="M4.500 3h7l2 10.500h-11z"/><path d="M4.500 3v10.500" stroke-dasharray="1.500 1.500"/>'),
  pull: I('<path d="M2.500 9h7v4.500h-7zM9.500 11.200h4M11.800 9.500l1.700 1.700-1.700 1.700"/><path d="M4 6.500h4" opacity=".5"/>'),
  thread: I('<path d="M5 2.500h6v11H5z"/><path d="m4 5.500 8-1.500M4 8.500l8-1.500M4 11.500l8-1.500"/>'),
  plane: I('<path d="M2 11 6 4.500h8L10 11z"/>'),
  mirror: I('<path d="M8 2v12" stroke-dasharray="2 1.500"/><path d="M5.500 4.500 2 11h3.500zM10.500 4.500 14 11h-3.500z"/>'),
  row: I('<path d="M2 6h3v4H2zM6.500 6h3v4h-3zM11 6h3v4h-3z"/>'),
  ring: I('<circle cx="8" cy="3.500" r="1.500"/><circle cx="12" cy="8" r="1.500"/><circle cx="8" cy="12.500" r="1.500"/><circle cx="4" cy="8" r="1.500"/>'),
  combine: I('<circle cx="6" cy="8" r="4"/><circle cx="10" cy="8" r="4"/>'),
  split: I('<path d="M2.500 3.500h11v9h-11z"/><path d="M9.500 1.500l-3 13" stroke-dasharray="2 1.500"/>'),
  move: I('<path d="M8 2v12M2 8h12M6.300 3.700 8 2l1.700 1.700M6.300 12.300 8 14l1.700-1.700M3.700 6.300 2 8l1.700 1.700M12.300 6.300 14 8l-1.700 1.700"/>'),
  put: I('<path d="M2.500 9.500h11v4h-11z"/><path d="M5 2.500h6V6H5zM8 6v3M6.700 7.800 8 9l1.300-1.200"/>'),
  drop: I('<path d="M3 4.500h10M6 4.500V3h4v1.500M4.500 4.500l.6 9h5.800l.6-9"/>'),
  box: I(BOX), cylinder: I('<ellipse cx="8" cy="4" rx="4.500" ry="1.800"/><path d="M3.500 4v8c0 1 2 1.800 4.500 1.800s4.500-.8 4.500-1.800V4"/>'),
  ball: I('<circle cx="8" cy="8" r="5.500"/><path d="M2.500 8c0 1.200 2.500 2 5.500 2s5.500-.8 5.500-2"/>'), torus: I('<ellipse cx="8" cy="8" rx="6" ry="4"/><path d="M5.500 7.700c.7.800 4.300.8 5 0"/>'),
  coil: I('<path d="M3.500 4.500c0-2 9-2 9 0s-9 1.500-9 3.500 9 1.500 9 3.500-9 2-9 0"/>'),
  gear: I('<circle cx="8" cy="8" r="2"/><path d="M8 2v2M8 12v2M2 8h2M12 8h2M3.800 3.800l1.400 1.400M10.800 10.800l1.400 1.400M12.200 3.800l-1.400 1.400M5.200 10.800l-1.400 1.400"/><circle cx="8" cy="8" r="4"/>'),
  part: I('<path d="M4.500 2.500h7v3.500h-7zM6.500 6h3v7.500h-3zM6.500 8l3-.8M6.500 10l3-.8M6.500 12l3-.8"/>'),
  bring: I('<path d="M3 9.500V13h10V9.500M8 2v8M5.500 7.500 8 10l2.500-2.500"/>'),
  body: I(BOX)
}

export const mountSolid = (o, { initialContent = null } = {}) => {
  const v = open(o.ydoc, { awareness: o.awareness, parent: $('#desk'), o })
  if (initialContent?.type === 'file') bringFile(v, initialContent).catch((err) => toast(cleanError(err)))
  return {
    margin: { element: v.list },
    notes: () => v.notes(),
    foot: () => (v.drawing ? [] : [v.cutButton, v.fitButton]),
    focus: () => v.root.focus(),
    setEditable: (on) => { if (v.writable !== on) { v.writable = on; v.changedMode() } },
    comments: false,
    preview (update) {
      const past = new Y.Doc()
      Y.applyUpdate(past, update)
      const holder = el('div', { class: 'solid-past' })
      v.root.replaceWith(holder)
      const shown0 = open(past, { parent: holder, past: true })
      return { title: past.getMap(META).get('title') || '', close () { shown0.destroy(); holder.replaceWith(v.root); past.destroy(); v.scene.redraw() } }
    },
    get exportFormats () { return v.drawing ? drawingFormats : FORMATS },
    exportHints: { step: $t('Exact geometry, for other CAD programs and machine shops'), '3mf': $t('For 3D printing, with bodies and colors'), stl: $t('For 3D printing, shape only'), obj: $t('For 3D graphics programs'), png: $t('An image of the current view'), dxf: $t('For laser cutters and other CAD programs') },
    async exportPayload (format) {
      if (v.drawing) return { payload: await drawingPayload(v, format) }
      if (format === 'png') {
        const image = v.scene.picture(2400, 1600, 'image/png')
        if (!image) throw new Error($t('There’s no image to save. Either the model is empty, or this computer’s graphics hardware can’t display 3D.'))
        return { payload: { bytes: Uint8Array.fromBase64(image.split(',')[1]) } }
      }
      await v.settled()
      if (format === 'dxf') return { payload: await drawingPayload(v, 'dxf') }
      const names = Object.fromEntries(v.bodies().map((b) => [b.id, { name: b.name, color: b.color || null }]))
      return { payload: { bytes: await v.kernel.ask('save', { format, ids: v.bodies().filter((b) => !b.hidden).map((b) => b.id), names }) } }
    },
    destroy () { v.keepThumb(); v.destroy() }
  }
}
const FORMATS = { step: 'STEP (.step)', '3mf': '3D print (.3mf)', stl: $t('Mesh (.stl)'), obj: $t('Mesh (.obj)'), dxf: $t('Drawing (.dxf)'), png: $t('Image (.png)') }

function open (ydoc, { awareness = null, parent, o = null, past = false }) {
  const v = { ydoc, awareness, o, writable: !past, past, picked: [], step: null, field: null, built: null, over3: null, draw: null, drawing: null, cut: null, showing: new Set(), letterSets: {} }
  v.holder = el('div', { class: 'solid-stage' })
  v.panel = el('aside', { class: 'design-inspector solid-panel', 'aria-label': $t('Selection') })
  v.busy = el('div', { class: 'solid-busy', role: 'status', hidden: true }, el('span', {}, $t('Calculating…')), el('button', { type: 'button', class: 'link-button', onclick: () => v.kernel.stop() }, $t('Stop')))
  v.empty = el('p', { class: 'solid-empty', hidden: true }, $t('Start with a sketch or a basic shape.'))
  v.root = el('div', { class: 'design-app solid-app studio', tabindex: '-1' }, v.holder, v.panel)
  v.list = el('nav', { class: 'solid-list', 'aria-label': $t('Model structure') })
  parent.replaceChildren(v.root)
  v.kernel = openKernel({ onSlow: (on) => { v.busy.hidden = !on } })
  v.scene = openScene(v.holder, { onDraw: () => paint(v) })
  v.over = openOver(v.holder, v.scene)
  v.holder.append(v.busy, v.empty)
  v.undo = new Y.UndoManager(ROOTS.map((n) => ydoc.getMap(n)), { captureTimeout: 400, trackedOrigins: new Set([null]) })
  v.cutButton = el('button', { type: 'button', class: 'tool solid-foot-button', title: $t('Section view of the interior'), 'aria-pressed': 'false', onclick: (e) => cutMenu(v, e.currentTarget) }, $t('Section view'))
  v.fitButton = el('button', { type: 'button', class: 'tool solid-foot-button', title: $t('Fit to window (Home)'), onclick: () => (v.draw ? lookAt(v) : v.scene.fit()) }, $t('Fit'))

  v.letters = (e) => v.letterSets[`${e.face || ''}|${e.text}`] || []
  v.readLetters = async (face, text) => { const key = `${face || ''}|${text}`; if (!v.letterSets[key]) try { v.letterSets[key] = await cp.letters(face || 'Inter', text) } catch { v.letterSets[key] = [] } }
  v.paint = () => paint(v)
  v.others = () => visibleSketches(v).filter((id) => id !== v.draw?.id)
  v.say = () => { drawPanel(v); drawList(v) }
  v.changedMode = () => { bar(v); v.say(); v.paint(); v.o?.refreshMargin?.() }
  v.bodies = () => { const looks = readBodies(ydoc); return (v.built?.bodies || []).map((b, i) => { const l = looks.get(b.id) || {}; return { ...b, name: l.name || $t('Body {i}', { i: i + 1 }), color: /^#[0-9a-f]{6}$/i.test(l.color) ? l.color : null, material: l.material || '', hidden: Boolean(l.hidden), clear: Boolean(l.clear) } }) }
  v.upTo = () => upTo(v)
  v.settled = () => v.going || Promise.resolve()
  // What a size says on the sketch: `width` and what it comes to.
  v.sizeSays = (e) => { let n; try { n = shown(work(e.value, { unit: v.unit, value: v.value }), 3) } catch { return String(e.value) } return `${{ wide: '⌀', radius: 'R' }[e.how] || ''}${/^[\d.]+$/.test(e.value) ? n : `${n} = ${e.value}`}${e.how === 'angle' ? '°' : ''}` }
  // `width = 40`, typed where a size goes, makes a value and uses it.
  v.named = (text) => {
    const m = /^\s*([a-z_]\w*)\s*=\s*(.+)$/i.exec(text)
    if (!m) return text
    if (!nameFits(m[1])) { toast($t('“{m}” is a reserved name.', { m: m[1] })); return null }
    if (readValues(ydoc).some((x) => x.name === m[1])) { toast($t('There’s already a “{m}”.', { m: m[1] })); return null }
    addValue(ydoc, m[1], m[2])
    read(v)
    return m[1]
  }

  const onDoc = (events, tr) => {
    if (tr.origin === 'thumb') return
    read(v)
    if (v.draw) { if (!v.steps.some((s) => s.id === v.draw.id)) leaveSketch(v); else if (!v.draw.press) redo(v) }
    v.changedSince = tr.local || v.changedSince
    build(v)
    v.say()
    v.paint()
  }
  for (const n of ROOTS) ydoc.getMap(n).observeDeep(onDoc)
  const people = () => v.paint()
  awareness?.on('change', people)
  const onKey = (e) => keys(v, e)
  document.addEventListener('keydown', onKey)
  wire(v)
  read(v)
  v.fresh = true
  build(v)
  v.changedMode()

  v.notes = () => {
    if (v.drawing) return []
    const n = v.built?.bodies.length || 0
    const bad = Object.values(v.built?.steps || {}).filter((s) => s.error).length
    const boxes = v.bodies().filter((b) => !b.hidden).map((b) => b.box)
    const size = boxes.length ? [0, 1, 2].map((i) => shown((Math.max(...boxes.map((b) => b[i + 3])) - Math.min(...boxes.map((b) => b[i]))) / v.mm, 2)).join(' × ') : ''
    return [{ text: v.draw ? sketchNote(v) : n ? $t('{n, plural, one {# body} other {# bodies}}', { n }) : $t('No bodies yet') }, ...(size && !v.draw ? [{ text: `${size} ${v.unit}` }] : []), ...(bad ? [{ text: $t('{n, plural, one {# step} other {# steps}} with errors', { n: bad }), cls: 'warn' }] : [])]
  }
  // A small picture of it, for the Drive, when it's changed or has none yet.
  v.keepThumb = () => { if ((!v.changedSince && (ydoc.getMap(SOLID).has('thumb') || !v.bodies().length)) || !v.writable || v.gone) return; const image = v.scene.picture(); if (image) ydoc.transact(() => ydoc.getMap(SOLID).set('thumb', image), 'thumb') }
  v.destroy = () => {
    v.gone = true
    closeDrawing(v)
    for (const n of ROOTS) ydoc.getMap(n).unobserveDeep(onDoc)
    awareness?.off('change', people)
    document.removeEventListener('keydown', onKey)
    v.kernel.close()
    v.scene.destroy()
    v.undo.destroy()
  }
  return v
}
const sketchNote = (v) => { const { sk } = v.draw; return sk.wrong.length ? $t('Conflicting constraints') : !sk.regions.length ? $t('No closed shapes yet') : sk.free ? $t('{regionsCount, plural, one {# shape} other {# shapes}}, {free, plural, one {# way} other {# ways}} of freedom', { regionsCount: sk.regions.length, free: sk.free }) : $t('Fully constrained') }

// ---- reading, and working out -------------------------------------------------------

function read (v) {
  v.unit = unitOf(v.ydoc)
  v.mm = UNITS[v.unit]
  v.steps = readSteps(v.ydoc)
  v.sketches = readSketches(v.ydoc)
  v.values = readValues(v.ydoc)
  const { values, wrong } = workAll(v.values, v.unit)
  v.worked = values
  v.valueWrong = wrong
  v.value = (n) => values[n]
  if (v.step && !v.steps.some((s) => s.id === v.step)) { v.step = null; v.field = null }
}

// The newest there is, one at a time: while one's being worked out, more
// changes wait and go together.
function build (v) {
  if (v.gone) return
  v.want = true
  if (v.going) return
  v.going = (async () => {
    while (v.want && !v.gone) {
      v.want = false
      const plan = readPlan(v.ydoc)
      const texts = Object.values(plan.sketches).flatMap((m) => Object.values(m)).filter((e) => e.t === 'text')
      for (const e of texts) await v.readLetters(e.face, e.text)
      plan.letters = Object.fromEntries(texts.map((e) => [`${e.face || ''}|${e.text}`, v.letters(e)]))
      try {
        await filesFor(v, plan)
        const got = await v.kernel.ask('build', { plan, upTo: v.upTo(), have: [...(v.parts?.keys() || [])] })
        if (v.gone) return
        v.parts ??= new Map()
        for (const b of got.bodies) if (b.parts) v.parts.set(b.ver, b.parts)
        const live = new Set(got.bodies.map((b) => b.ver))
        for (const ver of [...v.parts.keys()]) if (!live.has(ver) && v.parts.size > 60) v.parts.delete(ver)
        for (const b of got.bodies) b.parts = v.parts.get(b.ver)
        for (const s of Object.values(got.sketches)) { s.all = new Map(s.all); s.held = new Set(s.held) }
        v.built = got
        shown3(v)
        if (v.draw && !v.draw.press) redo(v)
        if (v.fresh) { v.fresh = false; if (got.bodies.length) v.scene.look([1, -1.3, 0.9], null, { still: true }) }
        v.onBuilt?.()
        refreshDrawing(v)
        v.say()
        v.paint()
        v.o?.refreshMargin?.()
      } catch (err) { if (!v.gone) toast(cleanError(err)) }
    }
  })().finally(() => { v.going = null; if (v.want) build(v) })
}
export function shown3 (v) {
  v.scene.setBodies(v.bodies())
  v.picked = v.picked.filter((p) => v.built.bodies.some((b) => b.id === p.b))
  marks(v)
  v.empty.hidden = Boolean(v.steps.length)
}
// While something's being picked for a step, the model is as that step finds
// it; the same for what a sketch is drawn on.
const upTo = (v) => { const id = v.draw?.id || (v.field ? v.step : null); if (!id) return null; const i = v.steps.findIndex((s) => s.id === id); return v.draw ? id : i > 0 ? v.steps[i - 1].id : i === 0 ? '-' : null }
const marks = (v) => v.scene.setMarks({ picked: v.draw ? [] : [...pickedFor(v), ...v.picked], over: v.draw ? null : v.over3 })

// ---- what's picked -------------------------------------------------------------------

const KIND = { faces: 'face', face: 'face', edges: 'edge', bodies: 'body', body: 'body' }
export const stepOf = (v, id = v.step) => v.steps.find((s) => s.id === id)
// What the field being filled in holds, as marks on the model.
function pickedFor (v) {
  const s = stepOf(v)
  if (!s) return []
  return STEPS[s.type].fields.flatMap(([key, kind]) => {
    if (v.field && v.field !== key) return []
    const val = s[key]
    if (!val) return []
    if (kind === 'faces' || kind === 'edges') return val.map((r) => ({ ...r, kind: KIND[kind] }))
    if ((kind === 'face' || kind === 'plane') && val.n) return [{ ...val, kind: 'face' }]
    if (kind === 'axis' && val.n) return [{ ...val, kind: val.n.includes('|') ? 'edge' : 'face' }]
    if (kind === 'path' && val.edges) return val.edges.map((r) => ({ ...r, kind: 'edge' }))
    if (kind === 'bodies' || kind === 'body') return [val].flat().map((b) => ({ b, kind: 'body' }))
    return []
  })
}
// What can be picked for the field that's open.
function wanted (v) {
  const f = v.field && STEPS[stepOf(v)?.type]?.fields.find(([k]) => k === v.field)
  if (!f) return null
  return { key: f[0], kind: f[1], ...{ faces: { hit: ['face'] }, face: { hit: ['face'] }, edges: { hit: ['edge'] }, bodies: { hit: ['body'] }, body: { hit: ['body'] }, plane: { hit: ['face'], planes: true }, axis: { hit: ['face', 'edge'], lines: true }, path: { hit: ['edge'], sketches: true }, regions: { hit: [], regions: true }, regionsets: { hit: [], regions: true }, spots: { hit: [], points: true } }[f[1]] }
}
const refOf = (h) => ({ n: h.n, b: h.b, at: h.at })

export function setField (v, key) {
  v.field = v.field === key ? null : key
  v.upTo = () => upTo(v)
  build(v)
  marks(v)
  v.say()
  v.paint()
}
export function editStep (v, id, { field = null } = {}) {
  const s = stepOf(v, id)
  if (!s) return
  if (v.drawing) closeDrawing(v)
  if (v.draw && v.draw.id !== id) leaveSketch(v)
  v.step = id
  v.field = field
  v.picked = []
  build(v)
  marks(v)
  v.changedMode()
}
export function endStep (v) { v.step = null; v.field = null; build(v); marks(v); v.changedMode() }
export async function drawIn (v, id) {
  v.step = id
  v.field = null
  v.picked = []
  if (!v.sketches.has(id)) v.sketches.set(id, new Map())
  v.draw = null
  v.upTo = () => id
  build(v)
  await v.settled()
  v.upTo = () => upTo(v)
  if (!v.built?.sketches[id]) { toast(v.built?.steps[id]?.error || $t('This sketch can’t be edited yet.')); return }
  enterSketch(v, id)
}

// A region of a sketch at a place on the screen: { sketch, r }.
function regionAt (v, x, y) {
  let best = null
  for (const id of visibleSketches(v)) {
    const sk = v.built.sketches[id]
    const see = v.over.seeing(sk.frame, v.mm)
    if (see.flat) continue
    const p = see.from(x, y)
    const r = sk.regions.filter((q) => holds(q, p)).sort((a, b) => a.area - b.area)[0]
    if (r && (!best || r.area < best.r.area)) best = { sketch: id, r }
  }
  // (Not through what's in front of it.)
  if (best) {
    const h = v.scene.hit(x, y, ['face'])
    const sk = v.built.sketches[best.sketch]
    const p = v.scene.onPlane(x, y, sk.frame)
    if (h && p && dot(less(h.point, p), v.scene.lookFrom()) > 1e-3 * v.scene.span) return null
  }
  return best
}
// Sketches that show: ones nothing's been made from yet, ones told to, and
// those the open step is about.
export function visibleSketches (v) {
  const used = new Set(v.steps.filter((s) => !s.skip).flatMap((s) => (s.type === 'sketch' ? [] : [s.regions?.sketch, s.path?.sketch, s.spots?.sketch, ...(s.through || []).map((t) => t.sketch)])))
  const s = stepOf(v)
  const about = new Set(s ? [s.id, s.regions?.sketch, s.path?.sketch, s.spots?.sketch, s.axis?.sketch, ...(s.through || []).map((t) => t.sketch)] : [])
  const want = wanted(v)
  return Object.keys(v.built?.sketches || {}).filter((id) => v.showing.has(id) || (!used.has(id) && !v.showing.has(`-${id}`)) || about.has(id) || want?.regions || want?.points || want?.sketches || want?.lines)
}

// Picks something for the open field, or takes it out again.
function choose (v, x, y) {
  const want = wanted(v)
  const s = stepOf(v)
  const set = (val) => setStep(v.ydoc, s.id, { [want.key]: val })
  if (want.regions) {
    const at = regionAt(v, x, y)
    if (!at) return
    const w = { by: at.r.by, spot: at.r.spot }
    if (want.kind === 'regionsets') {
      const list = s.through || []
      const i = list.findIndex((t) => t.sketch === at.sketch)
      set(i >= 0 ? list.filter((_, j) => j !== i) : [...list, { sketch: at.sketch, of: [w] }])
      return
    }
    const now = s.regions?.sketch === at.sketch && s.regions.of ? s.regions.of : []
    const sk = v.built.sketches[at.sketch]
    const same = now.findIndex((n) => holds(at.r, n.spot) && sk.regions.filter((q) => holds(q, n.spot)).sort((a, b) => a.area - b.area)[0] === at.r)
    set({ sketch: at.sketch, of: same >= 0 ? now.filter((_, i) => i !== same) : [...now, w] })
    return
  }
  if (want.points) {
    for (const id of visibleSketches(v)) {
      const sk = v.built.sketches[id]
      const see = v.over.seeing(sk.frame, v.mm)
      const lone = lonePoints(sk.all)
      const p = lone.find((q) => { const e = sk.all.get(q); const t = see.to([e.x, e.y]); return Math.hypot(t[0] - x, t[1] - y) < 9 })
      if (!p) continue
      const now = s.spots?.sketch === id ? s.spots.of || lone : []
      const next = now.includes(p) ? now.filter((q) => q !== p) : [...now, p]
      set({ sketch: id, of: next.length === lone.length ? null : next })
      return
    }
    // (On a face with no sketch: a point there, in a sketch made for it.)
    const h = v.scene.hit(x, y, ['face'])
    if (h?.facts.kind !== 'plane') return
    const f = facing(h.facts.at, h.facts.way)
    const spot = into(f, h.point).slice(0, 2).map((n) => Number(shown(Math.round(n / v.mm / nice(v.scene.pixel() * 8 / v.mm)) * nice(v.scene.pixel() * 8 / v.mm), 4)))
    const mine = s.spots && stepOf(v, s.spots.sketch)
    v.ydoc.transact(() => {
      const id = mine?.on?.n === h.n ? mine.id : addStep(v.ydoc, 'sketch', { on: refOf(h) }, { before: s.id })
      setSketch(v.ydoc, id, { [newId()]: { t: 'point', x: spot[0], y: spot[1] } })
      set({ sketch: id })
    })
    return
  }
  if (want.lines || want.sketches) {
    const l = lineAt(v, x, y)
    if (l) {
      if (want.lines && l.e.t === 'line') { set({ sketch: l.sketch, line: l.id }); setField(v, null); return }
      if (want.sketches) { const now = s.path?.sketch === l.sketch ? s.path.of || [] : []; set({ sketch: l.sketch, of: now.includes(l.id) ? now.filter((q) => q !== l.id) : [...now, l.id] }); return }
    }
  }
  const h = v.scene.hit(x, y, want.hit)
  if (!h) {
    if (want.planes) { const p = planeAt(v, x, y); if (p) { set(p); landed(v) } }
    return
  }
  if (want.kind === 'body') { set(h.b); setField(v, null) } else if (want.kind === 'bodies') { const now = s[want.key] || []; set(now.includes(h.b) ? now.filter((b) => b !== h.b) : [...now, h.b]) } else if (want.kind === 'faces' || want.kind === 'edges') { const now = s[want.key] || []; const r = refOf(h); set(now.some((q) => sameRef(q, r)) ? now.filter((q) => !sameRef(q, r)) : [...now, r]) } else if (want.kind === 'path') { const now = s.path?.edges || []; const r = refOf(h); set({ edges: now.some((q) => sameRef(q, r)) ? now.filter((q) => !sameRef(q, r)) : [...now, r] }) } else {
    if ((want.kind === 'face' && s.type !== 'put') || want.kind === 'plane') if (h.facts.kind !== 'plane') { toast($t('Select a flat face.')); return }
    set(refOf(h))
    // (On to the next thing it needs, if there is one.)
    if (want.kind === 'plane') { landed(v); return }
    const next = s.type === 'put' && want.key === 'face' && !s.against ? 'against' : null
    v.field = want.key
    setField(v, next || want.key)
  }
}
// What it's on is settled. (A new sketch: straight to drawing in it.)
function landed (v) {
  setField(v, null)
  if (v.starting && stepOf(v)?.type === 'sketch') { v.starting = false; drawIn(v, v.step) }
}
function lineAt (v, x, y) {
  for (const id of visibleSketches(v)) {
    const sk = v.built.sketches[id]
    const see = v.over.seeing(sk.frame, v.mm)
    for (const [n, e] of sk.all) {
      if (!['line', 'arc', 'circle', 'curve'].includes(e.t) || n === 'x' || n === 'y') continue
      const ends = e.t === 'line' ? [e.a, e.b].map((p) => { const q = sk.all.get(p); return see.to([q.x, q.y]) }) : null
      if (ends) { const [a, b] = ends; const l2 = (b[0] - a[0]) ** 2 + (b[1] - a[1]) ** 2 || 1; const t = Math.max(0, Math.min(1, ((x - a[0]) * (b[0] - a[0]) + (y - a[1]) * (b[1] - a[1])) / l2)); if (Math.hypot(a[0] + (b[0] - a[0]) * t - x, a[1] + (b[1] - a[1]) * t - y) < 8) return { sketch: id, id: n, e } } else { v.over.g.beginPath(); /* (the canvas knows how to ask) */ v.over.traceOne(see, sk, e, v.letters); v.over.g.lineWidth = 14; const r = v.over.g.getTransform().a; if (v.over.g.isPointInStroke(x * r, y * r)) return { sketch: id, id: n, e } }
    }
  }
  return null
}
// The three planes there always are, and the file's own.
function planesNow (v) {
  const r = Math.max(v.scene.span * 0.35, 40 * v.scene.pixel())
  return [...['xy', 'xz', 'yz'].map((id) => ({ id, f: PLANES[id], r, name: { xy: $t('Floor'), xz: $t('Front'), yz: $t('Side') }[id] })), ...Object.entries(v.built?.planes || {}).map(([id, f]) => ({ id, f, r, name: nameOf(stepOf(v, id) || {}) }))]
}
function planeAt (v, x, y) {
  for (const { id, f, r } of planesNow(v)) {
    const c = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, b]) => v.scene.toScreen(onto(f, [a * r, b * r])))
    // (By its edge or its name, or anywhere on it if nothing else is nearer.)
    const g = v.over.g
    g.beginPath()
    c.forEach(([a, b], i) => (i ? g.lineTo(a, b) : g.moveTo(a, b)))
    g.closePath()
    g.lineWidth = 12
    const k = g.getTransform().a
    if (g.isPointInStroke(x * k, y * k) || Math.hypot(x - c[3][0] - 20, y - c[3][1] - 12) < 22) return id
  }
  for (const { id, f, r } of planesNow(v)) { const p = v.scene.onPlane(x, y, f); if (p && Math.abs((p[0] - f.o[0]) * f.x[0] + (p[1] - f.o[1]) * f.x[1] + (p[2] - f.o[2]) * f.x[2]) < r && Math.abs((p[0] - f.o[0]) * f.y[0] + (p[1] - f.o[1]) * f.y[1] + (p[2] - f.o[2]) * f.y[2]) < r) return id }
  return null
}

// ---- making a step ----------------------------------------------------------------------

// A new step of a kind, with what's picked put where it goes, and the first
// thing it still needs being asked for.
export async function make (v, type, fields = {}) {
  if (!v.writable) return
  if (v.draw) { const id = v.draw.id; leaveSketch(v); if (['extrude', 'revolve', 'sweep', 'loft'].includes(type)) v.picked = [{ sketch: id }] }
  if (v.drawing) closeDrawing(v)
  const faces = v.picked.filter((p) => p.kind === 'face').map(refOf)
  const edges = v.picked.filter((p) => p.kind === 'edge').map(refOf)
  const bodies = [...new Set(v.picked.map((p) => p.b).filter(Boolean))]
  const regions = v.picked.filter((p) => p.region)
  const f = { ...fields }
  const open = visibleSketches(v)
  const lastSketch = v.picked.find((p) => p.sketch && !p.region)?.sketch || [...v.steps].reverse().find((s) => s.type === 'sketch' && open.includes(s.id))?.id
  const flat = v.picked.filter((p) => p.kind === 'face' && p.facts?.kind === 'plane').map(refOf)
  let ask = null
  for (const [key, kind] of STEPS[type].fields) {
    if (key in f) continue
    if (kind === 'edges') f[key] = edges
    if (kind === 'faces') f[key] = faces
    if (kind === 'plane' && flat.length) f[key] = flat[0]
    if (kind === 'regions') { if (regions.length) f[key] = { sketch: regions[0].sketch, of: regions.filter((r) => r.sketch === regions[0].sketch).map((r) => ({ by: r.region.by, spot: r.region.spot })) }; else if (lastSketch) f[key] = { sketch: lastSketch } }
    if (kind === 'regionsets') f[key] = regions.length ? regions.map((r) => ({ sketch: r.sketch, of: [{ by: r.region.by, spot: r.region.spot }] })) : v.steps.filter((s) => s.type === 'sketch' && open.includes(s.id) && v.built?.sketches[s.id]?.regions.length).map((s) => ({ sketch: s.id }))
    if (kind === 'spots' && lastSketch && lonePoints(v.built?.sketches[lastSketch]?.all || new Map()).length) f[key] = { sketch: lastSketch }
  }
  if (type === 'draft' && flat.length > 1) { f.face = flat[0]; f.faces = faces.slice(1) } else if (type === 'draft') f.face = undefined
  if (type === 'put') { if (faces[0]) f.face = faces[0]; if (faces[1]) f.against = faces[1] }
  if (['move', 'drop', 'split', 'mirror', 'row', 'ring'].includes(type) && bodies.length) { f.bodies = bodies; if (['mirror', 'row', 'ring'].includes(type)) f.of = 'bodies' }
  if (type === 'combine') { f.body = bodies[0] || v.built?.bodies[0]?.id; f.bodies = bodies.length > 1 ? bodies.slice(1) : v.built?.bodies.length === 2 ? [v.built.bodies.find((b) => b.id !== f.body).id] : [] }
  if (type === 'revolve' && !f.axis && f.regions) { const sk = v.built?.sketches[f.regions.sketch]; const l = sk && [...sk.all].find(([id, e]) => e.t === 'line' && e.aux && id !== 'x' && id !== 'y'); f.axis = l ? { sketch: f.regions.sketch, line: l[0] } : { sketch: f.regions.sketch, line: 'y' } }
  if (type === 'sweep' && f.regions && !f.path) { const other = open.filter((id) => id !== f.regions.sketch).at(-1); if (other) f.path = { sketch: other } }
  if (['row', 'ring', 'mirror'].includes(type) && f.of !== 'bodies') { const last = [...v.steps].reverse().find((s) => ['hole', 'extrude', 'revolve', 'sweep', 'loft'].includes(s.type)); f.of = 'steps'; f.steps = last ? [last.id] : [] }
  if (type === 'sketch' && !f.on) {
    if (!v.steps.length) { ask = 'on' } else ask = 'on'
    delete f.on
  }
  // (Sizes that suit the model: 10 mm is a lot on a watch, and nothing on a shed.)
  if (v.built?.bodies.length && !fields.size && ['fillet', 'chamfer', 'shell'].includes(type)) f.size = shown(nice(v.scene.span / 40) / v.mm, 4)
  if (!v.built?.bodies.length && v.unit !== 'mm') for (const [key, kind] of STEPS[type].fields) if (kind === 'size' && STEPS[type].make?.[key] && !(key in f)) f[key] = shown(nice(Number(STEPS[type].make[key])) / v.mm, 3)
  const id = addStep(v.ydoc, type, f)
  const need = STEPS[type].fields.find(([key, kind]) => { const val = stepOf(v, id)?.[key]; return (['edges', 'faces'].includes(kind) && !val?.length) || (['regions', 'spots', 'path', 'face'].includes(kind) && !val && (kind !== 'face' || type === 'draft' || type === 'put')) || (kind === 'regionsets' && !(val?.length > 1)) })
  v.picked = []
  editStep(v, id, { field: ask || need?.[0] || null })
  if (type === 'sketch') { v.starting = !f.on; if (f.on) await drawIn(v, id) }
}
export const nice = (n) => { const p = 10 ** Math.floor(Math.log10(n)); return [1, 2, 5, 10].map((k) => k * p).reduce((a, b) => (Math.abs(b - n) < Math.abs(a - n) ? b : a)) }

export function dropStep (v, id) { if (v.draw?.id === id) leaveSketch(v); if (v.step === id) { v.step = null; v.field = null } removeStep(v.ydoc, id); v.changedMode() }

// ---- the toolbar -------------------------------------------------------------------------

function bar (v) {
  if (v.past) return
  if (v.drawing) return // (its own: solid-drawing.js)
  const tool = (id, name, icon, run, key) => toolButton(id, name, icon, run, { key })
  if (!v.writable) { setToolbar([]); return }
  if (v.draw) {
    const d = v.draw
    const groups = DRAW_TOOLS.map((g) => g.map(([id, name, key, icon]) => { const b = tool(id, name, icon, () => setTool(v, id), key); b.setAttribute('aria-pressed', String(d.tool === id)); return b }))
    const aux = tool('aux', $t('Construction line: not part of the shape'), I('<path d="M2.500 13.500 13.500 2.500" stroke-dasharray="2.500 2"/>'), () => guide(v), 'G')
    aux.setAttribute('aria-pressed', String(d.aux))
    const done = el('button', { type: 'button', class: 'btn btn-primary solid-done', onclick: () => leaveSketch(v) }, $t('Done'))
    setToolbar(toolbarGroups([...groups, [aux], undoTools(v), [done]]))
    return
  }
  const step = (type) => tool(type, STEPS[type].name, STEP_ICONS[type], () => make(v, type))
  const more = (id, name, icon, types, extra = []) => { const b = tool(id, name, icon, (at) => openMenu(at, [...types.map((t) => (t === '-' ? { sep: true } : { label: STEPS[t].name, icon: STEP_ICONS[t], onSelect: () => make(v, t) })), ...extra], { label: name })); b.append(el('span', { class: 'tool-caret', 'aria-hidden': 'true' })); return b }
  setToolbar(toolbarGroups([
    [step('sketch')],
    [step('extrude'), step('revolve'), step('sweep'), step('loft'), step('hole')],
    [step('fillet'), step('chamfer'), step('shell'), more('shape', $t('More ways to shape a body'), STEP_ICONS.draft, ['draft', 'pull', 'thread', 'split'])],
    [more('again', $t('Patterns: mirror, rows and rings'), STEP_ICONS.ring, ['mirror', 'row', 'ring']), more('fit', $t('Bodies: combine, move and assemble'), STEP_ICONS.combine, ['combine', 'move', 'put', 'drop'])],
    [more('add', $t('Add a shape, a fastener or a file'), STEP_ICONS.box, ['box', 'cylinder', 'ball', 'torus', 'coil', 'gear', '-', 'part', 'plane'], [{ sep: true }, { label: $t('From a file…'), hint: $t('A STEP file, or another of your models'), icon: STEP_ICONS.bring, onSelect: () => bringFile(v).catch((err) => toast(cleanError(err))) }])],
    undoTools(v)
  ]))
}
const undoTools = (v) => [toolButton('undo', $t('Undo'), icons.undo, () => v.undo.undo(), { key: 'Mod-Z' }), toolButton('redo', $t('Redo'), icons.redo, () => v.undo.redo(), { key: 'Mod-Shift-Z' })]
export { undoTools }

function cutMenu (v, at) {
  const go = (n) => { const b = v.scene.box; const mid = b ? ['x', 'y', 'z'].map((a) => (b.min[a] + b.max[a]) / 2) : [0, 0, 0]; v.cut = n && { n, at: mid, far: 0 }; v.scene.setCut(v.cut); v.cutButton.setAttribute('aria-pressed', String(Boolean(v.cut))); v.say() }
  if (v.cut) { go(null); return }
  openMenu(at, [{ label: $t('From the front'), onSelect: () => go([0, -1, 0]) }, { label: $t('From the side'), onSelect: () => go([1, 0, 0]) }, { label: $t('From above'), onSelect: () => go([0, 0, 1]) }], { label: $t('Section view') })
}
export function moveCut (v, far) { v.cut = { ...v.cut, far }; const { n, at } = v.cut; v.scene.setCut({ n, at: at.map((x, i) => x + n[i] * far) }) }

// ---- the pointer and the keys ----------------------------------------------------------------

function wire (v) {
  const { canvas } = v.scene
  let down = null
  const at = (e) => { const r = canvas.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top] }
  // (Before the camera's own: a press on something that moves isn't a turn.)
  v.holder.addEventListener('pointerdown', (e) => {
    if (e.target !== canvas) return
    v.root.focus({ preventScroll: true })
    const [x, y] = at(e)
    down = { x, y, button: e.button }
    if (e.button !== 0) return
    if (v.draw) { v.scene.controls.enabled = false; v.holder.setPointerCapture?.(e.pointerId); drawDown(v, e, x, y); return }
    const grip = v.grip && Math.hypot(v.grip.at[0] - x, v.grip.at[1] - y) < 14
    if (grip && v.writable) { v.scene.controls.enabled = false; down.grip = { ...v.grip, was: v.grip.value }; v.holder.setPointerCapture?.(e.pointerId) }
  }, true)
  v.holder.addEventListener('pointermove', (e) => {
    const [x, y] = at(e)
    if (v.draw) { drawMove(v, e, x, y); return }
    if (down?.grip) { pullGrip(v, down.grip, x - down.x, y - down.y, e.shiftKey); return }
    if (down) { if (Math.hypot(x - down.x, y - down.y) > 4) down.moved = true; return }
    if (e.target !== canvas) return
    hover(v, x, y)
  })
  v.holder.addEventListener('pointerup', (e) => {
    const was = down
    down = null
    v.scene.controls.enabled = true
    const [x, y] = at(e)
    if (v.draw) { if (was?.button === 0) drawUp(v, e, x, y); return }
    if (!was || was.moved || was.grip || was.button !== 0) return
    if (v.field) { choose(v, x, y); return }
    pick(v, x, y, e.shiftKey || e.metaKey || e.ctrlKey)
  })
  canvas.addEventListener('pointerleave', () => { if (v.over3) { v.over3 = null; marks(v) } })
  canvas.addEventListener('dblclick', (e) => {
    const [x, y] = at(e)
    if (v.draw) { drawDouble(v, x, y); return }
    // (Into a sketch, or the step that made this face.)
    const l = lineAt(v, x, y)
    if (l) { drawIn(v, l.sketch); return }
    const h = v.scene.hit(x, y, ['face'])
    const made = h && v.steps.find((s) => s.id === h.n.split(/[.:@~]/)[0])
    if (made) editStep(v, made.id)
  })
  canvas.addEventListener('contextmenu', (e) => e.preventDefault())
}

function hover (v, x, y) {
  const want = wanted(v)
  const grip = v.grip && Math.hypot(v.grip.at[0] - x, v.grip.at[1] - y) < 14
  let over = null
  v.regionOver = null
  v.planeOver = null
  if (!grip) {
    if (want?.regions || !want) v.regionOver = regionAt(v, x, y)
    if (!want || want.hit.length) over = v.scene.hit(x, y, want?.hit || ['face', 'edge'])
    // (A sketch lying on a face: the shape in it, not the face.)
    if (!want && v.regionOver && over?.kind === 'face') over = null
    if (want?.planes && !over) v.planeOver = planeAt(v, x, y)
  }
  v.holder.style.cursor = grip ? 'grab' : over || v.regionOver || v.planeOver ? 'pointer' : ''
  if (over?.n !== v.over3?.n || over?.b !== v.over3?.b || over?.at !== v.over3?.at || over?.kind !== v.over3?.kind) { v.over3 = over; marks(v) } else v.paint()
}
function pick (v, x, y, more) {
  const l = !v.step && lineAt(v, x, y)
  const h = v.scene.hit(x, y, ['face', 'edge'])
  const r = regionAt(v, x, y)
  const got = h?.kind === 'edge' ? h : r ? { sketch: r.sketch, region: r.r } : l ? { sketch: l.sketch, id: l.id } : h
  const same = (a, b) => (a.region && b.region ? a.region.id === b.region.id && a.sketch === b.sketch : a.kind && a.kind === b.kind && a.b === b.b && sameRef(a, b))
  if (!got) { if (!more) v.picked = [] } else if (v.picked.some((p) => same(p, got))) v.picked = more ? v.picked.filter((p) => !same(p, got)) : v.picked.length > 1 ? [got] : []
  else v.picked = more ? [...v.picked, got] : [got]
  if (v.step && got) { v.step = null; v.field = null; v.changedMode() }
  marks(v)
  v.say()
  v.paint()
}

// A step's main size, to take hold of on the model: { at, value, key, way }.
function gripOf (v) {
  const s = stepOf(v)
  if (!s || v.field || v.draw || v.drawing || !v.writable || v.built?.steps[s.id]?.error) return null
  const key = { extrude: s.to === 'size' && 'size', plane: 'off' }[s.type]
  if (!key) return null
  let n
  try { n = work(s[key] || 0, { unit: v.unit, value: v.value }) } catch { return null }
  let o, way
  if (s.type === 'plane') { const f = v.built?.planes[s.id]; if (!f) return null; [o, way] = [f.o, f.n] } else {
    const sk = v.built?.sketches[s.regions?.sketch]
    if (!sk) return null
    const spot = s.regions.of?.[0]?.spot || sk.regions[0]?.spot
    if (!spot) return null
    const cut = s.how === 'cut' || s.how === 'keep'
    const deep = v.cutWay?.[s.id] ?? (cut ? -1 : 1)
    way = sk.frame.n.map((x) => x * deep)
    o = onto(sk.frame, [spot[0] * v.mm, spot[1] * v.mm]).map((x, i) => x + way[i] * n * v.mm / (s.both ? 2 : 1))
  }
  const [a, b] = [v.scene.toScreen(o), v.scene.toScreen(o.map((x, i) => x + way[i] * 40 * v.scene.pixel()))]
  const l = Math.hypot(b[0] - a[0], b[1] - a[1])
  if (l < 6) return null // (looking straight down it)
  const u = [(b[0] - a[0]) / l, (b[1] - a[1]) / l]
  return { at: [a[0] + u[0] * 26, a[1] + u[1] * 26], from: a, u, per: l / 40 / v.scene.pixel() * v.mm / (s.both ? 2 : 1), value: n, key, id: s.id }
}
function pullGrip (v, g, dx, dy, fine) {
  const by = (dx * g.u[0] + dy * g.u[1]) / g.per
  const step = fine ? 0 : nice(6 / g.per)
  const n = g.was + by
  setStep(v.ydoc, g.id, { [g.key]: shown(step ? Math.round(n / step) * step : n, 3) })
}

function keys (v, e) {
  if (!v.root.isConnected || v.root.hidden || v.gone || e.defaultPrevented || e.target.closest?.('input, textarea, select, [contenteditable=true], dialog, .menu')) return
  const mod = e.metaKey || e.ctrlKey
  if (mod && e.key.toLowerCase() === 'z') { e.preventDefault(); e.shiftKey ? v.undo.redo() : v.undo.undo(); return }
  if (mod && e.key.toLowerCase() === 'y') { e.preventDefault(); v.undo.redo(); return }
  if (v.drawing) return
  if (e.key === 'Home') { e.preventDefault(); v.draw ? lookAt(v) : v.scene.look([1, -1.3, 0.9]); return }
  if (v.draw) { if (drawKeys(v, e)) e.preventDefault(); return }
  if (e.key === 'Escape') { if (v.field) setField(v, v.field); else if (v.step) endStep(v); else if (v.picked.length) { v.picked = []; marks(v); v.say() } return }
  if (e.key === 'Enter' && v.step) { e.preventDefault(); endStep(v); return }
  if (!v.writable || mod || e.altKey) return
  if ((e.key === 'Delete' || e.key === 'Backspace') && v.step) { e.preventDefault(); dropStep(v, v.step); return }
  const type = { s: 'sketch', e: 'extrude', r: 'revolve', h: 'hole', f: 'fillet', b: 'chamfer', m: 'move' }[e.key]
  if (type) { e.preventDefault(); make(v, type) }
}

// ---- drawn over it all --------------------------------------------------------------------------

function paint (v) {
  if (!v.over || v.gone) return
  const { over } = v
  over.clear()
  if (v.drawing) return
  if (v.draw) { paintSketch(v); return }
  const want = wanted(v)
  if (want?.planes) for (const p of planesNow(v)) over.plane(p.f, p.r, { on: v.planeOver === p.id || stepOf(v)?.on === p.id, name: p.name })
  else for (const p of planesNow(v).slice(3)) if (stepOf(v)?.id === p.id || v.showing.has(p.id)) over.plane(p.f, p.r, { on: stepOf(v)?.id === p.id, name: p.name })
  const s = stepOf(v)
  for (const id of visibleSketches(v)) {
    const sk = v.built.sketches[id]
    const see = over.seeing(sk.frame, v.mm)
    const chosen = v.picked.filter((p) => p.region && p.sketch === id).map((p) => sk.regions.find((r) => r.id === p.region.id)).filter(Boolean)
    const mine = (s?.regions?.sketch === id && v.field === 'regions' && s.regions.of) || s?.through?.find((t) => t.sketch === id)?.of
    if (mine) for (const w of mine) { const r = sk.regions.filter((q) => holds(q, w.spot)).sort((a, b) => a.area - b.area)[0]; if (r) chosen.push(r) }
    const picks = new Set([...v.picked.filter((p) => p.sketch === id && p.id).map((p) => p.id), ...(s?.axis?.sketch === id ? [s.axis.line] : []), ...(s?.path?.sketch === id ? s.path.of || [] : []), ...(s?.spots?.sketch === id ? s.spots.of || lonePoints(sk.all) : [])])
    over.sketch(see, sk, { picked: picks, regionOver: v.regionOver?.sketch === id ? v.regionOver.r : null, regionsOn: chosen, fills: want?.regions, letters: v.letters })
  }
  v.grip = gripOf(v)
  if (v.grip) {
    const { at, from, u } = v.grip
    const { g } = over
    g.beginPath(); g.moveTo(...from); g.lineTo(...at)
    over.stroke(INK.pick, 2)
    over.dot(from, 3, INK.pick)
    g.beginPath(); g.moveTo(at[0] + u[0] * 9, at[1] + u[1] * 9); g.lineTo(at[0] - u[1] * 6, at[1] + u[0] * 6); g.lineTo(at[0] + u[1] * 6, at[1] - u[0] * 6); g.closePath(); g.fillStyle = INK.pick; g.fill()
    over.label([at[0] + u[0] * 14 + 8, at[1] + u[1] * 14], `${shown(v.grip.value, 3)} ${v.unit}`)
  }
  people(v)
}
// What others have open, beside its step in the list. (Their pointer means
// nothing on a model turned another way.)
function people (v) {
  if (!v.awareness) return
  const now = v.draw?.id || v.step || null
  if (v.toldStep !== now) { v.toldStep = now; v.awareness.setLocalStateField('solid', now) }
}
