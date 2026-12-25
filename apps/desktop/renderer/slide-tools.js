// commonSlides' menus and handles for boxes: adding shapes and lines,
// borders, groups, turning, moving a line by its ends, and copying how one
// box looks to another.

import { $t } from '@commonplace/words'
import { addLine, addShape, groupElements, ungroupElements, updateElement } from '@commonplace/slides/model'
import { isLine, LINES, PATHS, SHAPES } from '@commonplace/slides/shapes'
import { closeMenu, el, openMenu, toast } from './ui.js'
import { swatchMenu } from './toolbar.js'

// ---- shapes and lines ----------------------------------------------------------------

const DRAWN = { rect: 'M0 100H1000V900H0Z', round: 'M250 100H750Q1000 100 1000 350V650Q1000 900 750 900H250Q0 900 0 650V350Q0 100 250 100Z', ellipse: 'M0 500A500 500 0 1 1 1000 500A500 500 0 1 1 0 500Z' }
const head = '<path d="M1000 1000L720 900L900 720Z" fill="currentColor"/>'
const elbow = '<path d="M1000 1000L800 880V1120Z" fill="currentColor"/>'
const tail = '<path d="M0 0L280 100L100 280Z" fill="currentColor"/>'
const picture = (x) => `<svg viewBox="-60 -60 1120 1120" width="16" height="16" fill="none" stroke="currentColor" stroke-width="80" stroke-linejoin="round"><path d="${DRAWN[x.shape] || PATHS[x.shape]}"/>${['end', 'both'].includes(x.ends) ? (x.shape === 'line' ? head : elbow) : ''}${x.ends === 'both' ? tail : ''}</svg>`

// add(id): what to do with one that's been added.
export function shapeMenu (v, anchor, add) {
  const grid = (list, make) => el('div', { class: 'shape-grid' }, ...list.map((x) => { const b = el('button', { type: 'button', class: 'shape-btn', title: x.name, 'aria-label': x.name, onclick: () => { closeMenu(); add(make(x)) } }); b.innerHTML = picture(x); return b }))
  openMenu(anchor, [
    { custom: grid(SHAPES, ({ shape, w, h }) => addShape(v.ydoc, v.slideId, { shape, ...(w ? { w } : {}), ...(h ? { h } : {}) })) },
    { sep: true },
    { custom: grid(LINES, ({ shape, ends, h }) => addLine(v.ydoc, v.slideId, { shape, ends, h })) }
  ], { label: $t('Shape') })
}

const WIDTHS = [1, 2, 3, 4, 6, 8]
const ENDS = [[null, $t('No arrowheads')], ['end', $t('Arrow at the end')], ['start', $t('Arrow at the start')], ['both', $t('Arrows at both ends')]]

// A shape's border, or how a line is drawn.
export function borderMenu (v, anchor, list, colors) {
  const shapes = list.filter((e) => e.type === 'shape')
  if (!shapes.length) { toast($t('Select a shape or a line first.')); return }
  const [s] = shapes
  const lines = shapes.every((e) => isLine(e.shape) || e.ends)
  const set = (patch) => v.ydoc.transact(() => { for (const e of shapes) updateElement(v.ydoc, v.slideId, e.id, patch(e)) })
  openMenu(anchor, [
    { label: $t('Color…'), onSelect: () => swatchMenu(anchor, $t('Border color'), colors, (stroke) => set((e) => ({ stroke, strokeW: e.strokeW || 2 })), lines ? null : () => set(() => ({ stroke: null })), $t('No border')) },
    { heading: $t('Thickness') },
    ...WIDTHS.map((n) => ({ label: $t('{n} px', { n }), checked: Boolean(s.stroke) && Math.round(s.strokeW || 1) === n, onSelect: () => set((e) => ({ strokeW: n, stroke: e.stroke || '#1f2430' })) })),
    ...(lines ? [{ heading: $t('Arrowheads') }, ...ENDS.map(([ends, label]) => ({ label, checked: (s.ends || null) === ends, onSelect: () => set(() => ({ ends })) }))] : [])
  ], { label: lines ? $t('Line') : $t('Border') })
}

// ---- groups --------------------------------------------------------------------------------

export function groupItems (v, list) {
  const grouped = list.some((e) => e.group)
  const one = grouped && list.every((e) => e.group === list[0].group)
  return [
    list.length > 1 && !one ? { label: $t('Group'), hint: 'Ctrl G', onSelect: () => groupElements(v.ydoc, v.slideId, list.map((e) => e.id)) } : null,
    grouped ? { label: $t('Ungroup'), hint: 'Ctrl Shift G', onSelect: () => ungroupElements(v.ydoc, v.slideId, list.map((e) => e.id)) } : null
  ].filter(Boolean)
}

// ---- turning, and a line's ends ---------------------------------------------------------------

const follow = (move, done) => {
  const up = () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); done() }
  window.addEventListener('pointermove', move)
  window.addEventListener('pointerup', up)
}

// By the handle above a box: every 15 degrees with Shift, and level ones
// hold on. at(event): where that is on the slide.
export function turn (v, e, box, at) {
  const mid = { x: box.x + box.w / 2, y: box.y + box.h / 2 }
  let rot = box.rot || 0
  follow((ev) => {
    const p = at(ev)
    const a = (Math.atan2(p.x - mid.x, mid.y - p.y) * 180 / Math.PI + 360) % 360
    const near = Math.round(a / 90) * 90
    rot = (ev.shiftKey ? Math.round(a / 15) * 15 : !ev.altKey && Math.abs(a - near) < 4 ? near : Math.round(a)) % 360
    v.boxes.get(box.id).node.style.transform = rot ? `rotate(${rot}deg)` : ''
  }, () => { if (rot !== (box.rot || 0)) updateElement(v.ydoc, v.slideId, box.id, { rot: rot || null }) })
}

// Where a line starts and ends.
export const endsOf = (e) => {
  const [h, u] = ['h', 'v'].map((k) => Boolean(e.flip?.includes(k)))
  return { start: { x: h ? e.x + e.w : e.x, y: u ? e.y + e.h : e.y }, end: { x: h ? e.x : e.x + e.w, y: u ? e.y : e.y + e.h } }
}
export const lineBetween = (a, b) => ({ x: Math.round(Math.min(a.x, b.x)), y: Math.round(Math.min(a.y, b.y)), w: Math.max(1, Math.round(Math.abs(a.x - b.x))), h: Math.max(1, Math.round(Math.abs(a.y - b.y))), flip: `${b.x < a.x ? 'h' : ''}${b.y < a.y ? 'v' : ''}` || null })

// By one of its ends; level, upright or slanting halfway with Shift.
export function pullEnd (v, e, line, which, at) {
  const ends = endsOf(line)
  const other = ends[which === 'start' ? 'end' : 'start']
  let next = null
  follow((ev) => {
    const p = at(ev)
    const [dx, dy] = [p.x - other.x, p.y - other.y]
    if (ev.shiftKey) { const a = Math.round(Math.atan2(dy, dx) / (Math.PI / 4)) * Math.PI / 4; const d = Math.hypot(dx, dy); p.x = other.x + Math.cos(a) * d; p.y = other.y + Math.sin(a) * d } else if (!ev.altKey) { if (Math.abs(dy) < 5) p.y = other.y; if (Math.abs(dx) < 5) p.x = other.x }
    next = which === 'start' ? lineBetween(p, other) : lineBetween(other, p)
    v.redraw({ ...line, ...next })
  }, () => { if (next) updateElement(v.ydoc, v.slideId, line.id, next) })
}

// ---- copying how a box looks ---------------------------------------------------------------------

const LOOKS = ['fill', 'stroke', 'strokeW', 'size', 'align', 'valign', 'color', 'bold']

export function brush (v, box, changed) {
  if (v.brush) { v.brush = null; changed(); return }
  if (!box) { toast($t('Select a box first.')); return }
  v.brush = Object.fromEntries(LOOKS.map((k) => [k, box[k] ?? null]))
  v.brushFrom = box.type
  changed()
  toast($t('Select the box to format.'))
}
// Puts it on another box. (A text box has no fill or border to take.)
export function applyBrush (v, box) {
  const look = v.brush
  v.brush = null
  const keep = ['shape', 'text'].includes(box.type) ? LOOKS.filter((k) => box.type === 'shape' && v.brushFrom === 'shape' ? true : !['fill', 'stroke', 'strokeW'].includes(k)) : []
  if (keep.length) updateElement(v.ydoc, v.slideId, box.id, Object.fromEntries(keep.map((k) => [k, look[k]])))
}
