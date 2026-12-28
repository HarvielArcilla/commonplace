// Making a design move: the timeline under a frame, with everything on it
// that moves and when; moving things on the canvas at the moment the line is
// at; and playing it. What moves and how is @commonplace/design/motion.
//
// As in commonVideo, whatever can change over time has a diamond by it:
// press it to pin the value where the line is, move the line, change it.

import { $t, decimal } from '@commonplace/words'
import { bounds, readShape, updateShape } from '@commonplace/whiteboard/model'
import { childrenOf, paintOrder, readyShapes } from '@commonplace/design/model'
import { inBook, pagesIn } from '@commonplace/design/book'
import { COMES, GOES, KEEPS_ON, LOOKS, MOVES, canRide, comeIn, giveMotion, goOut, hasTime, keepOn, lastsOf, movingAt, readMotion, removeMove, reverse, setLasts, setMove, shiftAll, shiftMoves, stopMoving, takeMotion } from '@commonplace/design/motion'
import { LETTERS, LETTERS_BY } from '@commonplace/design/render'
import { put, undone } from '@commonplace/core/matrix'
import { valueAt } from '@commonplace/core/moments'
import { hits } from '@commonplace/whiteboard/render'
import { el, svg, openMenu, toast } from './ui.js'
import { icons } from './icons.js'
import { redraw, render, setTool, shareSelf, showBox, svgEl } from './canvas-view.js'
import { button, choice, color, grid, note, num, row, section, tick } from './insp-parts.js'
import { nameOf } from './design-names.js'
import { curveBox, easeOptions, easePicked } from './ease-curve.js'

const lined = (s) => ['line', 'pen'].includes(s.type) || (s.stroke && s.stroke !== 'none')
// (A gradient of more than two colors keeps them itself.)
const painted = (s) => 'color' in s && s.color !== 'none' && s.type !== 'image' && !(s.stops && s.fillStyle)
const PART = { k: 100, min: 0, max: 100 }
// What can change over time, in the order it's listed. k: how many of what's
// shown to one; on: which shapes have it at all; first: always listed (the
// others once they're picked); without: what a shape that doesn't say has.
const PROPS = {
  x: { name: 'X', first: true },
  y: { name: 'Y', first: true },
  scale: { name: $t('Size'), k: 100, min: 0, first: true },
  wide: { name: $t('Width'), k: 100 },
  tall: { name: $t('Height'), k: 100 },
  turn: { name: $t('Rotation'), first: true },
  lean: { name: $t('Skew'), min: -85, max: 85 },
  ride: { name: $t('Position on path'), ...PART, on: (s) => Boolean(s.rides), first: true },
  show: { name: $t('Opacity'), ...PART, first: true },
  from: { name: $t('Trim start'), ...PART, on: lined },
  draw: { name: $t('Trim end'), ...PART, on: lined, first: true },
  words: { name: $t('Typed text'), ...PART, on: (s) => Boolean(s.text) },
  letters: { name: $t('Revealed text'), ...PART, on: (s) => Boolean(s.text) },
  color: { name: $t('Color'), on: painted, first: true },
  color2: { name: $t('Second color'), on: (s) => painted(s) && Boolean(s.color2 && s.fillStyle) },
  fillTurn: { name: $t('Gradient angle'), on: (s) => painted(s) && Boolean(s.color2) && s.fillStyle === 'line', without: 90 },
  stroke: { name: $t('Line color'), on: (s) => Boolean(s.stroke) && s.stroke !== 'none' },
  strokeWidth: { name: $t('Line width'), min: 0, on: (s) => lined(s) && s.type !== 'pen', without: 2 },
  ink: { name: $t('Text color'), on: (s) => Boolean(s.text) && s.type !== 'text', without: '#1f2430' },
  track: { name: $t('Letter spacing'), k: 100, on: (s) => Boolean(s.text), without: 0 },
  radius: { name: $t('Corner radius'), min: 0, on: (s) => ['rect', 'image', 'frame'].includes(s.type), without: 0 },
  blur: { name: $t('Blur'), min: 0, on: (s) => s.type !== 'frame', without: 0 },
  shadow: { name: $t('Shadow'), min: 0, on: (s) => s.type !== 'frame', without: 0 },
  shadowX: { name: $t('Horizontal shadow offset'), on: (s) => s.type !== 'frame', without: 0 },
  shadowY: { name: $t('Vertical shadow offset'), on: (s) => s.type !== 'frame', without: 0 }
}
const STEP = 1000 / 30
const secs = (t) => decimal(t / 1000, 2)

export const canMove = (s) => s && s.type !== 'connector' && !inBook(s)

// (A component has a time of its own, which its copies go by.)
const HOLDS = new Set(['frame', 'component'])

// ---- opening and closing ------------------------------------------------------------------------

export function openMotion (v) {
  const all = v.shapes
  let f = all.find((s) => v.selected.has(s.id))
  while (f && !HOLDS.has(f.type)) f = all.find((s) => s.id === f.parent)
  f ||= pagesIn(all)[0] || all.filter((s) => s.type === 'frame').sort((a, b) => a.y - b.y || a.x - b.x)[0]
  if (!f) { toast($t('Add a frame first. Animations apply to frames.')); return }
  if (v.selected.has(f.id)) v.selected.clear()
  setTool(v, 'select')
  const m = v.motion = { frame: f.id, t: 0, playing: false }
  m.panel = el('section', { class: 'design-motion', 'aria-label': $t('Motion') })
  v.root.append(m.panel)
  v.root.classList.add('moving')
  requestAnimationFrame(() => { if (v.motion === m) showBox(v, v.shapeOf(f.id), 70) })
  render(v)
}
export function closeMotion (v) {
  if (!v.motion) return
  pause(v)
  v.motion.panel.remove()
  v.motion = null
  v.root.classList.remove('moving')
  render(v)
}

// The shapes as they are where the line is.
export function atTheLine (v) {
  const m = v.motion
  if (m.playing && m.base) return movingAt(m.base, m.moves, m.frame, m.t)
  return movingAt(readyShapes(v.ydoc, v.moving, v.measure), readMotion(v.ydoc), m.frame, m.t)
}
const frameNow = (v) => readShape(v.ydoc, v.motion.frame)
const onFrame = (v) => { const on = new Set(childrenOf(v.shapes, v.motion.frame).map((s) => s.id)); return v.shapes.filter((s) => on.has(s.id) && canMove(s)) }

export function seek (v, t) {
  const m = v.motion
  m.t = Math.max(0, Math.min(lastsOf(frameNow(v)), Math.round(t)))
  if (m.playing) { m.began = performance.now() - m.t; return }
  render(v)
}
export function play (v) {
  const m = v.motion
  if (m.playing) return
  const f = frameNow(v)
  const end = lastsOf(f)
  Object.assign(m, { playing: true, base: paintOrder(readyShapes(v.ydoc, undefined, v.measure)), moves: readMotion(v.ydoc) })
  if (m.t >= end - 1) m.t = 0
  m.began = performance.now() - m.t
  v.steady = true
  for (const n of v.nodes.values()) n.of = null
  const tick = () => {
    if (v.motion !== m || !m.playing) return
    if (!v.root.isConnected) { pause(v); return }
    let t = performance.now() - m.began
    if (t >= end) { if (f.loops === false) { m.t = end; pause(v); return } t %= end; m.began = performance.now() - t }
    m.t = t
    redraw(v, movingAt(m.base, m.moves, m.frame, t))
    placeLine(v)
    requestAnimationFrame(tick)
  }
  v.overlay.replaceChildren()
  drawTimeline(v)
  requestAnimationFrame(tick)
}
export function pause (v) {
  const m = v.motion
  if (!m?.playing) return
  Object.assign(m, { playing: false, base: null, t: Math.round(m.t) })
  v.steady = false
  render(v)
}

// ---- on the canvas ----------------------------------------------------------------------------------

// What's under a point, where things are now.
function under (v, p) {
  const list = onFrame(v)
  for (let i = list.length - 1; i >= 0; i--) {
    const s = list[i]
    if (s.locked || s.moved?.show === 0) continue
    const back = s.moved && undone(s.moved.m)
    const at = back ? put(back, [p.x, p.y]) : [p.x, p.y]
    const q = (back || !s.moved) && { x: at[0], y: at[1] }
    if (q && (v.app.pick(v, s, q, list) ?? hits(s, q.x, q.y, 6 / v.cam.k, v.shapeOf))) return s
  }
  return null
}
function now (v, id, what) {
  const list = readMotion(v.ydoc).get(id)?.[what]
  if (!(what in LOOKS)) return list ? valueAt(list, v.motion.t, (what === 'x' || what === 'y') && readShape(v.ydoc, id)?.bends) : MOVES[what][2]
  return list ? valueAt(list, v.motion.t) : v.shapeOf(id)?.[what] ?? PROPS[what].without
}

// A drag puts something elsewhere at this moment, not in the design.
export function motionDown (v, e, p) {
  if (v.motion.playing) pause(v)
  const hit = under(v, p)
  if (!hit) { if (!e.shiftKey) v.selected.clear(); shareSelf(v); render(v); return {} }
  if (e.shiftKey) { v.selected.has(hit.id) ? v.selected.delete(hit.id) : v.selected.add(hit.id) } else if (!v.selected.has(hit.id)) v.selected = new Set([hit.id])
  shareSelf(v)
  render(v)
  const from = [...v.selected].map((id) => ({ id, x: now(v, id, 'x'), y: now(v, id, 'y') }))
  let moved = false
  return {
    move (q, ev) {
      let [dx, dy] = [q.x - p.x, q.y - p.y]
      if (!moved && Math.hypot(dx, dy) * v.cam.k < 3) return
      if (!moved) { moved = true; v.undo.stopCapturing() }
      if (ev.shiftKey) { if (Math.abs(dx) > Math.abs(dy)) dy = 0; else dx = 0 }
      v.ydoc.transact(() => { for (const f of from) { if (dx || f.x) setMove(v.ydoc, f.id, 'x', v.motion.t, Math.round((f.x + dx) * 10) / 10); if (dy || f.y) setMove(v.ydoc, f.id, 'y', v.motion.t, Math.round((f.y + dy) * 10) / 10) } })
    },
    up () { if (moved) v.undo.stopCapturing() }
  }
}
// Outlines where things are now, and the way they go.
export function motionOverlay (v) {
  const m = v.motion
  if (m.playing) return
  const w = 1.5 / v.cam.k
  const moves = readMotion(v.ydoc)
  for (const id of v.selected) {
    const s = v.shapeOf(id)
    if (!s) continue
    const b = s.turn ? s : bounds(s)
    const at = `${s.moved ? `matrix(${s.moved.m.join(' ')})` : ''}${s.turn ? ` rotate(${s.turn} ${s.x + s.w / 2} ${s.y + s.h / 2})` : ''}`
    v.overlay.append(svgEl('rect', { x: b.x, y: b.y, width: b.w, height: b.h, transform: at || null, class: 'sel-outline', 'stroke-width': w }))
    const own = moves.get(id)
    const [xs, ys] = [own?.x || [], own?.y || []]
    const times = [...new Set([...xs, ...ys].map((k) => k.at))].sort((p, q) => p - q)
    if (times.length < 2) continue
    const c = { x: b.x + b.w / 2, y: b.y + b.h / 2 }
    const where = (t) => [c.x + (xs.length ? valueAt(xs, t, s.bends) : 0), c.y + (ys.length ? valueAt(ys, t, s.bends) : 0)]
    const [a, z] = [times[0], times.at(-1)]
    v.overlay.append(svgEl('path', { d: `M${Array.from({ length: 61 }, (_, i) => where(a + ((z - a) * i) / 60).map((n) => Math.round(n * 10) / 10).join(' ')).join('L')}`, class: 'motion-way', 'stroke-width': w }))
    for (const t of times) { const [x, y] = where(t); v.overlay.append(svgEl('circle', { cx: x, cy: y, r: 3.5 / v.cam.k, class: 'motion-pin', 'stroke-width': w })) }
  }
}

export function motionKeys (v, e) {
  const m = v.motion
  if (e.key === ' ') { e.preventDefault(); m.playing ? pause(v) : play(v); return true }
  if (e.key === 'Escape') { if (v.selected.size) { v.selected.clear(); render(v) } else closeMotion(v); return true }
  if (e.key === 'Home' || e.key === 'End') { e.preventDefault(); seek(v, e.key === 'Home' ? 0 : Infinity); return true }
  if (e.key === ',' || e.key === '.') { seek(v, m.t + (e.key === ',' ? -STEP : STEP)); return true }
  if (e.key.startsWith('Arrow') && v.selected.size) {
    e.preventDefault()
    const by = e.shiftKey ? 10 : 1
    const [what, d] = { ArrowLeft: ['x', -by], ArrowRight: ['x', by], ArrowUp: ['y', -by], ArrowDown: ['y', by] }[e.key]
    v.ydoc.transact(() => { for (const id of v.selected) setMove(v.ydoc, id, what, m.t, now(v, id, what) + d) })
    return true
  }
  // (Nothing's taken out of the design from here by a slip of a key.)
  return e.key === 'Delete' || e.key === 'Backspace' || (!e.metaKey && !e.ctrlKey && e.key.length === 1)
}

// ---- the panel: what's picked, where the line is -----------------------------------------------------------

export function motionSection (c) {
  const { v, one, sel } = c
  const m = v.motion
  if (!sel.length) return [note($t('Select an object on the frame. Then choose how it enters, or move the playhead and change or drag the object to add a keyframe there.'))]
  if (!one) return [note($t('{selCount} objects selected. Enter, Exit and Loop animate them one after another.', { selCount: sel.length }))]
  const own = readMotion(v.ydoc).get(one.id) || {}
  const here = (what) => own[what]?.find((k) => Math.abs(k.at - m.t) < STEP / 2)
  const pin = (what) => {
    const at = here(what)
    return el('button', {
      type: 'button',
      class: `video-key${own[what] ? ' on' : ''}${at ? ' here' : ''}`,
      'aria-pressed': String(Boolean(at)),
      title: at ? $t('Remove keyframe') : own[what] ? $t('Add keyframe') : $t('Animate this property: add a keyframe'),
      'aria-label': $t('{NAMES}: {hasAt, select, true {unpin} other {pin}} keyframe at the playhead', { NAMES: PROPS[what].name, hasAt: Boolean(at) }),
      onclick: () => { if (at) removeMove(v.ydoc, one.id, what, at.at); else setMove(v.ydoc, one.id, what, m.t, now(v, one.id, what)) }
    }, '◆')
  }
  const fits = (what) => !PROPS[what].on || PROPS[what].on(one)
  const value = (what) => {
    const { name, k = 1, min, max } = PROPS[what]
    const set = (x) => setMove(v.ydoc, one.id, what, here(what)?.at ?? m.t, x)
    const is = now(v, one.id, what)
    return row(name, el('span', { class: 'motion-value' }, LOOKS[what] === 'color' ? color({ v, colors: [] }, is, set, name) : num(is * k, (n) => set(n / k), { label: name, min, max }), pin(what)))
  }
  const more = Object.keys(PROPS).filter((w) => fits(w) && !PROPS[w].first && !own[w])
  const pins = Object.keys(own).map(here).filter(Boolean)
  const ease = (x) => v.ydoc.transact(() => { for (const [what, list] of Object.entries(own)) { const k = list.find((q) => pins.includes(q)); if (k) setMove(v.ydoc, one.id, what, k.at, k.value, x) } })
  const add = button($t('Add a property…'), () => openMenu(add, more.map((w) => ({ label: PROPS[w].name, onSelect: () => setMove(v.ydoc, one.id, w, m.t, now(v, one.id, w)) })), { label: $t('Add a property') }))
  return [
    section($t('At {secs} s', { secs: secs(m.t) }),
      ...Object.keys(PROPS).filter((w) => own[w] || (PROPS[w].first && fits(w))).map(value),
      more.length ? add : null),
    pins.length ? section($t('Easing to the next keyframe'), row($t('Easing'), choice(pins[0].ease, easeOptions(pins[0].ease), (x) => ease(easePicked(x, pins[0].ease)), $t('Easing'))), curveBox(pins[0].ease, ease)) : null,
    pathSection(c, own),
    timeSection(c),
    one.text && (own.letters || one.letters) ? section($t('Text reveal'),
      row($t('Style'), choice(one.letters || 'rise', LETTERS, (x) => c.set({ letters: x }), $t('Style'))),
      row($t('Animate by'), choice(one.lettersBy || 'letter', LETTERS_BY, (x) => c.set({ lettersBy: x }), $t('Animate by')))) : null,
    note($t('X and Y are distances from the object’s position in the design. Size is a percentage of its original size.'))
  ]
}

// What it goes along with, and along what.
function pathSection ({ v, one, set }, own) {
  const beside = v.shapes.filter((s) => s.id !== one.id && s.parent === one.parent && canMove(s) && !s.mask)
  const pick = (s) => [s.id, nameOf(s)]
  // (Not one that goes along with this one already.)
  const follows = (s) => { for (let i = 0; s?.follows && i < 50; i++) { if (s.follows === one.id) return true; s = v.shapeOf(s.follows) } return false }
  const middle = (k) => num((one[k] ?? 0.5) * 100, (n) => set({ [k]: n / 100 }), { label: k === 'pivotX' ? $t('Anchor point X, in percent') : $t('Anchor point Y, in percent') })
  const paths = beside.filter(canRide)
  return section($t('Motion path and parent'),
    row($t('Parent'), choice(one.follows || '', [['', $t('None')], ...beside.filter((s) => !follows(s)).map(pick)], (x) => set({ follows: x || null }), $t('Moves with this object'))),
    row($t('Path'), choice(one.rides || '', [['', $t('None')], ...paths.map(pick)], (x) => v.ydoc.transact(() => {
      set({ rides: x || null })
      if (x && !own.ride) { setMove(v.ydoc, one.id, 'ride', 0, 0, 'smooth'); setMove(v.ydoc, one.id, 'ride', v.motion.lasts, 1) }
    }), $t('Path to move along'))),
    one.rides ? tick($t('Orient to path'), one.faces, (on) => set({ faces: on })) : null,
    (own.x?.length > 2 || own.y?.length > 2) ? tick($t('Smooth curve through keyframes'), one.bends, (on) => set({ bends: on })) : null,
    grid(row($t('Anchor X'), middle('pivotX')), row($t('Anchor Y'), middle('pivotY'))))
}
// When it's there, and what it does all by itself.
function timeSection ({ v, one, set }) {
  const m = v.motion
  const time = (n, k, label, max) => num(n, (x) => set({ [k]: x }), { min: 0, max, step: 0.1, per: 1000, label })
  const copy = one.type === 'instance' && childrenOf(v.shapes, one.ref).length > 0
  return section($t('Timing'),
    grid(row($t('Start'), time(one.begins || 0, 'begins', $t('Appears at, in seconds'), m.lasts / 1000)),
      row($t('End'), num(one.ends ?? m.lasts, (x) => set({ ends: x >= m.lasts ? null : x }), { min: 0, step: 0.1, per: 1000, label: $t('Disappears at, in seconds') }))),
    copy ? grid(row($t('Plays from'), time(one.playFrom || 0, 'playFrom', $t('When the component’s animation starts, in seconds'))), row($t('Speed'), num((one.playPace || 1) * 100, (n) => set({ playPace: n / 100 }), { min: 5, max: 2000, step: 10, label: $t('Speed, in percent') }))) : null,
    row($t('Wiggle position'), num(one.sway || 0, (n) => set({ sway: n }), { min: 0, label: $t('Wiggle position') })),
    row($t('Wiggle rotation'), num(one.swayTurn || 0, (n) => set({ swayTurn: n }), { min: 0, label: $t('Wiggle rotation') })),
    one.sway || one.swayTurn ? row($t('Wiggles per second'), num(one.swayPace || 1, (n) => set({ swayPace: n }), { min: 0.1, max: 20, step: 0.5, label: $t('Wiggles per second') })) : null)
}

// What was copied from a shape's motion, to paste on others.
let taken = null
function moreMenu (v, anchor) {
  const f = frameNow(v)
  const picked = [...v.selected].map((id) => readShape(v.ydoc, id)).filter(Boolean)
  const moves = readMotion(v.ydoc)
  const own = picked.filter((s) => hasTime(s, moves))
  const change = (fn) => () => { v.undo.stopCapturing(); v.ydoc.transact(fn) }
  openMenu(anchor, [
    { label: $t('Copy animation'), disabled: own.length !== 1, onSelect: () => { taken = takeMotion(v.ydoc, own[0]) } },
    { label: $t('Paste animation'), disabled: !taken || !picked.length, onSelect: change(() => giveMotion(v.ydoc, picked.map((s) => s.id), taken)) },
    { label: $t('Reverse keyframes'), disabled: !own.length, onSelect: change(() => { for (const s of own) reverse(v.ydoc, s.id) }) },
    { label: $t('Remove animation'), disabled: !own.length, danger: true, onSelect: change(() => { for (const s of own) { stopMoving(v.ydoc, s.id); updateShape(v.ydoc, s.id, { begins: null, ends: null, sway: null, swayTurn: null }) } }) },
    { sep: true },
    { label: $t('Motion blur'), hint: $t('Applied when exported and in videos'), checked: Boolean(f.smear), onSelect: () => updateShape(v.ydoc, f.id, { smear: !f.smear }) }
  ], { label: $t('More animation options') })
}

// ---- the timeline -----------------------------------------------------------------------------------------------

const pinTimes = (own) => [...new Set(Object.values(own).flat().map((k) => k.at))].sort((a, b) => a - b)

function placeLine (v) {
  const m = v.motion
  m.line?.style.setProperty('left', `${(m.t / m.lasts) * 100}%`)
  if (m.clock) m.clock.textContent = secs(m.t)
}

export function drawTimeline (v) {
  const m = v.motion
  if (!m) return
  const f = frameNow(v)
  if (!f) { closeMotion(v); return }
  m.lasts = lastsOf(f)
  if (m.t > m.lasts) m.t = m.lasts
  const moves = readMotion(v.ydoc)
  const list = onFrame(v).reverse().filter((s) => hasTime(s, moves) || v.selected.has(s.id))
  const sig = JSON.stringify([m.lasts, f.loops, m.playing, v.writable, [...v.selected], list.map((s) => [s.id, nameOf(s), s.begins, s.ends, moves.get(s.id)])])
  if (m.sig === sig) { placeLine(v); return }
  m.sig = sig
  const ro = !v.writable
  const picked = [...v.selected]
  const press = (label, options, run) => { const b = el('button', { type: 'button', class: 'btn btn-quiet btn-small', disabled: ro || !picked.length || null, title: picked.length ? null : $t('Select an object on the frame first'), onclick: () => openMenu(b, options.map(([how, name]) => ({ label: name, onSelect: () => run(how) })), { label }) }, label); return b }
  const long = num(m.lasts, (n) => setLasts(v.ydoc, m.frame, n, childrenOf(v.shapes, m.frame).map((s) => s.id)), { min: 0.1, max: 120, step: 0.5, per: 1000, label: $t('Duration, in seconds') })
  long.disabled = ro
  m.clock = el('span', { class: 'motion-clock' }, secs(m.t))
  const head = el('div', { class: 'motion-head' },
    el('button', { type: 'button', class: 'tool', title: m.playing ? $t('Pause (Space)') : $t('Play (Space)'), 'aria-label': m.playing ? $t('Pause') : $t('Play'), onclick: () => (m.playing ? pause(v) : play(v)) }, svg(m.playing ? icons.pause : icons.play)),
    m.clock, el('span', { class: 'motion-of' }, $t('of')), long, el('span', { class: 'motion-of' }, $t('seconds')),
    el('label', { class: 'check motion-loops' }, el('input', { type: 'checkbox', checked: f.loops === false ? null : '', disabled: ro || null, onchange: (e) => updateShape(v.ydoc, m.frame, { loops: e.target.checked }) }), $t('Loop')),
    el('span', { class: 'motion-gap' }),
    press($t('animation|Enter'), COMES, (how) => { v.undo.stopCapturing(); comeIn(v.ydoc, m.frame, picked, how, Math.min(m.t, m.lasts - 100)); seek(v, 0); play(v) }),
    press($t('animation|Exit'), GOES, (how) => { v.undo.stopCapturing(); goOut(v.ydoc, m.frame, picked, how); play(v) }),
    press($t('Loop'), KEEPS_ON, (how) => { v.undo.stopCapturing(); keepOn(v.ydoc, m.frame, picked, how); seek(v, 0); play(v) }),
    ro ? null : el('button', { type: 'button', class: 'btn btn-quiet btn-small', onclick: (e) => moreMenu(v, e.currentTarget) }, $t('More')),
    el('span', { class: 'spacer' }),
    ro ? null : el('button', { type: 'button', class: 'tool', title: $t('Undo'), 'aria-label': $t('Undo'), onclick: () => v.undo.undo() }, svg(icons.undo)),
    ro ? null : el('button', { type: 'button', class: 'tool', title: $t('Redo'), 'aria-label': $t('Redo'), onclick: () => v.undo.redo() }, svg(icons.redo)),
    el('button', { type: 'button', class: 'btn btn-small', onclick: () => closeMotion(v) }, $t('Done')))

  const pc = (t) => `${(t / m.lasts) * 100}%`
  const toTime = (e, track) => { const r = track.getBoundingClientRect(); return Math.max(0, Math.min(m.lasts, ((e.clientX - r.left) / r.width) * m.lasts)) }
  // One pin, or all of a shape's at one moment (what: null).
  const pinAt = (s, what, t) => {
    const same = () => Object.entries(moves.get(s.id)).filter(([w]) => !what || w === what).flatMap(([w, l]) => l.filter((k) => k.at === t).map((k) => ({ w, ...k })))
    const b = el('button', {
      type: 'button',
      class: 'motion-diamond',
      style: `left:${pc(t)}`,
      title: `${secs(t)} s`,
      'aria-label': $t('{NAMES} at {secs} seconds', { NAMES: what ? PROPS[what].name : nameOf(s), secs: secs(t) }),
      onpointerdown: (e) => {
        if (e.button) return
        e.preventDefault()
        e.stopPropagation()
        b.setPointerCapture(e.pointerId)
        let to = t
        b.onpointermove = (x) => {
          to = Math.round(toTime(x, b.parentNode) / 10) * 10
          const near = [m.t, 0, m.lasts, ...[...moves.values()].flatMap(pinTimes)].find((q) => q !== t && Math.abs(q - to) < m.lasts * 0.006)
          if (near != null) to = near
          b.style.left = pc(to)
        }
        b.onpointerup = () => { b.onpointermove = b.onpointerup = null; if (to !== t && !ro) { v.undo.stopCapturing(); shiftMoves(v.ydoc, s.id, t, to, what) } else { v.selected = new Set([s.id]); seek(v, t) } }
      },
      onkeydown: (e) => {
        if (ro) return
        if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); e.stopPropagation(); v.ydoc.transact(() => { for (const k of same()) removeMove(v.ydoc, s.id, k.w, t) }) }
        if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') { e.preventDefault(); e.stopPropagation(); shiftMoves(v.ydoc, s.id, t, Math.max(0, t + (e.key === 'ArrowLeft' ? -50 : 50)), what) }
      },
      oncontextmenu: (e) => {
        e.preventDefault()
        if (ro) return
        openMenu(b, [{ heading: $t('Easing') }, ...easeOptions(same()[0]?.ease).map(([ease, name]) => ({ label: name, checked: same()[0]?.ease === ease, onSelect: () => v.ydoc.transact(() => { for (const k of same()) setMove(v.ydoc, s.id, k.w, t, k.value, easePicked(ease, k.ease)) }) })), { sep: true }, { label: $t('Remove'), danger: true, onSelect: () => v.ydoc.transact(() => { for (const k of same()) removeMove(v.ydoc, s.id, k.w, t) }) }], { label: $t('Add') })
      }
    }, '◆')
    return b
  }
  // When it's there, as a bar: its ends are dragged by themselves, the bar
  // with all that it does.
  const barOf = (s) => {
    const [from, to] = [s.begins || 0, Math.min(m.lasts, s.ends ?? m.lasts)]
    const place = (a, z) => { b.style.left = pc(a); b.style.width = pc(Math.max(0, z - a)) }
    const b = el('div', { class: 'motion-bar' }, el('i'), el('i'))
    place(from, to)
    if (ro) return b
    b.onpointerdown = (e) => {
      if (e.button) return
      e.preventDefault()
      b.setPointerCapture(e.pointerId)
      const end = [...b.children].indexOf(e.target) // 0, 1, or the bar itself
      const start = toTime(e, b.parentNode)
      let [by, went] = [0, false]
      b.onpointermove = (x) => {
        by = Math.round((toTime(x, b.parentNode) - start) / 10) * 10
        if (!went && Math.abs(x.clientX - e.clientX) < 3) return
        went = true
        const near = [m.t, 0, m.lasts].map((q) => q - (end === 1 ? to : from)).find((q) => Math.abs(q - by) < m.lasts * 0.006)
        if (near != null) by = near
        if (end === 0) place(Math.max(0, Math.min(to - 10, from + by)), to); else if (end === 1) place(from, Math.max(from + 10, Math.min(m.lasts, to + by))); else place(Math.max(0, from + by), to + (Number.isFinite(s.ends) ? by : 0))
      }
      b.onpointerup = () => {
        b.onpointermove = b.onpointerup = null
        if (!went) { v.selected = new Set([s.id]); shareSelf(v); render(v); return }
        v.undo.stopCapturing()
        const own = readShape(v.ydoc, s.id)
        if (end === 0) updateShape(v.ydoc, s.id, { begins: Math.max(0, Math.min(to - 10, from + by)) || null })
        else if (end === 1) { const z = Math.max(from + 10, to + by); updateShape(v.ydoc, s.id, { ends: z >= m.lasts ? null : z }) } else if (own) shiftAll(v.ydoc, own, by)
        m.sig = null
        render(v)
      }
    }
    return b
  }
  const line = (name, track, cls = '') => el('div', { class: `motion-row ${cls}` }, name, track)
  const track = (s, what, own) => {
    const times = what ? own[what].map((k) => k.at) : pinTimes(own)
    return el('div', { class: 'motion-track' }, what ? null : barOf(s), times.length > 1 ? el('i', { class: 'motion-span', style: `left:${pc(times[0])};width:${pc(times.at(-1) - times[0])}` }) : null, ...times.map((t) => pinAt(s, what, t)))
  }
  const rows = list.flatMap((s) => {
    const own = moves.get(s.id) || {}
    const on = v.selected.has(s.id)
    return [
      line(el('button', { type: 'button', class: 'motion-name', 'aria-pressed': on ? 'true' : null, onclick: (e) => { if (e.shiftKey) v.selected.add(s.id); else v.selected = new Set([s.id]); shareSelf(v); render(v) } }, nameOf(s)), track(s, null, own), on ? 'on' : ''),
      ...(on && picked.length === 1 ? Object.keys(PROPS).filter((w) => own[w]).map((w) => line(el('span', { class: 'motion-what' }, PROPS[w].name), track(s, w, own), 'sub')) : [])
    ]
  })
  const step = [0.1, 0.25, 0.5, 1, 2, 5, 10, 20].find((x) => m.lasts / 1000 / x <= 14) || 30
  const marks = Array.from({ length: Math.floor(m.lasts / 1000 / step + 1e-6) + 1 }, (_, i) => el('span', { style: `left:${pc(i * step * 1000)}` }, `${Math.round(i * step * 100) / 100}`))
  const ruler = el('div', { class: 'motion-ruler', onpointerdown: (e) => { ruler.setPointerCapture(e.pointerId); if (m.playing) pause(v); seek(v, toTime(e, ruler)); ruler.onpointermove = (x) => seek(v, toTime(x, ruler)); ruler.onpointerup = () => { ruler.onpointermove = ruler.onpointerup = null } } }, ...marks)
  m.line = el('i', { class: 'motion-line' })
  const scroll = m.panel.querySelector('.motion-body')?.scrollTop || 0
  const body = el('div', { class: 'motion-body' },
    el('div', { class: 'motion-row motion-top' }, el('span', {}, ''), ruler),
    ...(rows.length ? rows : [el('p', { class: 'motion-none' }, $t('No animation yet. Select an object on the frame, then choose how it enters.'))]),
    el('div', { class: 'motion-over', 'aria-hidden': 'true' }, m.line))
  m.panel.replaceChildren(head, body)
  body.scrollTop = scroll
  placeLine(v)
}
