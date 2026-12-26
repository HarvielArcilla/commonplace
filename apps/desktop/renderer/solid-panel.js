// The panel beside a model: the settings of the step that's open, the tools
// for what's picked in a sketch, or what's picked on the model and how big
// it is.

import { $t } from '@commonplace/words'
import { STEPS, fieldsOf, nameOf } from '@commonplace/solids/steps'
import { MATERIALS, isInch, screw, sizesFor } from '@commonplace/solids/hardware'
import { setBody, setStep, setUnit } from '@commonplace/solids/model'
import { HOW } from '@commonplace/solids/sketch'
import { UNIT_NAMES, shown, work } from '@commonplace/solids/sums'
import { cross, dot, gap, less, size as long } from '@commonplace/solids/space'
import { el, svg, toast, cleanError } from './ui.js'
import { choice, grid, note, row, section, tick } from './insp-parts.js'
import { STEP_ICONS, dropStep, editStep, endStep, make, moveCut, setField, shown3, stepOf } from './solid-view.js'
import { addRule, change, dropOne, editSize, guide, leaveSketch, remove, rulesAbout, rulesNow, setTool } from './solid-sketch.js'
import { lonePoints } from './solid-over.js'
import { bringFile, reloadFile } from './solid-files.js'
import { FACES } from '@commonplace/type'

const usingIt = (box) => box.contains(document.activeElement) && document.activeElement.matches('input[type=text], input:not([type]), textarea')

export function drawPanel (v) {
  if (v.past) { v.panel.replaceChildren(...picked(v)); return }
  if (usingIt(v.panel)) { v.panelLater = true; return }
  v.panelLater = false
  const parts = v.drawing ? v.drawing.panel() : v.draw ? sketchPanel(v) : v.step ? stepPanel(v) : picked(v)
  v.panel.replaceChildren(...parts.filter(Boolean))
  if (!v.panelHeard) { v.panelHeard = true; v.panel.addEventListener('focusout', () => setTimeout(() => { if (v.panelLater && !v.gone && !usingIt(v.panel)) drawPanel(v) })) }
}

const button = (label, onclick, more = {}) => el('button', { type: 'button', class: 'insp-button', onclick, ...more }, label)
const head = (title, ...more) => el('header', { class: 'solid-head' }, el('h2', {}, title), ...more)
const amount = (n, unit) => `${shown(n, 2)}${unit ? ` ${unit}` : ''}`

// A size, as it's typed: a number, a sum, or the name of a value.
export function sizeBox (v, value, onChange, { label, length = true, hint = '' } = {}) {
  const says = el('span', { class: 'solid-comes' })
  const show = (t) => { says.textContent = ''; if (t === '' || t == null || /^-?[\d.]+$/.test(String(t))) return; try { says.textContent = `= ${shown(work(t, { unit: v.unit, value: v.value }), 3)}` } catch (err) { says.textContent = err.message } }
  show(value)
  const input = el('input', {
    type: 'text', class: 'insp-num', value: value ?? '', placeholder: hint, spellcheck: 'false', autocomplete: 'off', 'aria-label': label,
    oninput: (e) => show(e.target.value),
    onchange: (e) => { const t = e.target.value.trim(); if (!t) { onChange(null); return } const n = v.named(t); if (n == null) return; try { work(n, { unit: v.unit, value: v.value }); onChange(n) } catch (err) { toast(err.message) } },
    onkeydown: (e) => {
      if (e.key === 'Enter') { e.target.blur(); v.root.focus() }
      if (e.key === 'Escape') { e.stopPropagation(); e.target.value = value ?? ''; e.target.blur(); v.root.focus() }
      const by = { ArrowUp: 1, ArrowDown: -1 }[e.key]
      if (by && /^-?[\d.]+$/.test(e.target.value)) { e.preventDefault(); e.target.value = shown(Number(e.target.value) + by * (e.shiftKey ? 10 : 1), 4); onChange(e.target.value) }
    }
  })
  return el('span', { class: 'solid-size' }, input, el('span', { class: 'solid-unit' }, length ? v.unit : ''), says)
}

// ---- a step ----------------------------------------------------------------------------

function stepPanel (v) {
  const s = stepOf(v)
  const got = v.built?.steps[s.id] || {}
  const set = (key, val) => setStep(v.ydoc, s.id, { [key]: val })
  const out = [head(nameOf(s), el('button', { type: 'button', class: 'studio-close', title: $t('Done (Enter)'), 'aria-label': $t('Done'), onclick: () => endStep(v) }, '×'))]
  if (got.error) out.push(el('p', { class: 'solid-wrong', role: 'alert' }, got.error))
  else if (got.note) out.push(el('p', { class: 'solid-wrong solid-note' }, got.note))
  if (s.skip) out.push(note($t('Suppressed. The model is calculated without this step.')))
  const rows = fieldsOf(s).map(([key, kind, label, more = {}]) => field(v, s, key, kind, label, more, (val) => set(key, val)))
  out.push(el('section', { class: 'insp-section solid-fields' }, ...rows))
  if (s.type === 'sketch') out.push(el('section', { class: 'insp-section' }, button(v.starting ? $t('Edit sketch') : $t('Edit sketch'), () => { v.starting = false; import('./solid-view.js').then((m) => m.drawIn(v, s.id)) }, { class: 'insp-button solid-main' })))
  if (s.type === 'part' && screw(s.screw)) { const w = screw(s.screw); const mm = (n) => shown(isInch(w) ? n / 25.4 : n, 3); const u = isInch(w) ? 'in' : 'mm'; out.push(section($t('Dimensions'), grid(row($t('Thread'), el('output', {}, `${mm(w.d)} ${u}`)), row($t('thread|Pitch'), el('output', {}, `${mm(w.pitch)} ${u}`)), row($t('Tap hole'), el('output', {}, `${mm(w.tap)} ${u}`)), row($t('Clearance hole'), el('output', {}, `${mm(w.normal)} ${u}`))))) }
  if (v.writable) out.push(el('section', { class: 'insp-section solid-foot' }, button($t('Delete'), () => dropStep(v, s.id)), button(s.skip ? $t('Unsuppress') : $t('Suppress'), () => set('skip', s.skip ? null : true))))
  return out
}

function field (v, s, key, kind, label, more, set) {
  const now = s[key]
  const off = !v.writable
  // What's picked on the model: a button that says what's there, and asks
  // for more when it's pressed.
  const ask = (says, { clear = null } = {}) => el('div', { class: 'insp-row' }, el('span', {}, label), el('span', { class: 'solid-ask' },
    el('button', { type: 'button', class: 'solid-pick', 'aria-pressed': String(v.field === key), disabled: off || null, onclick: () => setField(v, key) }, v.field === key ? says || $t('Select on the model') : says || $t('Select…')),
    clear && !off ? el('button', { type: 'button', class: 'insp-more', title: $t('Clear all'), 'aria-label': $t('{label}: clear selection', { label }), onclick: () => set(clear === true ? null : clear) }, '×') : null))
  const PICKED = { shape: (n) => $t('{n, plural, one {# shape} other {# shapes}}', { n }), edge: (n) => $t('{n, plural, one {# edge} other {# edges}}', { n }), line: (n) => $t('{n, plural, one {# line} other {# lines}}', { n }), point: (n) => $t('{n, plural, one {# point} other {# points}}', { n }), face: (n) => $t('{n, plural, one {# face} other {# faces}}', { n }), body: (n) => $t('{n, plural, one {# body} other {# bodies}}', { n }) }
  const count = (n, what) => (n ? PICKED[what](n) : '')
  const step = (id) => { const t = stepOf(v, id); return t ? nameOf(t) + numberOf(v, t) : $t('Missing') }
  switch (kind) {
    case 'size': return row(label, sizeBox(v, now, set, { label, hint: more.must ? '' : '' }))
    case 'angle': return row(label, sizeBox(v, now, set, { label, length: false, hint: '0' }))
    case 'count': return row(label, sizeBox(v, now, set, { label, length: false }))
    case 'text': return row(label, el('input', { type: 'text', class: 'insp-num', value: now || '', onchange: (e) => set(e.target.value) }))
    case 'yes': return el('div', { class: 'insp-row' }, tick(label, Boolean(now), (on) => set(on || null)))
    case 'pick': return row(label, choice(now ?? more.of[0][0], more.of, set, label))
    case 'screw': return row(label, choice(now || '', [...(more.must ? [] : [['', $t('Custom size')]]), ...sizesFor(v.unit).map((x) => [x, x])], (x) => set(x || null), label))
    case 'plane': { const says = now?.n ? $t('A face') : ({ xy: $t('XY plane'), xz: $t('XZ plane'), yz: $t('YZ plane') })[now || (s.type === 'sketch' && !now && v.field === key ? '?' : 'xy')] || (now ? step(now) : ''); return ask(says) }
    case 'face': return ask(now ? $t('A face') : '', { clear: now ? true : null })
    case 'faces': return ask(count(now?.length, 'face'), { clear: now?.length ? [] : null })
    case 'edges': return ask(count(now?.length, 'edge'), { clear: now?.length ? [] : null })
    case 'body': return ask(now ? bodyName(v, now) : '')
    case 'bodies': return ask(now?.length ? (now.length === 1 ? bodyName(v, now[0]) : `${now.length} bodies`) : (key === 'into' || (s.type === 'split')) ? $t('Tangent chain') : '', { clear: now?.length ? true : null })
    case 'axis': return el('div', { class: 'insp-row' }, el('span', {}, label), el('span', { class: 'solid-ask' }, el('span', { class: 'seg' }, ...['x', 'y', 'z'].map((a) => el('button', { type: 'button', 'aria-pressed': String((now || 'z') === a), disabled: off || null, title: { x: 'X axis', y: 'Y axis', z: $t('Up') }[a], onclick: () => { set(a); if (v.field === key) setField(v, key) } }, a.toUpperCase()))), el('button', { type: 'button', class: 'solid-pick', 'aria-pressed': String(v.field === key), disabled: off || null, onclick: () => setField(v, key) }, now?.line ? ({ x: 'X position', y: 'Y position' }[now.line] || $t('A line')) : now?.n ? (now.n.includes('|') ? $t('An edge') : $t('A face')) : $t('Other…'))))
    case 'regions': return ask(now?.sketch ? (now.of?.length ? $t('{what} in {step}', { what: count(now.of.length, 'shape'), step: step(now.sketch) }) : $t('All of {step}', { step: step(now.sketch) })) : '')
    case 'regionsets': return ask(count(now?.length, 'shape'), { clear: now?.length ? [] : null })
    case 'path': return ask(now?.edges?.length ? count(now.edges.length, 'edge') : now?.sketch ? (now.of?.length ? $t('{what} in {step}', { what: count(now.of.length, 'line'), step: step(now.sketch) }) : $t('All of {step}', { step: step(now.sketch) })) : '')
    case 'spots': { const n = now?.sketch ? now.of?.length || lonePoints(v.built?.sketches[now.sketch]?.all || new Map()).length : 0; return ask(now?.sketch ? $t('{what} in {step}', { what: count(n, 'point') || $t('No points'), step: step(now.sketch) }) : '') }
    case 'steps': {
      const i = v.steps.findIndex((x) => x.id === s.id)
      const able = v.steps.slice(0, i).filter((x) => ['extrude', 'revolve', 'sweep', 'loft', 'hole', 'box', 'cylinder', 'ball', 'torus', 'coil', 'gear'].includes(x.type))
      return el('div', { class: 'solid-steps' }, el('span', {}, label), ...able.map((x) => tick(nameOf(x) + numberOf(v, x), (now || []).includes(x.id), (on) => set(on ? [...(now || []), x.id] : now.filter((y) => y !== x.id)))), able.length ? null : note($t('There’s nothing before this step to repeat.')))
    }
    case 'file': return el('div', {}, row(label, el('output', { class: 'solid-file' }, now?.name || $t('None'))), v.writable ? el('div', { class: 'insp-buttons' }, now?.plan || now?.id ? button($t('Update'), () => reloadFile(v, s).catch((err) => toast(cleanError(err))), { title: $t('Import the current version of the file') }) : null, button($t('Another file…'), () => bringFile(v, null, s.id).catch((err) => toast(cleanError(err))))) : null)
  }
  return null
}
// (Two sketches: Sketch 1, Sketch 2.)
export function numberOf (v, s) { if (s.name) return ''; const same = v.steps.filter((x) => x.type === s.type && !x.name); return same.length > 1 ? ` ${same.indexOf(s) + 1}` : '' }
export const bodyName = (v, id) => v.bodies().find((b) => b.id === id)?.name || $t('A body')

// ---- in a sketch ----------------------------------------------------------------------------

function sketchPanel (v) {
  const d = v.draw
  const { sk } = d
  const s = stepOf(v, d.id)
  const out = [head(nameOf(s) + numberOf(v, s), el('button', { type: 'button', class: 'studio-close', title: $t('Done (Enter)'), 'aria-label': $t('Done'), onclick: () => leaveSketch(v) }, '×'))]
  const ids = [...d.picked]
  const says = {
    line: $t('Click each corner. Type a length as you draw. Press Enter or Esc to finish.'), rect: $t('Click two corners, or type the width and height: 40, 30.'), rect2: $t('Click the center, then a corner.'), circle: $t('Click the center, then set the size, or type the diameter.'), arc: $t('Click both ends, then set the curvature.'), curve: $t('Click the points it passes through. Press Enter to finish.'), ellipse: $t('Click the center, the end of the long axis, then set the width.'), polygon: $t('Click the center, then a corner.'), slot: $t('Click the center of each end, then set the width.'), point: $t('Click to place a point. The Hole step drills at points.'), text: $t('Click where the text starts.'), size: d.placing ? $t('Click where to place it, or a second object to measure to.') : $t('Click what to measure.'), trim: $t('Click the segment to trim.'), corner: $t('Click a corner where two lines meet.'), mirror: $t('Click the line to mirror across.'), trace: $t('Click edges of the model.')
  }[d.tool]
  if (says) out.push(note(says))
  if (d.tool === 'polygon') out.push(row($t('Sides'), el('input', { type: 'number', class: 'insp-num', min: 3, max: 60, value: d.sides, onchange: (e) => { d.sides = Math.max(3, Math.min(60, Math.round(Number(e.target.value)) || 6)) } })))
  if (sk.wrong.length) out.push(el('p', { class: 'solid-wrong', role: 'alert' }, $t('The items in red conflict. Remove a constraint or change a dimension.')))
  if (ids.length && v.writable) {
    const kinds = ids.map((id) => sk.all.get(id)?.t)
    const rules = rulesNow(v)
    const many = ids.length > 2 ? ['same', 'parallel', 'level', 'upright'].filter((how) => kinds.every((k) => (how === 'same' ? k === kinds[0] && ['line', 'circle', 'arc'].includes(k) : k === 'line'))) : []
    const all = [...new Set([...rules, ...many])]
    if (all.length) out.push(section($t('Add constraint'), el('div', { class: 'solid-rules' }, ...all.map((how) => button({ together: $t('Coincident'), on: $t('On object'), middle: $t('Midpoint'), level: $t('Horizontal'), upright: $t('Vertical'), parallel: $t('Parallel'), square: $t('Perpendicular'), touch: $t('Tangent'), same: $t('Equal'), center: $t('Concentric'), mirror: $t('Symmetric'), still: $t('Fixed') }[how], () => addRule(v, how))))))
    if (ids.length === 1 && kinds[0] === 'text') {
      const e = d.raw.get(ids[0])
      const set = async (f) => { await v.readLetters(f.face || e.face, f.text || e.text); change(v, ids[0], f); v.paint() }
      out.push(section($t('Text'), row($t('Relation'), el('input', { type: 'text', class: 'insp-num', value: e.text, onchange: (x) => x.target.value && set({ text: x.target.value }) })), row($t('Typeface'), choice(e.face, FACES.map((f) => [f.name, f.name]), (face) => set({ face }), $t('Typeface'))), row($t('Size'), el('input', { type: 'number', class: 'insp-num', step: 'any', min: 0.1, value: e.size, onchange: (x) => Number(x.target.value) > 0 && set({ size: Number(x.target.value) }) })), row($t('Rotation'), el('input', { type: 'number', class: 'insp-num', step: 'any', value: e.turn || 0, onchange: (x) => set({ turn: Number(x.target.value) || 0 }) }))))
    }
    const about = rulesAbout(v)
    if (about.length) out.push(section($t('Constraints'), el('ul', { class: 'solid-about' }, ...about.map((r) => el('li', { class: sk.wrong.includes(r.id) ? 'wrong' : null }, r.t === 'size' ? el('button', { type: 'button', class: 'link-button', onclick: () => editSize(v, r.id) }, r.label) : el('span', {}, r.label), el('button', { type: 'button', class: 'insp-more', title: $t('Remove'), 'aria-label': $t('Remove: {label}', { label: r.label }), onclick: () => dropOne(v, r.id) }, '×'))))))
    const drawn = kinds.some((k) => ['line', 'circle', 'arc', 'curve', 'ellipse'].includes(k))
    out.push(el('section', { class: 'insp-section solid-foot' }, button($t('Measure'), () => setTool(v, 'size')), drawn ? button(ids.every((id) => d.raw.get(id)?.aux) ? $t('Convert to solid line') : $t('Convert to construction line'), () => guide(v)) : null, button($t('Delete'), () => remove(v))))
  } else if (!ids.length && d.tool === 'select') {
    out.push(note(sk.regions.length ? $t('Blue items are still free to move. Drag them, or add a dimension (D). Closed shapes are filled.') : lonePoints(sk.all).length ? $t('Points mark hole positions.') : $t('Select a tool below. Closed shapes are filled.')))
    if (sk.regions.length && v.writable) out.push(el('section', { class: 'insp-section' }, button($t('Extrude'), () => make(v, 'extrude'), { class: 'insp-button solid-main' })))
  }
  void HOW
  return out
}

// ---- what's picked on the model ------------------------------------------------------------------

function picked (v) {
  const list = v.picked
  if (v.cut) { const b = v.scene.box; const reach = b ? Math.max(b.max.x - b.min.x, b.max.y - b.min.y, b.max.z - b.min.z) / 2 : 1; return [head($t('Section view')), row($t('Position'), el('input', { type: 'range', class: 'insp-slide', min: -reach, max: reach, step: reach / 200, value: v.cut.far, 'aria-label': $t('Section plane'), oninput: (e) => moveCut(v, Number(e.target.value)) })), note($t('Display only. The model isn’t cut.'))] }
  if (!list.length) return about(v)
  const one = list.length === 1 ? list[0] : null
  const mm = v.mm
  const u = v.unit
  const out = []
  if (one?.region) {
    out.push(head($t('A shape')), row($t('Area'), el('output', {}, `${shown(one.region.area, 2)} ${u}²`)))
    if (v.writable) out.push(act(v, ['extrude', 'revolve', 'sweep']))
    return out
  }
  if (list.every((p) => p.region || p.sketch)) return [head(`${list.length} shapes`), v.writable ? act(v, ['extrude', 'revolve', 'loft']) : null]
  const facts = list.map((p) => v.scene.factsOf(p)).filter(Boolean)
  if (one) {
    const f = facts[0]
    if (!f) return about(v)
    const kind = one.kind === 'edge' ? ({ line: $t('Straight edge'), circle: $t('Circular edge') }[f.kind] || $t('Edge')) : ({ plane: $t('Flat face'), cylinder: $t('Cylindrical face'), cone: $t('Cone'), sphere: $t('Sphere'), torus: $t('Torus') }[f.kind] || $t('Curved face'))
    out.push(head(kind))
    out.push(section($t('Size'), ...(one.kind === 'edge' ? [row($t('Length'), el('output', {}, amount(f.long / mm, u)))] : [row($t('Area'), el('output', {}, `${shown(f.area / mm / mm, 2)} ${u}²`))]), f.r && f.kind !== 'cone' ? row($t('Diameter'), el('output', {}, amount(f.r * 2 / mm, u))) : null))
    if (v.writable) out.push(act(v, one.kind === 'edge' ? ['fillet', 'chamfer'] : f.kind === 'plane' ? ['sketch', 'pull', 'shell', 'draft'] : f.kind === 'cylinder' ? ['thread', 'pull'] : ['pull', 'shell']))
  } else {
    out.push(head(`${list.length} picked`))
    const bodies = new Set(list.map((p) => p.b))
    if (facts.length === 2) {
      const [a, b] = facts
      const at = el('output', {}, '…')
      v.kernel.ask('apart', { a: list[0], b: list[1] }).then((d) => { at.textContent = amount(d / mm, u) }).catch(() => { at.textContent = '–' })
      const rows = [row($t('Distance'), at)]
      if (a.way && b.way) {
        const lean = Math.acos(Math.min(1, Math.abs(dot(a.way, b.way)))) * 180 / Math.PI
        // (A face's way is out of it: square to how it lies.)
        const turned = (list[0].kind === 'face' && a.kind === 'plane') !== (list[1].kind === 'face' && b.kind === 'plane') ? 90 - lean : lean
        rows.push(row($t('Angle'), el('output', {}, `${shown(turned, 2)}°`)))
      }
      if (a.o && b.o) { const across = a.way && b.way && long(cross(a.way, b.way)) < 1e-6 ? long(cross(less(b.o, a.o), a.way)) : gap(a.o, b.o); rows.push(row($t('Center distance'), el('output', {}, amount(across / mm, u)))) }
      out.push(section($t('Between them'), ...rows))
    }
    if (list.every((p) => p.kind === 'edge')) out.push(section($t('Size'), row($t('Total length'), el('output', {}, amount(facts.reduce((n, f) => n + f.long, 0) / mm, u)))))
    else if (list.every((p) => p.kind === 'face')) out.push(section($t('Size'), row($t('Total area'), el('output', {}, `${shown(facts.reduce((n, f) => n + f.area, 0) / mm / mm, 2)} ${u}²`))))
    if (v.writable) out.push(act(v, list.every((p) => p.kind === 'edge') ? ['fillet', 'chamfer', 'sweep'] : bodies.size === 2 && list.length === 2 ? ['put', 'combine', 'move'] : ['pull', 'shell', 'draft']))
  }
  const ids = [...new Set(list.map((p) => p.b))]
  if (ids.length === 1) out.push(...bodyParts(v, ids[0]))
  return out
}
const act = (v, types) => el('section', { class: 'insp-section' }, el('div', { class: 'solid-rules' }, ...types.map((t) => el('button', { type: 'button', class: 'insp-button', onclick: () => make(v, t) }, svg(STEP_ICONS[t]), STEPS[t].name))))

function bodyParts (v, id) {
  const b = v.bodies().find((x) => x.id === id)
  if (!b) return []
  const set = (fields) => { setBody(v.ydoc, id, fields); shown3(v) }
  const says = el('div', {})
  v.kernel.ask('facts', { ids: [id] }).then(([f]) => {
    if (!f) return
    const [, density] = MATERIALS[b.material] || []
    const k = v.mm ** 3
    const g = f.volume / 1000 * density
    const inch = v.unit === 'in' || v.unit === 'ft'
    says.replaceChildren(...[row($t('Volume'), el('output', {}, `${shown(f.volume / k, 2)} ${v.unit}³`)), density ? row($t('Weight'), el('output', {}, inch ? (g > 453 ? $t('{shown} lb', { shown: shown(g / 453.592, 2) }) : $t('{shown} oz', { shown: shown(g / 28.3495, 2) })) : g > 999 ? $t('{shown} kg', { shown: shown(g / 1000, 2) }) : `${shown(g, 1)} g`)) : null, row($t('Size'), el('output', {}, [0, 1, 2].map((i) => shown((f.box[i + 3] - f.box[i]) / v.mm, 2)).join(' × ')))].filter(Boolean))
  }).catch(() => {})
  return [section(b.name,
    v.writable ? row($t('Name'), el('input', { type: 'text', class: 'insp-num', value: b.name, onchange: (e) => set({ name: e.target.value.trim() || null }) })) : null,
    row($t('Material'), choice(b.material, Object.entries(MATERIALS).map(([key, [name]]) => [key, name || $t('None')]), (m) => set({ material: m || null, color: MATERIALS[m][2] || b.color }), $t('Material'))),
    row($t('Color'), el('input', { type: 'color', class: 'insp-color', value: b.color || '#cfccc3', disabled: !v.writable || null, 'aria-label': $t('Color'), onchange: (e) => set({ color: e.target.value }) })),
    tick($t('Transparent'), b.clear, (on) => set({ clear: on || null })),
    says)]
}

// With nothing picked: the whole thing.
function about (v) {
  const out = []
  if (v.writable || v.steps.length) out.push(head($t('Model')), row($t('Units'), choice(v.unit, Object.entries(UNIT_NAMES), (u) => setUnit(v.ydoc, u), $t('Units'))))
  if (!v.steps.length) { out.push(note($t('Most models start with a sketch: draw a shape on a plane, then extrude it. You can also add a box, gear or screw below.'))); return out }
  const all = v.bodies()
  if (all.length > 1) {
    const says = el('p', { class: 'insp-note', role: 'status' })
    out.push(section($t('Coincident'), button($t('Check interference'), async () => {
      says.textContent = $t('Checking…')
      try {
        const list = await v.kernel.ask('clashes')
        const name = (id) => bodyName(v, id)
        says.textContent = list.length ? list.slice(0, 6).map((c) => $t('{name} and {name2}, by {shown} {unit}³', { name: name(c.a), name2: name(c.b), shown: shown(c.volume / v.mm ** 3, 2), unit: v.unit })).join('. ') + (list.length > 6 ? $t(', and {listCount} more.', { listCount: list.length - 6 }) : '.') : $t('No interference found.')
      } catch (err) { says.textContent = cleanError(err) }
    }), says))
  }
  out.push(note($t('Click a face or an edge to measure or edit it. Hold Shift to select more. Double-click a face to edit the step that created it.')))
  void editStep
  return out
}
