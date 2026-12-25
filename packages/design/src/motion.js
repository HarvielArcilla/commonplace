// Designs that move: what each shape on a frame does as time goes by, over
// how it's drawn standing still. No DOM code.
//
//   ydoc.getMap('design.motion')  '<shape>.<what>.<at>': [value, ease], as
//     @commonplace/core/moments keeps them; at: whole milliseconds from when
//     the frame begins
//   on a frame: lasts (milliseconds), loops
//
// All of it is on top of where the shape is and how it looks: x and y are how
// far from there, scale and show times what it is, turn added to it. So a
// shape moved or restyled in the design takes its motion along.

import { $t } from '@commonplace/words'
import { copyMoments, readMoments, removeMoment, removeMoments, setMoment, valueAt } from '@commonplace/core/moments'
import { allShapes, bounds, updateShape } from '@commonplace/whiteboard/model'

export const MOTION = 'design.motion'
// What can change: [least, most, what it is without], or a color.
export const MOVES = { x: [-20000, 20000, 0], y: [-20000, 20000, 0], scale: [0, 20, 1], turn: [-3600, 3600, 0], show: [0, 1, 1], draw: [0, 1, 1], words: [0, 1, 1], color: 'color' }
export const LASTS = 3000
export const lastsOf = (frame) => Math.round(Math.max(100, Math.min(120000, Number(frame?.lasts) || LASTS)))

export const readMotion = (ydoc) => readMoments(ydoc.getMap(MOTION), MOVES)
const change = (ydoc, fn) => ydoc.transact(fn)
export const setMove = (ydoc, id, what, at, value, ease = null) => change(ydoc, () => setMoment(ydoc.getMap(MOTION), MOVES, id, what, Math.max(0, Math.round(at)), value, ease))
export const removeMove = (ydoc, id, what, at) => change(ydoc, () => removeMoment(ydoc.getMap(MOTION), id, what, at))
export const stopMoving = (ydoc, id, what = null) => change(ydoc, () => removeMoments(ydoc.getMap(MOTION), id, what))
export const copyMotion = (ydoc, from, to) => copyMoments(ydoc.getMap(MOTION), from, to)
// All that a shape does at one moment, at another instead.
export function shiftMoves (ydoc, id, from, to, only = null) {
  if (from === to) return
  const map = ydoc.getMap(MOTION)
  change(ydoc, () => {
    for (const [k, x] of [...map.entries()]) {
      const [shape, what, at] = k.split('.')
      if (shape !== id || Number(at) !== from || (only && only !== what)) continue
      map.delete(k)
      map.set(`${id}.${what}.${Math.max(0, Math.round(to))}`, x)
    }
  })
}

// ---- at a moment -----------------------------------------------------------------------

const ONE = [1, 0, 0, 1, 0, 0]
// a after b.
export const through = (a, b) => [a[0] * b[0] + a[2] * b[1], a[1] * b[0] + a[3] * b[1], a[0] * b[2] + a[2] * b[3], a[1] * b[2] + a[3] * b[3], a[0] * b[4] + a[2] * b[5] + a[4], a[1] * b[4] + a[3] * b[5] + a[5]]
export function back (m, p) {
  const d = m[0] * m[3] - m[1] * m[2]
  if (Math.abs(d) < 1e-9) return null
  const [x, y] = [p.x - m[4], p.y - m[5]]
  return { x: (m[3] * x - m[2] * y) / d, y: (m[0] * y - m[1] * x) / d }
}
const nowOf = (moves, what, t) => (moves?.[what] ? valueAt(moves[what], t) : MOVES[what][2])

function placeAt (s, moves, t) {
  const [x, y, k, turn] = ['x', 'y', 'scale', 'turn'].map((w) => nowOf(moves, w, t))
  if (!x && !y && k === 1 && !turn) return ONE
  const b = bounds(s)
  const [cx, cy] = [b.x + b.w / 2, b.y + b.h / 2]
  const a = (turn * Math.PI) / 180
  const [c, n] = [Math.cos(a) * k, Math.sin(a) * k]
  return [c, n, -n, c, cx + x - c * cx + n * cy, cy + y - n * cx - c * cy]
}

// What's on a frame as it is t milliseconds in. Shapes that are moved say so:
// moved: { m: a matrix, show }; draw and words how much of a line is drawn
// and of the words written. A frame or component takes along what's in it.
export function movingAt (shapes, motion, frameId, t) {
  if (!motion.size) return shapes
  const byId = new Map(shapes.map((s) => [s.id, s]))
  const known = new Map([[frameId, { m: ONE, show: 1 }]])
  const placeOf = (s, deep = 0) => {
    if (known.has(s.id)) return known.get(s.id)
    const up = s.parent && byId.has(s.parent) && deep < 40 ? placeOf(byId.get(s.parent), deep + 1) : null
    const moves = motion.get(s.id)
    const own = moves ? placeAt(s, moves, t) : ONE
    const place = up && { m: own === ONE ? up.m : through(up.m, own), show: up.show * nowOf(moves, 'show', t) }
    known.set(s.id, place)
    return place
  }
  return shapes.map((s) => {
    if (s.id === frameId) return s
    const place = placeOf(s)
    if (!place) return s // (not on this frame)
    const moves = motion.get(s.id)
    const still = place.m === ONE && place.show === 1
    if (still && !moves) return s
    const out = still ? { ...s } : { ...s, moved: place }
    // (The same as ever, but somewhere else: nothing to draw again.)
    if (!moves || !(moves.draw || moves.words || moves.color)) { out.of = s; return out }
    if (moves?.draw) out.drawn = nowOf(moves, 'draw', t)
    if (moves?.words && s.text) out.written = Math.round(nowOf(moves, 'words', t) * s.text.length)
    if (moves?.color) out.color = valueAt(moves.color, t)
    return out
  })
}

// ---- ready-made moves -----------------------------------------------------------------------------

const AWAY = { left: [-1, 0], right: [1, 0], top: [0, -1], bottom: [0, 1] }
// How far to be clear of the frame on one side.
function off (s, f, side) {
  const b = bounds(s)
  return { left: f.x - b.x - b.w, right: f.x + f.w - b.x, top: f.y - b.y - b.h, bottom: f.y + f.h - b.y }[side]
}
const near = (s) => Math.max(24, Math.min(120, bounds(s).h * 0.5))

// { what: how it is when it's not there }. From these it comes in, and to
// them it goes out.
const GONE = {
  fade: () => ({ show: 0 }),
  rise: (s) => ({ show: 0, y: near(s) }),
  fall: (s) => ({ show: 0, y: -near(s) }),
  ...Object.fromEntries(Object.keys(AWAY).map((side) => [side, (s, f) => ({ [AWAY[side][0] ? 'x' : 'y']: off(s, f, side) })])),
  grow: () => ({ show: 0, scale: 0.6 }),
  pop: () => ({ scale: 0 }),
  spin: () => ({ show: 0, turn: -120, scale: 0.4 }),
  draw: () => ({ draw: 0 }),
  write: () => ({ words: 0 })
}
export const COMES = [['fade', $t('Fade')], ['rise', $t('Slide up')], ['fall', $t('Drop in')], ['left', $t('Slide from left')], ['right', $t('Slide from right')], ['top', $t('From above')], ['bottom', $t('Slide from bottom')], ['grow', $t('Scale up')], ['pop', $t('Pop')], ['spin', $t('Spin')], ['draw', $t('Draw line')], ['write', $t('Type text')]]
export const GOES = [['fade', $t('Fade')], ['rise', $t('Slide down')], ['fall', $t('Slide up')], ['left', $t('Slide left')], ['right', $t('Slide right')], ['top', $t('Fly up')], ['bottom', $t('Fly down')], ['grow', $t('Scale down')], ['pop', $t('Pop out')], ['spin', $t('Spin')], ['draw', $t('Erase line')], ['write', $t('Delete text')]]
export const KEEPS_ON = [['pulse', $t('Pulse')], ['float', $t('Float')], ['swing', $t('Swing')], ['round', $t('Rotate')], ['blink', $t('Blink')]]
const EASE = { pop: 'spring', grow: 'back', write: 'even', spin: 'out', left: 'out', right: 'out', top: 'out', bottom: 'out', rise: 'out', fall: 'out' }
const LONG = { pop: 900, write: 0, draw: 1200, left: 700, right: 700, top: 700, bottom: 700, spin: 700 }

// Shapes come onto a frame, each a little after the one before. at: when the
// first begins.
export function comeIn (ydoc, frameId, ids, how, at = 0) { enter(ydoc, frameId, ids, how, at, true) }
// And go: the last is gone at the frame's end.
export function goOut (ydoc, frameId, ids, how) { enter(ydoc, frameId, ids, how, null, false) }
function enter (ydoc, frameId, ids, how, at, coming) {
  const all = allShapes(ydoc)
  const f = all.find((s) => s.id === frameId)
  const list = all.filter((s) => ids.includes(s.id))
  if (!f || !GONE[how]) return
  const end = lastsOf(f)
  change(ydoc, () => list.forEach((s, i) => {
    if (how === 'write' && !s.text) return
    const long = how === 'write' ? Math.max(400, Math.min(2500, s.text.length * 45)) : LONG[how] || 500
    const [from, to] = coming ? [at + i * 90, at + i * 90 + long] : [Math.max(0, end - long - (list.length - 1 - i) * 90), end - (list.length - 1 - i) * 90]
    for (const [what, value] of Object.entries(GONE[how](s, f))) {
      setMove(ydoc, s.id, what, from, coming ? value : MOVES[what][2], coming ? EASE[how] || 'smooth' : 'in')
      setMove(ydoc, s.id, what, to, coming ? MOVES[what][2] : value)
    }
  }))
}

// Something it goes on doing, all the time the frame shows, ending as it
// began, so a frame that starts over doesn't jump.
export function keepOn (ydoc, frameId, ids, how) {
  const all = allShapes(ydoc)
  const end = lastsOf(all.find((s) => s.id === frameId))
  const waves = (what, values, each) => { const n = Math.max(1, Math.round(end / each)); return Array.from({ length: n * values.length + 1 }, (_, i) => [what, Math.round((end * i) / (n * values.length)), values[i % values.length]]) }
  change(ydoc, () => {
    for (const s of all.filter((x) => ids.includes(x.id))) {
      const moves = { pulse: () => waves('scale', [1, 1.08], 1200), float: () => waves('y', [0, -near(s) * 0.4], 2400), swing: () => waves('turn', [0, 8, 0, -8], 2000), blink: () => waves('show', [1, 0.15], 1000), round: () => [['turn', 0, 0], ['turn', end, 360 * Math.max(1, Math.round(end / 4000))]] }[how]?.() || []
      for (const w of new Set(moves.map(([what]) => what))) removeMoments(ydoc.getMap(MOTION), s.id, w)
      for (const [what, t, value] of moves) setMove(ydoc, s.id, what, t, value, how === 'round' ? 'even' : 'smooth')
    }
  })
}

// A frame made longer or shorter; with: its motion stretched to match.
export function setLasts (ydoc, frameId, lasts, ids = null) {
  const f = allShapes(ydoc).find((s) => s.id === frameId)
  if (!f) return
  const [was, now] = [lastsOf(f), lastsOf({ lasts })]
  change(ydoc, () => {
    updateShape(ydoc, frameId, { lasts: now })
    if (!ids || was === now) return
    const map = ydoc.getMap(MOTION)
    const mine = new Set(ids)
    const moved = [...map.entries()].filter(([k]) => mine.has(k.split('.')[0]))
    for (const [k] of moved) map.delete(k)
    for (const [k, x] of moved) { const [id, what, at] = k.split('.'); map.set(`${id}.${what}.${Math.round((Number(at) * now) / was)}`, x) }
  })
}
