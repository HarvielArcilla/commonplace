// commonVideo: edits to a video, kept in the video's own file as shared
// values, never in the video. The upload stays as it came; what plays is
// the upload with these applied, and saving makes a new video. No DOM code.
//
// Times are whole microseconds, so two edits never disagree about a frame.
//
//   ydoc.getMap('video.clips')   '<id>.<field>': value. In order, one after
//                                another. The video itself is the clip
//                                'first', there without being written.
//     order     a number; between two others to go between them
//     source    '' for this video, or the file it's from
//     kind      'video' or 'picture'      name      what it's called
//     in, out   the part used             speed     0.25 to 4
//     volume    0 to 2                    fill      fills the frame, cut off
//     fadeIn, fadeOut   from and to black and silence
//     dissolve  how long it overlaps the one before
//     camera    '' or where it goes: 'in', 'out', 'left', 'right', 'up',
//               'down'; reach (how close, 1.05 to 4); aimX, aimY (the place
//               it closes on, 0..1); legFrom, legTo (which part of the move
//               this clip is, for one that was cut)
//     how       what the overlap looks like: one of TRANSITIONS
//     x, y, size, turn, opacity   where it is in the frame, when it doesn't
//               just fill it: its middle (0..1), times its usual size, degrees
//     hold      a moment of its source that stands still for all of it
//     bass, treble (-1..1), rumble (true: the lowest rumble is cut)
//     steady, steadyBy   how smoothly it goes, and by what: paths.js
//     cut, cutBy         without its background, and by what: cutout.js
//   ydoc.getMap('video.over')    '<id>.<field>': what's over the clips, placed
//                                by time: start, kind ('video', 'picture',
//                                'design', or 'grade', which changes all
//                                that's under it), plain (a design: with its
//                                own background),
//                                blend, lane (which is over which), and a
//                                clip's fields but its order and dissolve
//   ydoc.getMap('video.drawings') id -> { file, frame, name, at, w, h, lasts,
//                                bytes }: a frame of a design as it was when
//                                it was put here (@commonplace/design/still).
//                                What shows it has the source 'design:<id>'
//   ydoc.getMap('video.keys')    values that change over time: keys.js
//   ydoc.getMap('video.cutouts') what a clip is of, without the rest: cutout.js
//   ydoc.getMap('video.paths')   where things in it go: paths.js. An overlay
//                                or a title can go along with one (follows)
//   ydoc.getMap('video.titles')  '<id>.<field>': text, start, end, x, y (its
//                                middle, 0..1), size (of the height), color,
//                                font, weight, align, plate, outline, shadow,
//                                turn, opacity, comes (how it comes and goes)
//   ydoc.getMap('video.sound')   '<id>.<field>': source, name, start, in,
//                                out, volume, fadeIn, fadeOut, duck (how
//                                much quieter while someone talks, 0..1)
//   ydoc.getMap('video.captions') '<id>': { text, start, end }
//   ydoc.getMap('video.frame')   shape ('own', or any: '16:9', '2.39:1'), size (SIZES),
//                                captionSize, captionPlate, captionTop
//
// Each field stands alone, so two people changing different things about a
// clip never collide, and nobody has to write a clip down first. A clip's
// color, curve and crop are commonPhotos' edits, under its id (lookOf).

import { $t } from '@commonplace/words'
import { newId } from '@commonplace/core/ids'
import { gather, put, drop, between } from '@commonplace/core/fields'
import { CROP, ADJUST, CURVE, EFFECTS, LAYERS, STROKES, BLENDS, isEdited as isGraded } from '@commonplace/photos/model'
import { ratioOf } from '@commonplace/photos/crop'
import { GRADE } from '@commonplace/photos/grade'
import { lettersIn } from '@commonplace/type'
import { CUTOUTS } from './cutout.js'
import { PATHS } from './paths.js'
import { KEYS, readKeys, copyKeys, removeKeys, nowOf, MOVES } from './keys.js'

export * from './keys.js'

export const CLIPS = 'video.clips'
export const TITLES = 'video.titles'
export const OVER = 'video.over'
export const SOUND = 'video.sound'
export const FRAME = 'video.frame'
export const CAPTIONS = 'video.captions'
export const DRAWINGS = 'video.drawings'
export const CAMERAS = ['', 'in', 'out', 'left', 'right', 'up', 'down']
export const SECOND = 1e6
export const FIRST = 'first'
export const TRANSITIONS = [['dissolve', $t('Dissolve')], ['black', $t('Dip to black')], ['white', $t('Dip to white')], ['wipe-left', $t('Wipe left')], ['wipe-right', $t('Wipe right')], ['wipe-down', $t('Wipe down')], ['slide', $t('Slide over')], ['push', $t('Push')], ['zoom', $t('Zoom in')], ['blur', $t('Blur')]]
export const COMINGS = [['fade', $t('Fade')], ['rise', $t('Slide up')], ['slide', $t('Slide in')], ['type', $t('Typewriter')], ['none', $t('Instant')]]
export const SPEEDS = [0.25, 0.5, 0.75, 1, 1.25, 1.5, 2, 4]
// How large the finished video is at most, by its shorter side (0: as filmed).
export const SIZES = [0, 2160, 1440, 1080, 720]
const SHORTEST = SECOND / 10
const TINTS = [CROP, ADJUST, CURVE, GRADE, EFFECTS, LAYERS]

const clamp = (n, lo, hi) => Math.max(lo, Math.min(hi, n))
const num = (x, or, lo = -Infinity, hi = Infinity) => clamp(Number.isFinite(x) ? x : or, lo, hi)
const us = (x, or = 0) => Math.round(num(x, or, 0))

// ---- reading ------------------------------------------------------------------------------

const readFades = (f, length) => {
  const fadeIn = Math.min(us(f.fadeIn), length)
  return { fadeIn, fadeOut: Math.min(us(f.fadeOut), length - fadeIn) }
}

// What it goes along with (place.js).
const following = (f) => ({ follows: typeof f.follows === 'string' ? f.follows : null, followX: num(f.followX, 0.5), followY: num(f.followY, 0.5), followK: num(f.followK, 0, 0), followTurn: num(f.followTurn, 0), followSize: f.followSize !== false, followSpin: f.followSpin === true })

// What a clip and an overlay have alike. f: its fields.
const pictureOf = (f) => ({
  source: typeof f.source === 'string' ? f.source : '',
  name: String(f.name || ''),
  speed: num(f.speed, 1, 0.1, 8),
  fill: Boolean(f.fill),
  hold: Number.isFinite(f.hold) ? us(f.hold) : null,
  bass: num(f.bass, 0, -1, 1),
  treble: num(f.treble, 0, -1, 1),
  rumble: Boolean(f.rumble),
  steady: num(f.steady, 0, 0, 100),
  steadyBy: typeof f.steadyBy === 'string' ? f.steadyBy : null,
  cut: Boolean(f.cut),
  cutBy: typeof f.cutBy === 'string' ? f.cutBy : null,
  ...following(f),
  ...Object.fromEntries(Object.entries(MOVES).map(([k, [lo, hi, or]]) => [k, num(f[k], or, lo, hi)]))
})

// The clips in order, each with where it is: start and end. duration: how
// long the video itself is.
export function readClips (ydoc, duration) {
  const all = gather(ydoc.getMap(CLIPS))
  const keys = readKeys(ydoc)
  if (!all.has(FIRST)) all.set(FIRST, {})
  const one = ([id, f]) => {
    const start = us(f.in)
    const end = Math.max(start + 1, us(f.out, duration))
    return {
      id,
      order: num(f.order, 0),
      ...pictureOf(f),
      kind: f.kind === 'picture' ? 'picture' : 'video',
      in: start,
      out: (id === FIRST || !f.source) && !Number.isFinite(f.hold) ? Math.max(1, Math.min(end, duration)) : end,
      keys: keys.get(id) || null,
      dissolve: us(f.dissolve),
      how: TRANSITIONS.some(([t]) => t === f.how) ? f.how : 'dissolve',
      camera: CAMERAS.includes(f.camera) ? f.camera : '',
      reach: num(f.reach, 1.3, 1.05, 4),
      aimX: num(f.aimX, 0.5, 0, 1),
      aimY: num(f.aimY, 0.5, 0, 1),
      legFrom: num(f.legFrom, 0, 0, 1),
      legTo: num(f.legTo, 1, 0, 1),
      fades: f
    }
  }
  // (Someone may still be changing a clip another person took out: what's
  // left of it has no place, so it isn't one.)
  let clips = [...all].filter(([id, f]) => (id === FIRST ? !f.gone : Number.isFinite(f.order))).map(one)
  if (!clips.length) clips = [one([FIRST, {}])]
  clips.sort((a, b) => a.order - b.order || (a.id < b.id ? -1 : 1))
  let at = 0
  let before = 0
  for (const c of clips) {
    if (c.in >= c.out) c.in = Math.max(0, c.out - SHORTEST)
    const length = Math.max(1, Math.round((c.out - c.in) / c.speed))
    c.dissolve = Math.min(c.dissolve, Math.floor(before / 2), Math.floor(length / 2))
    c.start = at - c.dissolve
    c.end = c.start + length
    Object.assign(c, readFades(c.fades, length))
    delete c.fades
    at = c.end
    before = length
  }
  return clips
}

export const lengthOf = (clips) => clips.at(-1).end

// What's over the clips, the lowest first.
export function readOvers (ydoc) {
  const keys = readKeys(ydoc)
  return [...gather(ydoc.getMap(OVER), 'start')].filter(([, f]) => Number.isFinite(f.start) && (f.kind === 'grade' || typeof f.source === 'string')).map(([id, f]) => {
    const p = pictureOf(f)
    const [start, from] = [us(f.start), us(f.in)]
    const out = Math.max(from + SHORTEST, us(f.out))
    const length = Math.max(1, Math.round((out - from) / p.speed))
    return {
      ...p,
      id,
      over: true,
      kind: ['picture', 'grade', 'design'].includes(f.kind) ? f.kind : 'video',
      plain: f.plain === true,
      lane: num(f.lane, 0),
      blend: BLENDS.some(([b]) => b === f.blend) ? f.blend : 'normal',
      start,
      in: from,
      out,
      end: start + length,
      dissolve: 0,
      camera: '',
      keys: keys.get(id) || null,
      ...readFades(f, length)
    }
  }).sort((a, b) => a.lane - b.lane || a.start - b.start || (a.id < b.id ? -1 : 1))
}

export function readTitles (ydoc) {
  const keys = readKeys(ydoc)
  return [...gather(ydoc.getMap(TITLES))].filter(([, f]) => Number.isFinite(f.start)).map(([id, f]) => {
    const start = us(f.start)
    return {
      id,
      text: String(f.text ?? ''),
      start,
      end: Math.max(start + SHORTEST, us(f.end)),
      x: num(f.x, 0.5, -0.5, 1.5),
      y: num(f.y, 0.5, -0.5, 1.5),
      size: num(f.size, 0.09, 0.02, 0.5),
      color: /^#[0-9a-f]{6}$/i.test(f.color) ? f.color : '#ffffff',
      font: lettersIn(f.font || 'serif'),
      weight: [300, 400, 600, 700, 900].includes(f.weight) ? f.weight : 600,
      align: ['left', 'right'].includes(f.align) ? f.align : 'center',
      plate: Boolean(f.plate),
      outline: num(f.outline, 0, 0, 1),
      shadow: num(f.shadow, 0.6, 0, 1),
      turn: num(f.turn, 0, -180, 180),
      opacity: num(f.opacity, 1, 0, 1),
      comes: COMINGS.some(([c]) => c === f.comes) ? f.comes : 'fade',
      ...following(f),
      keys: keys.get(id) || null
    }
  }).sort((a, b) => a.start - b.start || (a.id < b.id ? -1 : 1))
}

export function readSounds (ydoc) {
  return [...gather(ydoc.getMap(SOUND))].filter(([, f]) => Number.isFinite(f.start) && typeof f.source === 'string').map(([id, f]) => {
    const [start, from] = [us(f.start), us(f.in)]
    const out = Math.max(from + SHORTEST, us(f.out))
    return { id, source: f.source, name: String(f.name || ''), kind: 'sound', start, in: from, out, end: start + out - from, speed: 1, dissolve: 0, volume: num(f.volume, 1, 0, 2), duck: num(f.duck, 0, 0, 1), bass: num(f.bass, 0, -1, 1), treble: num(f.treble, 0, -1, 1), rumble: Boolean(f.rumble), ...readFades(f, out - from) }
  }).sort((a, b) => a.start - b.start || (a.id < b.id ? -1 : 1))
}

export function readFrame (ydoc) {
  const m = ydoc.getMap(FRAME)
  return { shape: ratioOf(m.get('shape')) ? m.get('shape') : 'own', size: SIZES.includes(m.get('size')) ? m.get('size') : 0 }
}

// Words over the picture as they're said, in order.
export function readCaptions (ydoc) {
  return [...ydoc.getMap(CAPTIONS)].filter(([, c]) => c && Number.isFinite(c.start)).map(([id, c]) => {
    const start = us(c.start)
    return { id, text: String(c.text ?? ''), start, end: Math.max(start + SHORTEST, us(c.end)) }
  }).sort((a, b) => a.start - b.start || (a.id < b.id ? -1 : 1))
}

export function readCaptionLook (ydoc) {
  const m = ydoc.getMap(FRAME)
  return { size: num(m.get('captionSize'), 0.05, 0.02, 0.15), plate: m.get('captionPlate') !== false, top: Boolean(m.get('captionTop')) }
}

// The finished picture's size, from the first clip's.
export function frameSize ({ shape, size }, width, height) {
  let [w, h] = [width, height]
  if (shape !== 'own') {
    const ratio = ratioOf(shape)
    const short = Math.min(width, height)
    ;[w, h] = ratio >= 1 ? [short * ratio, short] : [short, short / ratio]
    // (Wider than it was filmed: as wide as it was, and less high.)
    if (width >= height && w > width) [w, h] = [width, width / ratio]
    else if (height > width && h > height) [w, h] = [height * ratio, height]
  }
  const k = size ? Math.min(1, size / Math.min(w, h)) : 1
  // (Video comes in even sizes.)
  const even = (n) => Math.max(2, Math.round((n * k) / 2) * 2)
  return { width: even(w), height: even(h) }
}

// Whether anything's been changed.
export function isEdited (ydoc) {
  if ([CLIPS, OVER, TITLES, SOUND, CAPTIONS, KEYS].some((name) => ydoc.getMap(name).size)) return true
  const { shape } = readFrame(ydoc)
  return shape !== 'own' || isGraded(lookOf(ydoc, FIRST))
}

// ---- what's on at a moment ------------------------------------------------------------------

const ramp = (x, length) => (length > 0 ? clamp(x / length, 0, 1) : 1)

// The clips showing at t, bottom first: where in what it's from (from), where
// in the clip itself (into, which goes on while it stands still), how much of
// it shows over the one below, and how far it is from black.
export function showingAt (clips, t) {
  const at = clamp(t, 0, lengthOf(clips) - 1)
  return clips.filter((c) => at >= c.start && at < c.end).map((c) => ({
    clip: c,
    from: c.hold ?? c.in + Math.round((at - c.start) * c.speed),
    into: c.in + Math.round((at - c.start) * c.speed),
    over: ramp(at - c.start, c.dissolve),
    light: Math.min(ramp(at - c.start, c.fadeIn), ramp(c.end - at, c.fadeOut))
  }))
}

// The part of a clip's picture the camera has at t: { x, y, w } from its top
// left, of its width (and as much of its height).
export function viewAt (c, t) {
  if (!c.camera) return { x: 0, y: 0, w: 1 }
  const leg = c.legFrom + (c.legTo - c.legFrom) * clamp((t - c.start) / (c.end - c.start), 0, 1)
  const p = leg * leg * (3 - 2 * leg)
  if (c.camera === 'in' || c.camera === 'out') {
    // (Each moment closer by the same share, which looks steady. The place
    // it closes on stays where it is.)
    const w = 1 / c.reach ** (c.camera === 'in' ? p : 1 - p)
    return { x: c.aimX * (1 - w), y: c.aimY * (1 - w), w }
  }
  const w = 1 / c.reach
  const along = (c.camera === 'right' || c.camera === 'down' ? p : 1 - p) * (1 - w)
  return c.camera === 'left' || c.camera === 'right' ? { x: along, y: c.aimY * (1 - w), w } : { x: c.aimX * (1 - w), y: along, w }
}

// How loud a clip or a sound is at t. next: the clip after it, which it
// gives way to while they dissolve. talk(t): how much someone's talking
// (talk.js), for a sound that's quieter then.
export function loudnessAt (item, t, next = null, talk = null) {
  if (t < item.start || t >= item.end) return 0
  const giving = next?.dissolve ? ramp(item.end - t, next.dissolve) : 1
  return nowOf(item, 'volume', t) * Math.min(ramp(t - item.start, item.fadeIn), ramp(item.end - t, item.fadeOut)) * ramp(t - item.start, item.dissolve) * giving * (item.duck && talk ? 1 - item.duck * talk(t) : 1)
}

// ---- a clip's color and crop ------------------------------------------------------------------

// A clip's look, for everything in commonPhotos that takes a photo's file.
export const lookOf = (ydoc, id) => ({
  getMap: (name) => ydoc.getMap(`${name}/${id}`),
  getArray: (name) => ydoc.getArray(`${name}/${id}`),
  transact: (fn, origin) => ydoc.transact(fn, origin)
})

// (Everything of a clip's look that can change, for undoing.)
export const lookParts = (ydoc, id) => [...TINTS.map((name) => lookOf(ydoc, id).getMap(name)), lookOf(ydoc, id).getArray(STROKES)]

export function copyLook (ydoc, from, to, { crop = true } = {}) {
  ydoc.transact(() => {
    for (const name of TINTS) {
      if (name === CROP && !crop) continue
      const [a, b] = [lookOf(ydoc, from).getMap(name), lookOf(ydoc, to).getMap(name)]
      for (const k of [...b.keys()]) if (!a.has(k)) b.delete(k)
      for (const [k, x] of a.entries()) b.set(k, x)
    }
    const [a, b] = [lookOf(ydoc, from).getArray(STROKES), lookOf(ydoc, to).getArray(STROKES)]
    if (b.length) b.delete(0, b.length)
    if (a.length) b.push(a.toArray())
  })
}

const dropLook = (ydoc, id) => { for (const name of TINTS) { const m = lookOf(ydoc, id).getMap(name); for (const k of [...m.keys()]) m.delete(k) } const s = lookOf(ydoc, id).getArray(STROKES); if (s.length) s.delete(0, s.length) }

// ---- changing ----------------------------------------------------------------------------------

// Titles, captions and overlays stay with the picture they were put on when what's
// before them gets longer, shorter or moves; one whose picture is taken out
// goes too.
function keepingTitles (ydoc, duration, change) {
  ydoc.transact(() => {
    const clips = readClips(ydoc, duration)
    const held = [...readTitles(ydoc).map((t) => ({ t })), ...readCaptions(ydoc).map((t) => ({ t, caption: true })), ...readOvers(ydoc).map((t) => ({ t, over: true }))].map((h) => ({ ...h, on: showingAt(clips, h.t.start).at(-1) }))
    change(clips)
    const now = new Map(readClips(ydoc, duration).map((c) => [c.id, c]))
    const captions = ydoc.getMap(CAPTIONS)
    for (const { t, on, caption, over } of held) {
      const c = now.get(on.clip.id)
      if (!c) { caption ? captions.delete(t.id) : over ? removeOver(ydoc, t.id) : removeTitle(ydoc, t.id); continue }
      const start = Math.max(0, clamp(c.start + Math.round((clamp(on.into, c.in, c.out) - c.in) / c.speed), c.start, c.end - 1))
      if (start === t.start) continue
      const end = start + t.end - t.start
      if (over) put(ydoc.getMap(OVER), t.id, { start })
      else caption ? captions.set(t.id, { text: t.text, start, end }) : put(ydoc.getMap(TITLES), t.id, { start, end })
    }
  })
}

// A place between two clips. (Out of room between them after very many
// moves: everything is numbered again.)
function placeAfter (ydoc, clips, i) {
  const map = ydoc.getMap(CLIPS)
  const mid = between(clips[i]?.order, clips[i + 1]?.order)
  if (mid != null) return mid
  clips.forEach((c, j) => { c.order = j; put(map, c.id, { order: j }) })
  return i + 0.5
}

const idOr = (x) => (typeof x === 'string' && x ? x : null)
const FOLLOWS = { follows: idOr, followX: (x) => num(x, 0.5), followY: (x) => num(x, 0.5), followK: (x) => num(x, 0, 0), followTurn: (x) => num(x, 0), followSize: Boolean, followSpin: Boolean }
const FIELDS = {
  speed: (x) => num(x, 1, 0.1, 8),
  volume: (x) => num(x, 1, 0, 2),
  fill: Boolean,
  fadeIn: us,
  fadeOut: us,
  dissolve: us,
  how: (x) => (TRANSITIONS.some(([t]) => t === x) ? x : 'dissolve'),
  ...Object.fromEntries(Object.entries(MOVES).map(([k, [lo, hi, or]]) => [k, (x) => num(x, or, lo, hi)])),
  bass: (x) => num(x, 0, -1, 1),
  treble: (x) => num(x, 0, -1, 1),
  rumble: Boolean,
  camera: (x) => (CAMERAS.includes(x) ? x : ''),
  reach: (x) => num(x, 1.3, 1.05, 4),
  aimX: (x) => num(x, 0.5, 0, 1),
  aimY: (x) => num(x, 0.5, 0, 1),
  steady: (x) => num(x, 0, 0, 100),
  steadyBy: idOr,
  cut: Boolean,
  cutBy: idOr,
  ...FOLLOWS,
  legFrom: (x) => num(x, 0, 0, 1),
  legTo: (x) => num(x, 1, 0, 1),
  name: (x) => String(x).slice(0, 200)
}

export function setClip (ydoc, duration, id, patch) {
  const clean = Object.fromEntries(Object.entries(patch).filter(([k]) => k in FIELDS).map(([k, x]) => [k, FIELDS[k](x)]))
  keepingTitles(ydoc, duration, () => put(ydoc.getMap(CLIPS), id, clean))
}

// Moves where a clip begins or ends in what it's from. longest: how long
// that is.
export function trimClip (ydoc, duration, id, { from, to }, longest = Infinity) {
  keepingTitles(ydoc, duration, (clips) => {
    const c = clips.find((x) => x.id === id)
    if (!c) return
    const fields = {}
    if (from != null) fields.in = clamp(Math.round(from), 0, c.out - SHORTEST)
    if (to != null) fields.out = clamp(Math.round(to), (fields.in ?? c.in) + SHORTEST, longest)
    put(ydoc.getMap(CLIPS), id, fields)
  })
}

// What both halves of a cut keep.
const ALIKE = ['source', 'name', 'kind', 'speed', 'volume', 'fill', 'hold', 'x', 'y', 'size', 'turn', 'opacity', 'bass', 'treble', 'rumble', 'steady', 'steadyBy', 'cut', 'cutBy']

// Cuts the clip at t in two. Returns the second one's id.
export function splitAt (ydoc, duration, t) {
  const clips = readClips(ydoc, duration)
  const on = showingAt(clips, t).at(-1)
  const { clip } = on
  if (on.into - clip.in < SHORTEST || clip.out - on.into < SHORTEST) return null
  const id = newId()
  ydoc.transact(() => {
    const map = ydoc.getMap(CLIPS)
    const order = placeAfter(ydoc, clips, clips.indexOf(clip))
    const { out, fadeOut, camera, legFrom, legTo } = clip
    const alike = Object.fromEntries(ALIKE.map((k) => [k, clip[k]]))
    // (The camera goes on across the cut.)
    const leg = legFrom + ((legTo - legFrom) * (on.into - clip.in)) / (out - clip.in)
    put(map, id, { order, ...alike, in: on.into, out, fadeIn: 0, fadeOut, dissolve: 0, ...(camera ? { camera, reach: clip.reach, aimX: clip.aimX, aimY: clip.aimY, legFrom: leg, legTo } : {}) })
    put(map, clip.id, { out: on.into, fadeOut: 0, ...(camera ? { legTo: leg } : {}) })
    copyLook(ydoc, clip.id, id)
    copyKeys(ydoc, clip.id, id)
  })
  return id
}

// The picture at t stands still for a while, and then goes on. Returns the
// still clip's id.
export function freezeAt (ydoc, duration, t, length = 2 * SECOND) {
  const id = newId()
  ydoc.transact(() => {
    const { clip, from } = showingAt(readClips(ydoc, duration), t).at(-1)
    const cut = splitAt(ydoc, duration, t)
    keepingTitles(ydoc, duration, (clips) => {
      const i = clips.findIndex((c) => c.id === clip.id)
      const after = cut || t > (clip.start + clip.end) / 2 ? i : i - 1
      const alike = Object.fromEntries(ALIKE.map((k) => [k, clip[k]]))
      put(ydoc.getMap(CLIPS), id, { ...alike, order: placeAfter(ydoc, clips, after), hold: from, speed: 1, volume: 0, in: 0, out: us(length) })
      copyLook(ydoc, clip.id, id)
    })
  })
  return id
}

// Another video or picture, after the clip with this id (or at the end).
export function addClip (ydoc, duration, { source, name, kind, length }, after = null) {
  const id = newId()
  keepingTitles(ydoc, duration, (clips) => {
    const i = after ? clips.findIndex((c) => c.id === after) : -1
    put(ydoc.getMap(CLIPS), id, { order: placeAfter(ydoc, clips, i < 0 ? clips.length - 1 : i), source, name: String(name).slice(0, 200), kind, in: 0, out: us(length) })
  })
  return id
}

// To before another clip, or to the end.
export function moveClip (ydoc, duration, id, before = null) {
  if (id === before) return
  keepingTitles(ydoc, duration, (clips) => {
    const rest = clips.filter((c) => c.id !== id)
    const i = before ? rest.findIndex((c) => c.id === before) : rest.length
    if (rest.length && i >= 0) put(ydoc.getMap(CLIPS), id, { order: placeAfter(ydoc, rest, i - 1) })
  })
}

// (The last one left stays: a video of nothing isn't one.)
export function removeClip (ydoc, duration, id) {
  if (readClips(ydoc, duration).length < 2) return false
  keepingTitles(ydoc, duration, () => {
    const map = ydoc.getMap(CLIPS)
    drop(map, id)
    if (id === FIRST) map.set(`${FIRST}.gone`, true)
    dropLook(ydoc, id)
    removeKeys(ydoc, id)
  })
  return true
}

const PARTS = {
  text: (x) => String(x).slice(0, 500),
  start: us,
  end: us,
  in: us,
  out: us,
  x: (x) => num(x, 0.5, -0.5, 1.5),
  y: (x) => num(x, 0.5, -0.5, 1.5),
  size: (x) => num(x, 0.09, 0.02, 0.5),
  color: String,
  font: String,
  weight: Number,
  align: String,
  plate: Boolean,
  outline: (x) => num(x, 0, 0, 1),
  shadow: (x) => num(x, 0.6, 0, 1),
  turn: (x) => num(x, 0, -180, 180),
  opacity: (x) => num(x, 1, 0, 1),
  comes: String,
  bass: FIELDS.bass,
  treble: FIELDS.treble,
  rumble: Boolean,
  volume: FIELDS.volume,
  duck: (x) => num(x, 0, 0, 1),
  fadeIn: us,
  fadeOut: us,
  source: String,
  name: FIELDS.name,
  ...FOLLOWS
}
const OVERS = { ...FIELDS, start: us, in: us, out: us, lane: Number, blend: String, source: String, kind: String, hold: us, plain: Boolean }
const cleaner = (fields) => (patch) => Object.fromEntries(Object.entries(patch).filter(([k]) => k in fields).map(([k, x]) => [k, fields[k](x)]))

const adder = (where, clean) => (ydoc, fields) => { const id = newId(); ydoc.transact(() => put(ydoc.getMap(where), id, clean(fields))); return id }
const setter = (where, clean) => (ydoc, id, patch) => ydoc.transact(() => { if (ydoc.getMap(where).has(`${id}.start`)) put(ydoc.getMap(where), id, clean(patch)) })
const remover = (where) => (ydoc, id) => ydoc.transact(() => { drop(ydoc.getMap(where), id); removeKeys(ydoc, id) })
const [title, over] = [cleaner(PARTS), cleaner(OVERS)]
export const [addTitle, setTitle, removeTitle] = [adder(TITLES, title), setter(TITLES, title), remover(TITLES)]
export const [addSound, setSound, removeSound] = [adder(SOUND, title), setter(SOUND, title), remover(SOUND)]
export const setOver = setter(OVER, over)
// (On top of what's there.)
export const addOver = (ydoc, fields) => adder(OVER, over)(ydoc, { lane: (readOvers(ydoc).at(-1)?.lane ?? -1) + 1, ...fields })
export const removeOver = (ydoc, id) => ydoc.transact(() => {
  const { source } = readOvers(ydoc).find((o) => o.id === id) || {}
  remover(OVER)(ydoc, id)
  dropLook(ydoc, id)
  // (A design goes with the last thing that shows it.)
  if (isDrawing(source) && !readOvers(ydoc).some((o) => o.source === source)) ydoc.getMap(DRAWINGS).delete(source.slice(7))
})

// ---- frames of designs ----

export const isDrawing = (source) => typeof source === 'string' && source.startsWith('design:')
export function readDrawing (ydoc, source) {
  const d = isDrawing(source) ? ydoc.getMap(DRAWINGS).get(source.slice(7)) : null
  if (!(d?.bytes instanceof Uint8Array) || typeof d.file !== 'string') return null
  return { file: d.file, frame: String(d.frame || ''), name: String(d.name || $t('Design')).slice(0, 200), at: num(d.at, 0), w: num(d.w, 1080, 1, 1e5), h: num(d.h, 1080, 1, 1e5), lasts: num(d.lasts, 0, 0, 120000), bytes: d.bytes }
}
// Kept, new or in place of one that's there. Returns its source.
export function keepDrawing (ydoc, drawing, source = null) {
  const id = source ? source.slice(7) : newId()
  ydoc.transact(() => ydoc.getMap(DRAWINGS).set(id, drawing))
  return `design:${id}`
}

// What's shown at t of a clip, an overlay or a title, with its keys.
export const movedAt = (item, t) => (item.keys ? { ...item, ...Object.fromEntries(Object.keys(item.keys).filter((k) => k in item).map((k) => [k, nowOf(item, k, t)])) } : item)

// ---- captions ----

// Subtitles of the video as it was filmed ([{ start, end, text }], in
// seconds) put where that is now, in place of any there are. Returns how
// many.
export function setCaptions (ydoc, duration, cues) {
  const clips = readClips(ydoc, duration).filter((c) => !c.source)
  const map = ydoc.getMap(CAPTIONS)
  let n = 0
  ydoc.transact(() => {
    map.clear()
    for (const cue of cues) {
      for (const c of clips) {
        const [a, b] = [Math.max(cue.start * SECOND, c.in), Math.min(cue.end * SECOND, c.out)]
        if (b - a < SHORTEST) continue
        const at = (x) => c.start + Math.round((x - c.in) / c.speed)
        map.set(newId(), { text: String(cue.text).slice(0, 500), start: at(a), end: at(b) })
        n++
      }
    }
  })
  return n
}

export function addCaption (ydoc, { text = '', start, end }) {
  const id = newId()
  ydoc.getMap(CAPTIONS).set(id, { text, start: us(start), end: us(end) })
  return id
}

export function setCaption (ydoc, id, patch) {
  const map = ydoc.getMap(CAPTIONS)
  const c = map.get(id)
  if (!c) return
  const next = { ...c, ...patch }
  next.text = String(next.text).slice(0, 500)
  next.start = us(next.start)
  next.end = Math.max(next.start + SHORTEST, us(next.end))
  map.set(id, next)
}

// (null: all of them.)
export function removeCaption (ydoc, id = null) {
  id ? ydoc.getMap(CAPTIONS).delete(id) : ydoc.getMap(CAPTIONS).clear()
}

export function setFrame (ydoc, patch) {
  const m = ydoc.getMap(FRAME)
  ydoc.transact(() => { for (const k of ['shape', 'size', 'captionSize', 'captionPlate', 'captionTop']) if (k in patch) m.set(k, patch[k]) })
}

// Back to the video as it came.
export function resetAll (ydoc, duration) {
  ydoc.transact(() => {
    const ids = [FIRST, ...readClips(ydoc, duration).map((c) => c.id), ...readOvers(ydoc).map((o) => o.id)]
    for (const id of ids) dropLook(ydoc, id)
    for (const name of [CLIPS, OVER, TITLES, SOUND, FRAME, CAPTIONS, KEYS, DRAWINGS, PATHS, CUTOUTS]) { const m = ydoc.getMap(name); for (const k of [...m.keys()]) m.delete(k) }
  })
}
