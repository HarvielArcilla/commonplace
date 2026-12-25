// The panels beside a video being edited: what's picked on the timeline (a
// clip, something over the clips, a title, a sound, or the video itself) and
// everything there is to change about it. A clip's color is commonPhotos' own
// panel (video-view.js puts it here).
//
// Whatever can change over time has a diamond by it: press it to pin the
// value where the line is, move the line, and change it.

import {
  setClip, setOver, setTitle, setSound, setFrame, trimClip, setKey, removeKey, removeKeys, nowOf, readDrawing, keepDrawing, ownTime, frameSize,
  SPEEDS, SIZES, TRANSITIONS, COMINGS, EASES, SECOND
} from '@commonplace/video/model'
import { PEAKS } from '@commonplace/video/talk'
import { BLENDS } from '@commonplace/photos/model'
import { FAMILY_NAMES } from '@commonplace/photos/content'
import { el, toast, cleanError } from './ui.js'
import { state, openFile } from './state.js'
import { slider, choice, section, note, press } from './studio.js'
import { ratioTiles } from './photo-crop.js'

export const setterOf = (v, it) => (patch) => (it.type === 'title' ? setTitle(v.ydoc, it.id, patch) : it.type === 'sound' ? setSound(v.ydoc, it.id, patch) : it.type === 'over' ? setOver(v.ydoc, it.id, patch) : setClip(v.ydoc, v.duration, it.id, patch))

const percent = (x) => `${Math.round(x)}%`
const degrees = (x) => `${Math.round(x)}°`
const secs = (x) => `${Number(x).toFixed(1)} s`
const check = (label, on, onPick, ro) => el('label', { class: 'video-check' }, el('input', { type: 'checkbox', checked: on ? '' : null, disabled: ro || null, onchange: (e) => onPick(e.target.checked) }), label)

// Sets something that may be changing over time: at the line, if it is.
export function setMoving (v, it, patch) {
  const fixed = {}
  v.ydoc.transact(() => {
    for (const [field, x] of Object.entries(patch)) { if (it.keys?.[field]) setKey(v.ydoc, it, field, v.player.time, x); else fixed[field] = x }
    if (Object.keys(fixed).length) setterOf(v, it)(fixed)
  })
}

// field: what it changes; k: how many of the slider's steps make one of it.
function moving (v, it, label, field, lo, hi, k, ro, fmt, home) {
  const { player } = v
  const list = it.keys?.[field]
  const at = ownTime(it, player.time)
  const here = list?.find((q) => Math.abs(q.at - at) < SECOND / 60)
  const inside = player.time >= it.start && player.time <= it.end
  const line = slider(label, nowOf(it, field, player.time) * k, lo, hi, 1, (x) => setMoving(v, it, { [field]: x / k }), ro || (list && !inside), fmt, home)
  const pin = el('button', {
    type: 'button',
    class: `video-key${list ? ' on' : ''}${here ? ' here' : ''}`,
    disabled: ro || !inside || null,
    'aria-pressed': String(Boolean(here)),
    title: here ? 'Unpin it here' : list ? 'Pin it here too' : 'Change this over time: pin it here',
    'aria-label': `${label}: ${here ? 'unpin' : 'pin'} it at the line`,
    onclick: () => { if (here) removeKey(v.ydoc, it.id, field, here.at); else setKey(v.ydoc, it, field, player.time, nowOf(it, field, player.time)) }
  }, '◆')
  return el('div', { class: 'video-moving' }, line, pin)
}

// Where it is in the frame, how large, how turned, how much it shows.
function place (v, it, ro) {
  const title = it.type === 'title'
  const keys = Object.entries(it.keys || {})
  const near = keys.flatMap(([field, list]) => list.map((q) => ({ field, ...q }))).filter((q) => Math.abs(q.at - ownTime(it, v.player.time)) < SECOND / 60)
  return [
    moving(v, it, 'Across', 'x', title ? 0 : -50, title ? 100 : 150, 100, ro, percent, 50),
    moving(v, it, 'Down', 'y', title ? 0 : -50, title ? 100 : 150, 100, ro, percent, 50),
    title ? null : moving(v, it, 'Size', 'size', 5, 300, 100, ro, percent, 100),
    moving(v, it, 'Turned', 'turn', -180, 180, 1, ro, degrees, 0),
    moving(v, it, 'Strength', 'opacity', 0, 100, 100, ro, percent, 100),
    near.length ? choice('From here', EASES, near[0].ease, (x) => v.ydoc.transact(() => { for (const q of near) setKey(v.ydoc, it, q.field, v.player.time, q.value, x) }), ro) : null,
    keys.length && !ro ? el('div', { class: 'photo-buttons' }, el('button', { type: 'button', class: 'btn btn-quiet', onclick: () => step(v, it, -1) }, 'Pin before'), el('button', { type: 'button', class: 'btn btn-quiet', onclick: () => step(v, it, 1) }, 'Pin after'), el('button', { type: 'button', class: 'btn btn-quiet', onclick: () => removeKeys(v.ydoc, it.id) }, 'Unpin all')) : null
  ].filter(Boolean)
}
function step (v, it, by) {
  const now = v.player.time
  const all = Object.values(it.keys).flat().map((q) => it.start + (q.at - (it.in || 0)) / (it.speed || 1)).filter((t) => (by > 0 ? t > now + 1000 : t < now - 1000))
  if (all.length) v.player.seek(by > 0 ? Math.min(...all) : Math.max(...all))
}

const tone = (it, set, ro) => [
  slider('Bass', it.bass * 100, -100, 100, 1, (x) => set({ bass: x / 100 }), ro, (x) => Math.round(x)),
  slider('Treble', it.treble * 100, -100, 100, 1, (x) => set({ treble: x / 100 }), ro, (x) => Math.round(x)),
  check('Take out rumble (wind, traffic)', it.rumble, (on) => set({ rumble: on }), ro)
]

// What can be done to each thing that's picked: the tools in the rail.
export function toolsFor (it) {
  if (it?.type !== 'clip' && it?.type !== 'over') return ['clip']
  return ['clip', 'adjust', 'looks', it.kind === 'grade' ? null : 'crop', 'layers', it.kind === 'video' && it.hold == null ? 'sound' : null].filter(Boolean)
}

// How loud a clip is, and its tone.
export function clipSoundTab (v, c, ro) {
  const set = setterOf(v, c)
  return [
    moving(v, c, 'Volume', 'volume', 0, 200, 100, ro, percent, 100),
    ...tone(c, set, ro),
    v.player.all.clips.length > 1 && !ro ? el('div', { class: 'photo-buttons' }, press('Even out every clip', () => evenOut(v), { title: 'Bring quiet clips up and loud ones down, so they sound alike' })) : null
  ].filter(Boolean)
}

// Where a design over the video is from, and whether it's changed since.
function drawnFrom (v, c, ro, set) {
  const d = readDrawing(v.ydoc, c.source)
  if (!d) return note('This design can’t be read any more.')
  const f = state.files.find((x) => x.docId === d.file && !x.trashedAt)
  const newer = f && (f.lastChangeAt || 0) > d.at + 1000
  const again = async () => {
    const { packed } = await import('./video-designs.js')
    try { const now = await packed({ file: d.file, frame: d.frame }); if (now) { keepDrawing(v.ydoc, now, c.source); toast('Brought in how it is now') } } catch (err) { toast(cleanError(err)) }
  }
  return el('div', {},
    el('p', { class: 'fineprint-plain' }, 'From ', f ? el('button', { type: 'button', class: 'link-button', onclick: () => openFile(d.file) }, f.title || d.name) : d.name, newer ? ', which has changed since.' : '.'),
    newer && !ro ? el('div', { class: 'photo-buttons' }, press('Bring in how it is now', again)) : null,
    check('With its own background', c.plain, (on) => set({ plain: on }), ro))
}

export function clipTab (v, c, ro) {
  const set = setterOf(v, c)
  const over = c.type === 'over'
  const i = over ? 0 : v.player.all.clips.findIndex((x) => x.id === c.id)
  const long = (c.end - c.start) / SECOND
  const most = Math.max(0.1, Math.min(5, Math.floor(long * 5) / 10))
  const fade = (label, key, max = most) => slider(label, c[key] / SECOND, 0, max, 0.1, (x) => set({ [key]: Math.round(x * SECOND) }), ro, secs)
  const still = c.kind === 'picture' || c.kind === 'grade' || c.hold != null
  const placed = c.kind !== 'grade' && (c.x !== 0.5 || c.y !== 0.5 || c.size !== 1 || c.turn || c.opacity !== 1 || c.keys)
  return [
    c.kind === 'grade' ? note('Its light, color and looks go on everything under it.') : null,
    c.kind === 'design' ? drawnFrom(v, c, ro, set) : null,
    c.hold != null ? note('Standing still.') : null,
    section('clip', c.kind === 'grade' ? 'Adjustment' : 'Clip', () => [
      still
        ? slider('How long', long, 0.5, 30, 0.1, (x) => (over ? set({ out: c.in + Math.round(x * SECOND) }) : trimClip(v.ydoc, v.duration, c.id, { to: c.in + Math.round(x * SECOND) })), ro, secs)
        : choice('Speed', [...new Set([...SPEEDS, c.speed])].sort((a, b) => a - b).map((s) => [s, s === 1 ? 'As filmed' : `${s}×`]), c.speed, (x) => set({ speed: Number(x) }), ro),
      c.kind === 'grade' ? moving(v, c, 'Strength', 'opacity', 0, 100, 100, ro, percent, 100) : null,
      over ? choice('Blend', BLENDS, c.blend, (x) => set({ blend: x }), ro) : null,
      c.kind !== 'grade' && (over || v.player.all.clips.length > 1 || v.player.all.frame.shape !== 'own') ? check('Fill the whole picture', c.fill, (on) => set({ fill: on }), ro) : null
    ]),
    c.kind === 'grade' ? null : section('place', 'Place', () => place(v, c, ro), { changed: Boolean(placed), reset: ro ? null : () => v.ydoc.transact(() => { removeKeys(v.ydoc, c.id); set({ x: 0.5, y: 0.5, size: 1, turn: 0, opacity: 1 }) }) }),
    section('in-out', 'In and out', () => [
      fade('Fade in', 'fadeIn'),
      fade('Fade out', 'fadeOut'),
      i ? fade('Overlap', 'dissolve') : null,
      i && c.dissolve ? choice('Comes in', TRANSITIONS, c.how, (x) => set({ how: x }), ro) : null,
      i ? note('Overlap is how long it runs over the clip before it.') : null
    ], { changed: Boolean(c.fadeIn || c.fadeOut || c.dissolve), reset: ro ? null : () => set({ fadeIn: 0, fadeOut: 0, dissolve: 0 }) }),
    over
      ? null
      : section('camera', 'Camera', () => [
        choice('Moves', [['', 'Stays still'], ['in', 'Closer'], ['out', 'Back out'], ['left', 'Left'], ['right', 'Right'], ['up', 'Up'], ['down', 'Down']], c.camera, (x) => set({ camera: x }), ro),
        c.camera ? slider('How close', c.reach * 100, 105, 400, 1, (x) => set({ reach: x / 100 }), ro, percent, 130) : null,
        c.camera ? note(c.camera === 'in' || c.camera === 'out' ? 'Drag the ring on the picture to what it closes on.' : 'Drag the ring on the picture to choose the part it passes over.') : null
      ], { changed: Boolean(c.camera), reset: ro ? null : () => set({ camera: '' }) })
  ].filter(Boolean)
}

export function titleTab (v, t, ro) {
  const set = setterOf(v, t)
  const text = el('textarea', { rows: '3', disabled: ro || null, 'aria-label': 'What it says', oninput: () => set({ text: text.value }) })
  text.value = t.text
  return [
    text,
    section('words', 'Letters', () => [
    slider('Size', t.size * 100, 2, 40, 0.5, (x) => set({ size: x / 100 }), ro, (x) => Math.round(x), 9),
    choice('Letters', Object.entries(FAMILY_NAMES), t.font, (x) => set({ font: x }), ro),
    choice('Weight', [[300, 'Light'], [400, 'Regular'], [600, 'Semibold'], [700, 'Bold'], [900, 'Black']], t.weight, (x) => set({ weight: Number(x) }), ro),
    choice('Lines', [['left', 'To the left'], ['center', 'In the middle'], ['right', 'To the right']], t.align, (x) => set({ align: x }), ro),
    el('label', { class: 'photo-slider photo-choice' }, el('span', {}, 'Color'), el('input', { type: 'color', value: t.color, disabled: ro || null, oninput: (e) => set({ color: e.target.value }) })),
    slider('Outline', t.outline * 100, 0, 100, 1, (x) => set({ outline: x / 100 }), ro, percent),
    slider('Shadow', t.shadow * 100, 0, 100, 1, (x) => set({ shadow: x / 100 }), ro, percent, 60),
    check('On a dark plate', t.plate, (on) => set({ plate: on }), ro),
    choice('Comes', COMINGS, t.comes, (x) => set({ comes: x }), ro)]),
    section('place', 'Place', () => [...place(v, t, ro), note('Or drag it on the picture.')])
  ]
}

export function soundTab (v, s, ro) {
  const set = setterOf(v, s)
  const most = Math.max(0.1, Math.min(10, Math.floor((s.end - s.start) / SECOND * 5) / 10))
  return [
    slider('Volume', s.volume * 100, 0, 200, 1, (x) => set({ volume: x / 100 }), ro, percent, 100),
    slider('Fade in', s.fadeIn / SECOND, 0, most, 0.1, (x) => set({ fadeIn: Math.round(x * SECOND) }), ro, secs),
    slider('Fade out', s.fadeOut / SECOND, 0, most, 0.1, (x) => set({ fadeOut: Math.round(x * SECOND) }), ro, secs),
    slider('Dips by', s.duck * 100, 0, 100, 1, (x) => set({ duck: x / 100 }), ro, percent),
    note('How much quieter it gets while someone’s talking in the video.'),
    ...tone(s, set, ro)
  ]
}

const SIZE_NAMES = { 0: 'Full size', 2160: '4K at most', 1440: '1440p at most', 1080: '1080p at most', 720: '720p at most' }

// The video as a whole: its shape, how large, how clips sit in it.
export function videoTab (v, ro) {
  const { all } = v.player
  const clips = all.clips
  const filmed = v.player.filmed || { width: 16, height: 9 }
  const fill = (on) => { for (const c of clips) if (c.fill !== on) setClip(v.ydoc, v.duration, c.id, on || c.keys ? { fill: on } : { fill: on, x: 0.5, y: 0.5 }) }
  // (Given a shape, the video is cropped to it, not put between black bars.)
  const reshape = (shape) => v.ydoc.transact(() => { if ((shape === 'own') !== (all.frame.shape === 'own')) fill(shape !== 'own'); setFrame(v.ydoc, { shape }) })
  const out = frameSize(all.frame, filmed.width, filmed.height)
  return [
    section('shape', 'Shape', () => [
      ...ratioTiles({ now: all.frame.shape, first: [['own', 'Original', 'The shape of the first clip', filmed.width / filmed.height]], ro, onPick: reshape }),
      note(`Comes out ${out.width} × ${out.height}.${all.frame.shape === 'own' ? '' : ' Pick a clip and drag the picture to choose what shows.'}`),
      clips.length > 1 || all.frame.shape !== 'own'
        ? choice('Clips', [['fit', 'Show all of each'], ['fill', 'Fill the picture'], ...(clips.some((c) => c.fill) && clips.some((c) => !c.fill) ? [['', 'Some of each']] : [])], clips.every((c) => c.fill) ? 'fill' : clips.some((c) => c.fill) ? '' : 'fit', (x) => { if (x) v.ydoc.transact(() => fill(x === 'fill')) }, ro)
        : null
    ]),
    choice('Size', SIZES.map((s) => [s, SIZE_NAMES[s]]), all.frame.size, (x) => setFrame(v.ydoc, { size: Number(x) }), ro),
    clips.length > 1 && !ro ? el('div', { class: 'photo-buttons' }, press('Even out the loudness', () => evenOut(v), { title: 'Bring quiet clips up and loud ones down, so they sound alike' })) : null,
    note('Pick something on the timeline to change it by itself. Esc, or a click on an empty place, comes back here.')
  ].filter(Boolean)
}

// Every clip as loud as the usual one: by the louder half of each, since a
// pause isn't how loud someone talks.
function evenOut (v) {
  const heard = v.player.all.clips.filter((c) => c.kind === 'video' && c.hold == null).map((c) => {
    const values = v.loud.of(c.source)
    if (!values) return null
    const part = [...values.slice(Math.floor((c.in / SECOND) * PEAKS), Math.ceil((c.out / SECOND) * PEAKS))].sort((a, b) => b - a)
    const top = part.slice(0, Math.max(1, part.length >> 1))
    return { c, level: top.reduce((a, b) => a + b, 0) / top.length }
  })
  if (heard.some((h) => !h)) { toast('Still listening to the clips. Try again in a moment.'); return }
  const loud = heard.filter((h) => h.level > 0.005)
  if (loud.length < 2) { toast('There’s nothing to even out.'); return }
  const want = [...loud].sort((a, b) => a.level - b.level)[loud.length >> 1].level
  v.ydoc.transact(() => { for (const { c, level } of loud) setClip(v.ydoc, v.duration, c.id, { volume: Math.max(0.1, Math.min(2, want / level)) }) })
  toast('Every clip is about as loud now')
}
