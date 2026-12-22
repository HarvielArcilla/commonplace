// commonVideo: a video shown with its edits, and the editor around it.
// Edits are shared values in the video's own file (@commonplace/video/
// model), so everyone with the video sees them as they're made, and the
// upload itself never changes. Saving makes a new video.

import * as Y from 'yjs'
import {
  isEdited, splitAt, addClip, setClip, removeClip, copyLook, lookOf, lookParts, addTitle, setTitle, removeTitle, addSound, setSound, removeSound,
  setFrame, resetAll, trimClip, CLIPS, TITLES, SOUND, FRAME, CAPTIONS, SHAPES, SPEEDS, SECOND
} from '@commonplace/video/model'
import { el, svg, toast, cleanError, openMenu } from './ui.js'
import { icons } from './icons.js'
import { cp, formatBytes, openFile } from './state.js'
import { createPlayer, titleBox, placeOf } from './video-play.js'
import { createLoudness } from './video-loud.js'
import { captionsTab } from './video-captions.js'
import { createTimeline, clock } from './video-timeline.js'
import { slider, syncPanel, drawOverlay } from './photo-view.js'
import { countTones, drawTones } from './photo-grade.js'

let mediaModule = null
const media = () => (mediaModule ||= import('./video-media.js'))

const secs = (x) => `${Number(x).toFixed(1)} s`

// parent, src, name, writable: as for a photo. o: the open file. near(): the
// videos, pictures and sounds beside it, [{ source, name, kind }];
// srcOf(source): one's address, or null when it isn't here.
// local: for a video on this computer, whether it can be saved over
// (inPlace), and what to do once it is (saved). subtitles(video): puts any
// on the plain player.
export function mountVideo ({ parent, src, o, name, near, srcOf, writable = () => false, local = null, subtitles = () => {}, onMode = () => {} }) {
  const { ydoc } = o
  const v = { o, ydoc, name, local, writable, editing: false, gone: false, duration: 0, picked: null, tab: 'clip', urls: new Map(), lengths: new Map(), saving: null }
  v.root = el('div', { class: 'video-app' })
  parent.replaceChildren(v.root)

  v.url = (source) => {
    if (!source) return Promise.resolve(src)
    if (!v.urls.has(source)) v.urls.set(source, Promise.resolve(srcOf(source)).catch(() => null).then((found) => { if (!found) v.urls.delete(source); return found }))
    return v.urls.get(source)
  }
  v.near = near
  v.redrawPanel = () => drawPanel(v, true)

  // As it came: the browser's own player.
  function plain () {
    const video = el('video', { src, controls: true, preload: 'metadata' })
    subtitles(video)
    v.root.className = 'video-app'
    v.root.replaceChildren(el('div', { class: 'file-stage-media' }, video))
    v.plain = video
  }

  async function lengthIsKnown () {
    if (v.duration) return
    const probe = v.plain || el('video', { src, preload: 'metadata' })
    if (probe.readyState < 1) await new Promise((resolve, reject) => { probe.addEventListener('loadedmetadata', resolve, { once: true }); probe.addEventListener('error', () => reject(new Error('This video can’t be played on this computer, so it can’t be edited here.')), { once: true }) })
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
  v.undo = new Y.UndoManager([CLIPS, TITLES, SOUND, FRAME, CAPTIONS].map((n) => ydoc.getMap(n)), { trackedOrigins: new Set([null]), captureTimeout: 400 })
  scope(v)
  const onKey = (e) => keys(v, e)
  document.addEventListener('keydown', onKey)
  plain()
  if (isEdited(ydoc)) show().catch(() => {})

  return {
    get editing () { return v.editing },
    get edited () { return isEdited(ydoc) },
    async toggleEditor () { v.editing = !v.editing; if (!v.editing) v.picked = null; try { await show() } catch (err) { v.editing = false; toast(cleanError(err)) } return v.editing },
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
  const ids = new Set([...v.ydoc.getMap(CLIPS).keys()].map((k) => k.slice(0, k.indexOf('.'))))
  v.scoped ||= new Set()
  for (const id of ['first', ...ids]) if (!v.scoped.has(id)) { v.scoped.add(id); v.undo.addToScope(lookParts(v.ydoc, id)) }
}

function tearDown (v) {
  v.player?.destroy()
  v.timeline?.destroy()
  v.loud?.destroy()
  v.room?.disconnect()
  v.player = v.timeline = null
}

// ---- around the picture ------------------------------------------------------------------------

function build (v) {
  v.canvas = el('canvas', { class: 'video-canvas', 'aria-label': v.name })
  v.overlay = el('div', { class: 'photo-overlay' })
  v.frame = el('div', { class: 'photo-frame' }, v.canvas, v.overlay)
  v.panel = el('aside', { class: 'photo-panel', hidden: true, 'aria-label': 'Edit the video' })
  v.playButton = el('button', { type: 'button', class: 'btn btn-quiet btn-icon', onclick: () => (v.player.playing ? v.player.pause() : v.player.play()) })
  v.time = el('span', { class: 'video-time' })
  v.scrub = el('input', { type: 'range', min: '0', step: '1', class: 'video-scrub', 'aria-label': 'Where it is', oninput: () => { v.player.seek(Number(v.scrub.value)) } })
  v.loud = createLoudness({ url: v.url, media, onMore: () => v.timeline?.soon() })
  v.player = createPlayer({
    loud: v.loud,
    ydoc: v.ydoc,
    duration: v.duration,
    url: v.url,
    canvas: v.canvas,
    onFrame: () => atFrame(v),
    onState: () => { v.playButton.replaceChildren(svg(v.player.playing ? icons.pause : icons.play)); v.playButton.title = v.player.playing ? 'Pause (Space)' : 'Play (Space)'; v.playButton.setAttribute('aria-label', v.player.playing ? 'Pause' : 'Play') },
    onMissing: (item) => toast(`“${item.name || v.name}” isn’t on this computer, or can’t be played here.`)
  })
  v.playButton.append(svg(icons.play))
  v.playButton.title = 'Play (Space)'
  v.playButton.setAttribute('aria-label', 'Play')
  v.tools = el('div', { class: 'video-tools' })
  v.timeline = createTimeline({
    get player () { return v.player },
    get duration () { return v.duration },
    get picked () { return v.picked },
    loud: v.loud,
    ydoc: v.ydoc,
    url: v.url,
    media,
    writable: v.writable,
    longest: (source) => (source ? v.lengths.get(source) || Infinity : v.duration),
    pick: (id) => pick(v, id)
  })
  v.root.className = 'video-app video-edited'
  v.root.replaceChildren(el('div', { class: 'video-main' }, v.frame, v.panel), v.tools, v.timeline.root)
  v.room = new ResizeObserver(() => {
    const dpr = window.devicePixelRatio || 1
    v.player?.setRoom((v.frame.clientWidth - 32) * dpr, (v.frame.clientHeight - 32) * dpr)
  })
  v.room.observe(v.frame)
}

const typing = (t) => t?.closest?.('input:not([type=range], [type=checkbox]), textarea, select, [contenteditable=true]')

function keys (v, e) {
  if (!v.player || typing(e.target) || document.querySelector('dialog[open]') || e.defaultPrevented) return
  if (!v.root.contains(e.target) && e.target !== document.body && !v.root.parentNode?.contains(e.target)) return
  const mod = e.metaKey || e.ctrlKey
  const frame = SECOND / 30
  const act = mod
    ? { z: () => v.editing && (e.shiftKey ? v.undo.redo() : v.undo.undo()) }[e.key.toLowerCase()]
    : {
        ' ': () => (v.player.playing ? v.player.pause() : v.player.play()),
        ArrowLeft: () => { v.player.pause(); v.player.seek(v.player.time - (e.shiftKey ? SECOND : frame)) },
        ArrowRight: () => { v.player.pause(); v.player.seek(v.player.time + (e.shiftKey ? SECOND : frame)) },
        Home: () => v.player.seek(0),
        End: () => v.player.seek(v.player.all.length),
        ...(v.editing && v.writable() ? { s: () => cut(v), Delete: () => remove(v), Backspace: () => remove(v) } : {})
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
  if (!v.editing) v.tools.replaceChildren(v.playButton, v.scrub, v.time)
  else drawTools(v)
  v.scrub.max = String(v.player.all.length)
  const open = v.panel.hidden
  v.panel.hidden = !v.editing
  if (v.editing) { v.timeline.draw(); drawPanel(v, open) } else v.overlay.replaceChildren()
}

function atFrame (v) {
  const { time, all, playing } = v.player
  const dpr = window.devicePixelRatio || 1
  v.canvas.style.width = `${v.canvas.width / dpr}px`
  v.canvas.style.height = `${v.canvas.height / dpr}px`
  const text = `${clock(time, v.editing)} / ${clock(all.length, v.editing)}`
  if (v.time.textContent !== text) v.time.textContent = text
  if (document.activeElement !== v.scrub || playing) v.scrub.value = String(time)
  if (!v.editing) return
  v.timeline.moveHead()
  overlay(v)
  if (v.tones && !playing) { clearTimeout(v.counting); v.counting = setTimeout(() => { if (!v.gone && v.tones?.isConnected && v.canvas.width) drawTones(v.tones, countTones(v.canvas)) }, 120) }
}

// ---- the tools over the timeline ------------------------------------------------------------------

function drawTools (v) {
  const ro = !v.writable() || null
  const tool = (label, title, onclick) => el('button', { type: 'button', class: 'btn btn-quiet', title, disabled: ro, onclick }, label)
  v.tools.replaceChildren(v.playButton, v.time,
    tool('Split', 'Cut in two at the line (S)', () => cut(v)),
    tool('Delete', 'Take out what’s picked (Delete)', () => remove(v)),
    el('span', { class: 'video-gap' }),
    tool('Add a clip…', 'A video or a picture from this folder, after the picked clip', (e) => adding(v, e.currentTarget, ['video', 'picture'])),
    tool('Add a title', 'Text over the picture, from the line on', () => {
      const { time, all } = v.player
      const start = Math.min(time, Math.max(0, all.length - SECOND))
      pick(v, addTitle(v.ydoc, { text: 'Title', start, end: Math.min(all.length, start + 3 * SECOND), x: 0.5, y: 0.5, size: 0.1 }), true)
      v.player.seek(start + SECOND / 2) // (past its fade, to see it)
    }),
    tool('Add a sound…', 'Music or a recording from this folder, from the line on', (e) => adding(v, e.currentTarget, ['sound'])),
    el('button', { type: 'button', class: 'btn btn-quiet', title: 'What’s said, over the picture', 'aria-pressed': String(v.picked === 'captions'), onclick: () => pick(v, v.picked === 'captions' ? null : 'captions') }, 'Captions'),
    el('span', { class: 'spacer' }),
    el('button', { type: 'button', class: 'btn btn-quiet btn-icon', title: 'Smaller', 'aria-label': 'Make the timeline smaller', onclick: () => v.timeline.zoomBy(1 / 1.6) }, '−'),
    el('button', { type: 'button', class: 'btn btn-quiet', title: 'Show all of it', onclick: () => v.timeline.fit() }, 'Fit'),
    el('button', { type: 'button', class: 'btn btn-quiet btn-icon', title: 'Bigger', 'aria-label': 'Make the timeline bigger', onclick: () => v.timeline.zoomBy(1.6) }, '+'))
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
  else if (!removeClip(v.ydoc, v.duration, it.id)) toast('It’s the only clip left.')
}

async function adding (v, button, kinds) {
  const list = (await v.near()).filter((n) => kinds.includes(n.kind))
  const what = kinds.includes('sound') ? 'sounds' : 'videos or pictures'
  if (!list.length) { toast(`There are no other ${what} in this folder. Put one next to this video and it’s here to add.`); return }
  openMenu(button, list.slice(0, 40).map((n) => ({
    label: n.name,
    onSelect: async () => {
      try {
        const length = n.kind === 'picture' ? 4 * SECOND : await (await media()).durationOf(await v.url(n.source))
        if (!length) throw new Error('This file has nothing to play.')
        v.lengths.set(n.source, n.kind === 'picture' ? Infinity : length)
        if (n.kind === 'sound') { pick(v, addSound(v.ydoc, { source: n.source, name: n.name, start: v.player.time, in: 0, out: length })); return }
        const after = pickedThing(v)
        const id = addClip(v.ydoc, v.duration, { source: n.source, name: n.name, kind: n.kind, length }, after?.type === 'clip' ? after.id : null)
        pick(v, id)
        v.player.seek(v.player.all.clips.find((c) => c.id === id).start)
      } catch (err) { toast(cleanError(err)) }
    }
  })))
}

// ---- what's picked, and the panel for it --------------------------------------------------------------

function pickedThing (v) {
  if (v.picked === 'captions') return { id: 'captions', type: 'captions' }
  const { clips, titles, sounds } = v.player.all
  for (const [type, list] of [['clip', clips], ['title', titles], ['sound', sounds]]) { const it = list.find((x) => x.id === v.picked); if (it) return { ...it, type } }
  return null
}

function pick (v, id, write = false) {
  if (v.picked === id && !write) return
  v.picked = id
  const it = pickedThing(v)
  if (it?.source) knowLength(v, it)
  if (it?.type === 'clip' && (v.player.time < it.start || v.player.time >= it.end) && !v.player.playing) v.player.seek(it.start + it.dissolve)
  drawAll(v)
  for (const b of v.timeline.root.querySelectorAll('.vt-block')) b.setAttribute('aria-pressed', 'false')
  v.timeline.draw()
  if (v.timeline.held) markPicked(v)
  if (write) v.panel.querySelector('textarea')?.select()
}

function markPicked (v) {
  const { clips, titles, sounds } = v.player.all
  for (const [cls, list] of [['.vt-clips', clips], ['.vt-titles', titles], ['.vt-sounds', sounds]]) v.timeline.root.querySelectorAll(`${cls} .vt-block`).forEach((b, i) => b.setAttribute('aria-pressed', String(list[i]?.id === v.picked)))
}

// How long another file is, so trimming stops at its end.
function knowLength (v, it) {
  if (v.lengths.has(it.source)) return
  v.lengths.set(it.source, it.kind === 'picture' ? Infinity : it.out)
  if (it.kind !== 'picture') Promise.all([media(), v.url(it.source)]).then(([m, src]) => src && m.durationOf(src)).then((n) => { if (n) v.lengths.set(it.source, n) }).catch(() => {})
}

const TABS = [['clip', 'Clip'], ['looks', 'Looks'], ['light', 'Light'], ['color', 'Color'], ['curve', 'Curve'], ['crop', 'Crop']]

function drawPanel (v, fresh = false) {
  const it = pickedThing(v)
  const type = it?.type || 'video'
  const sig = `${type}|${it?.id}|${v.tab}`
  const rebuild = fresh || v.panelFor !== sig
  if (rebuild) {
    v.panelFor = sig
    const body = el('div', { class: 'photo-tab-body' })
    v.tones = type === 'clip' && v.tab !== 'clip' ? el('canvas', { class: 'photo-tones', width: '560', height: '110', role: 'img', 'aria-label': 'How dark to light the picture is, from left to right' }) : null
    v.panel.replaceChildren(...[
      type === 'clip' ? el('div', { class: 'photo-tabs', role: 'tablist' }, ...TABS.map(([id, label]) => el('button', { type: 'button', role: 'tab', 'aria-selected': String(v.tab === id), onclick: () => { v.tab = id; v.clipView = null; drawPanel(v) } }, label))) : null,
      v.tones ? el('div', { class: 'photo-top' }, v.tones) : null,
      body,
      v.actions ||= el('div', { class: 'photo-actions' })
    ].filter(Boolean))
    drawActions(v)
  }
  const untouched = !isEdited(v.ydoc)
  for (const b of v.actions.querySelectorAll('.video-save')) b.disabled = untouched
  const cropping = type === 'clip' && v.tab === 'crop' ? it.id : null
  if (v.cropping !== cropping) { v.cropping = cropping; v.player.showWhole(cropping); if (cropping && v.player.under.clip.id !== cropping) v.player.seek(it.start + it.dissolve) }
  const body = v.panel.querySelector('.photo-tab-body')
  // (Not under a slider being dragged, or words being written.)
  const busy = !rebuild && body.contains(document.activeElement) && (document.activeElement.type === 'range' || typing(document.activeElement))
  if (type === 'clip' && v.tab !== 'clip') { colorTab(v, it, rebuild); v.player.redraw(); return }
  if (busy) return
  const ro = !v.writable()
  if (type === 'clip') body.replaceChildren(...clipTab(v, it, ro))
  else if (type === 'title') body.replaceChildren(...titleTab(v, it, ro))
  else if (type === 'sound') body.replaceChildren(...soundTab(v, it, ro))
  else if (type === 'captions') body.replaceChildren(...captionsTab(v, ro))
  else body.replaceChildren(...videoTab(v, ro))
}

const heading = (text) => el('p', { class: 'margin-heading photo-part' }, text)
const percent = (x) => `${Math.round(x)}%`

function choice (label, options, now, onPick, ro) {
  return el('label', { class: 'photo-slider video-choice' }, el('span', {}, label), el('select', { class: 'tool-select', disabled: ro || null, onchange: (e) => onPick(e.target.value) }, ...options.map(([value, text]) => el('option', { value: String(value), selected: String(value) === String(now) ? '' : null }, text))))
}

function clipTab (v, c, ro) {
  const set = (patch) => setClip(v.ydoc, v.duration, c.id, patch)
  const i = v.player.all.clips.findIndex((x) => x.id === c.id)
  const long = (c.end - c.start) / SECOND
  const most = Math.max(0.1, Math.min(5, Math.floor(long * 5) / 10))
  const fade = (label, key, max = most) => slider(label, c[key] / SECOND, 0, max, 0.1, (x) => set({ [key]: Math.round(x * SECOND) }), ro, secs)
  const still = c.kind === 'picture'
  return [
    c.name ? el('p', { class: 'fineprint-plain' }, c.name) : null,
    still ? slider('How long', long, 0.5, 30, 0.1, (x) => trimClip(v.ydoc, v.duration, c.id, { to: c.in + Math.round(x * SECOND) }), ro, secs) : choice('Speed', [...new Set([...SPEEDS, c.speed])].sort((a, b) => a - b).map((s) => [s, s === 1 ? 'As filmed' : `${s}×`]), c.speed, (x) => set({ speed: Number(x) }), ro),
    still ? null : slider('Volume', c.volume * 100, 0, 200, 1, (x) => set({ volume: x / 100 }), ro, percent),
    heading('In and out'),
    fade('Fade in', 'fadeIn'),
    fade('Fade out', 'fadeOut'),
    i ? fade('Dissolve', 'dissolve') : null,
    i ? el('p', { class: 'fineprint-plain' }, 'A dissolve melts the clip before into this one.') : null,
    heading('Camera'),
    choice('Moves', [['', 'Stays still'], ['in', 'Closer'], ['out', 'Back out'], ['left', 'Left'], ['right', 'Right'], ['up', 'Up'], ['down', 'Down']], c.camera, (x) => set({ camera: x }), ro),
    c.camera ? slider('How close', c.reach * 100, 105, 400, 1, (x) => set({ reach: x / 100 }), ro, percent) : null,
    c.camera ? el('p', { class: 'fineprint-plain' }, c.camera === 'in' || c.camera === 'out' ? 'Drag the ring on the picture to what it closes on.' : 'Drag the ring on the picture to choose the part it passes over.') : null,
    v.player.all.clips.length > 1 || v.player.all.frame.shape !== 'own' ? el('label', { class: 'video-check' }, el('input', { type: 'checkbox', checked: c.fill ? '' : null, disabled: ro || null, onchange: (e) => set({ fill: e.target.checked }) }), 'Fill the whole picture') : null
  ].filter(Boolean)
}

function titleTab (v, t, ro) {
  const set = (patch) => setTitle(v.ydoc, t.id, patch)
  const text = el('textarea', { rows: '3', disabled: ro || null, 'aria-label': 'What it says', oninput: () => set({ text: text.value }) })
  text.value = t.text
  return [
    text,
    slider('Size', t.size * 100, 2, 40, 0.5, (x) => set({ size: x / 100 }), ro, (x) => Math.round(x)),
    choice('Letters', [['serif', 'Serif'], ['sans', 'Plain']], t.font, (x) => set({ font: x }), ro),
    el('label', { class: 'photo-slider video-choice' }, el('span', {}, 'Color'), el('input', { type: 'color', value: t.color, disabled: ro || null, oninput: (e) => set({ color: e.target.value }) })),
    el('label', { class: 'video-check' }, el('input', { type: 'checkbox', checked: t.plate ? '' : null, disabled: ro || null, onchange: (e) => set({ plate: e.target.checked }) }), 'On a dark plate'),
    el('p', { class: 'fineprint-plain' }, 'Drag it on the picture to place it.')
  ]
}

function soundTab (v, s, ro) {
  const set = (patch) => setSound(v.ydoc, s.id, patch)
  const most = Math.max(0.1, Math.min(10, Math.floor((s.end - s.start) / SECOND * 5) / 10))
  return [
    el('p', { class: 'fineprint-plain' }, s.name),
    slider('Volume', s.volume * 100, 0, 200, 1, (x) => set({ volume: x / 100 }), ro, percent),
    slider('Fade in', s.fadeIn / SECOND, 0, most, 0.1, (x) => set({ fadeIn: Math.round(x * SECOND) }), ro, secs),
    slider('Fade out', s.fadeOut / SECOND, 0, most, 0.1, (x) => set({ fadeOut: Math.round(x * SECOND) }), ro, secs),
    slider('Dips by', s.duck * 100, 0, 100, 1, (x) => set({ duck: x / 100 }), ro, percent),
    el('p', { class: 'fineprint-plain' }, 'How much quieter it gets while someone’s talking in the video.')
  ]
}

const SHAPE_NAMES = { own: 'As filmed', '16:9': 'Wide (16:9)', '9:16': 'Tall (9:16)', '1:1': 'Square', '4:5': '4:5', '4:3': '4:3' }

function videoTab (v, ro) {
  const f = v.player.all.frame
  return [
    choice('Shape', SHAPES.map((s) => [s, SHAPE_NAMES[s]]), f.shape, (x) => setFrame(v.ydoc, { shape: x }), ro),
    choice('Size', [[0, 'Full size'], [1080, '1080p at most'], [720, '720p at most']], f.size, (x) => setFrame(v.ydoc, { size: Number(x) }), ro),
    el('p', { class: 'fineprint-plain' }, 'Click a clip below for its color, speed and sound. Drag its ends to trim it, or drag it to another place.')
  ]
}

// Looks, light, color, curve and crop: commonPhotos' own, on this clip.
function colorTab (v, clip, rebuild) {
  if (!v.clipView || v.clipView.id !== clip.id || rebuild) {
    const under = v.player.under
    const p = under.clip.id === clip.id ? under.picture : null
    v.clipView = {
      id: clip.id,
      name: v.name,
      ydoc: lookOf(v.ydoc, clip.id),
      writable: v.writable,
      tab: v.tab,
      mode: v.tab === 'crop' ? 'crop' : null,
      masks: new Map(),
      canvas: v.canvas,
      overlay: v.overlay,
      frame: v.frame,
      panel: v.panel,
      slider,
      full: p && { width: p.width, height: p.height },
      image: p && still(p),
      channel: v.clipView?.channel,
      hue: v.clipView?.hue,
      syncPanel: (again) => { syncPanel(v.clipView, again); extras(v, clip) }
    }
  }
  // (Its picture isn't here yet: again once it is.)
  if (!v.clipView.image) { v.waitingFor = clip.id; if (v.tab !== 'looks') v.clipView.image = Object.assign(document.createElement('canvas'), { width: 16, height: 9 }); else { v.panel.querySelector('.photo-tab-body').replaceChildren(); return } } else if (rebuild) v.waitingFor = null
  v.clipView.syncPanel(rebuild)
}

// The frame showing, small, to try looks on.
function still (p) {
  const k = Math.min(1, 640 / Math.max(p.width, p.height))
  const c = Object.assign(document.createElement('canvas'), { width: Math.max(1, Math.round(p.width * k)), height: Math.max(1, Math.round(p.height * k)) })
  c.getContext('2d').drawImage(p.image, 0, 0, c.width, c.height)
  return c
}

function extras (v, clip) {
  const body = v.panel.querySelector('.photo-tab-body')
  if (body.querySelector('.video-same') || v.player.all.clips.length < 2 || !v.writable() || v.tab === 'crop') return
  body.append(el('button', { type: 'button', class: 'btn btn-quiet video-same', onclick: () => { v.ydoc.transact(() => { for (const c of v.player.all.clips) if (c.id !== clip.id) copyLook(v.ydoc, clip.id, c.id, { crop: false }) }); toast('Every clip has this color now') } }, 'Use this color on every clip'))
}

// ---- on the picture: the crop, or the picked title ------------------------------------------------------

function overlay (v) {
  if (v.waitingFor && v.player.under.clip.id === v.waitingFor && v.player.under.picture) { v.waitingFor = null; v.clipView = null; drawPanel(v, true) }
  const it = pickedThing(v)
  if (v.cropping && v.clipView) { if (!v.overlay.querySelector('.photo-crop') || v.overlaySig !== cropSig(v)) { v.overlaySig = cropSig(v); drawOverlay(v.clipView, { crop: v.player.all.looks.get(v.cropping).crop }) } return }
  v.overlaySig = null
  if (it?.type === 'clip' && it.camera && v.tab === 'clip' && v.player.time >= it.start && v.player.time < it.end) { aimOverlay(v, it); return }
  if (it?.type !== 'title' || v.player.time < it.start || v.player.time >= it.end) { if (v.overlay.firstChild) v.overlay.replaceChildren(); return }
  laidOver(v)
  v.overlay.dataset.mode = 'title'
  let box = v.overlay.querySelector('.video-title-box')
  if (!box) { box = el('div', { class: 'video-title-box' }); v.overlay.replaceChildren(box); placeTitle(v, box) }
  const b = titleBox(v.player.ctx, it)
  Object.assign(box.style, { left: `${b.x * 100}%`, top: `${b.y * 100}%`, width: `${b.w * 100}%`, height: `${b.h * 100}%` })
}

// The overlay, right over the picture.
function laidOver (v) {
  const [cr, fr] = [v.canvas.getBoundingClientRect(), v.frame.getBoundingClientRect()]
  Object.assign(v.overlay.style, { left: `${cr.left - fr.left}px`, top: `${cr.top - fr.top}px`, width: `${cr.width}px`, height: `${cr.height}px` })
}

// What the camera goes to: a ring to drag.
function aimOverlay (v, clip) {
  const p = v.player.under.clip.id === clip.id && v.player.under.picture
  if (!p) return
  laidOver(v)
  v.overlay.dataset.mode = 'aim'
  const r = placeOf(v.canvas, clip, v.player.all.looks.get(clip.id), p)
  let ring = v.overlay.querySelector('.video-aim')
  if (!ring) {
    ring = el('div', { class: 'video-aim', title: 'Drag to what the camera goes to' })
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
const cropSig = (v) => `${v.cropping}|${JSON.stringify(v.player.all.looks.get(v.cropping)?.crop)}|${v.canvas.width}x${v.canvas.height}|${v.frame.clientWidth}x${v.frame.clientHeight}`

function placeTitle (v, box) {
  box.addEventListener('pointerdown', (ev) => {
    const it = pickedThing(v)
    if (!v.writable() || it?.type !== 'title') return
    ev.preventDefault()
    v.player.pause()
    box.setPointerCapture(ev.pointerId)
    const r = v.overlay.getBoundingClientRect()
    // (The middle, both ways, holds on a little.)
    const near = (x) => (Math.abs(x - 0.5) < 0.012 ? 0.5 : x)
    const move = (e) => setTitle(v.ydoc, it.id, { x: near(it.x + (e.clientX - ev.clientX) / r.width), y: near(it.y + (e.clientY - ev.clientY) / r.height) })
    box.addEventListener('pointermove', move)
    box.addEventListener('lostpointercapture', () => box.removeEventListener('pointermove', move), { once: true })
  })
}

// ---- saving ----------------------------------------------------------------------------------------------

function drawActions (v) {
  if (v.saving) return
  const save = (label, where, main) => el('button', { type: 'button', class: `btn video-save${main ? ' btn-primary' : where === 'disk' ? ' btn-quiet' : ''}`, onclick: () => saveVideo(v, where) }, label)
  v.actions.replaceChildren(...[
    el('div', { class: 'photo-buttons' },
      el('button', { type: 'button', class: 'btn btn-quiet', title: 'Undo (Ctrl or ⌘ Z)', onclick: () => v.undo.undo() }, 'Undo'),
      el('button', { type: 'button', class: 'btn btn-quiet', title: 'Redo', onclick: () => v.undo.redo() }, 'Redo'),
      el('button', { type: 'button', class: 'btn btn-quiet', disabled: !v.writable() || null, onclick: () => { v.picked = null; resetAll(v.ydoc, v.duration) } }, 'Back to the original')),
    v.local?.inPlace ? save('Save', 'file', true) : null,
    save('Save as a new video', v.local ? 'beside' : 'drive'),
    save('Save a copy…', 'disk')
  ].filter(Boolean))
}

const EXT = /\.([a-z0-9]+)$/i

async function saveVideo (v, where) {
  if (v.saving) return
  v.player.pause()
  const stop = new AbortController()
  v.saving = stop
  const line = el('p', { class: 'fineprint-plain' }, 'Getting ready…')
  const bar = el('progress', { max: '1', value: '0', 'aria-label': 'Making the video' })
  v.actions.replaceChildren(line, bar, el('button', { type: 'button', class: 'btn btn-quiet', onclick: () => stop.abort() }, 'Stop'))
  let p = null
  let id = null
  try {
    const m = await media()
    const was = EXT.exec(v.name)?.[1]?.toLowerCase()
    p = await m.plan({ ydoc: v.ydoc, duration: v.duration, url: v.url, ext: was })
    if (where === 'file' && p.ext !== was) throw new Error(`This computer can’t make .${was} files. Save it as a new video instead.`)
    const begun = await cp.videoBegin(v.o.docId, `${v.name.replace(EXT, '')}${where === 'file' ? '' : ' (edited)'}.${p.ext}`, where, p.bytes)
    if (!begun) return
    id = begun
    const started = performance.now()
    await m.make(p, {
      signal: stop.signal,
      write: (at, bytes) => cp.videoWrite(id, at, bytes),
      tell: (done) => {
        bar.value = done
        const left = done > 0.02 ? ((performance.now() - started) / done) * (1 - done) / 1000 : null
        line.textContent = done >= 1 ? 'Almost there…' : `Making the video: ${Math.floor(done * 100)}%${left == null ? '' : left > 90 ? `, about ${Math.round(left / 60)} minutes left` : `, about ${Math.max(1, Math.round(left / 5) * 5)} seconds left`}`
      }
    })
    const res = await cp.videoFinish(id)
    id = null
    if (v.gone) return
    if (where === 'drive') { toast('Saved as a new video next to this one', { label: 'Open', run: () => openFile(res.docId) }); return }
    if (where === 'disk') { toast(`Saved ${res.name} (${formatBytes(res.size)})`); return }
    toast(where !== 'file' ? `Saved ${res.name}` : res.trashed ? 'Saved. How it was is in this computer’s Trash.' : 'Saved. How it was is in its earlier versions.')
    v.local.saved(where, res.rel)
  } catch (err) {
    if (!err.stopped) toast(cleanError(err))
  } finally {
    p?.close()
    if (id) cp.videoCancel(id).catch(() => {})
    v.saving = null
    if (!v.gone && v.actions) { drawActions(v); drawPanel(v) }
  }
}
