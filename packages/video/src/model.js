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
//   ydoc.getMap('video.titles')  '<id>.<field>': text, start, end, x, y (its
//                                middle, 0..1), size (of the height), color,
//                                font ('serif', 'sans'), plate
//   ydoc.getMap('video.sound')   '<id>.<field>': source, name, start, in,
//                                out, volume, fadeIn, fadeOut, duck (how
//                                much quieter while someone talks, 0..1)
//   ydoc.getMap('video.captions') '<id>': { text, start, end }
//   ydoc.getMap('video.frame')   shape ('own', '16:9', ...), size (0, 1080, 720),
//                                captionSize, captionPlate, captionTop
//
// Each field stands alone, so two people changing different things about a
// clip never collide, and nobody has to write a clip down first. A clip's
// color, curve and crop are commonPhotos' edits, under its id (lookOf).

import { CROP, ADJUST, CURVE, LAYERS, isEdited as isGraded } from '@commonplace/photos/model'
import { GRADE } from '@commonplace/photos/grade'

export const CLIPS = 'video.clips'
export const TITLES = 'video.titles'
export const SOUND = 'video.sound'
export const FRAME = 'video.frame'
export const CAPTIONS = 'video.captions'
export const CAMERAS = ['', 'in', 'out', 'left', 'right', 'up', 'down']
export const SECOND = 1e6
export const FIRST = 'first'
export const SHAPES = ['own', '16:9', '9:16', '1:1', '4:5', '4:3']
export const SPEEDS = [0.25, 0.5, 0.75, 1, 1.25, 1.5, 2, 4]
const SHORTEST = SECOND / 10
const TINTS = [CROP, ADJUST, CURVE, GRADE]

const clamp = (n, lo, hi) => Math.max(lo, Math.min(hi, n))
const num = (x, or, lo = -Infinity, hi = Infinity) => clamp(Number.isFinite(x) ? x : or, lo, hi)
const us = (x, or = 0) => Math.round(num(x, or, 0))
const newId = () => Math.random().toString(36).slice(2, 10)

// '<id>.<field>' values, gathered by id.
function gather (map) {
  const out = new Map()
  for (const [key, value] of map.entries()) {
    const dot = key.indexOf('.')
    if (dot < 1) continue
    const id = key.slice(0, dot)
    if (!out.has(id)) out.set(id, {})
    out.get(id)[key.slice(dot + 1)] = value
  }
  return out
}
const put = (map, id, fields) => { for (const [k, x] of Object.entries(fields)) if (map.get(`${id}.${k}`) !== x) map.set(`${id}.${k}`, x) }
const drop = (map, id) => { for (const k of [...map.keys()]) if (k.startsWith(`${id}.`)) map.delete(k) }

// ---- reading ------------------------------------------------------------------------------

const readFades = (f, length) => {
  const fadeIn = Math.min(us(f.fadeIn), length)
  return { fadeIn, fadeOut: Math.min(us(f.fadeOut), length - fadeIn) }
}

// The clips in order, each with where it is: start and end. duration: how
// long the video itself is.
export function readClips (ydoc, duration) {
  const all = gather(ydoc.getMap(CLIPS))
  if (!all.has(FIRST)) all.set(FIRST, {})
  const one = ([id, f]) => {
    const start = us(f.in)
    const end = Math.max(start + 1, us(f.out, duration))
    return {
      id,
      order: num(f.order, 0),
      source: typeof f.source === 'string' ? f.source : '',
      name: String(f.name || ''),
      kind: f.kind === 'picture' ? 'picture' : 'video',
      in: start,
      out: id === FIRST || !f.source ? Math.max(1, Math.min(end, duration)) : end,
      speed: num(f.speed, 1, 0.1, 8),
      volume: num(f.volume, 1, 0, 2),
      fill: Boolean(f.fill),
      dissolve: us(f.dissolve),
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

export function readTitles (ydoc) {
  return [...gather(ydoc.getMap(TITLES))].filter(([, f]) => Number.isFinite(f.start)).map(([id, f]) => {
    const start = us(f.start)
    return {
      id,
      text: String(f.text ?? ''),
      start,
      end: Math.max(start + SHORTEST, us(f.end)),
      x: num(f.x, 0.5, 0, 1),
      y: num(f.y, 0.5, 0, 1),
      size: num(f.size, 0.09, 0.02, 0.5),
      color: /^#[0-9a-f]{6}$/i.test(f.color) ? f.color : '#ffffff',
      font: f.font === 'sans' ? 'sans' : 'serif',
      plate: Boolean(f.plate)
    }
  }).sort((a, b) => a.start - b.start || (a.id < b.id ? -1 : 1))
}

export function readSounds (ydoc) {
  return [...gather(ydoc.getMap(SOUND))].filter(([, f]) => Number.isFinite(f.start) && typeof f.source === 'string').map(([id, f]) => {
    const [start, from] = [us(f.start), us(f.in)]
    const out = Math.max(from + SHORTEST, us(f.out))
    return { id, source: f.source, name: String(f.name || ''), kind: 'sound', start, in: from, out, end: start + out - from, speed: 1, dissolve: 0, volume: num(f.volume, 1, 0, 2), duck: num(f.duck, 0, 0, 1), ...readFades(f, out - from) }
  }).sort((a, b) => a.start - b.start || (a.id < b.id ? -1 : 1))
}

export function readFrame (ydoc) {
  const m = ydoc.getMap(FRAME)
  return { shape: SHAPES.includes(m.get('shape')) ? m.get('shape') : 'own', size: [1080, 720].includes(m.get('size')) ? m.get('size') : 0 }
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
    const [a, b] = shape.split(':').map(Number)
    const short = Math.min(width, height)
    ;[w, h] = a >= b ? [(short * a) / b, short] : [short, (short * b) / a]
  }
  const k = size ? Math.min(1, size / Math.min(w, h)) : 1
  // (Video comes in even sizes.)
  const even = (n) => Math.max(2, Math.round((n * k) / 2) * 2)
  return { width: even(w), height: even(h) }
}

// Whether anything's been changed.
export function isEdited (ydoc) {
  if ([CLIPS, TITLES, SOUND, CAPTIONS].some((name) => ydoc.getMap(name).size)) return true
  const { shape } = readFrame(ydoc)
  return shape !== 'own' || isGraded(lookOf(ydoc, FIRST))
}

// ---- what's on at a moment ------------------------------------------------------------------

const ramp = (x, length) => (length > 0 ? clamp(x / length, 0, 1) : 1)

// The clips showing at t, bottom first: where in each (from), how much of
// it shows over the one below, and how far it is from black.
export function showingAt (clips, t) {
  const at = clamp(t, 0, lengthOf(clips) - 1)
  return clips.filter((c) => at >= c.start && at < c.end).map((c) => ({
    clip: c,
    from: c.in + Math.round((at - c.start) * c.speed),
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
  return item.volume * Math.min(ramp(t - item.start, item.fadeIn), ramp(item.end - t, item.fadeOut)) * ramp(t - item.start, item.dissolve) * giving * (item.duck && talk ? 1 - item.duck * talk(t) : 1)
}

// ---- a clip's color and crop ------------------------------------------------------------------

// A clip's look, for everything in commonPhotos that takes a photo's file.
export const lookOf = (ydoc, id) => ({
  getMap: (name) => ydoc.getMap(`${name}/${id}`),
  getArray: (name) => ydoc.getArray(`${name}/${id}`),
  transact: (fn, origin) => ydoc.transact(fn, origin)
})

// (Everything of a clip's look that can change, for undoing.)
export const lookParts = (ydoc, id) => [...TINTS.map((name) => lookOf(ydoc, id).getMap(name)), lookOf(ydoc, id).getArray(LAYERS)]

export function copyLook (ydoc, from, to, { crop = true } = {}) {
  ydoc.transact(() => {
    for (const name of TINTS) {
      if (name === CROP && !crop) continue
      const [a, b] = [lookOf(ydoc, from).getMap(name), lookOf(ydoc, to).getMap(name)]
      for (const k of [...b.keys()]) if (!a.has(k)) b.delete(k)
      for (const [k, x] of a.entries()) b.set(k, x)
    }
  })
}

const dropLook = (ydoc, id) => { for (const name of TINTS) { const m = lookOf(ydoc, id).getMap(name); for (const k of [...m.keys()]) m.delete(k) } }

// ---- changing ----------------------------------------------------------------------------------

// Titles and captions stay with the picture they were put on when what's
// before them gets longer, shorter or moves; one whose picture is taken out
// goes too.
function keepingTitles (ydoc, duration, change) {
  ydoc.transact(() => {
    const clips = readClips(ydoc, duration)
    const held = [...readTitles(ydoc).map((t) => ({ t })), ...readCaptions(ydoc).map((t) => ({ t, caption: true }))].map((h) => ({ ...h, on: showingAt(clips, h.t.start).at(-1) }))
    change(clips)
    const now = new Map(readClips(ydoc, duration).map((c) => [c.id, c]))
    const captions = ydoc.getMap(CAPTIONS)
    for (const { t, on, caption } of held) {
      const c = now.get(on.clip.id)
      if (!c) { caption ? captions.delete(t.id) : drop(ydoc.getMap(TITLES), t.id); continue }
      const start = Math.max(0, clamp(c.start + Math.round((clamp(on.from, c.in, c.out) - c.in) / c.speed), c.start, c.end - 1))
      if (start === t.start) continue
      const end = start + t.end - t.start
      caption ? captions.set(t.id, { text: t.text, start, end }) : put(ydoc.getMap(TITLES), t.id, { start, end })
    }
  })
}

// A place between two clips. (Out of room between them after very many
// moves: everything is numbered again.)
function placeAfter (ydoc, clips, i) {
  const map = ydoc.getMap(CLIPS)
  const a = clips[i]?.order ?? clips[0].order - 2
  const b = clips[i + 1]?.order ?? clips.at(-1).order + 2
  const mid = (a + b) / 2
  if (mid > a && mid < b) return mid
  clips.forEach((c, j) => { c.order = j; put(map, c.id, { order: j }) })
  return i + 0.5
}

const FIELDS = {
  speed: (x) => num(x, 1, 0.1, 8),
  volume: (x) => num(x, 1, 0, 2),
  fill: Boolean,
  fadeIn: us,
  fadeOut: us,
  dissolve: us,
  camera: (x) => (CAMERAS.includes(x) ? x : ''),
  reach: (x) => num(x, 1.3, 1.05, 4),
  aimX: (x) => num(x, 0.5, 0, 1),
  aimY: (x) => num(x, 0.5, 0, 1),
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

// Cuts the clip at t in two. Returns the second one's id.
export function splitAt (ydoc, duration, t) {
  const clips = readClips(ydoc, duration)
  const on = showingAt(clips, t).at(-1)
  const { clip } = on
  if (on.from - clip.in < SHORTEST || clip.out - on.from < SHORTEST) return null
  const id = newId()
  ydoc.transact(() => {
    const map = ydoc.getMap(CLIPS)
    const order = placeAfter(ydoc, clips, clips.indexOf(clip))
    const { source, name, kind, speed, volume, fill, out, fadeOut, camera, reach, aimX, aimY, legFrom, legTo } = clip
    // (The camera goes on across the cut.)
    const leg = legFrom + ((legTo - legFrom) * (on.from - clip.in)) / (out - clip.in)
    put(map, id, { order, source, name, kind, speed, volume, fill, in: on.from, out, fadeIn: 0, fadeOut, dissolve: 0, ...(camera ? { camera, reach, aimX, aimY, legFrom: leg, legTo } : {}) })
    put(map, clip.id, { out: on.from, fadeOut: 0, ...(camera ? { legTo: leg } : {}) })
    copyLook(ydoc, clip.id, id)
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
  })
  return true
}

const PARTS = {
  text: (x) => String(x).slice(0, 500),
  start: us,
  end: us,
  in: us,
  out: us,
  x: (x) => num(x, 0.5, 0, 1),
  y: (x) => num(x, 0.5, 0, 1),
  size: (x) => num(x, 0.09, 0.02, 0.5),
  color: String,
  font: String,
  plate: Boolean,
  volume: FIELDS.volume,
  duck: (x) => num(x, 0, 0, 1),
  fadeIn: us,
  fadeOut: us,
  source: String,
  name: FIELDS.name
}
const clean = (patch) => Object.fromEntries(Object.entries(patch).filter(([k]) => k in PARTS).map(([k, x]) => [k, PARTS[k](x)]))

const adder = (where) => (ydoc, fields) => { const id = newId(); ydoc.transact(() => put(ydoc.getMap(where), id, clean(fields))); return id }
const setter = (where) => (ydoc, id, patch) => ydoc.transact(() => { if (ydoc.getMap(where).has(`${id}.start`)) put(ydoc.getMap(where), id, clean(patch)) })
const remover = (where) => (ydoc, id) => ydoc.transact(() => drop(ydoc.getMap(where), id))
export const [addTitle, setTitle, removeTitle] = [adder(TITLES), setter(TITLES), remover(TITLES)]
export const [addSound, setSound, removeSound] = [adder(SOUND), setter(SOUND), remover(SOUND)]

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
    const ids = [FIRST, ...readClips(ydoc, duration).map((c) => c.id)]
    for (const id of ids) dropLook(ydoc, id)
    for (const name of [CLIPS, TITLES, SOUND, FRAME, CAPTIONS]) { const m = ydoc.getMap(name); for (const k of [...m.keys()]) m.delete(k) }
  })
}
