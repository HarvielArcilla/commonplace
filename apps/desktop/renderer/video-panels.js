// The panels beside a video being edited: what's picked on the timeline (a
// clip, something over the clips, a title, a sound, or the video itself) and
// everything there is to change about it. A clip's color is commonPhotos' own
// panel (video-view.js puts it here).
//
// Whatever can change over time has a diamond by it: press it to pin the
// value where the line is, move the line, and change it.

import { $parts, $t, decimal } from '@commonplace/words'
import {
  setClip, setOver, setTitle, setSound, setFrame, trimClip, setKey, removeKey, removeKeys, nowOf, readDrawing, keepDrawing, ownTime, frameSize,
  SPEEDS, SIZES, TRANSITIONS, COMINGS, SECOND
} from '@commonplace/video/model'
import { covered, removeCutout } from '@commonplace/video/cutout'
import { known, namePath, removePath, steadyOf } from '@commonplace/video/paths'
import { followFrom, nowAt, spotAt } from '@commonplace/video/place'
import { findSubject, findShake } from './video-follow.js'
import { PEAKS } from '@commonplace/video/talk'
import { BLENDS } from '@commonplace/photos/model'
import { faceChoice } from './face-picker.js'
import { el, toast, cleanError } from './ui.js'
import { state, openFile } from './state.js'
import { slider, choice, section, note, press } from './studio.js'
import { ratioTiles } from './photo-crop.js'
import { curveBox, easeOptions, easePicked } from './ease-curve.js'

export const setterOf = (v, it) => (patch) => (it.type === 'title' ? setTitle(v.ydoc, it.id, patch) : it.type === 'sound' ? setSound(v.ydoc, it.id, patch) : it.type === 'over' ? setOver(v.ydoc, it.id, patch) : setClip(v.ydoc, v.duration, it.id, patch))

const percent = (x) => `${Math.round(x)}%`
const degrees = (x) => `${Math.round(x)}°`
const secs = (x) => `${decimal(x)} s`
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
    title: here ? $t('Remove keyframe') : list ? $t('Add keyframe') : $t('Animate this property: add a keyframe'),
    'aria-label': $t('{label}: {hasHere, select, true {unpin} other {pin}} keyframe at the playhead', { label, hasHere: Boolean(here) }),
    onclick: () => { if (here) removeKey(v.ydoc, it.id, field, here.at); else setKey(v.ydoc, it, field, player.time, nowOf(it, field, player.time)) }
  }, '◆')
  return el('div', { class: 'video-moving' }, line, pin)
}

// Where it is in the frame, how large, how turned, how much it shows.
function place (v, it, ro) {
  const title = it.type === 'title'
  const keys = Object.entries(it.keys || {})
  const near = keys.flatMap(([field, list]) => list.map((q) => ({ field, ...q }))).filter((q) => Math.abs(q.at - ownTime(it, v.player.time)) < SECOND / 60)
  const ease = (x) => v.ydoc.transact(() => { for (const q of near) setKey(v.ydoc, it, q.field, v.player.time, q.value, x) })
  return [
    moving(v, it, 'X', 'x', title ? 0 : -50, title ? 100 : 150, 100, ro, percent, 50),
    moving(v, it, 'Y', 'y', title ? 0 : -50, title ? 100 : 150, 100, ro, percent, 50),
    title ? null : moving(v, it, $t('Size'), 'size', 5, 300, 100, ro, percent, 100),
    moving(v, it, $t('Rotation'), 'turn', -180, 180, 1, ro, degrees, 0),
    moving(v, it, $t('Opacity'), 'opacity', 0, 100, 100, ro, percent, 100),
    near.length ? choice($t('Easing'), easeOptions(near[0].ease), near[0].ease, (x) => ease(easePicked(x, near[0].ease)), ro) : null,
    near.length && !ro ? curveBox(near[0].ease, ease) : null,
    keys.length && !ro ? el('div', { class: 'photo-buttons' }, el('button', { type: 'button', class: 'btn btn-quiet', onclick: () => step(v, it, -1) }, $t('Previous keyframe')), el('button', { type: 'button', class: 'btn btn-quiet', onclick: () => step(v, it, 1) }, $t('Next keyframe')), el('button', { type: 'button', class: 'btn btn-quiet', onclick: () => removeKeys(v.ydoc, it.id) }, $t('Remove all keyframes'))) : null
  ].filter(Boolean)
}
function step (v, it, by) {
  const now = v.player.time
  const all = Object.values(it.keys).flat().map((q) => it.start + (q.at - (it.in || 0)) / (it.speed || 1)).filter((t) => (by > 0 ? t > now + 1000 : t < now - 1000))
  if (all.length) v.player.seek(by > 0 ? Math.min(...all) : Math.max(...all))
}

const tone = (it, set, ro) => [
  slider($t('Bass'), it.bass * 100, -100, 100, 1, (x) => set({ bass: x / 100 }), ro, (x) => Math.round(x)),
  slider($t('Treble'), it.treble * 100, -100, 100, 1, (x) => set({ treble: x / 100 }), ro, (x) => Math.round(x)),
  check($t('Remove rumble (wind, traffic)'), it.rumble, (on) => set({ rumble: on }), ro)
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
    moving(v, c, $t('Volume'), 'volume', 0, 200, 100, ro, percent, 100),
    ...tone(c, set, ro),
    v.player.all.clips.length > 1 && !ro ? el('div', { class: 'photo-buttons' }, press($t('Match loudness of all clips'), () => evenOut(v), { title: $t('Raises quiet clips and lowers loud ones to a consistent level') })) : null
  ].filter(Boolean)
}

// Where a design over the video is from, and whether it's changed since.
function drawnFrom (v, c, ro, set) {
  const d = readDrawing(v.ydoc, c.source)
  if (!d) return note($t('This design can’t be read any more.'))
  const f = state.files.find((x) => x.docId === d.file && !x.trashedAt)
  const newer = f && (f.lastChangeAt || 0) > d.at + 1000
  const again = async () => {
    const { packed } = await import('./video-designs.js')
    try { const now = await packed({ file: d.file, frame: d.frame }); if (now) { keepDrawing(v.ydoc, now, c.source); toast($t('Updated from the design')) } } catch (err) { toast(cleanError(err)) }
  }
  return el('div', {},
    el('p', { class: 'fineprint-plain' }, ...$parts('From {name}{newer, select, true {, which has changed since} other {}}.', { newer: Boolean(newer), name: f ? el('button', { type: 'button', class: 'link-button', onclick: () => openFile(d.file) }, f.title || d.name) : d.name })),
    newer && !ro ? el('div', { class: 'photo-buttons' }, press($t('Update from the design'), again)) : null,
    check($t('Include background'), c.plain, (on) => set({ plain: on }), ro))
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
    c.kind === 'grade' ? note($t('Its light, color and presets apply to everything below it.')) : null,
    c.kind === 'design' ? drawnFrom(v, c, ro, set) : null,
    c.hold != null ? note($t('Freeze frame.')) : null,
    section('clip', c.kind === 'grade' ? $t('Adjustment clip') : $t('Clip'), () => [
      still
        ? slider($t('Duration'), long, 0.5, 30, 0.1, (x) => (over ? set({ out: c.in + Math.round(x * SECOND) }) : trimClip(v.ydoc, v.duration, c.id, { to: c.in + Math.round(x * SECOND) })), ro, secs)
        : choice($t('Speed'), [...new Set([...SPEEDS, c.speed])].sort((a, b) => a - b).map((s) => [s, s === 1 ? $t('Original speed') : `${s}×`]), c.speed, (x) => set({ speed: Number(x) }), ro),
      c.kind === 'grade' ? moving(v, c, $t('Opacity'), 'opacity', 0, 100, 100, ro, percent, 100) : null,
      over ? choice($t('Blend mode'), BLENDS, c.blend, (x) => set({ blend: x }), ro) : null,
      c.kind !== 'grade' && (over || v.player.all.clips.length > 1 || v.player.all.frame.shape !== 'own') ? check($t('Fill frame'), c.fill, (on) => set({ fill: on }), ro) : null
    ]),
    c.kind === 'grade' ? null : section('place', $t('Position'), () => place(v, c, ro), { changed: Boolean(placed), reset: ro ? null : () => v.ydoc.transact(() => { removeKeys(v.ydoc, c.id); set({ x: 0.5, y: 0.5, size: 1, turn: 0, opacity: 1 }) }) }),
    section('in-out', $t('Fade in and out'), () => [
      fade($t('Fade in'), 'fadeIn'),
      fade($t('Fade out'), 'fadeOut'),
      i ? fade($t('Overlap'), 'dissolve') : null,
      i && c.dissolve ? choice($t('Animate in'), TRANSITIONS, c.how, (x) => set({ how: x }), ro) : null,
      i ? note($t('Overlap is how long the transition covers the previous clip.')) : null
    ], { changed: Boolean(c.fadeIn || c.fadeOut || c.dissolve), reset: ro ? null : () => set({ fadeIn: 0, fadeOut: 0, dissolve: 0 }) }),
    c.kind === 'video' && c.hold == null ? steadyPart(v, c, ro) : null,
    c.kind === 'video' ? cutPart(v, c, ro) : null,
    over ? followPart(v, c, ro) : null,
    c.kind === 'video' && c.hold == null ? trackPart(v, c, ro) : null,
    over
      ? null
      : section('camera', $t('Camera'), () => [
        choice($t('Camera move'), [['', $t('None')], ['in', $t('Zoom in')], ['out', $t('Zoom out')], ['left', $t('Left')], ['right', $t('Right')], ['up', $t('Up')], ['down', $t('Down')]], c.camera, (x) => set({ camera: x }), ro),
        c.camera ? slider($t('Zoom'), c.reach * 100, 105, 400, 1, (x) => set({ reach: x / 100 }), ro, percent, 130) : null,
        c.camera ? note(c.camera === 'in' || c.camera === 'out' ? $t('Drag the ring on the video to set the zoom target.') : $t('Drag the ring on the video to set the pan target.')) : null
      ], { changed: Boolean(c.camera), reset: ro ? null : () => set({ camera: '' }) })
  ].filter(Boolean)
}

// Held steady: how much, once it's known how it shakes.
function steadyPart (v, c, ro) {
  const { paths } = v.player.all
  const path = paths.get(c.steadyBy)
  const covers = path && known(path)[0] <= c.in + SECOND / 5 && known(path)[1] >= c.out - SECOND / 5
  const set = setterOf(v, c)
  return section('steady', $t('Stabilization'), () => [
    v.working ? null : ro ? null : el('div', { class: 'photo-buttons' }, press(covers ? $t('Analyze again') : $t('Stabilize'), () => v.work($t('Analyzing motion'), async (how) => {
      const id = await findShake(v, c, how)
      v.ydoc.transact(() => { const was = c.steadyBy; set({ steadyBy: id, steady: c.steady || 40 }); if (was && !usedBy(v, was, c)) removePath(v.ydoc, was) })
    }, 'steady'))),
    v.working?.at === 'steady' ? working(v) : null,
    path ? slider($t('Smoothness'), c.steady, 0, 100, 1, (x) => set({ steady: x }), ro, percent, 0) : null,
    path && c.steady ? note($t('{isStill, select, true {The picture stays still, as if on a tripod.} other {Movement is smoothed.}} It’s enlarged by {n}% so that its edges don’t show.', { isStill: c.steady >= 100, n: Math.round((steadyOf(path, c.steady, c.in, c.out).closer - 1) * 100) })) : null,
    path && !covers ? note($t('This clip is now longer than the part that was analyzed. Analyze it again.')) : null
  ], { changed: Boolean(path && c.steady), reset: ro ? null : () => set({ steady: 0 }) })
}
// (By any clip but this one, which has just been given another.)
const usedBy = (v, id, but) => [...v.player.all.clips, ...v.player.all.overs].some((c) => c.id !== but.id && (c.steadyBy === id || c.cutBy === id))

// Without its background, once it's known what it's of.
function cutPart (v, c, ro) {
  const cut = v.player.all.cutouts.get(c.cutBy)
  const covers = cut && covered(cut)[0] <= c.in + SECOND / 5 && covered(cut)[1] >= c.out - SECOND / 5
  const set = setterOf(v, c)
  return section('cut', $t('Background'), () => [
    v.working || ro ? null : el('div', { class: 'photo-buttons' }, press(covers ? $t('Analyze again') : $t('Remove background'), () => v.work($t('Finding the subject'), async (how) => {
      const id = await findSubject(v, c, how)
      v.ydoc.transact(() => { const was = c.cutBy; set({ cutBy: id, cut: true }); if (was && !usedBy(v, was, c)) removeCutout(v.ydoc, was) })
    }, 'cut'))),
    v.working?.at === 'cut' ? working(v) : null,
    cut ? el('label', { class: 'check' }, el('input', { type: 'checkbox', checked: c.cut || null, disabled: ro || null, onchange: (e) => set({ cut: e.target.checked }) }), $t('Show only the subject')) : null,
    cut && !covers ? note($t('This clip is now longer than the part that was analyzed. Analyze it again.')) : null,
    cut ? null : note($t('Finds the person or object the clip is about, on this computer. Put the clip over another to replace what’s behind it. This can take a few minutes.'))
  ], { changed: Boolean(cut && c.cut), reset: ro ? null : () => set({ cut: false }) })
}

const working = (v) => el('div', { class: 'video-work' }, v.working.line, v.working.bar, press($t('Stop'), () => v.working.stop.abort()))

// Things followed in this clip's file.
const thingsIn = (v) => [...v.player.all.paths.values()].filter((p) => p.kind === 'thing')
function trackPart (v, c, ro) {
  const mine = thingsIn(v).filter((p) => p.source === c.source)
  return section('track', $t('Motion tracking'), () => [
    ro || v.working ? null : el('div', { class: 'photo-buttons' }, press(v.boxing ? $t('Cancel') : $t('Track an object…'), () => (v.boxing ? v.stopBoxing() : v.box(c)))),
    v.working?.at === 'track' ? working(v) : null,
    v.boxing ? note($t('Pause where the object is clearly visible, then draw a box around it on the video.')) : null,
    ...mine.map((p) => el('div', { class: 'video-track' },
      el('input', { type: 'text', value: p.name, disabled: ro || null, 'aria-label': $t('Name'), onchange: (e) => namePath(v.ydoc, p.id, e.target.value.trim() || p.name) }),
      el('span', {}, `${decimal(known(p)[0] / SECOND)} – ${decimal(known(p)[1] / SECOND)} s`),
      ro ? null : el('button', { type: 'button', class: 'btn btn-quiet btn-icon', title: $t('Remove'), 'aria-label': $t('Remove {name}', { name: p.name }), onclick: () => removePath(v.ydoc, p.id) }, '×'))),
    mine.length ? note($t('Select a title or an overlay to make it follow a tracked object. A circular mask under Layers can follow one too, to blur a face or a license plate.')) : null
  ])
}
// For what's over the video: what it goes along with.
function followPart (v, it, ro) {
  const things = thingsIn(v)
  if (!things.length) return null
  const set = setterOf(v, it)
  const { player } = v
  const pick = (id) => {
    const path = player.all.paths.get(id)
    // (From where it is now.)
    const own = nowAt(player.all, v.canvas, it, player.time)
    const spot = path && spotAt(player.all, v.canvas, path, player.time)
    if (path && !spot) { toast($t('Move the playhead to where the tracked object is visible first.')); return }
    v.ydoc.transact(() => { if (it.follows) setMoving(v, it, { x: own.x, y: own.y, size: own.size, turn: own.turn }); set({ follows: path ? id : null, ...(spot ? followFrom(spot) : {}) }) })
  }
  return section('follow', $t('Follow an object'), () => [
    choice($t('Follow'), [['', $t('None')], ...things.map((p) => [p.id, p.name])], player.all.paths.has(it.follows) ? it.follows : '', pick, ro),
    it.follows ? check($t('Resize with it'), it.followSize, (on) => set({ followSize: on }), ro) : null,
    it.follows ? check($t('Rotate with it'), it.followSpin, (on) => set({ followSpin: on }), ro) : null
  ], { changed: Boolean(it.follows), reset: ro ? null : () => pick(null) })
}

export function titleTab (v, t, ro) {
  const set = setterOf(v, t)
  const text = el('textarea', { rows: '3', disabled: ro || null, 'aria-label': $t('Text'), oninput: () => set({ text: text.value }) })
  text.value = t.text
  return [
    text,
    section('words', $t('Letters'), () => [
    slider($t('Size'), t.size * 100, 2, 40, 0.5, (x) => set({ size: x / 100 }), ro, (x) => Math.round(x), 9),
    faceChoice(t.font, (x) => set({ font: x }), ro),
    choice($t('Weight'), [[300, $t('weight|Light')], [400, $t('Regular')], [600, $t('Semibold')], [700, $t('Bold')], [900, $t('weight|Black')]], t.weight, (x) => set({ weight: Number(x) }), ro),
    choice($t('Align'), [['left', $t('Left')], ['center', $t('Center')], ['right', $t('Right')]], t.align, (x) => set({ align: x }), ro),
    el('label', { class: 'photo-slider photo-choice' }, el('span', {}, $t('Color')), el('input', { type: 'color', value: t.color, disabled: ro || null, oninput: (e) => set({ color: e.target.value }) })),
    slider($t('letters|Outline'), t.outline * 100, 0, 100, 1, (x) => set({ outline: x / 100 }), ro, percent),
    slider($t('Shadow'), t.shadow * 100, 0, 100, 1, (x) => set({ shadow: x / 100 }), ro, percent, 60),
    check($t('On a dark background'), t.plate, (on) => set({ plate: on }), ro),
    choice($t('Animation'), COMINGS, t.comes, (x) => set({ comes: x }), ro)]),
    section('place', $t('Position'), () => [...place(v, t, ro), note($t('You can also drag it on the video.'))]),
    followPart(v, t, ro)
  ]
}

export function soundTab (v, s, ro) {
  const set = setterOf(v, s)
  const most = Math.max(0.1, Math.min(10, Math.floor((s.end - s.start) / SECOND * 5) / 10))
  return [
    slider($t('Volume'), s.volume * 100, 0, 200, 1, (x) => set({ volume: x / 100 }), ro, percent, 100),
    slider($t('Fade in'), s.fadeIn / SECOND, 0, most, 0.1, (x) => set({ fadeIn: Math.round(x * SECOND) }), ro, secs),
    slider($t('Fade out'), s.fadeOut / SECOND, 0, most, 0.1, (x) => set({ fadeOut: Math.round(x * SECOND) }), ro, secs),
    slider($t('Duck by'), s.duck * 100, 0, 100, 1, (x) => set({ duck: x / 100 }), ro, percent),
    note($t('How much the music drops while someone speaks.')),
    ...tone(s, set, ro)
  ]
}

const SIZE_NAMES = { 0: $t('Original size'), 2160: $t('Up to 4K'), 1440: $t('Up to 1440p'), 1080: $t('Up to 1080p'), 720: $t('Up to 720p') }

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
    section('shape', $t('Shape'), () => [
      ...ratioTiles({ now: all.frame.shape, first: [['own', $t('Original'), $t('Match first clip'), filmed.width / filmed.height]], ro, onPick: reshape }),
      note($t('Output: {width} × {height}.{isOwn, select, true {} other { Select a clip and drag the video to reposition it.}}', { width: out.width, height: out.height, isOwn: all.frame.shape === 'own' })),
      clips.length > 1 || all.frame.shape !== 'own'
        ? choice($t('Clips'), [['fit', $t('Fit')], ['fill', $t('Fill')], ...(clips.some((c) => c.fill) && clips.some((c) => !c.fill) ? [['', $t('Custom crop')]] : [])], clips.every((c) => c.fill) ? 'fill' : clips.some((c) => c.fill) ? '' : 'fit', (x) => { if (x) v.ydoc.transact(() => fill(x === 'fill')) }, ro)
        : null
    ]),
    choice($t('Size'), SIZES.map((s) => [s, SIZE_NAMES[s]]), all.frame.size, (x) => setFrame(v.ydoc, { size: Number(x) }), ro),
    clips.length > 1 && !ro ? el('div', { class: 'photo-buttons' }, press($t('Normalize loudness'), () => evenOut(v), { title: $t('Raises quiet clips and lowers loud ones to a consistent level') })) : null,
    note($t('Select an item on the timeline to edit it. Press Esc or click an empty area to return here.'))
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
  if (heard.some((h) => !h)) { toast($t('Audio analysis is still running. Try again in a moment.')); return }
  const loud = heard.filter((h) => h.level > 0.005)
  if (loud.length < 2) { toast($t('There’s no audio to normalize.')); return }
  const want = [...loud].sort((a, b) => a.level - b.level)[loud.length >> 1].level
  v.ydoc.transact(() => { for (const { c, level } of loud) setClip(v.ydoc, v.duration, c.id, { volume: Math.max(0.1, Math.min(2, want / level)) }) })
  toast($t('All clips now have similar loudness'))
}
