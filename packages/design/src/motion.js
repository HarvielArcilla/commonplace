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
// shape moved or restyled in the design takes its motion along. What's in
// LOOKS is the exception: that's the thing itself (a color, a blur), over time.
//
// These are plain fields on a shape, so two people changing different ones
// both count:
//   follows      another shape it goes along with, as if joined to it
//   rides, faces a path it can go along ('ride': how far), and whether it
//                turns with it
//   bends        goes through its places in one curve
//   begins, ends when it's there at all (milliseconds)
//   sway, swayTurn, swayPace   wanders by up to so much, so many times a second
//   pivotX, pivotY             what it turns and grows about, 0..1 of its box
//   letters, lettersBy         how its words come in, piece by piece
//   playFrom, playPace         a copy of a component that moves: when it
//                              begins, and how fast it goes
// And on a frame: smear, whether what's fast is blurred, as film does.
// (matte is not about time: see render.js.)

import { $t } from '@commonplace/words'
import { copyMoments, readMoments, removeMoment, removeMoments, setMoment, valueAt } from '@commonplace/core/moments'
import { allShapes, bounds, updateShape } from '@commonplace/whiteboard/model'
import { curvesOf, outlineOf, pointOn } from './path.js'

export const MOTION = 'design.motion'
// How a shape looks, over time: [least, most], or a color.
export const LOOKS = { color: 'color', color2: 'color', stroke: 'color', ink: 'color', strokeWidth: [0, 400], radius: [0, 4000], blur: [0, 200], shadow: [0, 200], shadowX: [-500, 500], shadowY: [-500, 500], fillTurn: [-3600, 3600], track: [-0.2, 2] }
// What can change: [least, most, what it is without], or a color.
export const MOVES = {
  x: [-20000, 20000, 0], y: [-20000, 20000, 0], scale: [0, 20, 1], wide: [-20, 20, 1], tall: [-20, 20, 1], turn: [-3600, 3600, 0], lean: [-85, 85, 0], ride: [0, 1, 0],
  show: [0, 1, 1], draw: [0, 1, 1], from: [0, 1, 0], words: [0, 1, 1], letters: [0, 1, 1],
  ...LOOKS
}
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

// All of what a shape does, earlier or later, and when it's there with it.
export function shiftAll (ydoc, s, by) {
  const own = readMotion(ydoc).get(s.id) || {}
  const first = Math.min(s.begins || Infinity, ...Object.values(own).map((list) => list[0].at))
  by = Math.round(Math.max(by, -(Number.isFinite(first) ? first : 0)))
  if (!by) return
  change(ydoc, () => {
    replaceMoves(ydoc, s.id, own, (at) => at + by)
    if (s.begins || by > 0) updateShape(ydoc, s.id, { begins: (s.begins || 0) + by })
    if (Number.isFinite(s.ends)) updateShape(ydoc, s.id, { ends: s.ends + by })
  })
}
// The other way round in time: it begins as it ended.
export function reverse (ydoc, id) {
  const own = readMotion(ydoc).get(id)
  if (!own) return
  const times = Object.values(own).flat().map((k) => k.at)
  const [a, z] = [Math.min(...times), Math.max(...times)]
  // (How it gets from one to the next belongs to the first of the two.)
  const turned = Object.fromEntries(Object.entries(own).map(([what, list]) => [what, list.map((k, i) => ({ ...k, ease: BACKWARDS[list[i - 1]?.ease] || list[i - 1]?.ease || k.ease }))]))
  change(ydoc, () => replaceMoves(ydoc, id, turned, (at) => a + z - at))
}
const BACKWARDS = { in: 'out', out: 'in' }
function replaceMoves (ydoc, id, own, time) {
  stopMoving(ydoc, id)
  for (const [what, list] of Object.entries(own)) for (const k of list) setMove(ydoc, id, what, time(k.at), k.value, k.ease)
}

// What one shape does, to give to others.
const ALONG = ['bends', 'rides', 'faces', 'begins', 'ends', 'sway', 'swayTurn', 'swayPace', 'letters', 'lettersBy', 'pivotX', 'pivotY']
export const takeMotion = (ydoc, s) => ({ moves: readMotion(ydoc).get(s.id) || {}, along: Object.fromEntries(ALONG.filter((k) => s[k] != null).map((k) => [k, s[k]])) })
export const giveMotion = (ydoc, ids, { moves, along }) => change(ydoc, () => { for (const id of ids) { replaceMoves(ydoc, id, moves, (at) => at); updateShape(ydoc, id, along) } })
// Whether there's anything about a shape for the timeline to tell.
export const hasTime = (s, motion) => motion.has(s.id) || s.begins > 0 || Number.isFinite(s.ends) || s.sway > 0 || s.swayTurn > 0

// ---- matrices ------------------------------------------------------------------------

const ONE = [1, 0, 0, 1, 0, 0]
// a after b.
export const through = (a, b) => [a[0] * b[0] + a[2] * b[1], a[1] * b[0] + a[3] * b[1], a[0] * b[2] + a[2] * b[3], a[1] * b[2] + a[3] * b[3], a[0] * b[4] + a[2] * b[5] + a[4], a[1] * b[4] + a[3] * b[5] + a[5]]
export function back (m, p) {
  const d = m[0] * m[3] - m[1] * m[2]
  if (Math.abs(d) < 1e-9) return null
  const [x, y] = [p.x - m[4], p.y - m[5]]
  return { x: (m[3] * x - m[2] * y) / d, y: (m[0] * y - m[1] * x) / d }
}
const nowOf = (moves, what, t, bends) => (moves?.[what] ? valueAt(moves[what], t, bends) : MOVES[what][2])

// A list of shapes, looked over once: by id, and what each holds.
const scenes = new WeakMap()
function sceneOf (shapes) {
  let scene = scenes.get(shapes)
  if (!scene) {
    const kids = new Map()
    for (const s of shapes) if (s.parent) { if (!kids.has(s.parent)) kids.set(s.parent, []); kids.get(s.parent).push(s) }
    scenes.set(shapes, scene = { byId: new Map(shapes.map((s) => [s.id, s])), kids })
  }
  return scene
}
function inside (scene, id, out = [], deep = 0) {
  for (const s of (deep < 40 && scene.kids.get(id)) || []) { out.push(s); inside(scene, s.id, out, deep + 1) }
  return out
}

// A component and what's in it, as one list (the same one each time).
function wholeOf (scene, id) {
  scene.wholes ||= new Map()
  if (!scene.wholes.has(id)) scene.wholes.set(id, [scene.byId.get(id), ...inside(scene, id), ...[...scene.byId.values()].filter((s) => s.type === 'component' && s.id !== id).flatMap((c) => [c, ...inside(scene, c.id)])])
  return scene.wholes.get(id)
}

// Which shapes are any different at one time than at another: a function of
// a shape's id.
export function stirring (shapes, motion) {
  const scene = sceneOf(shapes)
  const known = new Map()
  const stirs = (id, deep = 0) => {
    if (known.has(id)) return known.get(id)
    const s = scene.byId.get(id)
    if (!s || deep > 40) return false
    known.set(id, false) // (round in a circle: not on account of itself)
    const does = motion.has(id) || s.begins > 0 || Number.isFinite(s.ends) || s.sway > 0 || s.swayTurn > 0 ||
      Boolean(s.parent && stirs(s.parent, deep + 1)) || Boolean(s.follows && stirs(s.follows, deep + 1)) || Boolean(s.matte && stirs(s.matte, deep + 1)) || playsIn(s, deep)
    known.set(id, does)
    return does
  }
  // (What's in a component moves in its copies, though the component itself
  // only sits there.)
  const playsIn = (s, deep) => s.type === 'instance' && inside(scene, s.ref).some((c) => stirs(c.id, deep + 1))
  return Object.assign((id) => stirs(id), { plays: (s) => playsIn(s, 0) })
}

// Whether anything on a frame does: a function of the frame's id.
export function movesOn (shapes, motion) {
  const stirs = stirring(shapes, motion)
  return (frameId) => inside(sceneOf(shapes), frameId).some((s) => stirs(s.id))
}

// ---- where, along a path -------------------------------------------------------------

// How far it is along a path to each of many points on it.
const ways = new WeakMap()
function wayOf (path) {
  let way = ways.get(path)
  if (way) return way
  const points = []
  if (path.type === 'line') points.push([path.x, path.y], [path.x + path.w, path.y + path.h])
  else if (path.type === 'pen' && Array.isArray(path.points)) for (let i = 0; i + 1 < path.points.length; i += 2) points.push([path.x + path.points[i], path.y + path.points[i + 1]])
  else {
    // (Only its first piece: there's no way from one piece to the next.)
    const nodes = outlineOf(path) || []
    const curves = curvesOf(nodes.filter((n) => n.part === nodes[0]?.part), Boolean(path.open))
    curves.forEach(({ c }, n) => { for (let i = n ? 1 : 0; i <= 40; i++) points.push(pointOn(c, i / 40)) })
  }
  const far = [0]
  for (let i = 1; i < points.length; i++) far.push(far[i - 1] + Math.hypot(points[i][0] - points[i - 1][0], points[i][1] - points[i - 1][1]))
  ways.set(path, way = { points, far })
  return way
}
export const canRide = (s) => ['path', 'ellipse', 'rect', 'polygon', 'line', 'pen'].includes(s?.type)
// { x, y, turn (degrees) } so much of the way along (0..1), or null.
export function alongPath (path, part) {
  const { points, far } = wayOf(path)
  const all = far.at(-1)
  if (points.length < 2 || !all) return null
  const want = Math.max(0, Math.min(1, part)) * all
  let [lo, hi] = [0, far.length - 1]
  while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (far[mid] <= want) lo = mid; else hi = mid }
  const [a, b] = [points[lo], points[hi]]
  const k = far[hi] > far[lo] ? (want - far[lo]) / (far[hi] - far[lo]) : 0
  return { x: a[0] + (b[0] - a[0]) * k, y: a[1] + (b[1] - a[1]) * k, turn: (Math.atan2(b[1] - a[1], b[0] - a[0]) * 180) / Math.PI }
}

// Wandering: smooth, never the same way for two shapes, always the same for
// one, and back where it began when the frame ends. -1..1.
function wander (id, what, t, pace, lasts) {
  const rounds = Math.max(1, Math.round((pace * lasts) / 1000))
  const at = (t / lasts) * rounds
  const n = Math.floor(at)
  const k = at - n
  const say = (i) => { let h = 2166136261; for (const c of `${id}${what}${((i % rounds) + rounds) % rounds}`) h = Math.imul(h ^ c.charCodeAt(0), 16777619); h = Math.imul(h ^ (h >>> 15), 0x85ebca6b); return ((h ^ (h >>> 13)) >>> 0) / 2147483648 - 1 }
  const [a, b] = [say(n), say(n + 1)]
  return a + (b - a) * k * k * k * (k * (k * 6 - 15) + 10)
}

// ---- at a moment ---------------------------------------------------------------------

function placeAt (s, moves, t, scene, lasts) {
  let [x, y, k, wide, tall, turn, lean] = ['x', 'y', 'scale', 'wide', 'tall', 'turn', 'lean'].map((w) => nowOf(moves, w, t, (w === 'x' || w === 'y') && s.bends))
  const b = bounds(s)
  const path = s.rides && s.rides !== s.id && moves?.ride && scene.byId.get(s.rides)
  const on = path && alongPath(path, nowOf(moves, 'ride', t))
  if (on) { x += on.x - b.x - b.w / 2; y += on.y - b.y - b.h / 2; if (s.faces) turn += on.turn }
  const pace = Math.max(0.1, Math.min(20, s.swayPace || 1))
  if (s.sway > 0) { x += s.sway * wander(s.id, 'x', t, pace, lasts); y += s.sway * wander(s.id, 'y', t, pace, lasts) }
  if (s.swayTurn > 0) turn += s.swayTurn * wander(s.id, 'r', t, pace, lasts)
  const [kx, ky] = [k * wide, k * tall]
  if (!x && !y && kx === 1 && ky === 1 && !turn && !lean) return ONE
  const [cx, cy] = [b.x + b.w * (Number.isFinite(s.pivotX) ? s.pivotX : 0.5), b.y + b.h * (Number.isFinite(s.pivotY) ? s.pivotY : 0.5)]
  const a = (turn * Math.PI) / 180
  const [c, n, sk] = [Math.cos(a), Math.sin(a), Math.tan((lean * Math.PI) / 180)]
  const m = [c * kx, n * kx, (c * sk - n) * ky, (n * sk + c) * ky]
  return [...m, cx + x - m[0] * cx - m[2] * cy, cy + y - m[1] * cx - m[3] * cy]
}

const there = (s, t) => t >= (s.begins || 0) && !(Number.isFinite(s.ends) && t >= s.ends)
const DEEPEST = 8 // components in components

// What's on a frame as it is t milliseconds in. Shapes that are moved say so:
// moved: { m: a matrix, show }. Those that look different have that written
// over what they are, and `look`, a mark of it: the same mark, the same look.
// drawn, drawnFrom: the part of a line that's drawn; written: how many of its
// letters; arrived: how far its words have come in (0..1); inner: what's in a
// copy of a component, at its own time. A frame or component takes along
// what's in it, and a shape what follows it.
export function movingAt (shapes, motion, frameId, t, deep = 0) {
  const scene = sceneOf(shapes)
  const stirs = scene.stirs?.motion === motion ? scene.stirs.fn : (scene.stirs = { motion, fn: stirring(shapes, motion) }).fn
  const lasts = lastsOf(scene.byId.get(frameId))
  const known = new Map([[frameId, { m: ONE, show: 1 }]])
  const asked = new Set()
  const placeOf = (s) => {
    if (known.has(s.id)) return known.get(s.id)
    if (asked.has(s.id)) return { m: ONE, show: 1 } // (round in a circle)
    asked.add(s.id)
    const holder = s.parent && scene.byId.get(s.parent)
    const up = holder ? placeOf(holder) : null
    let place = null
    if (up) {
      const moves = motion.get(s.id)
      const leader = s.follows && s.follows !== s.id && scene.byId.get(s.follows)
      const base = (leader && leader.parent === s.parent && placeOf(leader)) || up
      const own = placeAt(s, moves, t, scene, lasts)
      place = { m: own === ONE ? base.m : through(base.m, own), show: there(s, t) ? up.show * nowOf(moves, 'show', t) : 0 }
    }
    asked.delete(s.id)
    known.set(s.id, place)
    return place
  }
  return shapes.map((s) => {
    if (s.id === frameId || !stirs(s.id)) return s
    const place = placeOf(s)
    if (!place) return s // (not on this frame)
    const moves = motion.get(s.id)
    const looks = lookAt(s, moves, t)
    const plays = deep < DEEPEST && stirs.plays(s)
    const still = place.m === ONE && place.show === 1
    if (still && !looks && !plays) return s
    const out = still ? { ...s, ...looks } : { ...s, ...looks, moved: place }
    // (The same as ever, but somewhere else: nothing to draw again.)
    if (!looks && !plays) { out.of = s; return out }
    if (plays) {
      const own = ownTime(s, scene.byId.get(s.ref), t)
      out.inner = movingAt(wholeOf(scene, s.ref), motion, s.ref, own, deep + 1).slice(1)
      out.look = `${out.look || ''}@${own}`
    }
    return out
  })
}

// How far what's in a copy of a component ever gets, as it moves: a box on
// the canvas. boxOf: how much room one shape takes.
export function reachOf (copy, shapes, motion, boxOf) {
  const scene = sceneOf(shapes)
  const def = scene.byId.get(copy.ref)
  const [kx, ky] = [copy.w / (def.w || 1), copy.h / (def.h || 1)]
  const whole = wholeOf(scene, copy.ref)
  const mine = new Set(inside(scene, copy.ref).map((s) => s.id))
  const b = boxOf(copy)
  let [x0, y0, x1, y1] = [b.x, b.y, b.x + b.w, b.y + b.h]
  for (let i = 0; i <= LOOKS_IN; i++) {
    for (const s of movingAt(whole, motion, copy.ref, (lastsOf(def) * i) / LOOKS_IN)) {
      if (!mine.has(s.id)) continue
      const box = boxOf(s)
      const m = s.moved?.m || ONE
      for (const [x, y] of [[box.x, box.y], [box.x + box.w, box.y], [box.x, box.y + box.h], [box.x + box.w, box.y + box.h]]) {
        const [px, py] = [copy.x + (m[0] * x + m[2] * y + m[4] - def.x) * kx, copy.y + (m[1] * x + m[3] * y + m[5] - def.y) * ky]
        ;[x0, y0, x1, y1] = [Math.min(x0, px), Math.min(y0, py), Math.max(x1, px), Math.max(y1, py)]
      }
    }
  }
  // (And a little, for between those times.)
  const more = Math.max(x1 - x0, y1 - y0) * 0.03
  return { x: x0 - more, y: y0 - more, w: x1 - x0 + more * 2, h: y1 - y0 + more * 2 }
}
const LOOKS_IN = 40

// How far into its component a copy is.
export function ownTime (s, component, t) {
  const lasts = lastsOf(component)
  const own = (t - (s.playFrom || 0)) * Math.max(0.05, Math.min(20, s.playPace || 1))
  if (own <= 0) return 0
  return Math.round(component?.loops === false ? Math.min(own, lasts) : own % lasts)
}

function lookAt (s, moves, t) {
  if (!moves) return null
  const out = {}
  if (moves.draw) out.drawn = nowOf(moves, 'draw', t)
  if (moves.from) out.drawnFrom = nowOf(moves, 'from', t)
  if (moves.words && s.text) out.written = Math.round(nowOf(moves, 'words', t) * s.text.length)
  if (moves.letters && s.text) out.arrived = nowOf(moves, 'letters', t)
  for (const what of Object.keys(LOOKS)) if (moves[what]) out[what] = valueAt(moves[what], t)
  const list = Object.values(out)
  if (!list.length) return null
  out.look = list.map((x) => (typeof x === 'number' ? Math.round(x * 1000) / 1000 : x)).join('|')
  return out
}

// A shape as large as it ever gets to look, for making room for it.
export function widest (s, moves) {
  if (!moves) return s
  const out = { ...s }
  for (const [what, limits] of Object.entries(LOOKS)) if (limits !== 'color' && moves[what]) out[what] = moves[what].reduce((a, k) => (Math.abs(k.value) > Math.abs(a) ? k.value : a), 0)
  if (moves.letters && s.text) out.room = (s.size || 18) * 1.6
  return out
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
  write: () => ({ words: 0 }),
  letters: () => ({ letters: 0 })
}
export const COMES = [['fade', $t('Fade')], ['rise', $t('Slide up')], ['fall', $t('Drop in')], ['left', $t('Slide from left')], ['right', $t('Slide from right')], ['top', $t('From above')], ['bottom', $t('Slide from bottom')], ['grow', $t('Scale up')], ['pop', $t('Pop')], ['spin', $t('Spin')], ['draw', $t('Draw line')], ['write', $t('Type text')], ['letters', $t('Reveal text')]]
export const GOES = [['fade', $t('Fade')], ['rise', $t('Slide down')], ['fall', $t('Slide up')], ['left', $t('Slide left')], ['right', $t('Slide right')], ['top', $t('Fly up')], ['bottom', $t('Fly down')], ['grow', $t('Scale down')], ['pop', $t('Pop out')], ['spin', $t('Spin')], ['draw', $t('Erase line')], ['write', $t('Delete text')], ['letters', $t('Hide text')]]
export const KEEPS_ON = [['pulse', $t('Pulse')], ['float', $t('Float')], ['swing', $t('Swing')], ['round', $t('Rotate')], ['blink', $t('Blink')]]
const EASE = { pop: 'spring', grow: 'back', write: 'even', letters: 'even', spin: 'out', left: 'out', right: 'out', top: 'out', bottom: 'out', rise: 'out', fall: 'out' }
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
    if ((how === 'write' || how === 'letters') && !s.text) return
    const long = how === 'write' || how === 'letters' ? Math.max(400, Math.min(2500, s.text.length * 45)) : LONG[how] || 500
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
    for (const s of allShapes(ydoc)) if (mine.has(s.id)) for (const k of ['begins', 'ends', 'playFrom']) if (s[k]) updateShape(ydoc, s.id, { [k]: Math.round((s[k] * now) / was) })
  })
}
