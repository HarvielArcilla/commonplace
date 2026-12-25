// commonDesign's panel at the side: how what's selected looks and where it
// is. Each section is a function of what's selected, below, that gives its
// rows or nothing; designInspector puts them together.

import { readShape, updateShape, allShapes, bounds, SHAPES } from '@commonplace/whiteboard/model'
import { FRAME_SIZES, FONT_NAMES, TEXT_TYPES, CONTAINERS, FILLED, BLENDS, childrenOf, adopt, frames, settle, detachInstance } from '@commonplace/design/model'
import { KEEPS } from '@commonplace/design/flow'
import { readColors, addColor, setColor, removeColor } from '@commonplace/design/colors'
import { el, openMenu } from './ui.js'
import { playDesign, ARRIVES } from './design-play.js'
import { shareSelf, showBox, render, shapeNow } from './canvas-view.js'

const INK = '#1f2430'
const NAMES = { frame: 'Frame', image: 'Image', component: 'Component', instance: 'Copy of a component', text: 'Text', rect: 'Rectangle', ellipse: 'Ellipse', polygon: 'Polygon', path: 'Path', line: 'Line', pen: 'Drawing' }

// Drawn again whenever the selection or the shapes change, but not while
// something in it is being typed in or dragged (that would lose hold of it).
export function designInspector (v) {
  const panel = v.inspector
  if (!panel) return
  const sel = [...v.selected].map((id) => readShape(v.ydoc, id)).filter(Boolean)
  const colors = readColors(v.ydoc)
  const ids = sel.map((s) => s.id).join()
  const sig = JSON.stringify([sel, v.writable, colors])
  const busy = panel.contains(document.activeElement) && document.activeElement.matches('input[type="text"], input[type="number"], input[type="range"], textarea')
  if ((busy && panel.dataset.ids === ids) || panel.dataset.sig === sig) return
  panel.dataset.sig = sig
  panel.dataset.ids = ids
  const c = context(v, sel, colors)
  panel.replaceChildren(...(sel.length ? [heading(c), ...SECTIONS.map((part) => part(c))] : [...nothing(v), palette(c)]).filter(Boolean))
  if (c.ro) panel.querySelectorAll('input, select, textarea, button').forEach((n) => { n.disabled = true })
}

function context (v, sel, colors) {
  const types = new Set(sel.map((s) => s.type))
  return {
    v,
    sel,
    colors,
    ro: !v.writable,
    one: sel.length === 1 ? sel[0] : null,
    s: sel[0],
    only: (...t) => sel.length > 0 && [...types].every((x) => t.includes(x)),
    has: (t) => types.has(t),
    set: (patch) => v.ydoc.transact(() => { for (const s of sel) updateShape(v.ydoc, s.id, patch) })
  }
}

// ---- the controls ------------------------------------------------------------------

const section = (title, ...rows) => el('section', { class: 'insp-section' }, el('h3', {}, title), ...rows.filter(Boolean))
const row = (label, control) => el('label', { class: 'insp-row' }, el('span', {}, label), control)
const grid = (...rows) => el('div', { class: 'insp-grid' }, ...rows.filter(Boolean))
const button = (label, onclick, extra = {}) => el('button', { type: 'button', class: 'insp-button', onclick, ...extra }, label)
const buttons = (...list) => el('div', { class: 'insp-buttons' }, ...list)
const tick = (label, on, onPick) => el('label', { class: 'check' }, el('input', { type: 'checkbox', checked: on ? '' : null, onchange: (e) => onPick(e.target.checked) }), label)

// A number, typed, or nudged with the arrows (Shift: by ten).
function num (value, onChange, { min, max, step = 1, label } = {}) {
  const shown = value == null ? '' : String(Math.round(value * 100) / 100)
  const say = (n) => { if (Number.isFinite(n)) onChange(Math.max(min ?? -Infinity, Math.min(max ?? Infinity, n))) }
  return el('input', {
    type: 'number', class: 'insp-num', value: shown, min, max, step: 'any', 'aria-label': label,
    onchange: (e) => say(e.target.value === '' ? NaN : Number(e.target.value)),
    onkeydown: (e) => {
      if (e.key === 'Enter') e.target.blur()
      const by = { ArrowUp: 1, ArrowDown: -1 }[e.key]
      if (by) { e.preventDefault(); const n = Math.round((Number(e.target.value) + by * step * (e.shiftKey ? 10 : 1)) * 100) / 100; e.target.value = String(Math.max(min ?? -Infinity, Math.min(max ?? Infinity, n))); say(n) }
    }
  })
}

function slide (value, lo, hi, onInput, label) {
  return el('input', { type: 'range', class: 'insp-slide', min: String(lo), max: String(hi), value: String(value), 'aria-label': label, oninput: (e) => onInput(Number(e.target.value)) })
}

function choice (value, options, onChange, label) {
  const s = el('select', { class: 'insp-select', 'aria-label': label, onchange: (e) => onChange(e.target.value) }, ...options.map(([val, name]) => el('option', { value: String(val) }, name)))
  s.value = String(value)
  return s
}

// A color of its own, or one of the design's; and picked up from anywhere on
// the screen. none: whether it can have none at all.
function color (c, value, onChange, label, { none = false } = {}) {
  const shared = c.colors.find((x) => value === `use:${x.id}`)
  const now = shared?.value || (/^#[0-9a-f]{6}$/i.test(value || '') ? value : '#ffffff')
  const input = el('input', { type: 'color', class: `insp-color${value === 'none' ? ' none' : ''}`, value: now, 'aria-label': label, onchange: (e) => onChange(e.target.value) })
  const more = (e) => {
    e.preventDefault()
    openMenu(e.currentTarget, [
      window.EyeDropper ? { label: 'Pick from the screen…', onSelect: async () => { try { onChange((await new window.EyeDropper().open()).sRGBHex) } catch {} } } : null,
      none ? { label: 'None', onSelect: () => onChange('none') } : null,
      { sep: true },
      { heading: c.colors.length ? 'This design’s colors' : 'This design has no colors of its own yet' },
      ...c.colors.map((x) => ({ label: x.name, hint: x.value, onSelect: () => onChange(`use:${x.id}`) })),
      { label: 'Keep this one for everywhere', disabled: value === 'none' || Boolean(shared), onSelect: () => onChange(`use:${addColor(c.v.ydoc, now)}`) }
    ], { label })
  }
  return el('span', { class: 'insp-pair' }, input, el('button', { type: 'button', class: 'insp-more', title: shared ? shared.name : 'More ways to choose', 'aria-label': `${label}: more ways to choose`, onclick: more }, shared ? shared.name : '▾'))
}

// ---- nothing selected ------------------------------------------------------------------

const nothing = (v) => [el('p', { class: 'insp-empty' }, frames(v.ydoc).length
  ? 'Select something to style it. Frames and their layers are in the margin.'
  : 'Add a frame from the toolbar to start: a poster, a post or a screen.')]

function palette (c) {
  const { ydoc } = c.v
  return section('This design’s colors',
    ...c.colors.map((x) => el('div', { class: 'insp-shared' },
      el('input', { type: 'color', class: 'insp-color', value: x.value, 'aria-label': x.name, onchange: (e) => setColor(ydoc, x.id, { value: e.target.value }) }),
      el('input', { type: 'text', class: 'insp-text', value: x.name, 'aria-label': 'Its name', onchange: (e) => setColor(ydoc, x.id, { name: e.target.value.trim() || 'Color' }) }),
      el('button', { type: 'button', class: 'btn-icon', title: 'Take it out', 'aria-label': `Take out ${x.name}`, onclick: () => removeColor(ydoc, ydoc.getMap(SHAPES), x.id) }, '×'))),
    button('Add a color', () => addColor(ydoc, '#2f6b57')),
    el('p', { class: 'insp-note' }, 'Change one and everything using it changes.'))
}

// ---- the sections -----------------------------------------------------------------------

function heading ({ one, sel, set }) {
  const title = one ? NAMES[one.type] || 'Shape' : `${sel.length} selected`
  return el('div', {}, el('h2', { class: 'insp-title' }, title), one && CONTAINERS.has(one.type)
    ? row('Name', el('input', { type: 'text', class: 'insp-text', value: one.name || '', onchange: (e) => set({ name: e.target.value.trim() || title }), onkeydown: (e) => { if (e.key === 'Enter') e.target.blur() } }))
    : null)
}

function place ({ v, one, set }) {
  if (!one) return null
  const now = shapeNow(v, one.id) || one // (a frame may have put it somewhere)
  const home = one.parent ? shapeNow(v, one.parent) : null
  const [hx, hy] = [home?.x || 0, home?.y || 0]
  const size = one.type !== 'pen'
  // (A frame takes along what's on it, wherever the size comes from.)
  const resize = (patch) => v.ydoc.transact(() => { const kids = CONTAINERS.has(one.type) ? childrenOf(allShapes(v.ydoc), one.id) : []; set(patch); if (kids.length) v.app.keep(v, one.id, one, kids); settle(v.ydoc) })
  return section('Place',
    grid(
      row('X', num(now.x - hx, (n) => set({ x: n + hx }), { label: 'X' })),
      row('Y', num(now.y - hy, (n) => set({ y: n + hy }), { label: 'Y' })),
      size && row('W', num(now.w, (n) => resize({ w: n }), { min: 1, label: 'Width' })),
      size && row('H', num(now.h, (n) => resize({ h: n }), { min: 1, label: 'Height' }))),
    v.app.boxes.has(one.type) && !CONTAINERS.has(one.type) ? row('Turned', num(one.turn || 0, (n) => set({ turn: n }), { label: 'Turned, in degrees' })) : null,
    home && !home.flow ? row('Holds', choice(one.keepX || 'start', KEEPS, (x) => set({ keepX: x }), 'Across, when its frame is resized')) : null,
    home && !home.flow ? row('and down', choice(one.keepY || 'start', KEEPS, (x) => set({ keepY: x }), 'Down, when its frame is resized')) : null)
}

function arrange ({ v, sel }) {
  if (sel.length < 2) return null
  const by = (how) => () => lineUpAll(v, sel, how)
  return section('Line up',
    buttons(...[['left', 'Left'], ['center', 'Centers'], ['right', 'Right'], ['top', 'Tops'], ['middle', 'Middles'], ['bottom', 'Bottoms']].map(([how, label]) => button(label, by(how)))),
    sel.length > 2 ? buttons(button('Space across', () => spread(v, sel, 'x', 'w')), button('Space down', () => spread(v, sel, 'y', 'h'))) : null)
}

function flow ({ one, set }) {
  if (!one || !CONTAINERS.has(one.type)) return null
  return section('Layout',
    row('Lays out', choice(one.flow || '', [['', 'By hand'], ['row', 'In a row'], ['column', 'In a column']], (x) => set({ flow: x }), 'How it lays out what’s on it')),
    one.flow ? grid(row('Gap', num(one.gap ?? 16, (n) => set({ gap: n }), { label: 'Gap' })), row('Edge', num(one.pad ?? 16, (n) => set({ pad: n }), { min: 0, label: 'Around the edge' }))) : null,
    one.flow ? row('Lined up', choice(one.lined || 'start', one.flow === 'row' ? [['start', 'At the top'], ['center', 'In the middle'], ['end', 'At the bottom']] : [['start', 'Left'], ['center', 'In the middle'], ['end', 'Right']], (x) => set({ lined: x }), 'Lined up')) : null,
    one.flow ? tick('As large as what’s in it', one.hugs, (on) => set({ hugs: on })) : null)
}

function frame (c) {
  const { one, set } = c
  if (one?.type !== 'frame') return null
  const sizes = FRAME_SIZES.flatMap(([, list]) => list.map(([name, w, h]) => [`${w}x${h}`, `${name} · ${w} × ${h}`]))
  return section('Frame',
    row('Size', choice('', [['', 'Pick a size…'], ...sizes], (val) => { const [w, h] = val.split('x').map(Number); if (w) set({ w, h }) }, 'Size')),
    ...fillRows(c, 'Background', '#ffffff'),
    row('Corners', num(one.radius || 0, (n) => set({ radius: n }), { min: 0, label: 'Corner radius' })))
}

function fillRows (c, label, usual) {
  const { s, set } = c
  const style = s.color2 && ['line', 'round'].includes(s.fillStyle) ? s.fillStyle : ''
  const line = c.s.type === 'path'
  return [
    row(label, color(c, s.color || usual, (x) => { c.v.fill = x === 'none' ? c.v.fill : x; set({ color: x }) }, label, { none: s.type !== 'frame' && (line || s.type !== 'text') })),
    s.color === 'none' ? null : row('Shaded', choice(style, [['', 'One color'], ['line', 'Across'], ['round', 'Outward']], (x) => set({ fillStyle: x, ...(x && !s.color2 ? { color2: '#ffffff' } : {}) }), 'How it’s shaded')),
    style ? row('Into', color(c, s.color2, (x) => set({ color2: x }), 'The other color')) : null,
    style === 'line' ? row('Direction', slide(s.fillTurn ?? 90, 0, 360, (x) => set({ fillTurn: x }), 'Direction')) : null
  ]
}

function fill (c) {
  if (!c.sel.every((s) => FILLED.has(s.type))) return null
  const { s, set } = c
  return section('Fill', ...fillRows(c, 'Fill', '#ffffff'),
    c.only('rect') ? row('Corners', num(s.radius ?? 0, (n) => set({ radius: n }), { min: 0, label: 'Corner radius' })) : null,
    c.only('polygon') ? row('Sides', num(s.sides ?? 5, (n) => set({ sides: Math.round(n) }), { min: 3, max: 60, label: 'Sides' })) : null,
    c.only('polygon') ? row('Star', slide((s.star || 0) * 100, 0, 90, (x) => set({ star: x / 100 }), 'How deep its notches are')) : null,
    c.only('path') ? tick('Joined at the end', !s.open, (on) => set({ open: !on })) : null)
}

function line (c) {
  const { s, set } = c
  const plain = c.only('line', 'pen')
  if (!plain && !c.sel.every((x) => FILLED.has(x.type) || x.type === 'frame')) return null
  const none = !plain && (!s.stroke || s.stroke === 'none')
  const usual = plain ? 3 : 2
  return section('Line',
    row('Color', color(c, plain ? s.color : none ? 'none' : s.stroke, (x) => { if (plain) { c.v.ink = x; set({ color: x }) } else set({ stroke: x, ...(x !== 'none' && !s.strokeWidth ? { strokeWidth: usual } : {}) }) }, 'Line color', { none: !plain })),
    none || c.only('pen') ? null : row('Width', num(s.strokeWidth ?? usual, (n) => set({ strokeWidth: n }), { min: 0, label: 'Line width' })),
    none || c.only('pen') ? null : row('Drawn', choice(s.dash || '', [['', 'Solid'], ['dash', 'Dashes'], ['dot', 'Dots']], (x) => set({ dash: x }), 'Drawn')))
}

function image ({ one, s, set, only }) {
  if (!only('image')) return null
  return section('Image',
    row('Fit', choice(s.fit || 'cover', [['cover', 'Fill the box'], ['contain', 'Show it all']], (x) => set({ fit: x }), 'Fit')),
    row('Corners', num(s.radius || 0, (n) => set({ radius: n }), { min: 0, label: 'Corner radius' })),
    one ? button('Original proportions', () => { const img = new Image(); img.onload = () => set({ h: Math.round(one.w * img.naturalHeight / img.naturalWidth) }); img.src = one.src }) : null)
}

function words (c) {
  const { v, sel, set, only } = c
  const written = sel.filter((s) => TEXT_TYPES.has(s.type) && (s.type === 'text' || s.text))
  if (!sel.length || written.length !== sel.length) return null
  const [t] = written
  return section('Text',
    row('Font', choice(t.font || 'serif', Object.entries(FONT_NAMES), (x) => { v.font = x; set({ font: x }) }, 'Font')),
    grid(row('Size', num(t.size || 18, (n) => { v.textSize = n; set({ size: n }) }, { min: 4, label: 'Text size' })),
      row('Lines', num(t.leading ?? 1.3, (n) => set({ leading: n }), { min: 0.5, max: 4, step: 0.05, label: 'Line spacing' }))),
    row('Weight', choice(t.weight || 400, [[300, 'Light'], [400, 'Regular'], [600, 'Semibold'], [700, 'Bold'], [900, 'Black']], (x) => { v.weight = Number(x); set({ weight: Number(x) }) }, 'Weight')),
    row('Letters', slide((t.track || 0) * 100, -10, 50, (x) => set({ track: x / 100 }), 'Space between letters')),
    row('Align', choice(t.align || (t.type === 'text' ? 'left' : 'center'), [['left', 'Left'], ['center', 'Center'], ['right', 'Right']], (x) => set({ align: x }), 'Align')),
    only('text') ? row('Color', color(c, t.color, (x) => { v.ink = x; set({ color: x }) }, 'Text color')) : row('Color', color(c, t.ink || INK, (x) => set({ ink: x }), 'Text color')),
    el('div', { class: 'insp-ticks' }, tick('Italic', t.italic, (on) => set({ italic: on })), tick('Underlined', t.under, (on) => set({ under: on })), tick('Capitals', t.caps, (on) => set({ caps: on }))))
}

function effects (c) {
  const { s, set } = c
  if (c.has('frame') || c.has('component')) return null
  const lit = s.shadow > 0 || s.shadowX || s.shadowY
  return section('Look',
    row('Strength', slide((s.opacity ?? 1) * 100, 0, 100, (x) => set({ opacity: x / 100 }), 'How much it shows')),
    row('Blend', choice(s.blend || 'normal', BLENDS, (x) => set({ blend: x }), 'How it goes over what’s under it')),
    row('Blur', slide(s.blur || 0, 0, 60, (x) => set({ blur: x }), 'Blur')),
    row('Shadow', slide(s.shadow || 0, 0, 100, (x) => set({ shadow: x, ...(x && s.shadowY == null ? { shadowY: 6 } : {}) }), 'Shadow')),
    lit ? grid(row('Across', num(s.shadowX || 0, (n) => set({ shadowX: n }), { label: 'Shadow across' })), row('Down', num(s.shadowY || 0, (n) => set({ shadowY: n }), { label: 'Shadow down' }))) : null,
    lit ? row('Its color', color(c, s.shadowColor || '#000000', (x) => set({ shadowColor: x }), 'Shadow color')) : null,
    lit ? row('Darkness', slide((s.shadowStrength ?? 0.3) * 100, 0, 100, (x) => set({ shadowStrength: x / 100 }), 'How dark the shadow is')) : null)
}

function component ({ v, one, sel, has }) {
  const go = (ids) => { v.selected = new Set(ids); shareSelf(v); render(v) }
  if (one?.type === 'component') return section('Component', el('p', { class: 'insp-note' }, 'Copies of it change when it changes.'), button('Place a copy', () => v.app.placeCopy(v, one)))
  if (one?.type === 'instance') {
    const others = allShapes(v.ydoc).filter((s) => s.type === 'component')
    const from = readShape(v.ydoc, one.ref)
    const texts = from ? childrenOf(allShapes(v.ydoc), from.id).filter((s) => s.text) : []
    return section('Component',
      // (Another one in its place: a button pressed, a card in the dark.)
      others.length > 1 ? row('Which', choice(one.ref, others.map((s) => [s.id, s.name || 'Component']), (x) => { const to = others.find((s) => s.id === x); updateShape(v.ydoc, one.id, { ref: x, w: one.w * (to.w / (from?.w || to.w)), h: one.h * (to.h / (from?.h || to.h)) }) }, 'Which component')) : null,
      el('p', { class: 'insp-note' }, from ? `A copy of “${from.name || 'Component'}”.${texts.length ? ' Its words can be its own:' : ''}` : 'Its component was deleted.'),
      ...texts.slice(0, 12).map((t) => el('input', { type: 'text', class: 'insp-text', value: one[`say.${t.id}`] ?? '', placeholder: t.text, 'aria-label': `Instead of “${t.text}”`, onchange: (e) => { if (e.target.value) updateShape(v.ydoc, one.id, { [`say.${t.id}`]: e.target.value }); else v.ydoc.getMap(SHAPES).get(one.id)?.delete(`say.${t.id}`) } })),
      from ? button('Go to the component', () => { showBox(v, from); go([from.id]) }) : null,
      button('Detach', () => go(detachInstance(v.ydoc, one.id)), { disabled: !from, title: 'Make this copy shapes of its own' }))
  }
  if (sel.length > 1 && !['frame', 'component', 'instance'].some(has)) return section('Component', button('Make a component', () => v.app.toComponent(v, sel)))
  return null
}

// Where a click on it goes, when the design is tried out (design-play.js).
function goes ({ v, one, set }) {
  if (!one || CONTAINERS.has(one.type)) return null
  const list = frames(v.ydoc).filter((f) => f.id !== one.parent)
  if (!list.length && !one.goes) return null
  return section('When it’s clicked',
    row('Goes to', choice(one.goes || '', [['', 'Nowhere'], ...list.map((f) => [f.id, f.name || 'Frame']), ['back', 'Back'], ...(one.goes && one.goes !== 'back' && !list.some((f) => f.id === one.goes) ? [[one.goes, 'A frame that’s gone']] : [])], (x) => set({ goes: x }), 'Where a click goes')),
    one.goes ? row('Arrives', choice(one.comes || 'none', ARRIVES, (x) => set({ comes: x }), 'How it arrives')) : null,
    one.goes ? button('Try it', () => playDesign(v)) : null)
}

const SECTIONS = [place, arrange, flow, frame, fill, line, image, words, effects, goes, component]

// ---- lining things up ---------------------------------------------------------------------

function lineUpAll (v, sel, how) {
  const boxes = sel.map((s) => ({ s, b: bounds(s) }))
  const left = Math.min(...boxes.map(({ b }) => b.x))
  const right = Math.max(...boxes.map(({ b }) => b.x + b.w))
  const top = Math.min(...boxes.map(({ b }) => b.y))
  const bottom = Math.max(...boxes.map(({ b }) => b.y + b.h))
  v.ydoc.transact(() => {
    for (const { s, b } of boxes) {
      const dx = how === 'left' ? left - b.x : how === 'right' ? right - b.x - b.w : how === 'center' ? (left + right) / 2 - b.x - b.w / 2 : 0
      const dy = how === 'top' ? top - b.y : how === 'bottom' ? bottom - b.y - b.h : how === 'middle' ? (top + bottom) / 2 - b.y - b.h / 2 : 0
      updateShape(v.ydoc, s.id, { x: s.x + dx, y: s.y + dy })
    }
    adopt(v.ydoc, sel.map((s) => s.id))
  })
}

// The same gap between each and the next, the first and last staying put.
function spread (v, sel, at, size) {
  const list = sel.map((s) => ({ s, b: bounds(s) })).sort((p, q) => p.b[at] - q.b[at])
  const [first, last] = [list[0].b, list.at(-1).b]
  const gap = (last[at] + last[size] - first[at] - list.reduce((n, { b }) => n + b[size], 0)) / (list.length - 1)
  let to = first[at]
  v.ydoc.transact(() => {
    for (const { s, b } of list) { updateShape(v.ydoc, s.id, { [at]: s[at] + to - b[at] }); to += b[size] + gap }
    adopt(v.ydoc, sel.map((s) => s.id))
  })
}
