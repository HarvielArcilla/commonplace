// commonVideo: a video shown with its edits, and the editor around it.
// Edits are shared values in the video's own file (@commonplace/video/
// model), so everyone with the video sees them as they're made, and the
// upload itself never changes. Saving makes a new video.

import { $t } from '@commonplace/words'
import * as Y from 'yjs'
import {
  isEdited, splitAt, freezeAt, setClip, removeClip, copyLook, lookOf, lookParts, removeTitle, removeSound, removeOver, ownTime, resetAll, CLIPS, OVER, TITLES, SOUND, FRAME, CAPTIONS, KEYS, SECOND
} from '@commonplace/video/model'
import { el, svg, toast, cleanError, openMenu } from './ui.js'
import { icons } from './icons.js'
import { cp, formatBytes, openFile } from './state.js'
import { createPlayer, titleBox } from './video-play.js'
import { areaAt, lookAt, nowAt, ownAt, placeOf, spotAt, toFrame } from '@commonplace/video/place'
import { put, undone } from '@commonplace/core/matrix'
import { CUTOUTS } from '@commonplace/video/cutout'
import { PATHS, known } from '@commonplace/video/paths'
import { followThing } from './video-follow.js'
import { createLoudness } from './video-loud.js'
import { captionsTab } from './video-captions.js'
import { createLight } from './video-light.js'
import { noteAt, timeOfNote } from '@commonplace/video/notes'
import { timeComments } from './time-comments.js'
import { createTimeline, clock } from './video-timeline.js'
import { createLibrary } from './video-library.js'
import { clipTab, clipSoundTab, titleTab, soundTab, videoTab, toolsFor, setterOf, setMoving } from './video-panels.js'
import { rail, iconButton, inUse } from './studio.js'
import { PHOTO_TOOLS, syncPanel, showScope, scopeChooser } from './photo-panel.js'
import { isCropped, uncrop } from './photo-crop.js'
import { drawOverlay } from './photo-view.js'
import { toggleFull } from './full.js'
import { readEdits } from '@commonplace/photos/model'
import { modeOf, wirePlaces } from './photo-places.js'

let mediaModule = null
const media = () => (mediaModule ||= import('./video-media.js'))
const ROOM = 28 // round the picture
const TOOLS = [['clip', $t('Clip'), icons.clip], ...PHOTO_TOOLS.filter(([id]) => id !== 'spots').map(([id, name, icon]) => [id, id === 'layers' ? $t('Masks') : name, icon]), ['sound', $t('Sound'), icons.loud]]

// parent, src, name, writable: as for a photo. o: the open file. near(): the
// videos, pictures and sounds beside it, [{ source, name, kind }];
// srcOf(source): one's address, or null when it isn't here.
// local: for a video on this computer, whether it can be saved over
// (inPlace), and what to do once it is (saved). subtitles(video): puts any
// on the plain player. onMode: as for a photo, and what it gives back has
// the same own and foot.
export function mountVideo ({ parent, src, o, name, near, srcOf, writable = () => false, local = null, subtitles = () => {}, onMode = () => {} }) {
  const { ydoc } = o
  const v = { o, ydoc, src, name, local, writable, editing: false, gone: false, duration: 0, picked: null, tab: 'clip', snapping: true, urls: new Map(), lengths: new Map(), saving: null }
  v.root = el('div', { class: 'video-app studio' })
  parent.replaceChildren(v.root)

  v.url = (source) => {
    if (!source) return Promise.resolve(src)
    if (!v.urls.has(source)) v.urls.set(source, Promise.resolve(srcOf(source)).catch(() => null).then((found) => { if (!found) v.urls.delete(source); return found }))
    return v.urls.get(source)
  }
  v.near = near
  // Comments at a moment (time-comments.js), pinned along whatever shows it.
  const timeNow = () => (v.player ? v.player.time : Math.round((v.plain?.currentTime || 0) * SECOND))
  v.talk = timeComments({
    now: timeNow,
    anchorAt: (t) => (v.player ? noteAt(v.player.all.clips, t) : { kind: 'time', at: t, clip: 'first', own: t }),
    timeOf: (a) => timeOfNote(v.player?.all.clips, a),
    say: (t) => clock(t),
    go: (t) => { if (v.player) { v.player.pause(); v.player.seek(t) } else if (v.plain) { v.plain.pause(); v.plain.currentTime = t / SECOND } },
    draw: () => drawPins(v)
  })
  v.redrawPanel = () => drawPanel(v, true)
  v.work = (saying, run, at) => work(v, saying, run, at)
  v.box = (clip) => startBoxing(v, clip)
  v.stopBoxing = () => { v.boxing = null; v.overlay.dataset.mode = ''; v.overlay.replaceChildren(); v.redrawPanel() }

  // As it came: the browser's own player.
  function plain () {
    const video = el('video', { src, controls: true, preload: 'metadata' })
    subtitles(video)
    v.root.className = 'video-app studio'
    v.pins = el('div', { class: 'time-strip' })
    v.root.replaceChildren(el('div', { class: 'file-stage-media' }, video), v.pins)
    v.plain = video
    video.addEventListener('loadedmetadata', () => drawPins(v))
    drawPins(v)
  }

  async function lengthIsKnown () {
    if (v.duration) return
    const probe = v.plain || el('video', { src, preload: 'metadata' })
    if (probe.readyState < 1) await new Promise((resolve, reject) => { probe.addEventListener('loadedmetadata', resolve, { once: true }); probe.addEventListener('error', () => reject(new Error($t('This computer can’t play this video, so it can’t be edited here.'))), { once: true }) })
    // (Some recordings don't say how long they are.)
    v.duration = Number.isFinite(probe.duration) ? Math.round(probe.duration * SECOND) : await (await media()).durationOf(src)
  }

  // With its edits: our own player, and the editor when it's asked for.
  async function edited () {
    const at = v.plain?.currentTime || 0
    v.plain?.pause()
    await lengthIsKnown()
    if (v.gone || v.player) return
    v.plain = null
    build(v)
    v.player.seek(at * SECOND)
  }

  async function show () {
    if (v.gone) return
    if (v.editing || isEdited(ydoc)) await edited()
    else if (!v.plain) { tearDown(v); plain() }
    if (v.player) drawAll(v)
    v.editButton.setAttribute('aria-pressed', String(v.editing))
    onMode()
  }

  let queued = false
  let touched = isEdited(ydoc)
  const changed = () => {
    if (touched !== isEdited(ydoc)) { touched = !touched; onMode() }
    if (v.player) { v.player.changed(); scope(v); drawAll(v) }
    if (Boolean(v.player) === (v.editing || isEdited(ydoc)) || queued) return
    queued = true
    queueMicrotask(() => { queued = false; show().catch((err) => toast(cleanError(err))) })
  }
  ydoc.on('update', changed)
  v.undo = new Y.UndoManager([CLIPS, OVER, KEYS, PATHS, CUTOUTS, TITLES, SOUND, FRAME, CAPTIONS].map((n) => ydoc.getMap(n)), { trackedOrigins: new Set([null]), captureTimeout: 400 })
  scope(v)
  v.toggle = async () => { v.editing = !v.editing; if (!v.editing) v.picked = null; try { await show() } catch (err) { v.editing = false; toast(cleanError(err)) } }
  controls(v)
  const onKey = (e) => keys(v, e)
  document.addEventListener('keydown', onKey)
  plain()
  if (isEdited(ydoc)) show().catch(() => {})

  return {
    get editing () { return v.editing },
    get edited () { return isEdited(ydoc) },
    get own () { return v.editing ? [v.editButton, v.saveButton] : [v.editButton] },
    foot: [],
    comments: v.talk.comments,
    more: () => (v.player ? [
      { label: $t('Export timeline for Final Cut or Resolve…'), hint: $t('.fcpxml: clips, sound, speeds and dissolves'), icon: icons.download, onSelect: () => saveCut(v, 'fcpxml') },
      { label: $t('Export timeline as EDL…'), hint: $t('Cuts only, for nearly any editor'), icon: icons.download, onSelect: () => saveCut(v, 'edl') }
    ] : []),
    // (For following someone: where they are in it.)
    sight: {
      place: () => ({ t: v.player ? v.player.time : Math.round((v.plain?.currentTime || 0) * SECOND), on: v.player ? v.player.playing : Boolean(v.plain && !v.plain.paused) }),
      go: ({ t, on }) => {
        if (v.player) { if (Math.abs(v.player.time - t) > (on ? SECOND : 0)) v.player.seek(t); on ? v.player.play() : v.player.pause() } else if (v.plain) { if (Math.abs(v.plain.currentTime - t / SECOND) > (on ? 1 : 0.02)) v.plain.currentTime = t / SECOND; on ? v.plain.play().catch(() => {}) : v.plain.pause() }
      }
    },
    destroy () {
      v.gone = true
      v.saving?.abort()
      v.working?.stop.abort()
      ydoc.off('update', changed)
      document.removeEventListener('keydown', onKey)
      v.undo.destroy()
      v.plain?.pause()
      tearDown(v)
    }
  }
}

// Undo covers the color of every clip there is.
function scope (v) {
  const ids = new Set([...v.ydoc.getMap(CLIPS).keys(), ...v.ydoc.getMap(OVER).keys()].map((k) => k.slice(0, k.indexOf('.'))))
  v.scoped ||= new Set()
  for (const id of ['first', ...ids]) if (!v.scoped.has(id)) { v.scoped.add(id); v.undo.addToScope(lookParts(v.ydoc, id)) }
}

function tearDown (v) {
  v.player?.destroy()
  v.timeline?.destroy()
  v.loud?.destroy()
  v.light?.destroy()
  v.library?.destroy()
  v.room?.disconnect()
  v.player = v.timeline = null
}

// ---- around the picture ------------------------------------------------------------------------

// The buttons for the bar at the top.
function controls (v) {
  v.editButton = el('button', { type: 'button', class: 'btn', 'aria-pressed': 'false', onclick: () => v.toggle() }, $t('Edit'))
  v.saveButton = el('button', { type: 'button', class: 'btn btn-has-menu', 'aria-haspopup': 'menu', 'aria-expanded': 'false', onclick: () => {
    const same = !isEdited(v.ydoc) || Boolean(v.saving)
    openMenu(v.saveButton, [
      v.local?.inPlace ? { label: $t('Save'), hint: $t('The original version is kept'), icon: icons.download, disabled: same, onSelect: () => saveVideo(v, 'file') } : null,
      { label: $t('Save as a new video'), hint: v.local ? $t('Next to this file') : $t('Next to this file, in the Drive'), icon: icons.film, disabled: same, onSelect: () => saveVideo(v, v.local ? 'beside' : 'drive') },
      { label: $t('Save a copy…'), hint: $t('To another location on this computer'), icon: icons.download, disabled: same, onSelect: () => saveVideo(v, 'disk') },
      { sep: true },
      { label: $t('Revert to original'), icon: icons.undo, disabled: !v.writable() || !isEdited(v.ydoc), onSelect: () => { v.picked = null; resetAll(v.ydoc, v.duration); drawAll(v) } }
    ].filter(Boolean), { align: 'end', label: $t('Save') })
  } }, $t('Save'))
}

function build (v) {
  v.canvas = el('canvas', { class: 'video-canvas', 'aria-label': v.name })
  v.overlay = el('div', { class: 'photo-overlay' })
  v.frame = el('div', { class: 'photo-frame' }, v.canvas, v.overlay)
  // (A click beside the picture picks nothing.)
  v.frame.addEventListener('pointerdown', (e) => { if (v.editing && e.target === v.frame) pick(v, null) })
  v.rail = rail(TOOLS, (id) => { v.tab = id; v.clipView = null; drawPanel(v) })
  v.head = el('header', { class: 'studio-head' })
  v.body = el('div', { class: 'photo-tab-body' })
  v.actions = el('div', { class: 'photo-actions', hidden: true })
  v.panel = el('aside', { class: 'photo-panel', hidden: true, 'aria-label': $t('Edit video') })
  // (The photo editor's tools on the picture, for whichever clip is picked.)
  wirePlaces(v.overlay, () => PHOTO.has(v.tab) && v.clipView, () => v.player.redraw())
  v.playButton = el('button', { type: 'button', class: 'tool video-play', onclick: () => (v.player.playing ? v.player.pause() : v.player.play()) })
  v.time = el('span', { class: 'video-time' })
  v.pins = el('div', { class: 'time-strip over' })
  v.scrub = el('input', { type: 'range', min: '0', step: '1', class: 'video-scrub', 'aria-label': $t('Current position'), oninput: () => { v.player.seek(Number(v.scrub.value)) } })
  v.light = createLight({ url: v.url, media, onChange: (source) => { if (v.gone || !v.player) return; if (source != null) v.player.again(source); if (v.editing) drawTools(v) } })
  v.loud = createLoudness({ url: v.url, media, onMore: () => v.timeline?.soon() })
  v.player = createPlayer({
    loud: v.loud,
    ydoc: v.ydoc,
    duration: v.duration,
    url: v.light.url,
    sizeOf: v.light.sizeOf,
    canvas: v.canvas,
    onFrame: () => atFrame(v),
    onSize: () => { if (v.editing) queueMicrotask(() => { if (v.player) drawPanel(v) }) },
    onState: () => { v.playButton.replaceChildren(svg(v.player.playing ? icons.pause : icons.play)); v.playButton.title = v.player.playing ? $t('Pause (Space)') : $t('Play (Space)'); v.playButton.setAttribute('aria-label', v.player.playing ? $t('Pause') : $t('Play')) },
    onMissing: (item) => toast($t('“{name}” isn’t on this computer, or can’t be played here.', { name: item.name || v.name }))
  })
  v.playButton.append(svg(icons.play))
  v.playButton.title = $t('Play (Space)')
  v.playButton.setAttribute('aria-label', $t('Play'))
  v.tools = el('div', { class: 'video-tools' })
  v.timeline = createTimeline({
    get player () { return v.player },
    get duration () { return v.duration },
    get picked () { return v.picked },
    loud: v.loud,
    ydoc: v.ydoc,
    url: v.light.url,
    media,
    get snapping () { return v.snapping },
    writable: v.writable,
    longest: (source) => (source ? v.lengths.get(source) || Infinity : v.duration),
    pins: (x) => v.talk.pins(x),
    pick: (id) => pick(v, id)
  })
  v.library = createLibrary(v, { media, pick: (id, write) => pick(v, id, write) })
  v.library.wire(v.timeline)
  v.root.className = 'video-app studio video-edited'
  v.root.replaceChildren(el('div', { class: 'video-main' }, v.library.root, v.frame, v.panel, v.rail.root), v.tools, v.timeline.root)
  v.room = new ResizeObserver(() => {
    const dpr = window.devicePixelRatio || 1
    v.player?.setRoom((v.frame.clientWidth - ROOM * 2) * dpr, (v.frame.clientHeight - ROOM * 2) * dpr)
  })
  v.room.observe(v.frame)
}

const undo = (v, again) => { again ? v.undo.redo() : v.undo.undo(); drawPanel(v, true) }
const typing = (t) => t?.closest?.('input:not([type=range], [type=checkbox]), textarea, select, [contenteditable=true]')

function keys (v, e) {
  if (!v.player || typing(e.target) || document.querySelector('dialog[open]') || e.defaultPrevented) return
  if (!v.root.contains(e.target) && e.target !== document.body && !v.root.parentNode?.contains(e.target)) return
  const mod = e.metaKey || e.ctrlKey
  const frame = SECOND / 30
  const act = mod
    ? { z: () => v.editing && undo(v, e.shiftKey) }[e.key.toLowerCase()]
    : {
        ' ': () => (v.player.playing ? v.player.pause() : v.player.play()),
        ArrowLeft: () => { v.player.pause(); v.player.seek(v.player.time - (e.shiftKey ? SECOND : frame)) },
        ArrowRight: () => { v.player.pause(); v.player.seek(v.player.time + (e.shiftKey ? SECOND : frame)) },
        Home: () => v.player.seek(0),
        End: () => v.player.seek(v.player.all.length),
        f: () => toggleFull(),
        ...(v.editing && (v.picked || v.clipView?.picking) ? { Escape: () => { if (v.clipView?.picking) { v.clipView.picking = null; v.clipView.syncPanel(true) } else pick(v, null) } } : {}),
        ...(v.editing && v.writable() ? { s: () => cut(v), n: () => { v.snapping = !v.snapping; drawTools(v) }, Delete: () => remove(v), Backspace: () => remove(v) } : {})
      }[e.key.length === 1 ? e.key.toLowerCase() : e.key]
  // (A slider keeps its own arrows, and a button its space.)
  if (!act || (e.target.type === 'range' && e.key.startsWith('Arrow')) || (e.key === ' ' && e.target.closest?.('button') && !e.target.closest('.vt'))) return
  e.preventDefault()
  act()
}

function drawAll (v) {
  if (!v.player) return
  if (v.picked && !pickedThing(v)) v.picked = null
  v.root.classList.toggle('video-editing', v.editing)
  v.timeline.root.hidden = !v.editing
  if (!v.editing) v.tools.replaceChildren(v.playButton, el('div', { class: 'video-scrub-box' }, v.scrub, v.pins), v.time)
  else drawTools(v)
  v.scrub.max = String(v.player.all.length)
  drawPins(v)
  const open = v.panel.hidden
  v.panel.hidden = v.library.root.hidden = !v.editing
  if (!v.editing) v.rail.root.hidden = true
  if (open && v.editing) v.library.show()
  if (v.editing) v.light.of([...v.player.all.clips, ...v.player.all.overs].filter((c) => c.kind === 'video').map((c) => c.source))
  if (v.editing) { v.timeline.draw(); drawPanel(v, open) } else v.overlay.replaceChildren()
}

function atFrame (v) {
  const { time, all, playing } = v.player
  const dpr = window.devicePixelRatio || 1
  v.canvas.style.width = `${v.player.shown.width / dpr}px`
  v.canvas.style.height = `${v.player.shown.height / dpr}px`
  const text = `${clock(time, v.editing)} / ${clock(all.length, v.editing)}`
  if (v.time.textContent !== text) v.time.textContent = text
  if (document.activeElement !== v.scrub || playing) v.scrub.value = String(time)
  if (!v.editing) return
  v.timeline.moveHead()
  overlay(v)
  // (What's changing over time shows where it's got to.)
  if (!playing && v.told !== time && pickedThing(v)?.keys) { v.told = time; drawPanel(v) }
  if (v.tones && !playing) { clearTimeout(v.counting); v.counting = setTimeout(() => { if (!v.gone && v.tones?.isConnected && v.canvas.width) showScope(v, v.canvas) }, 120) }
}

// (Under the browser's own player, over the slider, or in the timeline.)
function drawPins (v) {
  if (v.player) { v.timeline?.drawRuler(); const { length } = v.player.all; v.pins.replaceChildren(...v.talk.pins((t) => `${(t / length) * 100}%`)); return }
  const long = (v.plain?.duration || 0) * SECOND
  v.pins?.replaceChildren(...(Number.isFinite(long) && long ? v.talk.pins((t) => `${Math.min(1, t / long) * 100}%`) : []))
}

// ---- the tools over the timeline ------------------------------------------------------------------

function drawTools (v) {
  const off = !v.writable() || null
  const { player, timeline } = v
  const frame = SECOND / 30
  const tool = (icon, title, onclick, more = {}) => iconButton(icon, title, onclick, { disabled: off, ...more })
  const go = (t) => () => { player.pause(); player.seek(t()) }
  const step = (icon, title, t) => iconButton(icon, title, go(t))
  v.tools.replaceChildren(
    el('div', { class: 'video-group' },
      tool(icons.undo, $t('Undo (Ctrl or ⌘ Z)'), () => undo(v)), tool(icons.redo, $t('Redo (Ctrl or ⌘ Shift Z)'), () => undo(v, true)), el('span', { class: 'tool-sep' }),
      tool(icons.split, $t('Split at playhead (S)'), () => cut(v)),
      tool(icons.still, $t('Add a two-second freeze frame at the playhead'), () => pick(v, freezeAt(v.ydoc, v.duration, player.time))),
      tool(icons.trash, $t('Delete selection (Delete)'), () => remove(v), { disabled: off || !v.picked || v.picked === 'captions' || null }), el('span', { class: 'tool-sep' }),
      iconButton(icons.snap, $t('Snapping (N)'), () => { v.snapping = !v.snapping; drawTools(v) }, { 'aria-pressed': String(v.snapping) }),
      iconButton(icons.captions, $t('Captions'), () => pick(v, v.picked === 'captions' ? null : 'captions'), { 'aria-pressed': String(v.picked === 'captions') }),
      ...(v.light.useful ? [el('button', { type: 'button', class: 'btn btn-quiet video-light', 'aria-pressed': String(v.light.on), title: $t('Proxies are smaller copies, made on this computer, that make high-resolution footage play smoothly. Exports always use the originals.'), onclick: () => v.light.toggle() }, v.light.making != null ? $t('Proxies… {making}%', { making: Math.round(v.light.making * 100) }) : $t('Proxies'))] : [])),
    el('div', { class: 'video-group video-transport' },
      step(icons.toStart, $t('Go to start (Home)'), () => 0), step(icons.back1, $t('Previous frame (←)'), () => player.time - frame), v.playButton,
      step(icons.on1, $t('Next frame (→)'), () => player.time + frame), step(icons.toEnd, $t('Go to end (End)'), () => player.all.length), v.time),
    el('div', { class: 'video-group video-zoom' },
      el('button', { type: 'button', class: 'tool', title: $t('Smaller timeline'), 'aria-label': $t('Smaller timeline'), onclick: () => timeline.zoomBy(1 / 1.6) }, '−'),
      el('button', { type: 'button', class: 'btn btn-quiet', title: $t('Fit timeline to window'), onclick: () => timeline.fit() }, $t('Fit')),
      el('button', { type: 'button', class: 'tool', title: $t('Larger timeline'), 'aria-label': $t('Larger timeline'), onclick: () => timeline.zoomBy(1.6) }, '+')))
}

function cut (v) {
  const id = splitAt(v.ydoc, v.duration, v.player.time)
  if (id) pick(v, id)
}

function remove (v) {
  const it = pickedThing(v)
  if (!it || it.type === 'captions') return
  if (it.type === 'title') removeTitle(v.ydoc, it.id)
  else if (it.type === 'sound') removeSound(v.ydoc, it.id)
  else if (it.type === 'over') removeOver(v.ydoc, it.id)
  else if (!removeClip(v.ydoc, v.duration, it.id)) toast($t('This is the only clip.'))
}

// ---- what's picked, and the panel for it --------------------------------------------------------------

function pickedThing (v) {
  if (v.picked === 'captions') return { id: 'captions', type: 'captions' }
  const { clips, overs, titles, sounds } = v.player.all
  for (const [type, list] of [['clip', clips], ['over', overs], ['title', titles], ['sound', sounds]]) { const it = list.find((x) => x.id === v.picked); if (it) return { ...it, type } }
  return null
}

function pick (v, id, write = false) {
  if (v.picked === id && !write) return
  v.picked = id
  const it = pickedThing(v)
  if (it?.source) knowLength(v, it)
  if ((it?.type === 'clip' || it?.type === 'over') && (v.player.time < it.start || v.player.time >= it.end) && !v.player.playing) v.player.seek(it.start + it.dissolve)
  drawAll(v)
  for (const b of v.timeline.root.querySelectorAll('.vt-block')) b.setAttribute('aria-pressed', 'false')
  v.timeline.draw()
  if (v.timeline.held) markPicked(v)
  if (write) { v.panel.querySelector('textarea')?.focus(); v.panel.querySelector('textarea')?.select() }
}

function markPicked (v) {
  const { clips, overs, titles, sounds } = v.player.all
  for (const [cls, list] of [['.vt-clips', clips], ['.vt-overs', overs], ['.vt-titles', titles], ['.vt-sounds', sounds]]) v.timeline.root.querySelectorAll(`${cls} .vt-block`).forEach((b, i) => b.setAttribute('aria-pressed', String(list[i]?.id === v.picked)))
}

// How long another file is, so trimming stops at its end.
function knowLength (v, it) {
  if (v.lengths.has(it.source)) return
  const still = it.kind === 'picture' || it.kind === 'design'
  v.lengths.set(it.source, still ? Infinity : it.out)
  if (!still) Promise.all([media(), v.url(it.source)]).then(([m, src]) => src && m.durationOf(src)).then((n) => { if (n) v.lengths.set(it.source, n) }).catch(() => {})
}

// The tools that are commonPhotos' own.
const PHOTO = new Set(['adjust', 'looks', 'crop', 'layers'])
const nameOf = (v, it) => (!it ? $t('Video') : it.type === 'captions' ? $t('Captions') : it.type === 'title' ? it.text.trim().split('\n')[0] || $t('Title') : it.kind === 'grade' ? $t('Adjustment clip') : it.name || v.name)

function drawPanel (v, fresh = false) {
  const it = pickedThing(v)
  const type = it?.type || 'video'
  const pictured = type === 'clip' || type === 'over' // (has a look of its own)
  const tools = toolsFor(it)
  if (!tools.includes(v.tab)) v.tab = 'clip'
  v.rail.set(v.tab, tools)
  v.rail.root.hidden = tools.length < 2
  drawHead(v, it)
  const sig = `${type}|${it?.id}|${v.tab}`
  const rebuild = fresh || v.panelFor !== sig
  if (rebuild) {
    v.panelFor = sig
    v.tones = pictured && (v.tab === 'adjust' || v.tab === 'looks') ? el('canvas', { class: 'photo-tones', role: 'img', 'aria-label': $t('Histogram, from shadows to highlights') }) : null
    v.body.replaceChildren()
    v.panel.replaceChildren(...[v.head, v.tones ? el('div', { class: `photo-top${v.scope === 'vector' ? ' tall' : ''}` }, v.tones, scopeChooser(v)) : null, v.body, v.actions].filter(Boolean))
  }
  showAlone(v, pictured && it.kind !== 'grade' ? it : null)
  if (pictured && PHOTO.has(v.tab)) { colorTab(v, it, rebuild); v.player.redraw(); return }
  // (Not under a slider being dragged, or words being written.)
  if (!rebuild && inUse(v.body)) return
  const ro = !v.writable()
  const at = v.body.scrollTop
  v.body.replaceChildren(...(pictured
    ? v.tab === 'sound' ? clipSoundTab(v, it, ro) : clipTab(v, it, ro)
    : { title: titleTab, sound: soundTab }[type]?.(v, it, ro) || (type === 'captions' ? captionsTab(v, ro) : videoTab(v, ro))))
  v.body.scrollTop = at
}

// What's picked, and the way back to all of it.
function drawHead (v, it) {
  const crop = v.tab === 'crop' && it && v.writable() && isCropped(readEdits(lookOf(v.ydoc, it.id)))
  const name = nameOf(v, it)
  const sig = JSON.stringify([it?.id, name, crop])
  if (v.head.dataset.sig === sig) return
  v.head.dataset.sig = sig
  const icon = !it ? icons.film : { clip: it.kind === 'picture' ? icons.picture : icons.film, over: it.kind === 'grade' ? icons.light : icons.layers, title: icons.text, sound: icons.sound, captions: icons.captions }[it.type]
  v.head.replaceChildren(...[
    svg(icon), el('h2', { title: name }, name),
    crop ? el('button', { type: 'button', class: 'link-button', onclick: () => { uncrop(lookOf(v.ydoc, it.id)); v.clipView = null; drawPanel(v, true) } }, $t('Reset')) : null,
    it ? el('button', { type: 'button', class: 'studio-close', title: $t('Back to video settings (Esc)'), 'aria-label': $t('Back to video settings'), onclick: () => pick(v, null) }, '×') : null
  ].filter(Boolean))
}

// To crop a clip, say which part of it to change, or pick a color from it,
// it shows by itself.
function showAlone (v, it) {
  const why = it && (v.tab === 'crop' || v.tab === 'layers' ? v.tab : v.clipView?.id === it.id && v.clipView.picking ? 'pick' : null)
  const alone = why ? `${it.id}|${why}` : null
  if (v.alone === alone) return
  v.alone = alone
  if (alone && (v.player.time < it.start || v.player.time >= it.end)) v.player.seek(it.start + it.dissolve)
  v.player.showAlone(alone && { id: it.id, uncropped: why === 'crop', more: () => ({ painting: v.clipView?.painting, reveal: v.clipView?.reveal ? v.clipView.layer : null }) })
}

// Looks, light, color, curve and crop: commonPhotos' own, on this clip.
function colorTab (v, clip, rebuild) {
  if (!v.clipView || v.clipView.id !== clip.id) {
    const cv = {
      id: clip.id,
      moving: true, // (a video: what's painted stays put while it plays)
      name: v.name,
      ydoc: lookOf(v.ydoc, clip.id),
      writable: v.writable,
      canvas: v.canvas,
      overlay: v.overlay,
      frame: v.frame,
      panel: v.panel,
      brush: { size: 0.08, soft: 0.6, tool: null, keep: false },
      redraw: () => v.player.redraw(),
      // What a circle of its can go along with (video/place.js).
      things: () => [...v.player.all.paths.values()].filter((p) => p.kind === 'thing' && p.source === clip.source),
      moment: () => momentOf(v, clip.id),
      areaNow: (l) => areaAt(v.player.all, l, momentOf(v, clip.id)),
      syncPanel: (again) => { syncPanel(cv, again); extras(v, clip); if (clip.kind !== 'grade') showAlone(v, clip); v.player.redraw() }
    }
    v.clipView = cv
  }
  const cv = v.clipView
  cv.tab = v.tab
  if (rebuild) {
    // (Text and pictures go on as titles and overlays, which have a time.)
    const p = clip.kind === 'grade' ? { image: v.canvas, width: v.canvas.width, height: v.canvas.height } : v.player.pictureOf(clip)
    cv.image = p && still(p)
    cv.full = p && { width: p.width, height: p.height }
  }
  cv.mode = modeOf(cv)
  // Its picture isn't here yet: again once it is.
  v.waitingFor = cv.image ? null : clip.id
  if (!cv.image) { v.body.replaceChildren(); return }
  cv.syncPanel(rebuild)
}

// The frame showing, small, to try looks on.
function still (p) {
  const k = Math.min(1, 640 / Math.max(p.width, p.height))
  const c = Object.assign(document.createElement('canvas'), { width: Math.max(1, Math.round(p.width * k)), height: Math.max(1, Math.round(p.height * k)) })
  c.getContext('2d').drawImage(p.image, 0, 0, c.width, c.height)
  return c
}

function extras (v, clip) {
  const { body } = v
  if (body.querySelector('.video-same') || v.player.all.clips.length < 2 || !v.writable() || ['crop', 'layers'].includes(v.tab) || clip.type === 'over') return
  body.append(el('button', { type: 'button', class: 'btn video-same', onclick: () => { v.ydoc.transact(() => { for (const c of v.player.all.clips) if (c.id !== clip.id) copyLook(v.ydoc, clip.id, c.id, { crop: false }) }); toast($t('This color grade was applied to all clips')) } }, $t('Apply this color grade to all clips')))
}

// ---- on the picture: the crop, or the picked title ------------------------------------------------------

function overlay (v) {
  const it = pickedThing(v)
  markThings(v, it)
  if (v.waitingFor && it?.id === v.waitingFor && v.player.pictureOf(it)) { v.waitingFor = null; drawPanel(v, true) }
  const cv = v.clipView
  // The photo editor's own: the crop, an area, a brush, or picking a color.
  if (it && cv?.id === it.id && PHOTO.has(v.tab) && cv.image && modeOf(cv)) {
    cv.mode = modeOf(cv)
    const look = v.player.all.looks.has(it.id) && lookAt(v.player.all, v.player.all.looks.get(it.id), momentOf(v, it.id))
    const sig = JSON.stringify([it.id, cv.mode, cv.layer, look?.crop, look?.layers.map((l) => l.area), cv.looping?.length, v.player.shown, v.frame.clientWidth, v.frame.clientHeight])
    if (look && v.overlaySig !== sig) { v.overlaySig = sig; drawOverlay(cv, look) }
    return
  }
  v.overlaySig = null
  if (v.boxing) return
  const on = it && v.player.time >= it.start && v.player.time < it.end && v.tab === 'clip'
  if (it?.type === 'clip' && it.camera && on) { aimOverlay(v, it); return }
  const placed = on && it.kind !== 'grade' && (it.type === 'title' || it.type === 'over' || (it.type === 'clip' && (it.fill || it.size !== 1 || it.x !== 0.5 || it.y !== 0.5 || it.turn || it.keys)))
  if (!placed) { if (v.overlay.firstChild) v.overlay.replaceChildren(); v.overlay.dataset.mode = ''; return }
  laidOver(v)
  v.overlay.dataset.mode = 'title'
  let box = v.overlay.querySelector('.photo-placed')
  if (!box) { box = el('div', { class: 'photo-placed' }, el('span', { class: 'photo-crop-handle h-se', 'data-h': 'size' }), el('span', { class: 'photo-turn', 'data-h': 'turn' })); v.overlay.replaceChildren(box); placeThing(v, box) }
  const b = boxOf(v, it)
  if (b) Object.assign(box.style, { left: `${b.x * 100}%`, top: `${b.y * 100}%`, width: `${b.w * 100}%`, height: `${b.h * 100}%`, transform: `translate(-50%, -50%) rotate(${nowAt(v.player.all, v.canvas, it, v.player.time).turn}deg)` })
}

// The moment of its file that a clip shows now.
function momentOf (v, id) {
  const c = [...v.player.all.clips, ...v.player.all.overs].find((x) => x.id === id)
  return c ? c.hold ?? ownTime(c, v.player.time) : 0
}

// ---- following things in it (video-follow.js) -------------------------------------------------------

// Something that takes a while, on the panel: saying what and how far, and
// a way to stop it.
// at: the part of the panel that shows how it's going.
async function work (v, saying, run, at) {
  if (v.working) return
  v.player.pause()
  const bar = el('progress', { max: '1', value: '0', 'aria-label': saying })
  v.working = { at, stop: new AbortController(), line: el('p', { class: 'fineprint-plain' }, saying), bar }
  v.redrawPanel()
  try { await run({ tell: (x) => { bar.value = x }, signal: v.working.stop.signal }) } catch (err) { if (!err.stopped && !v.gone) toast(cleanError(err)) } finally {
    v.working = null
    if (!v.gone && v.player) v.redrawPanel()
  }
}

// Where things that are followed are, while their clip is picked.
function markThings (v, it) {
  const { player } = v
  const list = it && v.tab === 'clip' && (it.type === 'clip' || it.type === 'over') && !v.alone
    ? [...player.all.paths.values()].filter((p) => p.kind === 'thing' && p.source === it.source && momentOf(v, it.id) >= known(p)[0] - 1 && momentOf(v, it.id) <= known(p)[1] + 1)
    : []
  if (!list.length) { v.marks?.remove(); v.marks = null; return }
  if (!v.marks) { v.marks = el('div', { class: 'video-spots', 'aria-hidden': 'true' }); v.frame.append(v.marks) }
  over(v, v.marks)
  v.marks.replaceChildren(...list.map((p) => ({ p, s: spotAt(player.all, v.canvas, p, player.time) })).filter(({ s }) => s).map(({ p, s }) => el('i', { style: `left:${s.x * 100}%;top:${s.y * 100}%`, title: p.name }, el('span', {}, p.name))))
}

// Draws a box round something on the video, to follow it.
function startBoxing (v, clip) {
  v.player.pause()
  if (v.player.time < clip.start || v.player.time >= clip.end) v.player.seek(clip.start)
  v.boxing = clip.id
  v.redrawPanel()
  over(v, v.overlay)
  v.overlay.dataset.mode = 'boxing'
  const sheet = el('div', { class: 'video-boxing' })
  v.overlay.replaceChildren(sheet)
  sheet.addEventListener('pointerdown', (ev) => {
    ev.preventDefault()
    sheet.setPointerCapture(ev.pointerId)
    const r = sheet.getBoundingClientRect()
    const at = (e) => [Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)), Math.max(0, Math.min(1, (e.clientY - r.top) / r.height))]
    const [from, box] = [at(ev), el('i')]
    let to = from
    sheet.replaceChildren(box)
    sheet.onpointermove = (e) => { to = at(e); Object.assign(box.style, { left: `${Math.min(from[0], to[0]) * 100}%`, top: `${Math.min(from[1], to[1]) * 100}%`, width: `${Math.abs(to[0] - from[0]) * 100}%`, height: `${Math.abs(to[1] - from[1]) * 100}%` }) }
    sheet.onpointerup = () => {
      sheet.onpointermove = sheet.onpointerup = null
      if (Math.abs(to[0] - from[0]) * r.width < 8 || Math.abs(to[1] - from[1]) * r.height < 8) { sheet.replaceChildren(); return }
      v.stopBoxing()
      followBox(v, clip.id, from, to)
    }
  })
}

function followBox (v, id, from, to) {
  const { all, time } = v.player
  const c = [...all.clips, ...all.overs].find((x) => x.id === id)
  const p = c && v.player.pictureOf(c)
  if (!p) return
  const at = momentOf(v, id)
  // From the frame back to the picture as it was taken.
  const back = undone(toFrame(all, v.canvas, c, p, time, at))
  const corners = [[from[0], from[1]], [to[0], from[1]], [from[0], to[1]], [to[0], to[1]]].map(([x, y]) => put(back, [x * v.canvas.width, y * v.canvas.height])).map(([x, y]) => [x, y * p.width / p.height])
  const [xs, ys] = [0, 1].map((i) => corners.map((q) => Math.max(0, Math.min(1, q[i]))))
  const box = { x: Math.min(...xs), y: Math.min(...ys), w: Math.max(...xs) - Math.min(...xs), h: Math.max(...ys) - Math.min(...ys) }
  const n = [...all.paths.values()].filter((q) => q.kind === 'thing').length
  work(v, $t('Tracking the object'), async (how) => {
    const found = await followThing(v, c, box, at, $t('Object {n}', { n: n + 1 }), how)
    const short = (found.from > c.in + SECOND / 4 ? 1 : 0) + (found.to < c.out - SECOND / 4 ? 1 : 0)
    toast(short ? $t('Tracked for part of the clip. It was hidden or left the picture for the rest.') : $t('Tracked through the whole clip.'))
  }, 'track')
}

// Where a title or a picture is, in the frame: its middle and size, 0..1.
function boxOf (v, it) {
  const t = v.player.time
  const { x, y, size: k } = nowAt(v.player.all, v.canvas, it, t)
  if (it.type === 'title') { const b = titleBox(v.player.ctx, { ...it, size: k }); return { x, y, w: b.w, h: b.h } }
  const p = v.player.pictureOf(it)
  if (!p) return null
  const r = placeOf(v.canvas, it, v.player.all.looks.get(it.id), p)
  return { x, y, w: r.w * k / v.canvas.width, h: r.h * k / v.canvas.height }
}

// The overlay, right over the picture.
const laidOver = (v) => over(v, v.overlay)
function over (v, node) {
  const [cr, fr] = [v.canvas.getBoundingClientRect(), v.frame.getBoundingClientRect()]
  Object.assign(node.style, { left: `${cr.left - fr.left}px`, top: `${cr.top - fr.top}px`, width: `${cr.width}px`, height: `${cr.height}px` })
}

// What the camera goes to: a ring to drag.
function aimOverlay (v, clip) {
  const p = v.player.pictureOf(clip)
  if (!p) return
  laidOver(v)
  v.overlay.dataset.mode = 'aim'
  const r = placeOf(v.canvas, clip, v.player.all.looks.get(clip.id), p)
  let ring = v.overlay.querySelector('.video-aim')
  if (!ring) {
    ring = el('div', { class: 'video-aim', title: $t('Drag to set the target of the camera move') })
    v.overlay.replaceChildren(ring)
    ring.addEventListener('pointerdown', (ev) => {
      if (!v.writable()) return
      ev.preventDefault()
      v.player.pause()
      ring.setPointerCapture(ev.pointerId)
      const move = (e) => {
        const c = pickedThing(v)
        const box = v.overlay.getBoundingClientRect()
        const { x, y, w, h } = ring.over
        if (c?.type === 'clip') setClip(v.ydoc, v.duration, c.id, { aimX: ((e.clientX - box.left) / box.width * v.canvas.width - x) / w, aimY: ((e.clientY - box.top) / box.height * v.canvas.height - y) / h })
      }
      ring.addEventListener('pointermove', move)
      ring.addEventListener('lostpointercapture', () => ring.removeEventListener('pointermove', move), { once: true })
    })
  }
  ring.over = r
  Object.assign(ring.style, { left: `${(r.x + clip.aimX * r.w) / v.canvas.width * 100}%`, top: `${(r.y + clip.aimY * r.h) / v.canvas.height * 100}%` })
}

// Dragged, turned, or made larger by its corner.
function placeThing (v, box) {
  box.addEventListener('pointerdown', (ev) => {
    const it = pickedThing(v)
    if (!v.writable() || !it) return
    ev.preventDefault()
    v.player.pause()
    box.setPointerCapture(ev.pointerId)
    const t = v.player.time
    const r = v.overlay.getBoundingClientRect()
    const was = nowAt(v.player.all, v.canvas, it, t)
    const put = (there) => { const own = ownAt(v.player.all, v.canvas, it, t, there); it.type === 'title' && 'size' in own ? setterOf(v, it)(own) : setMoving(v, it, own) }
    const mid = [r.left + was.x * r.width, r.top + was.y * r.height]
    const far = (e) => Math.hypot(e.clientX - mid[0], e.clientY - mid[1])
    // (The middle, both ways, holds on a little.)
    const near = (x) => (Math.abs(x - 0.5) < 0.012 ? 0.5 : x)
    // (What fills the picture goes on filling it.)
    const b = it.fill && !it.turn && boxOf(v, it)
    const over = (x, wide) => (b && wide >= 1 ? Math.max(1 - wide / 2, Math.min(wide / 2, x)) : x)
    const how = ev.target.dataset.h
    const move = (e) => {
      if (how === 'size') { put({ size: was.size * far(e) / far(ev) }) } else if (how === 'turn') {
        const a = Math.round(Math.atan2(e.clientX - mid[0], mid[1] - e.clientY) * 180 / Math.PI)
        put({ turn: [0, 90, -90, 180, 45, -45].find((k) => Math.abs(k - a) < 4) ?? a })
      } else put({ x: over(near(was.x + (e.clientX - ev.clientX) / r.width), b.w), y: over(near(was.y + (e.clientY - ev.clientY) / r.height), b.h) })
    }
    box.addEventListener('pointermove', move)
    box.addEventListener('lostpointercapture', () => box.removeEventListener('pointermove', move), { once: true })
  })
}

// ---- saving ----------------------------------------------------------------------------------------------

const EXT = /\.([a-z0-9]+)$/i

// Where every clip goes, for another program (@commonplace/video/interchange).
async function saveCut (v, how) {
  let p = null
  try {
    const m = await media()
    p = await m.plan({ ydoc: v.ydoc, duration: v.duration, url: v.url })
    const files = new Map()
    for (const [source, i] of p.inputs) {
      const item = [...p.all.clips, ...p.all.overs, ...p.all.sounds].find((c) => c.source === source)
      files.set(source, { name: source ? item.name : v.name, still: Boolean(i.image), seconds: i.input ? await i.input.computeDuration() : 0, picture: Boolean(i.image || await i.input.getPrimaryVideoTrack()), sound: Boolean(i.input && await i.input.getPrimaryAudioTrack()) })
    }
    const { writeFcpxml, writeEdl } = await import('@commonplace/video/interchange')
    const name = v.name.replace(EXT, '')
    const saved = await cp.saveText(`${name}.${how}`, (how === 'edl' ? writeEdl : writeFcpxml)({ all: p.all, files, name, fps: p.fps, width: p.size.width, height: p.size.height }))
    if (saved) toast($t('{saved} saved. Keep the video files in the same folder so that the other program can find them.', { saved }), null, { timeout: 7000 })
  } catch (err) { toast(cleanError(err)) } finally { p?.close() }
}

async function saveVideo (v, where) {
  if (v.saving) return
  v.player.pause()
  const stop = new AbortController()
  v.saving = stop
  const line = el('p', { class: 'fineprint-plain' }, $t('Preparing…'))
  const bar = el('progress', { max: '1', value: '0', 'aria-label': $t('Exporting') })
  v.actions.hidden = false
  v.actions.replaceChildren(line, bar, el('button', { type: 'button', class: 'btn btn-quiet', onclick: () => stop.abort() }, $t('Stop')))
  let p = null
  let id = null
  try {
    const m = await media()
    const was = EXT.exec(v.name)?.[1]?.toLowerCase()
    p = await m.plan({ ydoc: v.ydoc, duration: v.duration, url: v.url, ext: was })
    if (where === 'file' && p.ext !== was) throw new Error($t('This computer can’t create .{was} files. Save it as a new video instead.', { was }))
    const begun = await cp.videoBegin(v.o.docId, $t('{name}{isFile, select, true {} other { (edited)}}.{ext}', { name: v.name.replace(EXT, ''), isFile: where === 'file', ext: p.ext }), where, p.bytes)
    if (!begun) return
    id = begun
    const started = performance.now()
    await m.make(p, {
      signal: stop.signal,
      write: (at, bytes) => cp.videoWrite(id, at, bytes),
      tell: (done) => {
        bar.value = done
        const left = done > 0.02 ? ((performance.now() - started) / done) * (1 - done) / 1000 : null
        line.textContent = done >= 1 ? $t('Finishing…') : $t('Exporting: {done}%{isLeft2, select, true {} other {{isLeft, select, true {, about {left} minutes left} other {, about {value} seconds left}}}}', { done: Math.floor(done * 100), left: !(left == null) && left > 90 ? Math.round(left / 60) : '', value: !(left == null) && !(left > 90) ? Math.max(1, Math.round(left / 5) * 5) : '', isLeft: !(left == null) && left > 90, isLeft2: left == null })
      }
    })
    const res = await cp.videoFinish(id)
    id = null
    if (v.gone) return
    if (where === 'drive') { toast($t('Saved as a new video next to this one'), { label: $t('Open'), run: () => openFile(res.docId) }); return }
    if (where === 'disk') { toast($t('Saved {name} ({formatBytes})', { name: res.name, formatBytes: formatBytes(res.size) })); return }
    toast(where !== 'file' ? $t('Saved {name}', { name: res.name }) : res.trashed ? $t('Saved. The original is in this computer’s Trash.') : $t('Saved. The previous version is under Earlier versions.'))
    v.local.saved(where, res.rel)
  } catch (err) {
    if (!err.stopped) toast(cleanError(err))
  } finally {
    p?.close()
    if (id) cp.videoCancel(id).catch(() => {})
    v.saving = null
    v.actions.hidden = true
    v.actions.replaceChildren()
  }
}
