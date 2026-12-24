// commonPhotos: a photo shown with its edits, and the editor beside it.
// Edits are a shared list in the photo's own file (@commonplace/photos/
// model), so everyone with the photo sees them as they're made, and the
// upload itself never changes. Saving makes a new picture.

import {
  readCrop, readEdits, isEdited, setAdjust, setCrop, setCurve, resetAll, curveTable, outputSize, insideBox, setEffects, ADJUSTMENTS, CHANNELS, CROP, ADJUST, CURVE, EFFECTS, LAYERS, STROKES, SPOTS
} from '@commonplace/photos/model'
import { createPhotoRenderer } from '@commonplace/photos/render'
import { paintSpots } from '@commonplace/photos/heal'
import { GRADE, autoLight, grayFrom } from '@commonplace/photos/grade'
import { SCOPES, drawScope } from '@commonplace/photos/scopes'
import * as Y from 'yjs'
import { el, toast, cleanError, dialog } from './ui.js'
import { cp, openFile } from './state.js'
import { countTones, drawTones, looksTab, gradeTools } from './photo-grade.js'
import { modeOf, spotsTab, drawPlaces, wirePlaces, pickColor, toHex } from './photo-places.js'
import { layersTab } from './photo-layers.js'
import { useOnOthers } from './photo-many.js'

const PREVIEW_MAX = 2048
const CLOSEST = 8 // times its own size

// parent: where it goes; src: the picture's address; o: the open file.
// local: for a picture on this computer, whether it can be saved over
// (inPlace), and what to do once it is (saved).
// near: the files beside it ([{ source, name }]); srcOf(source): the
// address of one.
export function mountPhoto ({ parent, src, o, name, writable = () => false, local = null, near = async () => [], srcOf = async () => null, onError = () => {} }) {
  const v = { o, ydoc: o.ydoc, name, local, near, srcOf, mode: null, layer: null, brush: { size: 0.06, soft: 0.6, tool: null, keep: false }, spot: null, spotSize: 0.015, zoom: 0, pan: [0, 0], gone: false }
  v.canvas = el('canvas', { class: 'photo-canvas', 'aria-label': name })
  v.overlay = el('div', { class: 'photo-overlay' })
  v.frame = el('div', { class: 'photo-frame' }, v.canvas, v.overlay)
  v.panel = el('aside', { class: 'photo-panel', hidden: true, 'aria-label': 'Edit the photo' })
  v.root = el('div', { class: 'photo-app' }, v.frame, v.panel)
  parent.replaceChildren(v.root)

  let frame = 0
  const redraw = () => { if (!frame) frame = requestAnimationFrame(() => { frame = 0; draw(v) }) }
  const roots = [...[CROP, ADJUST, CURVE, GRADE, EFFECTS, LAYERS].map((n) => v.ydoc.getMap(n)), v.ydoc.getArray(STROKES), v.ydoc.getArray(SPOTS)]
  const onChange = () => { redraw(); if (v.panel && !v.panel.hidden) syncPanel(v) }
  roots.forEach((r) => r.observeDeep(onChange))
  // Undo and redo your own edits (Cmd/Ctrl-Z, with Shift to redo).
  v.undo = new Y.UndoManager(roots, { trackedOrigins: new Set([null]), captureTimeout: 400 })
  const onKey = (e) => {
    if (e.key === ' ' && !e.target.closest?.('input, textarea, select, button')) { v.space = e.type === 'keydown'; v.frame.classList.toggle('photo-moving', v.space); if (v.zoom) e.preventDefault(); return }
    if (e.type === 'keyup') return
    if (e.key === 'Escape' && v.picking) { v.picking = null; syncPanel(v, true); return }
    if ((e.metaKey || e.ctrlKey) && '01'.includes(e.key) && v.image && v.root.isConnected) { e.preventDefault(); zoomTo(v, e.key === '0' ? 0 : 1); return }
    if (v.panel.hidden || !(e.metaKey || e.ctrlKey) || e.key.toLowerCase() !== 'z' || e.target.closest?.('input[type=text], textarea')) return
    e.preventDefault()
    e.shiftKey ? v.undo.redo() : v.undo.undo()
  }
  document.addEventListener('keydown', onKey)
  document.addEventListener('keyup', onKey)
  wireZoom(v)
  const resize = new ResizeObserver(redraw)
  resize.observe(v.frame)

  ;(async () => {
    const blob = await (await fetch(src)).blob()
    const full = await createImageBitmap(blob)
    if (v.gone) return
    v.full = { width: full.width, height: full.height }
    const k = Math.min(1, PREVIEW_MAX / Math.max(full.width, full.height))
    v.image = k < 1 ? await createImageBitmap(blob, { resizeWidth: Math.round(full.width * k), resizeHeight: Math.round(full.height * k), resizeQuality: 'high' }) : full
    v.blob = blob
    v.gl = createPhotoRenderer(v.canvas, { onReady: redraw })
    v.gl.setImage(v.image)
    draw(v)
  })().catch((err) => { if (!v.gone) onError(err) })

  v.writable = writable
  v.slider = slider
  v.redraw = redraw
  v.syncPanel = (rebuild) => syncPanel(v, rebuild)
  v.healedPicture = () => (showSpots(v, readEdits(v.ydoc).spots), v.healed?.canvas || paintSpots(document.createElement('canvas'), v.image, []))
  wirePlaces(v.overlay, () => v, redraw)
  return {
    // As it's seen: with its edits, or the file itself.
    async picture () { if (!v.blob) throw new Error('The photo is still opening.'); return isEdited(v.ydoc) ? makePicture(v, typeFor(name)) : v.blob },
    get edited () { return isEdited(v.ydoc) },
    toggleEditor () { v.panel.hidden ? openPanel(v) : closePanel(v); return !v.panel.hidden },
    get editing () { return !v.panel.hidden },
    destroy () {
      v.gone = true
      cancelAnimationFrame(frame)
      resize.disconnect()
      roots.forEach((r) => r.unobserveDeep(onChange))
      document.removeEventListener('keydown', onKey)
      document.removeEventListener('keyup', onKey)
      v.undo.destroy()
      v.gl?.destroy()
    }
  }
}

// ---- drawing --------------------------------------------------------------------------

const edits = (v) => (v.before ? { ...readEdits(v.plain ||= new Y.Doc()), crop: readCrop(v.ydoc) } : readEdits(v.ydoc))

// The picture given to the graphics card, with its spots filled in. (A new
// one is put onto what's there; only a change to an old one starts over.)
function showSpots (v, spots) {
  const want = spots.map((s) => JSON.stringify(s))
  const has = v.healed?.spots || []
  if (want.length === has.length && want.every((s, i) => s === has[i])) return
  const same = has.length && want.length > has.length && has.every((s, i) => s === want[i])
  v.healed = want.length ? { spots: want, canvas: paintSpots(v.healed?.canvas || document.createElement('canvas'), v.image, spots, same ? has.length : 0) } : null
  v.gl.setImage(v.healed?.canvas || v.image)
}

function draw (v) {
  if (!v.gl || v.gone) return
  const e = edits(v)
  v.mode = v.panel.hidden || v.before ? null : modeOf(v)
  showSpots(v, e.spots)
  // While cropping, the whole picture shows, with the crop over it.
  const shown = v.mode === 'crop' ? { ...e, crop: { ...e.crop, box: { x: 0, y: 0, w: 1, h: 1 }, rotate: 0, flip: false } } : e
  const box = v.frame.getBoundingClientRect()
  const dpr = window.devicePixelRatio || 1
  const out = outputSize(v.image.width, v.image.height, shown.crop)
  // Zoomed: so many screen pixels to one of the picture's own. If not, it
  // fits the frame, keeping its shape.
  const own = outputSize(v.full.width, v.full.height, shown.crop).width / dpr
  v.fitted = Math.min((box.width - 32) / out.width, (box.height - 32) / out.height, 2 / dpr) * out.width / own
  const width = Math.max(1, own * (v.zoom || v.fitted))
  const height = (width * out.height) / out.width
  // (No more pixels than show.)
  v.gl.draw(shown, { scale: Math.min(1, (width * dpr) / out.width), painting: v.painting, reveal: v.tab === 'layers' && !v.panel.hidden && v.reveal ? v.layer : null })
  const [mx, my] = [Math.max(0, (width - box.width) / 2 + 60), Math.max(0, (height - box.height) / 2 + 60)]
  v.pan = v.zoom ? [Math.max(-mx, Math.min(mx, v.pan[0])), Math.max(-my, Math.min(my, v.pan[1]))] : [0, 0]
  Object.assign(v.canvas.style, { width: `${width}px`, height: `${height}px`, transform: v.zoom ? `translate(${v.pan[0]}px, ${v.pan[1]}px)` : '', imageRendering: v.zoom >= 3 ? 'pixelated' : '' })
  v.zoomed.textContent = `${Math.round((v.zoom || v.fitted) * 100)}%`
  drawOverlay(v, e)
  if (v.tones && !v.panel.hidden && !v.before) { clearTimeout(v.counting); v.counting = setTimeout(() => { if (!v.gone) showScope(v, v.canvas) }, 80) }
}

// ---- zooming ----------------------------------------------------------------------------

// k: 0 to fit, else how many screen pixels to one of the picture's. (x, y):
// a place on screen that stays where it is.
function zoomTo (v, k, x = null, y = null) {
  if (!v.fitted) return
  const was = v.zoom || v.fitted
  const next = k && Math.min(CLOSEST, Math.max(Math.min(v.fitted, 1) * 0.5, k))
  const r = v.frame.getBoundingClientRect()
  const [px, py] = [(x ?? r.left + r.width / 2) - r.left - r.width / 2, (y ?? r.top + r.height / 2) - r.top - r.height / 2]
  if (next) v.pan = [px - ((px - v.pan[0]) * next) / was, py - ((py - v.pan[1]) * next) / was]
  v.zoom = next
  // (The small copy is fine until it's looked at closely.)
  if (v.zoom * v.full.width > v.image.width * 1.1 && v.image.width < v.full.width && !v.sharper) {
    v.sharper = createImageBitmap(v.blob).then((full) => {
      if (v.gone || Math.max(full.width, full.height) > v.gl.maxSize) return
      v.image = full
      v.healed = null
      v.gl.setImage(full)
      draw(v)
    }).catch(() => {})
  }
  v.redraw()
}

function wireZoom (v) {
  const step = (by) => zoomTo(v, (v.zoom || v.fitted) * by)
  v.zoomed = el('button', { type: 'button', class: 'board-zoom-label', title: 'Show all of it (Ctrl or ⌘ 0)', onclick: () => zoomTo(v, v.zoom ? 0 : 1) }, '')
  v.root.append(el('div', { class: 'board-zoom photo-zoom' },
    el('button', { type: 'button', class: 'tool', title: 'Zoom out', 'aria-label': 'Zoom out', onclick: () => step(1 / 1.5) }, '−'), v.zoomed,
    el('button', { type: 'button', class: 'tool', title: 'Zoom in', 'aria-label': 'Zoom in', onclick: () => step(1.5) }, '+')))
  v.frame.addEventListener('wheel', (e) => {
    if (!v.image) return
    if (e.ctrlKey || e.metaKey) { e.preventDefault(); zoomTo(v, (v.zoom || v.fitted) * Math.exp(-e.deltaY * 0.01), e.clientX, e.clientY) } else if (v.zoom) { e.preventDefault(); v.pan = [v.pan[0] - e.deltaX, v.pan[1] - e.deltaY]; v.redraw() }
  }, { passive: false })
  // Dragged about: with the space bar, the middle button, or when nothing else would come of it.
  v.frame.addEventListener('pointerdown', (e) => {
    if (!v.zoom || !(v.space || e.button === 1 || (e.button === 0 && !v.mode))) return
    e.preventDefault()
    const from = [e.clientX - v.pan[0], e.clientY - v.pan[1]]
    v.frame.setPointerCapture(e.pointerId)
    const move = (m) => { v.pan = [m.clientX - from[0], m.clientY - from[1]]; v.redraw() }
    v.frame.addEventListener('pointermove', move)
    v.frame.addEventListener('lostpointercapture', () => v.frame.removeEventListener('pointermove', move), { once: true })
  })
}

// ---- the panel ------------------------------------------------------------------------------

function openPanel (v) {
  v.panel.hidden = false
  v.tones = el('canvas', { class: 'photo-tones', width: '560', height: '110', role: 'img', 'aria-label': 'How dark to light the photo is, from left to right' })
  const before = el('button', { type: 'button', class: 'btn btn-quiet photo-before', title: 'Hold to see the photo as it was taken' }, 'Before')
  const show = (on) => { if (Boolean(v.before) !== on) { v.before = on; draw(v) } }
  before.addEventListener('pointerdown', (e) => { before.setPointerCapture(e.pointerId); show(true) })
  for (const done of ['pointerup', 'pointercancel', 'blur', 'keyup']) before.addEventListener(done, () => show(false))
  before.addEventListener('keydown', (e) => { if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); show(true) } })
  v.panel.replaceChildren(
    el('div', { class: 'photo-top' }, v.tones, scopeChooser(v), before),
    el('div', { class: 'photo-tabs', role: 'tablist' }, ...[['looks', 'Looks'], ['light', 'Light'], ['color', 'Color'], ['curve', 'Curve'], ['effects', 'Effects'], ['crop', 'Crop'], ['spots', 'Spots'], ['layers', 'Layers']].map(([id, label]) =>
      el('button', { type: 'button', role: 'tab', 'data-tab': id, 'aria-selected': 'false', onclick: () => setTab(v, id) }, label))),
    el('div', { class: 'photo-tab-body' }),
    el('div', { class: 'photo-actions' },
      el('div', { class: 'photo-buttons' },
        el('button', { type: 'button', class: 'btn btn-quiet', title: 'Undo (Ctrl or ⌘ Z)', onclick: () => v.undo.undo() }, 'Undo'),
        el('button', { type: 'button', class: 'btn btn-quiet', title: 'Redo', onclick: () => v.undo.redo() }, 'Redo'),
        el('button', { type: 'button', class: 'btn btn-quiet', onclick: () => { if (v.writable()) resetAll(v.ydoc) } }, 'Back to the original')),
      ...(v.local
        ? [v.local.inPlace ? el('button', { type: 'button', class: 'btn btn-primary', onclick: () => savePicture(v, 'file') }, 'Save') : null, el('button', { type: 'button', class: 'btn', onclick: () => savePicture(v, 'beside') }, 'Save as a new picture')]
        : [el('button', { type: 'button', class: 'btn', onclick: () => savePicture(v, 'drive') }, 'Save as a new picture')]),
      el('div', { class: 'photo-buttons' },
        el('button', { type: 'button', class: 'btn btn-quiet', onclick: () => savePicture(v, 'disk') }, 'Save a copy…'),
        el('button', { type: 'button', class: 'btn btn-quiet', title: 'Put the same light, color and look on other photos in this folder', onclick: () => useOnOthers(v, pictureFrom) }, 'Use on other photos…'))))
  setTab(v, v.tab || 'light')
  v.frame.dispatchEvent(new Event('resize'))
}

function closePanel (v) {
  v.panel.hidden = true
  draw(v)
}

function setTab (v, tab) {
  v.tab = tab
  v.picking = null
  for (const b of v.panel.querySelectorAll('[data-tab]')) b.setAttribute('aria-selected', String(b.dataset.tab === tab))
  syncPanel(v, true)
}

// How the light falls, or another of the scopes, from what's drawn.
export function showScope (v, source) {
  // (As many points as it has room for, so a circle is one.)
  const [w, h] = [Math.round(v.tones.clientWidth * 2), Math.round(v.tones.clientHeight * 2)]
  if (w && h && (v.tones.width !== w || v.tones.height !== h)) { v.tones.width = w; v.tones.height = h }
  if (!v.scope || v.scope === 'tones') { drawTones(v.tones, countTones(source)); return }
  const k = Math.min(1, 240 / Math.max(source.width, source.height))
  const c = v.scoped ||= document.createElement('canvas')
  c.width = Math.max(1, Math.round(source.width * k))
  c.height = Math.max(1, Math.round(source.height * k))
  const g = c.getContext('2d', { willReadFrequently: true })
  g.drawImage(source, 0, 0, c.width, c.height)
  drawScope(v.tones, v.scope, { data: g.getImageData(0, 0, c.width, c.height).data, width: c.width, height: c.height })
}
export const scopeChooser = (v) => el('select', { class: 'photo-scope', 'aria-label': 'What this shows', onchange: (e) => { v.scope = e.target.value; e.target.parentNode.classList.toggle('tall', v.scope === 'vector'); (v.redraw || v.player.redraw)() } }, ...SCOPES.map(([id, label]) => el('option', { value: id, selected: id === (v.scope || 'tones') ? '' : null }, label)))

// home: what a double-click puts it back to.
export function slider (label, value, min, max, step, onInput, disabled, fmt = (x) => x, home = 0) {
  const out = el('output', {}, fmt(value))
  const input = el('input', { type: 'range', min: String(min), max: String(max), step: String(step), value: String(value), disabled: disabled ? '' : null })
  input.addEventListener('input', () => { out.textContent = fmt(Number(input.value)); onInput(Number(input.value)) })
  input.addEventListener('dblclick', () => { input.value = String(home); out.textContent = fmt(home); onInput(home) })
  return el('label', { class: 'photo-slider', title: 'Double-click to put it back' }, el('span', {}, label), input, out)
}

export function syncPanel (v, rebuild = false) {
  const body = v.panel.querySelector('.photo-tab-body')
  if (!body) return
  // (Don't rebuild under a slider being dragged; just its value.)
  if (!rebuild && (v.held || (body.contains(document.activeElement) && (document.activeElement.type === 'range' || document.activeElement.classList.contains('photo-wheel'))))) return
  if (!rebuild && v.tab === 'looks' && v.lookShown === Boolean(readEdits(v.ydoc).grade.lut)) return // (each is drawn, and none has changed)
  const ro = !v.writable()
  const e = edits(v)
  const fmt = (k) => (x) => (k === 'exposure' ? `${x > 0 ? '+' : ''}${Number(x).toFixed(2)}` : `${x > 0 ? '+' : ''}${Math.round(x)}`)
  const adjusters = (part) => ADJUSTMENTS.filter((a) => a[5] === part).map(([k, label, lo, hi, step]) => slider(label, e.adjust[k], lo, hi, step, (x) => setAdjust(v.ydoc, k, x), ro, fmt(k)))
  if (v.tab === 'looks') {
    if (!v.image) return
    v.lookShown = Boolean(e.grade.lut)
    body.replaceChildren(...looksTab(v, ro))
  } else if (v.tab === 'light') {
    body.replaceChildren(el('div', { class: 'photo-buttons' }, el('button', { type: 'button', class: 'btn btn-quiet', disabled: ro || null, title: 'Set the light from the photo itself', onclick: () => { const to = autoLight(countTones(v.image).l); v.ydoc.transact(() => { for (const [k, x] of Object.entries(to)) setAdjust(v.ydoc, k, x) }); syncPanel(v, true) } }, 'Set by itself')), ...adjusters('light'))
  } else if (v.tab === 'color') {
    const gray = ro ? null : el('div', { class: 'photo-buttons' }, el('button', { type: 'button', class: 'btn btn-quiet', 'aria-pressed': String(Boolean(v.picking)), onclick: () => pickColor(v, 'Click something that should be gray or white.', (rgb) => { const to = grayFrom(rgb); v.ydoc.transact(() => { for (const [k, x] of Object.entries(to)) setAdjust(v.ydoc, k, x) }) }) }, 'Pick a gray'), v.picking ? el('p', { class: 'fineprint-plain' }, v.picking.say) : null)
    body.replaceChildren(...[gray, ...adjusters('color'), ...gradeTools(v, ro)].filter(Boolean))
  } else if (v.tab === 'curve') {
    const at = v.channel ||= 'rgb'
    body.replaceChildren(
      el('div', { class: 'seg photo-channels', role: 'group', 'aria-label': 'Curve of' }, ...CHANNELS.map((c) => el('button', { type: 'button', 'aria-pressed': String(c === at), onclick: () => { v.channel = c; syncPanel(v, true) } }, { rgb: 'All', r: 'Red', g: 'Green', b: 'Blue' }[c]))),
      curveEditor(v, e.curves[at], ro, at),
      el('p', { class: 'fineprint-plain' }, 'Drag the line to brighten or darken tones. Click to add a point; drag a point off the side to take it away.'))
  } else if (v.tab === 'effects') {
    body.replaceChildren(...effectsTab(v, e, ro))
  } else if (v.tab === 'crop') {
    const turn = (by) => setCrop(v.ydoc, { rotate: e.crop.rotate + by })
    const ratio = (r) => {
      const full = v.full || { width: 1, height: 1 }
      if (!r) { setCrop(v.ydoc, { box: { x: 0, y: 0, w: 1, h: 1 } }); return }
      // The largest box of that shape, centred.
      const target = r * (full.height / full.width)
      let w = 1; let h = 1
      if (target < 1) w = target; else h = 1 / target
      setCrop(v.ydoc, { box: { x: (1 - w) / 2, y: (1 - h) / 2, w, h } })
    }
    body.replaceChildren(
      el('div', { class: 'photo-buttons' },
        el('button', { type: 'button', class: 'btn btn-quiet', disabled: ro || null, onclick: () => turn(-90) }, '⟲ Turn left'),
        el('button', { type: 'button', class: 'btn btn-quiet', disabled: ro || null, onclick: () => turn(90) }, '⟳ Turn right'),
        el('button', { type: 'button', class: 'btn btn-quiet', 'aria-pressed': String(e.crop.flip), disabled: ro || null, onclick: () => setCrop(v.ydoc, { flip: !e.crop.flip }) }, '⇋ Flip')),
      slider('Straighten', e.crop.straighten, -45, 45, 0.1, (x) => setCrop(v.ydoc, { straighten: x }), ro, (x) => `${Number(x).toFixed(1)}°`),
      ...[['leanY', 'Lean back'], ['leanX', 'Lean sideways'], ['bow', 'Bulge']].map(([k, label]) => slider(label, e.crop[k], -100, 100, 1, (x) => setCrop(v.ydoc, { [k]: x }), ro, (x) => Math.round(x))),
      el('div', { class: 'photo-buttons' }, el('button', { type: 'button', class: 'btn btn-quiet', disabled: ro || null, title: 'After straightening or leaning it, crop to where there’s picture', onclick: () => setCrop(v.ydoc, { box: insideBox(e.crop, v.image.width, v.image.height) }) }, 'Cut off empty corners')),
      el('div', { class: 'photo-buttons' }, ...[['Whole picture', 0], ['Square', 1], ['4:3', 4 / 3], ['3:2', 3 / 2], ['16:9', 16 / 9], ['4:5', 4 / 5]].map(([label, r]) =>
        el('button', { type: 'button', class: 'btn btn-quiet', disabled: ro || null, onclick: () => ratio(r) }, label))),
      el('p', { class: 'fineprint-plain' }, 'Drag the box’s corners and edges to crop, or inside it to move it.'))
  } else if (v.tab === 'spots') {
    if (!e.spots.some((x) => x.id === v.spot)) v.spot = null
    body.replaceChildren(...spotsTab(v, e, ro))
  } else if (v.tab === 'layers') {
    body.replaceChildren(...layersTab(v, e, ro, fmt))
  }
  if (rebuild) draw(v) // (what the pointer does may have changed)
}

function effectsTab (v, e, ro) {
  const fx = e.effects
  const set = (k) => (x) => setEffects(v.ydoc, { [k]: x })
  const line = (label, k, lo = 0, home = 0) => slider(label, fx[k], lo, 100, 1, set(k), ro, (x) => Math.round(x), home)
  return [
    line('Less noise', 'denoise'), line('Less haze', 'dehaze', -100),
    line('Glow', 'glow'), fx.glow ? line('Its reach', 'glowSize', 1, 30) : null,
    el('p', { class: 'margin-heading photo-part' }, 'See through a color'),
    el('p', { class: 'fineprint-plain' }, v.picking?.say || (v.moving ? 'For a green screen: what’s under this clip shows instead.' : 'A plain background, taken out. Save as a .png to keep it clear.')),
    el('div', { class: 'photo-buttons' },
      el('button', { type: 'button', class: 'btn btn-quiet', disabled: ro || null, 'aria-pressed': String(Boolean(v.picking)), onclick: () => pickColor(v, 'Click the color to see through.', (rgb) => setEffects(v.ydoc, { keyColor: toHex(rgb) })) }, 'Pick the color'),
      fx.keyColor ? el('button', { type: 'button', class: 'btn btn-quiet', disabled: ro || null, onclick: () => setEffects(v.ydoc, { keyColor: null }) }, 'Show it again') : null),
    ...(fx.keyColor ? [line('How near', 'keyReach', 0, 30), line('Softly', 'keySoft', 0, 20), line('Clean the edges', 'keySpill', 0, 50)] : [])
  ].filter(Boolean)
}

// The tone curve, as a small graph to drag.
function curveEditor (v, points, ro, channel) {
  const css = getComputedStyle(document.documentElement)
  const ink = { rgb: css.getPropertyValue('--ink'), r: '#c0564a', g: '#4f9a6a', b: '#5079b8' }[channel]
  const rule = css.getPropertyValue('--rule')
  const S = 220
  const c = el('canvas', { class: 'photo-curve', width: String(S * 2), height: String(S * 2), 'aria-label': 'Tone curve' })
  let pts = points.map((p) => [...p])
  const paint = () => {
    const g = c.getContext('2d')
    g.setTransform(2, 0, 0, 2, 0, 0)
    g.clearRect(0, 0, S, S)
    g.strokeStyle = rule
    g.lineWidth = 1
    for (let i = 1; i < 4; i++) { g.beginPath(); g.moveTo((S * i) / 4, 0); g.lineTo((S * i) / 4, S); g.moveTo(0, (S * i) / 4); g.lineTo(S, (S * i) / 4); g.stroke() }
    g.beginPath(); g.moveTo(0, S); g.lineTo(S, 0); g.strokeStyle = rule; g.setLineDash([3, 3]); g.stroke(); g.setLineDash([])
    const t = curveTable(pts)
    g.beginPath()
    for (let x = 0; x < 256; x++) g.lineTo((x / 255) * S, S - (t[x] / 255) * S)
    g.strokeStyle = ink; g.lineWidth = 2; g.stroke()
    for (const [x, y] of pts) { g.beginPath(); g.arc(x * S, S - y * S, 4.5, 0, Math.PI * 2); g.fillStyle = '#fff'; g.fill(); g.strokeStyle = ink; g.lineWidth = 1.5; g.stroke() }
  }
  paint()
  if (ro) return c
  let drag = -1
  const at = (e) => { const r = c.getBoundingClientRect(); return [Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)), Math.max(0, Math.min(1, 1 - (e.clientY - r.top) / r.height))] }
  c.addEventListener('pointerdown', (e) => {
    const [x, y] = at(e)
    drag = pts.findIndex(([px, py]) => Math.hypot(px - x, py - y) < 0.05)
    if (drag < 0 && pts.length < 16) { pts.push([x, y]); pts.sort((a, b) => a[0] - b[0]); drag = pts.findIndex((p) => p[0] === x && p[1] === y) }
    c.setPointerCapture(e.pointerId)
    v.held = true
    setCurve(v.ydoc, pts, channel)
    paint()
  })
  c.addEventListener('pointermove', (e) => {
    if (drag < 0) return
    const [x, y] = at(e)
    const r = c.getBoundingClientRect()
    // Dragged off the side: taken away (not the ends).
    if ((e.clientX < r.left - 20 || e.clientX > r.right + 20) && drag > 0 && drag < pts.length - 1) { pts.splice(drag, 1); drag = -1 } else if (drag >= 0) {
      const lo = drag > 0 ? pts[drag - 1][0] + 0.01 : 0
      const hi = drag < pts.length - 1 ? pts[drag + 1][0] - 0.01 : 1
      pts[drag] = [drag === 0 ? 0 : drag === pts.length - 1 ? 1 : Math.max(lo, Math.min(hi, x)), y]
    }
    setCurve(v.ydoc, pts, channel)
    paint()
  })
  c.addEventListener('pointerup', () => { drag = -1; v.held = false })
  return c
}

// ---- the crop box on the picture ------------------------------------------------------

export function drawOverlay (v, e) {
  v.overlay.replaceChildren()
  const cr = v.canvas.getBoundingClientRect()
  const fr = v.frame.getBoundingClientRect()
  Object.assign(v.overlay.style, { left: `${cr.left - fr.left}px`, top: `${cr.top - fr.top}px`, width: `${cr.width}px`, height: `${cr.height}px` })
  v.overlay.dataset.mode = v.mode || ''
  if (v.mode === 'crop') {
    const b = e.crop.box
    const box = el('div', { class: 'photo-crop', style: `left:${b.x * 100}%;top:${b.y * 100}%;width:${b.w * 100}%;height:${b.h * 100}%` },
      ...['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'].map((h) => el('span', { class: `photo-crop-handle h-${h}`, 'data-h': h })))
    v.overlay.append(box)
    if (v.writable()) wireCrop(v, box)
  } else drawPlaces(v, e)
}

function wireCrop (v, box) {
  box.addEventListener('pointerdown', (ev) => {
    ev.preventDefault()
    const h = ev.target.dataset.h || 'move'
    const start = readCrop(v.ydoc).box
    const r = v.overlay.getBoundingClientRect()
    const x0 = ev.clientX
    const y0 = ev.clientY
    box.setPointerCapture(ev.pointerId)
    const move = (e) => {
      const dx = (e.clientX - x0) / r.width
      const dy = (e.clientY - y0) / r.height
      let { x, y, w, h: hh } = start
      if (h === 'move') { x += dx; y += dy } else {
        if (h.includes('w')) { x = Math.min(start.x + start.w - 0.02, start.x + dx); w = start.x + start.w - x }
        if (h.includes('e')) w = Math.max(0.02, start.w + dx)
        if (h.includes('n')) { y = Math.min(start.y + start.h - 0.02, start.y + dy); hh = start.y + start.h - y }
        if (h.includes('s')) hh = Math.max(0.02, start.h + dy)
        x = Math.max(0, x); y = Math.max(0, y); w = Math.min(w, 1 - x); hh = Math.min(hh, 1 - y)
      }
      setCrop(v.ydoc, { box: { x, y, w, h: hh } })
    }
    const up = () => { box.removeEventListener('pointermove', move); box.removeEventListener('pointerup', up) }
    box.addEventListener('pointermove', move)
    box.addEventListener('pointerup', up)
  })
}

// ---- saving ------------------------------------------------------------------------------------

const typeFor = (name) => (/\.png$/i.test(name || '') ? 'image/png' : /\.webp$/i.test(name || '') ? 'image/webp' : 'image/jpeg')

// A photo with edits (readEdits), as a picture file: at its own size, or as
// large as this computer's graphics allow.
// longest: of its sides, in pixels, at most.
export async function rendered (file, e, type, { quality = 0.92, longest = Infinity } = {}) {
  const canvas = document.createElement('canvas')
  const r = createPhotoRenderer(canvas, { maskMax: 4096 })
  try {
    let image = await createImageBitmap(file)
    const most = Math.min(r.maxSize, 8192)
    const k = most / Math.max(image.width, image.height)
    if (k < 1) image = await createImageBitmap(file, { resizeWidth: Math.round(image.width * k), resizeHeight: Math.round(image.height * k), resizeQuality: 'high' })
    r.setImage(e.spots.length ? paintSpots(document.createElement('canvas'), image, e.spots) : image)
    await r.ready(e)
    const out = outputSize(image.width, image.height, e.crop)
    r.draw(e, { scale: Math.min(1, longest / Math.max(out.width, out.height)) })
    let made = canvas
    // (A .jpg has no see-through: white there, not black.)
    if (type === 'image/jpeg') {
      made = Object.assign(document.createElement('canvas'), { width: canvas.width, height: canvas.height })
      const c = made.getContext('2d')
      c.fillStyle = '#fff'
      c.fillRect(0, 0, made.width, made.height)
      c.drawImage(canvas, 0, 0)
    }
    const blob = await new Promise((resolve) => made.toBlob(resolve, type, quality))
    if (!blob) throw new Error('That picture couldn’t be made.')
    return blob
  } finally { r.destroy() }
}
const makePicture = (v, type, options) => rendered(v.blob, edits(v), type, options)

const editedName = (name, type) => `${(name || 'Photo').replace(/\.[a-z0-9]+$/i, '')} (edited).${type === 'image/png' ? 'png' : type === 'image/webp' ? 'webp' : 'jpg'}`

// Another photo with these edits.
async function pictureFrom (src, name, ydoc) {
  const type = typeFor(name)
  const blob = await rendered(await (await fetch(src)).blob(), readEdits(ydoc), type)
  return { name: editedName(name, type), bytes: new Uint8Array(await blob.arrayBuffer()) }
}

// What kind of picture, how good and how big, for a copy to send somewhere.
const KINDS = [['image/jpeg', 'JPEG', 'For photos, everywhere'], ['image/png', 'PNG', 'Exact, and keeps what’s see-through'], ['image/webp', 'WebP', 'Smaller, for the web']]
async function askHow (v) {
  const now = typeFor(v.name)
  const quality = el('input', { type: 'range', name: 'quality', min: '40', max: '100', value: '92' })
  const said = el('output', {}, '92')
  quality.addEventListener('input', () => { said.textContent = quality.value })
  const row = el('label', { class: 'photo-slider' }, el('span', {}, 'Quality'), quality, said)
  const kind = el('select', { name: 'type', onchange: () => { row.hidden = kind.value === 'image/png' } }, ...KINDS.map(([type, label, hint]) => el('option', { value: type, selected: type === now ? '' : null }, `${label}: ${hint}`)))
  row.hidden = now === 'image/png'
  const res = await dialog({
    title: 'Save a copy',
    fields: [
      el('label', { class: 'field' }, 'Kind', kind),
      el('label', { class: 'field' }, 'Longest side', el('select', { name: 'longest' }, ...[['', 'As large as it is'], ['4096', '4096 pixels'], ['2048', '2048 pixels'], ['1080', '1080 pixels'], ['640', '640 pixels']].map(([value, label]) => el('option', { value }, label)))),
      row
    ]
  })
  return res && { type: res.data.type, quality: Number(res.data.quality) / 100, longest: Number(res.data.longest) || Infinity }
}

async function savePicture (v, where) {
  if (!v.blob) return
  try {
    const how = where === 'disk' ? await askHow(v) : { type: edits(v).effects.keyColor && where !== 'file' ? 'image/png' : typeFor(v.name) }
    if (!how) return
    toast('Making the picture…')
    const { type } = how
    const blob = await makePicture(v, type, how)
    const bytes = new Uint8Array(await blob.arrayBuffer())
    const res = await cp.savePhoto(v.o.docId, editedName(v.name, type), bytes, where)
    if (!res) return
    if (v.local && where !== 'disk') { toast(where === 'file' ? 'Saved. How it was is in its earlier versions.' : `Saved ${res.split('/').pop()}`); v.local.saved(where, res); return }
    if (where === 'drive') { toast('Saved as a new picture next to this one'); openFile(res) } else toast(`Saved ${res}`)
  } catch (err) { toast(cleanError(err)) }
}

