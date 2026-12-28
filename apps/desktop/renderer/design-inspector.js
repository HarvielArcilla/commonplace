// commonDesign's panel at the side: how what's selected looks and where it
// is. Each section is a function of what's selected, below, that gives its
// rows or nothing; designInspector puts them together.

import { $t } from '@commonplace/words'
import { readShape, updateShape, allShapes, bounds, SHAPES } from '@commonplace/whiteboard/model'
import { FACE, FRAME_SIZES, TEXT_TYPES, CONTAINERS, FILLED, BLENDS, childrenOf, adopt, frames, settle, detachInstance } from '@commonplace/design/model'
import { KEEPS } from '@commonplace/design/flow'
import { readColors, addColor, setColor, removeColor } from '@commonplace/design/colors'
import { inBook } from '@commonplace/design/book'
import { MOTION } from '@commonplace/design/motion'
import { MATTES, PATTERNS, stopsOf } from '@commonplace/design/render'
import { CAPS, CORNERS, HEADS, PROFILES } from '@commonplace/design/lines'
import { el } from './ui.js'
import { kindOf, nameOf } from './design-names.js'
import { modifySection } from './design-modify.js'
import { canMove, motionSection } from './design-motion.js'
import { button, buttons, choice, color, grid, num, row, section, slide, tick } from './insp-parts.js'
import { lookFor, withoutBackground } from './subject.js'
import { facePicker } from './face-picker.js'
import { PAPER, POINT, WEIGHTS, aroundSection, bookSections, pageSection, storySection } from './design-book.js'
import { playDesign, ARRIVES } from './design-play.js'
import { shareSelf, showBox, render, shapeNow } from './canvas-view.js'

const INK = '#1f2430'

// Drawn again whenever the selection or the shapes change, but not while
// something in it is being typed in or dragged (that would lose hold of it).
export function designInspector (v) {
  const panel = v.inspector
  if (!panel || v.motion?.playing) return
  const sel = [...v.selected].map((id) => readShape(v.ydoc, id)).filter(Boolean)
  const colors = readColors(v.ydoc)
  const ids = sel.map((s) => s.id).join()
  const now = sel.length === 1 ? v.shapeOf(sel[0].id) : null
  const sig = JSON.stringify([sel, now, v.writable, colors, v.bookSig, v.book ? v.shapes.length : 0, v.motion && !v.motion.playing ? [v.motion.t, v.ydoc.getMap(MOTION).toJSON()] : null])
  const busy = panel.contains(document.activeElement) && document.activeElement.matches('input[type="text"], input[type="number"], input[type="range"], textarea')
  if ((busy && panel.dataset.ids === ids) || panel.dataset.sig === sig) return
  panel.dataset.sig = sig
  panel.dataset.ids = ids
  const c = context(v, sel, colors)
  panel.replaceChildren(...(v.motion ? [heading({ ...c, still: true }), ...motionSection(c), seenThrough(c)] : sel.length ? [heading(c), ...SECTIONS.map((part) => part(c))] : [...(v.book ? bookSections(c) : nothing(v)), palette(c)]).filter(Boolean))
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

// ---- nothing selected ------------------------------------------------------------------

const nothing = (v) => [el('p', { class: 'insp-empty' }, frames(v.ydoc).length
  ? $t('Select an object to style it. Frames and layers are listed in the sidebar.')
  : $t('Add a frame from the toolbar to start, such as a poster, a social post or a screen.'))]

function palette (c) {
  const { ydoc } = c.v
  return section($t('Document colors'),
    ...c.colors.map((x) => el('div', { class: 'insp-shared' },
      el('input', { type: 'color', class: 'insp-color', value: x.value, 'aria-label': x.name, onchange: (e) => setColor(ydoc, x.id, { value: e.target.value }) }),
      el('input', { type: 'text', class: 'insp-text', value: x.name, 'aria-label': $t('Name'), onchange: (e) => setColor(ydoc, x.id, { name: e.target.value.trim() || $t('Color') }) }),
      el('button', { type: 'button', class: 'btn-icon', title: $t('Remove'), 'aria-label': $t('Remove {name}', { name: x.name }), onclick: () => removeColor(ydoc, ydoc.getMap(SHAPES), x.id) }, '×'))),
    button($t('Add a color'), () => addColor(ydoc, '#2f6b57')),
    el('p', { class: 'insp-note' }, $t('Changing a color updates everything that uses it.')))
}

// ---- the sections -----------------------------------------------------------------------

function heading ({ one, sel, set, still = false }) {
  if (still) return el('h2', { class: 'insp-title' }, one ? nameOf(one) : sel.length ? $t('{selCount} selected', { selCount: sel.length }) : $t('Motion'))
  if (one && inBook(one) && Number.isFinite(one.page)) return el('h2', { class: 'insp-title' }, $t('Page'))
  const title = one ? kindOf(one) : $t('{selCount} selected', { selCount: sel.length })
  return el('div', {}, el('h2', { class: 'insp-title' }, title), one
    ? row($t('Name'), el('input', { type: 'text', class: 'insp-text', value: one.name || '', placeholder: nameOf({ ...one, name: '' }), onchange: (e) => set({ name: e.target.value.trim() || null }), onkeydown: (e) => { if (e.key === 'Enter') e.target.blur() } }))
    : null)
}

function place ({ v, one, set }) {
  if (!one || inBook(one)) return null
  const now = shapeNow(v, one.id) || one // (a frame may have put it somewhere)
  const home = one.parent ? shapeNow(v, one.parent) : null
  const [hx, hy] = [home?.x || 0, home?.y || 0]
  const size = one.type !== 'pen'
  // (A frame takes along what's on it, wherever the size comes from.)
  const resize = (patch) => v.ydoc.transact(() => { v.app.held(v, [one.id]); const kids = CONTAINERS.has(one.type) ? childrenOf(allShapes(v.ydoc), one.id) : []; set(patch); if (kids.length) v.app.keep(v, one.id, one, kids); settle(v.ydoc) })
  const { per, step, name } = v.book ? PAPER : { per: 1, step: 1, name: '' }
  const own = (patch) => { v.app.held(v, [one.id]); set(patch) }
  return section(name ? $t('Position, {name}', { name }) : $t('Position'),
    grid(
      row('X', num(now.x - hx, (n) => own({ x: n + hx }), { label: 'X', per, step })),
      row('Y', num(now.y - hy, (n) => own({ y: n + hy }), { label: 'Y', per, step })),
      size && row('W', num(now.w, (n) => resize({ w: n }), { min: 1 / per, label: $t('Width'), per, step })),
      size && row('H', num(now.h, (n) => resize({ h: n }), { min: 1 / per, label: $t('Height'), per, step }))),
    v.app.boxes.has(one.type) && !CONTAINERS.has(one.type) ? row($t('Rotation'), num(one.turn || 0, (n) => set({ turn: n }), { label: $t('Rotation, in degrees') })) : null,
    home && !home.flow && !v.book ? row($t('Horizontal resizing'), choice(one.keepX || 'start', KEEPS, (x) => set({ keepX: x }), $t('Horizontal, when its frame is resized'))) : null,
    home && !home.flow && !v.book ? row($t('Vertical resizing'), choice(one.keepY || 'start', KEEPS, (x) => set({ keepY: x }), $t('Vertical, when its frame is resized'))) : null)
}

function arrange ({ v, sel }) {
  if (sel.length < 2) return null
  const by = (how) => () => lineUpAll(v, sel, how)
  return section($t('Align'),
    buttons(...[['left', $t('Left')], ['center', $t('Align centers')], ['right', $t('Right')], ['top', $t('Align tops')], ['middle', $t('Align middles')], ['bottom', $t('Align bottoms')]].map(([how, label]) => button(label, by(how)))),
    sel.length > 2 ? buttons(button($t('Distribute horizontally'), () => spread(v, sel, 'x', 'w')), button($t('Distribute vertically'), () => spread(v, sel, 'y', 'h'))) : null)
}

function flow ({ one, set }) {
  if (!one || !CONTAINERS.has(one.type) || inBook(one)) return null
  return section($t('Layout'),
    row($t('Direction'), choice(one.flow || '', [['', $t('None')], ['row', $t('Horizontal')], ['column', $t('Vertical')]], (x) => set({ flow: x }), $t('Direction of auto layout'))),
    one.flow ? grid(row($t('Gap'), num(one.gap ?? 16, (n) => set({ gap: n }), { label: $t('Gap') })), row($t('Padding'), num(one.pad ?? 16, (n) => set({ pad: n }), { min: 0, label: $t('Padding on all sides') }))) : null,
    one.flow ? row($t('Alignment'), choice(one.lined || 'start', one.flow === 'row' ? [['start', $t('Top')], ['center', $t('Center')], ['end', $t('Bottom')]] : [['start', $t('Left')], ['center', $t('Center')], ['end', $t('Right')]], (x) => set({ lined: x }), $t('Alignment'))) : null,
    one.flow ? tick($t('Fit to contents'), one.hugs, (on) => set({ hugs: on })) : null)
}

function frame (c) {
  const { one, set } = c
  if (one?.type !== 'frame') return null
  if (inBook(one)) return section($t('Paper'), ...fillRows(c, $t('Color'), '#ffffff'))
  const sizes = FRAME_SIZES.flatMap(([, list]) => list.map(([name, w, h]) => [`${w}x${h}`, `${name} · ${w} × ${h}`]))
  return section($t('Frame'),
    row($t('Size'), choice('', [['', $t('Choose a size…')], ...sizes], (val) => { const [w, h] = val.split('x').map(Number); if (w) set({ w, h }) }, $t('Size'))),
    ...fillRows(c, $t('Background'), '#ffffff'),
    row($t('Corners'), num(one.radius || 0, (n) => set({ radius: n }), { min: 0, label: $t('Corner radius') })))
}

function fillRows (c, label, usual) {
  const { s, set } = c
  const style = s.color2 && ['line', 'round', 'pattern'].includes(s.fillStyle) ? s.fillStyle : ''
  const line = c.s.type === 'path'
  return [
    style && style !== 'pattern' ? null : row(label, color(c, s.color || usual, (x) => { c.v.fill = x === 'none' ? c.v.fill : x; set({ color: x }) }, label, { none: s.type !== 'frame' && (line || s.type !== 'text') })),
    s.color === 'none' ? null : row($t('Fill type'), choice(style, [['', $t('Solid')], ['line', $t('Linear')], ['round', $t('Radial')], ['pattern', $t('Pattern')]], (x) => set({ fillStyle: x, ...(x && !s.color2 ? { color2: '#ffffff' } : {}) }), $t('Type of fill'))),
    style === 'pattern' ? row($t('Second color'), color(c, s.color2, (x) => set({ color2: x }), $t('Second color'))) : null,
    style && style !== 'pattern' ? stopRows(c) : null,
    style === 'pattern' ? row($t('Pattern'), choice(s.pattern || 'dots', PATTERNS, (x) => set({ pattern: x }), $t('Pattern'))) : null,
    style === 'pattern' ? row($t('Size'), slide(s.patternSize ?? 24, 4, 200, (x) => set({ patternSize: x }), $t('Pattern size'))) : null,
    style === 'line' || style === 'pattern' ? row($t('Angle'), slide(s.fillTurn ?? (style === 'line' ? 90 : 0), 0, 360, (x) => set({ fillTurn: x }), $t('Angle'))) : null
  ]
}

// A gradient's colors along a bar: drag one along it, click between for
// another, drag it away to take it out.
function stopRows ({ v, s, set }) {
  const list = stopsOf(v.shapeOf(s.id) || s)
  const at = Math.min(v.stopAt ?? 0, list.length - 1)
  const put = (next, pick = at) => { v.stopAt = Math.max(0, pick); set({ stops: next }) }
  const sorted = (next) => next.sort((p, q) => p[0] - q[0])
  const without = (i) => put(list.filter((_, j) => j !== i), i - 1)
  const bar = el('div', { class: 'insp-stops', style: `--ramp:linear-gradient(90deg,${list.map(([k, x]) => `${x} ${k * 100}%`).join(',')})` })
  const where = (e) => { const r = bar.getBoundingClientRect(); return Math.round(Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)) * 100) / 100 }
  bar.addEventListener('click', (e) => {
    if (e.target !== bar || list.length > 11) return
    const k = where(e)
    const i = list.findIndex(([x]) => x > k)
    const more = [k, between(list[(i < 0 ? list.length : i) - 1] || list[0], list[i] || list.at(-1), k)]
    const next = sorted([...list, more])
    put(next, next.indexOf(more))
  })
  bar.append(...list.map(([k, x], i) => {
    const dot = el('button', { type: 'button', class: `insp-stop${i === at ? ' on' : ''}`, style: `left:${k * 100}%;--c:${x}`, 'aria-label': $t('Color {n} of the gradient', { n: i + 1 }) })
    const move = (to) => { const moved = [to, x]; const next = sorted(list.map((p, j) => (j === i ? moved : p))); put(next, next.indexOf(moved)) }
    dot.onpointerdown = (e) => {
      e.preventDefault()
      dot.setPointerCapture(e.pointerId)
      let [to, out] = [k, false]
      dot.onpointermove = (m) => { to = where(m); out = list.length > 2 && Math.abs(m.clientY - bar.getBoundingClientRect().top - 8) > 40; dot.style.left = `${to * 100}%`; dot.style.opacity = out ? 0.3 : 1 }
      dot.onpointerup = () => { dot.onpointermove = dot.onpointerup = null; if (out) without(i); else move(to) }
    }
    dot.onkeydown = (e) => {
      const by = { ArrowLeft: -0.01, ArrowRight: 0.01 }[e.key]
      const gone = (e.key === 'Delete' || e.key === 'Backspace') && list.length > 2
      if (!by && !gone) return
      e.preventDefault()
      e.stopPropagation()
      gone ? without(i) : move(Math.max(0, Math.min(1, k + by)))
    }
    return dot
  }))
  return el('div', {}, bar, row($t('Color'), color({ v, colors: [] }, list[at][1], (x) => put(list.map((p, j) => (j === at ? [p[0], x] : p))), $t('Color {n} of the gradient', { n: at + 1 }))))
}
function between ([a, p], [b, q], k) {
  const t = b > a ? (k - a) / (b - a) : 0
  const [m, o] = [p, q].map((x) => [1, 3, 5].map((i) => parseInt(x.slice(i, i + 2), 16)))
  return `#${m.map((x, i) => Math.round(x + (o[i] - x) * t).toString(16).padStart(2, '0')).join('')}`
}

function fill (c) {
  if (!c.sel.every((s) => FILLED.has(s.type))) return null
  const { s, set } = c
  return section($t('Fill'), ...fillRows(c, $t('Fill'), '#ffffff'),
    c.only('rect') ? row($t('Corners'), num(s.radius ?? 0, (n) => set({ radius: n }), { min: 0, label: $t('Corner radius') })) : null,
    c.only('polygon') ? row($t('Sides'), num(s.sides ?? 5, (n) => set({ sides: Math.round(n) }), { min: 3, max: 60, label: $t('Sides') })) : null,
    c.only('polygon') ? row($t('Star depth'), slide((s.star || 0) * 100, 0, 90, (x) => set({ star: x / 100 }), $t('Depth of the points'))) : null,
    c.only('path') ? tick($t('Closed path'), !s.open, (on) => set({ open: !on })) : null)
}

function line (c) {
  const { s, set } = c
  const plain = c.only('line', 'pen')
  if (!plain && !c.sel.every((x) => FILLED.has(x.type) || (x.type === 'frame' && !inBook(x)))) return null
  const none = !plain && (!s.stroke || s.stroke === 'none')
  const usual = plain ? 3 : 2
  return section($t('Line'),
    row($t('Color'), color(c, plain ? s.color : none ? 'none' : s.stroke, (x) => { if (plain) { c.v.ink = x; set({ color: x }) } else set({ stroke: x, ...(x !== 'none' && !s.strokeWidth ? { strokeWidth: usual } : {}) }) }, $t('Line color'), { none: !plain })),
    none ? null : row($t('Width'), num(s.strokeWidth ?? usual, (n) => set({ strokeWidth: n }), { min: 0, label: $t('Line width') })),
    none ? null : row($t('Style'), choice(s.dash || '', [['', $t('Solid')], ['dash', $t('Dashes')], ['dot', $t('Dots')], ['own', $t('Custom dashes')]], (x) => set({ dash: x }), $t('Style'))),
    !none && s.dash === 'own' ? grid(row($t('Dash'), num(s.dashOn ?? 4, (n) => set({ dashOn: n }), { min: 0, label: $t('Dash length, in line widths') })), row($t('Gap'), num(s.dashOff ?? 3, (n) => set({ dashOff: n }), { min: 0, label: $t('Gap length, in line widths') }))) : null,
    none ? null : row($t('Profile'), choice(s.profile || '', PROFILES, (x) => set({ profile: x || null }), $t('Width along the line'))),
    ...(none || !(plain || s.open) ? [] : [row($t('Start'), choice(s.headStart || '', HEADS, (x) => set({ headStart: x || null }), $t('Start of the line'))), row($t('End'), choice(s.headEnd || '', HEADS, (x) => set({ headEnd: x || null }), $t('End of the line'))), row($t('Caps'), choice(s.cap || '', CAPS, (x) => set({ cap: x || null }), $t('Shape of the line’s ends')))]),
    none || c.only('line', 'ellipse') ? null : row($t('Joins'), choice(s.corner || '', CORNERS, (x) => set({ corner: x || null }), $t('Shape of the line’s corners'))))
}

function image ({ v, one, s, set, only }) {
  if (!only('image')) return null
  return section($t('Image'),
    row($t('Fit'), choice(s.fit || 'cover', [['cover', $t('Fill')], ['contain', $t('Contain')]], (x) => set({ fit: x }), $t('Fit'))),
    row($t('Corners'), num(s.radius || 0, (n) => set({ radius: n }), { min: 0, label: $t('Corner radius') })),
    one ? button($t('Remove background'), async () => { const src = await lookFor(() => withoutBackground(one.src)); if (src) { v.undo.stopCapturing(); set({ src }) } }) : null,
    one ? button($t('Original proportions'), () => { const img = new Image(); img.onload = () => set({ h: Math.round(one.w * img.naturalHeight / img.naturalWidth) }); img.src = one.src }) : null)
}

// Words that run along its outline.
function along (c) {
  const { one, set } = c
  if (!one || !(FILLED.has(one.type) || ['line', 'pen'].includes(one.type))) return null
  return section($t('Text along the outline'),
    el('input', { type: 'text', class: 'insp-text wide', value: one.along || '', placeholder: $t('Type text…'), 'aria-label': $t('Text along the outline'), onchange: (e) => set({ along: e.target.value || null }), onkeydown: (e) => { if (e.key === 'Enter') e.target.blur() } }),
    ...(one.along
      ? [
          row($t('Typeface'), facePicker(one.font || FACE, (x) => set({ font: x }), { class: 'insp-select' })),
          grid(row($t('Size'), num(one.size || 18, (n) => set({ size: n }), { min: 3, label: $t('Text size') })), row($t('Weight'), choice(one.weight || 400, WEIGHTS, (x) => set({ weight: Number(x) }), $t('Weight')))),
          row($t('Color'), color(c, one.ink || INK, (x) => set({ ink: x }), $t('Text color'))),
          row($t('Start'), slide((one.alongAt || 0) * 100, 0, 100, (x) => set({ alongAt: x / 100 }), $t('Where the text starts'))),
          row($t('Offset'), slide((one.alongUp ?? 0.25) * 100, -150, 150, (x) => set({ alongUp: x / 100 }), $t('Distance from the outline'))),
          row($t('Letter spacing'), slide((one.track || 0) * 100, -10, 100, (x) => set({ track: x / 100 }), $t('Letter spacing')))
        ]
      : []))
}

function words (c) {
  const { v, sel, set, only } = c
  const written = sel.filter((s) => TEXT_TYPES.has(s.type) && (s.type === 'text' || s.text))
  if (!sel.length || written.length !== sel.length) return null
  const [t] = written
  return section($t('Text'),
    row($t('Typeface'), facePicker(t.font || FACE, (x) => { v.font = x; set({ font: x }) }, { class: 'insp-select' })),
    grid(row($t('Size'), num(t.size || 18, (n) => { v.textSize = n; set({ size: n }) }, { min: 3, label: v.book ? $t('Text size, in points') : $t('Text size'), per: v.book ? POINT : 1 })),
      row($t('Line spacing'), num(t.leading ?? 1.3, (n) => set({ leading: n }), { min: 0.5, max: 4, step: 0.05, label: $t('Line spacing') }))),
    row($t('Weight'), choice(t.weight || 400, WEIGHTS, (x) => { v.weight = Number(x); set({ weight: Number(x) }) }, $t('Weight'))),
    row($t('Letter spacing'), slide((t.track || 0) * 100, -10, 50, (x) => set({ track: x / 100 }), $t('Letter spacing'))),
    row($t('Align'), choice(t.align || (t.type === 'text' ? 'left' : 'center'), [['left', $t('Left')], ['center', $t('Center')], ['right', $t('Right')]], (x) => set({ align: x }), $t('Align'))),
    only('text') ? row($t('Color'), color(c, t.color, (x) => { v.ink = x; set({ color: x }) }, $t('Text color'))) : row($t('Color'), color(c, t.ink || INK, (x) => set({ ink: x }), $t('Text color'))),
    el('div', { class: 'insp-ticks' }, tick($t('Italic'), t.italic, (on) => set({ italic: on })), tick($t('Underline'), t.under, (on) => set({ under: on })), tick($t('Capitals'), t.caps, (on) => set({ caps: on }))))
}

function effects (c) {
  const { s, set } = c
  if (c.has('frame') || c.has('component')) return null
  const lit = s.shadow > 0 || s.shadowX || s.shadowY
  return section($t('Appearance'),
    row($t('Opacity'), slide((s.opacity ?? 1) * 100, 0, 100, (x) => set({ opacity: x / 100 }), $t('Opacity of the layer'))),
    row($t('Blend mode'), choice(s.blend || 'normal', BLENDS, (x) => set({ blend: x }), $t('Blend mode with the layers below'))),
    row($t('Blur'), slide(s.blur || 0, 0, 60, (x) => set({ blur: x }), $t('Blur'))),
    row($t('Shadow'), slide(s.shadow || 0, 0, 100, (x) => set({ shadow: x, ...(x && s.shadowY == null ? { shadowY: 6 } : {}) }), $t('Shadow'))),
    lit ? grid(row('X', num(s.shadowX || 0, (n) => set({ shadowX: n }), { label: $t('Horizontal shadow offset') })), row('Y', num(s.shadowY || 0, (n) => set({ shadowY: n }), { label: $t('Vertical shadow offset') }))) : null,
    lit ? row($t('Color'), color(c, s.shadowColor || '#000000', (x) => set({ shadowColor: x }), $t('Shadow color'))) : null,
    lit ? row($t('Opacity'), slide((s.shadowStrength ?? 0.3) * 100, 0, 100, (x) => set({ shadowStrength: x / 100 }), $t('Shadow opacity'))) : null)
}

// Shown only where another object is (its matte: design/render.js).
function seenThrough ({ v, one, set }) {
  if (!one || !canMove(one) || CONTAINERS.has(one.type) || one.mask) return null
  const beside = v.shapes.filter((s) => s.id !== one.id && s.parent === one.parent && s.matte !== one.id && canMove(s) && !s.mask)
  if (!beside.length) return null
  return section($t('Opacity mask'),
    row($t('Masked by'), choice(one.matte || '', [['', $t('None')], ...beside.map((s) => [s.id, nameOf(s)])], (x) => set({ matte: x || null }), $t('Masked by'))),
    one.matte ? row($t('Based on'), choice(one.matteHow || 'shape', MATTES, (x) => set({ matteHow: x }), $t('Based on'))) : null)
}

function component ({ v, one, sel, has }) {
  const go = (ids) => { v.selected = new Set(ids); shareSelf(v); render(v) }
  if (one?.type === 'component') return section($t('Component'), el('p', { class: 'insp-note' }, $t('All instances update when it changes.')), button($t('Insert an instance'), () => v.app.placeCopy(v, one)))
  if (one?.type === 'instance') {
    const others = allShapes(v.ydoc).filter((s) => s.type === 'component')
    const from = readShape(v.ydoc, one.ref)
    const texts = from ? childrenOf(allShapes(v.ydoc), from.id).filter((s) => s.text) : []
    return section($t('Component'),
      // (Another one in its place: a button pressed, a card in the dark.)
      others.length > 1 ? row($t('Component'), choice(one.ref, others.map((s) => [s.id, s.name || $t('Component')]), (x) => { const to = others.find((s) => s.id === x); updateShape(v.ydoc, one.id, { ref: x, w: one.w * (to.w / (from?.w || to.w)), h: one.h * (to.h / (from?.h || to.h)) }) }, $t('Component to insert'))) : null,
      el('p', { class: 'insp-note' }, from ? $t('An instance of “{name}”.{hasTextsCount, select, true { Its text can be overridden:} other {}}', { name: from.name || $t('Component'), hasTextsCount: Boolean(texts.length) }) : $t('Its component was deleted.')),
      ...texts.slice(0, 12).map((t) => el('input', { type: 'text', class: 'insp-text', value: one[`say.${t.id}`] ?? '', placeholder: t.text, 'aria-label': $t('Replaces “{text}”', { text: t.text }), onchange: (e) => { if (e.target.value) updateShape(v.ydoc, one.id, { [`say.${t.id}`]: e.target.value }); else v.ydoc.getMap(SHAPES).get(one.id)?.delete(`say.${t.id}`) } })),
      from ? button($t('Go to the component'), () => { showBox(v, from); go([from.id]) }) : null,
      button($t('Detach'), () => go(detachInstance(v.ydoc, one.id)), { disabled: !from, title: $t('Convert this instance to independent shapes') }))
  }
  if (sel.length > 1 && !['frame', 'component', 'instance'].some(has)) return section($t('Component'), button($t('Create component'), () => v.app.toComponent(v, sel)))
  return null
}

// Where a click on it goes, when the design is tried out (design-play.js).
function goes ({ v, one, set }) {
  if (!one || v.book || CONTAINERS.has(one.type)) return null
  const list = frames(v.ydoc).filter((f) => f.id !== one.parent)
  if (!list.length && !one.goes) return null
  return section($t('On click'),
    row($t('Go to'), choice(one.goes || '', [['', $t('None')], ...list.map((f) => [f.id, f.name || $t('Frame')]), ['back', $t('Back')], ...(one.goes && one.goes !== 'back' && !list.some((f) => f.id === one.goes) ? [[one.goes, $t('Deleted frame')]] : [])], (x) => set({ goes: x }), $t('Click destination'))),
    one.goes ? row($t('Transition'), choice(one.comes || 'none', ARRIVES, (x) => set({ comes: x }), $t('Transition type'))) : null,
    one.goes ? button($t('Preview prototype'), () => playDesign(v)) : null)
}

const SECTIONS = [pageSection, storySection, place, arrange, flow, frame, fill, line, image, words, along, aroundSection, effects, seenThrough, modifySection, goes, component]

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
