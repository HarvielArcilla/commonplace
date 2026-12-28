// commonPhotos: a photo shown with its edits, and the editor beside it.
// Edits are a shared list in the photo's own file (@commonplace/photos/
// model), so everyone with the photo sees them as they're made, and the
// upload itself never changes. Saving makes a new picture.

import { $t } from '@commonplace/words'
import { readEdits, seesThrough, isEdited, resetAll, outputSize, CROP, ADJUST, CURVE, EFFECTS, LAYERS, STROKES, SPOTS } from '@commonplace/photos/model'
import { createPhotoRenderer } from '@commonplace/photos/render'
import { faceFor } from './typefaces.js'
import { paintSpots } from '@commonplace/photos/heal'
import { GRADE } from '@commonplace/photos/grade'
import * as Y from 'yjs'
import { el, toast, cleanError, dialog, openMenu } from './ui.js'
import { icons } from './icons.js'
import { cp, openFile } from './state.js'
import { rail, iconButton } from './studio.js'
import { PHOTO_TOOLS, edits, syncPanel, showScope, scopeChooser } from './photo-panel.js'
import { drawCrop, isCropped, uncrop } from './photo-crop.js'
import { modeOf, drawPlaces, wirePlaces } from './photo-places.js'
import { useOnOthers } from './photo-many.js'
import { openRaw } from './raw.js'

const PREVIEW_MAX = 2048
const CLOSEST = 8 // times its own size
const ROOM = 28 // round the picture

// parent: where it goes; src: the picture's address, or raw: what openRaw
// (raw.js) takes, for a camera's RAW photo; o: the open file.
// local: for a picture on this computer, whether it can be saved over
// (inPlace), and what to do once it is (saved).
// near: the files beside it ([{ source, name }]); srcOf(source): the
// address of one. onMode: the editor opened or closed, or it's been edited.
// What it gives back has buttons for wherever it's shown: own, for the bar
// at the top, and foot, for the line below.
export function mountPhoto ({ parent, src, raw = null, o, name, writable = () => false, local = null, near = async () => [], srcOf = async () => null, onError = () => {}, onMode = () => {} }) {
  const v = { o, onMode, tab: 'adjust', ydoc: o.ydoc, name, local, near, srcOf, mode: null, layer: null, brush: { size: 0.06, soft: 0.6, tool: null, keep: false }, spot: null, spotSize: 0.015, zoom: 0, pan: [0, 0], gone: false }
  v.canvas = el('canvas', { class: 'photo-canvas', 'aria-label': name })
  v.canvas.style.visibility = 'hidden' // (until there's a picture)
  v.overlay = el('div', { class: 'photo-overlay' })
  v.frame = el('div', { class: 'photo-frame' }, v.canvas, v.overlay)
  v.panel = el('aside', { class: 'photo-panel', hidden: true, 'aria-label': $t('Edit photo') })
  v.rail = rail(PHOTO_TOOLS, (id) => setTab(v, id))
  v.rail.root.hidden = true
  v.root = el('div', { class: 'photo-app studio' }, v.frame, v.panel, v.rail.root)
  parent.replaceChildren(v.root)

  let frame = 0
  const redraw = () => { if (!frame) frame = requestAnimationFrame(() => { frame = 0; draw(v) }) }
  const roots = [...[CROP, ADJUST, CURVE, GRADE, EFFECTS, LAYERS].map((n) => v.ydoc.getMap(n)), v.ydoc.getArray(STROKES), v.ydoc.getArray(SPOTS)]
  let touched = isEdited(v.ydoc)
  const onChange = () => {
    redraw()
    if (!v.panel.hidden) { syncPanel(v); drawHead(v) }
    if (touched !== isEdited(v.ydoc)) { touched = !touched; onMode() }
  }
  roots.forEach((r) => r.observeDeep(onChange))
  // Undo and redo your own edits (Cmd/Ctrl-Z, with Shift to redo).
  v.undo = new Y.UndoManager(roots, { trackedOrigins: new Set([null]), captureTimeout: 400 })
  const onKey = (e) => {
    if (e.key === ' ' && !e.target.closest?.('input, textarea, select, button')) { v.space = e.type === 'keydown'; v.frame.classList.toggle('photo-moving', v.space); if (v.zoom) e.preventDefault(); return }
    if (e.type === 'keyup') return
    if (e.key === 'Escape' && v.picking) { v.picking = null; syncPanel(v, true); return }
    if (v.panel.hidden === false && !(e.metaKey || e.ctrlKey || e.altKey) && !e.target.closest?.('input, textarea, select') && v.root.isConnected && !document.querySelector('dialog[open]')) {
      const tool = { a: 'adjust', l: 'looks', c: 'crop', h: 'spots', y: 'layers' }[e.key.toLowerCase()]
      if (tool) { e.preventDefault(); setTab(v, tool); return }
    }
    if ((e.metaKey || e.ctrlKey) && '01'.includes(e.key) && v.image && v.root.isConnected) { e.preventDefault(); zoomTo(v, e.key === '0' ? 0 : 1); return }
    if (v.panel.hidden || !(e.metaKey || e.ctrlKey) || e.key.toLowerCase() !== 'z' || e.target.closest?.('input[type=text], textarea')) return
    e.preventDefault()
    undo(v, e.shiftKey)
  }
  document.addEventListener('keydown', onKey)
  document.addEventListener('keyup', onKey)
  wireZoom(v)
  controls(v)
  const resize = new ResizeObserver(redraw)
  resize.observe(v.frame)

  ;(async () => {
    if (raw) { await showRaw(v, raw); return }
    const blob = await (await fetch(src)).blob()
    const full = await createImageBitmap(blob)
    if (v.gone) return
    v.full = { width: full.width, height: full.height }
    const k = Math.min(1, PREVIEW_MAX / Math.max(full.width, full.height))
    v.blob = blob
    v.whole = async () => ({ image: await createImageBitmap(blob) })
    setPicture(v, { image: k < 1 ? await createImageBitmap(blob, { resizeWidth: Math.round(full.width * k), resizeHeight: Math.round(full.height * k), resizeQuality: 'high' }) : full })
  })().catch((err) => { if (!v.gone) onError(err) })

  v.writable = writable
  v.redraw = redraw
  v.syncPanel = (rebuild) => syncPanel(v, rebuild)
  v.healedPicture = () => (showSpots(v, readEdits(v.ydoc).spots), v.healed?.canvas || paintSpots(document.createElement('canvas'), v.image, []).canvas)
  wirePlaces(v.overlay, () => v, redraw)
  return {
    // As it's seen: with its edits, or the file itself.
    async picture () { if (!v.whole) throw new Error($t('The photo is still loading.')); return isEdited(v.ydoc) || !v.blob ? makePicture(v, typeFor(name)) : v.blob },
    get edited () { return isEdited(v.ydoc) },
    get editing () { return !v.panel.hidden },
    get own () { return v.panel.hidden ? [v.editButton] : [v.editButton, v.saveButton] },
    get foot () { return v.panel.hidden ? [v.zoomer] : [...v.steps, v.beforeButton, v.zoomer] },
    destroy () {
      v.gone = true
      cancelAnimationFrame(frame)
      resize.disconnect()
      roots.forEach((r) => r.unobserveDeep(onChange))
      document.removeEventListener('keydown', onKey)
      document.removeEventListener('keyup', onKey)
      v.undo.destroy()
      v.gl?.destroy()
      v.raw?.close()
    }
  }
}

// ---- the picture --------------------------------------------------------------------------

// What's edited: { image, deep } (deep: a RAW photo's light, see render.js).
function setPicture (v, { image, deep = null }) {
  if (v.gone) return
  v.image = image
  v.deep = deep
  v.healed = null
  v.gl ||= createPhotoRenderer(v.canvas, { onReady: v.redraw, face: faceFor })
  v.gl.setImage(image, image, deep)
  v.canvas.style.visibility = ''
  draw(v)
}

// The camera's own picture first, then the photo developed at half its size,
// which is plenty until it's looked at closely or saved.
async function showRaw (v, source) {
  v.raw = await openRaw(source)
  if (v.gone) { v.raw.close(); return }
  const { look } = v.raw
  if (look) { v.full = { width: look.width, height: look.height }; setPicture(v, { image: look }) }
  let small
  try { small = await v.raw.develop({ half: true }) } catch (err) {
    if (!look) throw err
    // (Its preview can still be edited.)
    if (!v.gone) { v.whole = async () => ({ image: await createImageBitmap(look) }); toast($t('This RAW file couldn’t be developed. The preview embedded by the camera is shown.')) }
    return
  }
  if (v.gone) return
  v.full = { width: small.image.width * 2, height: small.image.height * 2 }
  v.whole = () => v.raw.develop()
  setPicture(v, small)
}

// ---- drawing --------------------------------------------------------------------------

// The picture given to the graphics card, with its spots filled in. (A new
// one is put onto what's there; only a change to an old one starts over.)
function showSpots (v, spots) {
  const want = spots.map((s) => JSON.stringify(s))
  const has = v.healed?.spots || []
  if (want.length === has.length && want.every((s, i) => s === has[i])) return
  const same = has.length && want.length > has.length && has.every((s, i) => s === want[i])
  if (has.length && !same) v.gl.setImage(v.image, v.image, v.deep)
  v.healed = want.length ? { spots: want, ...paintSpots(v.healed?.canvas || document.createElement('canvas'), v.image, spots, { done: same ? has.length : 0, light: v.deep, before: same ? v.healed.parts : [] }) } : null
  if (v.healed) v.gl.putParts(v.healed.parts.slice(v.healed.parts.length - v.healed.added), v.healed.canvas, v.deep)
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
  v.fitted = Math.min((box.width - ROOM * 2) / out.width, (box.height - ROOM * 2) / out.height, 2 / dpr) * out.width / own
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
    v.sharper = v.whole?.().then((full) => {
      if (v.gone || Math.max(full.image.width, full.image.height) > v.gl.maxSize) return
      v.full = { width: full.image.width, height: full.image.height }
      setPicture(v, full)
    }).catch(() => {})
  }
  v.redraw()
}

function wireZoom (v) {
  const step = (by) => zoomTo(v, (v.zoom || v.fitted) * by)
  v.zoomed = el('button', { type: 'button', class: 'board-zoom-label', title: $t('Fit to window (Ctrl or ⌘ 0)'), onclick: () => zoomTo(v, v.zoom ? 0 : 1) }, '')
  v.zoomer = el('div', { class: 'board-zoom' },
    el('button', { type: 'button', class: 'tool', title: $t('Zoom out'), 'aria-label': $t('Zoom out'), onclick: () => step(1 / 1.5) }, '−'), v.zoomed,
    el('button', { type: 'button', class: 'tool', title: $t('Zoom in'), 'aria-label': $t('Zoom in'), onclick: () => step(1.5) }, '+'))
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

function undo (v, again) {
  again ? v.undo.redo() : v.undo.undo()
  syncPanel(v, true)
}

// The buttons that go in the bars around it.
function controls (v) {
  v.editButton = el('button', { type: 'button', class: 'btn', 'aria-pressed': 'false', onclick: () => (v.panel.hidden ? openPanel(v) : closePanel(v)) }, $t('Edit'))
  v.saveButton = el('button', { type: 'button', class: 'btn btn-has-menu', 'aria-haspopup': 'menu', 'aria-expanded': 'false', onclick: () => openMenu(v.saveButton, [
    ...(v.local
      ? [v.local.inPlace ? { label: $t('Save'), hint: $t('Earlier versions are kept'), icon: icons.download, onSelect: () => savePicture(v, 'file') } : null, { label: $t('Save as a new image'), hint: $t('Next to this file'), icon: icons.picture, onSelect: () => savePicture(v, 'beside') }]
      : [{ label: $t('Save as a new image'), hint: $t('Next to this file, in the Drive'), icon: icons.picture, onSelect: () => savePicture(v, 'drive') }]),
    { label: $t('Save a copy…'), hint: $t('Choose the format, quality and size'), icon: icons.download, onSelect: () => savePicture(v, 'disk') },
    { sep: true },
    { label: $t('Apply to other photos…'), hint: $t('Copies the light, color and preset'), icon: icons.looks, onSelect: () => useOnOthers(v, pictureFrom) },
    { label: $t('Revert to original'), icon: icons.undo, disabled: !v.writable() || !isEdited(v.ydoc), onSelect: () => { v.ratio = ''; resetAll(v.ydoc); syncPanel(v, true) } }
  ].filter(Boolean), { align: 'end', label: $t('Save') }) }, $t('Save'))
  v.steps = [iconButton(icons.undo, $t('Undo (Ctrl or ⌘ Z)'), () => undo(v)), iconButton(icons.redo, $t('Redo (Ctrl or ⌘ Shift Z)'), () => undo(v, true))]
  const before = iconButton(icons.before, $t('Hold to compare with the original'), null)
  const show = (on) => { if (Boolean(v.before) !== on) { v.before = on; draw(v) } }
  before.addEventListener('pointerdown', (e) => { before.setPointerCapture(e.pointerId); show(true) })
  for (const done of ['pointerup', 'pointercancel', 'blur', 'keyup']) before.addEventListener(done, () => show(false))
  before.addEventListener('keydown', (e) => { if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); show(true) } })
  v.beforeButton = before
}

function openPanel (v) {
  v.panel.hidden = v.rail.root.hidden = false
  v.editButton.setAttribute('aria-pressed', 'true')
  v.head = el('header', { class: 'studio-head' })
  v.tones = el('canvas', { class: 'photo-tones', role: 'img', 'aria-label': $t('Histogram, from shadows to highlights') })
  v.scopeBox = el('div', { class: `photo-top${v.scope === 'vector' ? ' tall' : ''}` }, v.tones, scopeChooser(v))
  v.panel.replaceChildren(v.head, v.scopeBox, el('div', { class: 'photo-tab-body' }))
  setTab(v, v.tab)
  v.onMode()
}

function closePanel (v) {
  v.panel.hidden = v.rail.root.hidden = true
  v.editButton.setAttribute('aria-pressed', 'false')
  draw(v)
  v.onMode()
}

function setTab (v, tab) {
  v.tab = tab
  v.picking = null
  v.rail.set(tab)
  v.scopeBox.hidden = tab !== 'adjust' && tab !== 'looks'
  drawHead(v)
  syncPanel(v, true)
}

function drawHead (v) {
  const crop = v.tab === 'crop' && v.writable() && isCropped(readEdits(v.ydoc))
  const sig = `${v.tab}|${crop}`
  if (v.head.dataset.sig === sig) return
  v.head.dataset.sig = sig
  v.head.replaceChildren(el('h2', {}, PHOTO_TOOLS.find(([id]) => id === v.tab)[1]), ...(crop ? [el('button', { type: 'button', class: 'link-button', onclick: () => { v.ratio = ''; uncrop(v.ydoc); syncPanel(v, true) } }, $t('Reset'))] : []))
}

// ---- on the picture --------------------------------------------------------------------

export function drawOverlay (v, e) {
  const cr = v.canvas.getBoundingClientRect()
  const fr = v.frame.getBoundingClientRect()
  Object.assign(v.overlay.style, { left: `${cr.left - fr.left}px`, top: `${cr.top - fr.top}px`, width: `${cr.width}px`, height: `${cr.height}px` })
  v.overlay.dataset.mode = v.mode || ''
  if (v.mode === 'crop') { drawCrop(v, e.crop); return }
  v.overlay.replaceChildren()
  drawPlaces(v, e)
}

// ---- saving ------------------------------------------------------------------------------------

const typeFor = (name) => (/\.png$/i.test(name || '') ? 'image/png' : /\.webp$/i.test(name || '') ? 'image/webp' : 'image/jpeg')

// A photo with edits (readEdits), as a picture file: at its own size, or as
// large as this computer's graphics allow.
// longest: of its sides, in pixels, at most.
// file: a picture file, or { image, deep }.
export async function rendered (file, e, type, { quality = 0.92, longest = Infinity } = {}) {
  const canvas = document.createElement('canvas')
  const r = createPhotoRenderer(canvas, { maskMax: 4096, face: faceFor })
  try {
    let { image, deep = null } = file instanceof Blob ? { image: await createImageBitmap(file) } : file
    const most = Math.min(r.maxSize, 8192)
    const k = most / Math.max(image.width, image.height)
    if (k < 1) { image = await createImageBitmap(image, { resizeWidth: Math.round(image.width * k), resizeHeight: Math.round(image.height * k), resizeQuality: 'high' }); deep = null }
    r.setImage(image, image, deep)
    if (e.spots.length) { const { parts, canvas: healed } = paintSpots(document.createElement('canvas'), image, e.spots, { light: deep }); r.putParts(parts, healed, deep) }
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
    if (!blob) throw new Error($t('That image couldn’t be created.'))
    return blob
  } finally { r.destroy() }
}
const makePicture = async (v, type, options) => rendered(v.blob || await v.whole(), edits(v), type, options)

const editedName = (name, type) => $t('{name} (edited).{isType2, select, true {png} other {{isType, select, true {webp} other {jpg}}}}', { name: (name || $t('Photo')).replace(/\.[a-z0-9]+$/i, ''), isType: !(type === 'image/png') && type === 'image/webp', isType2: type === 'image/png' })

// Another photo with these edits.
async function pictureFrom (src, name, ydoc) {
  const type = typeFor(name)
  const blob = await rendered(await (await fetch(src)).blob(), readEdits(ydoc), type)
  return { name: editedName(name, type), bytes: new Uint8Array(await blob.arrayBuffer()) }
}

// What kind of picture, how good and how big, for a copy to send somewhere.
const KINDS = [['image/jpeg', 'JPEG', $t('Best for photos')], ['image/png', 'PNG', $t('Lossless, with transparency')], ['image/webp', 'WebP', $t('Smaller files, for the web')]]
async function askHow (v) {
  const now = typeFor(v.name)
  const quality = el('input', { type: 'range', name: 'quality', min: '40', max: '100', value: '92' })
  const said = el('output', {}, '92')
  quality.addEventListener('input', () => { said.textContent = quality.value })
  const row = el('label', { class: 'photo-slider' }, el('span', {}, $t('Quality')), quality, said)
  const kind = el('select', { name: 'type', onchange: () => { row.hidden = kind.value === 'image/png' } }, ...KINDS.map(([type, label, hint]) => el('option', { value: type, selected: type === now ? '' : null }, `${label}: ${hint}`)))
  row.hidden = now === 'image/png'
  const res = await dialog({
    title: $t('Save a copy'),
    fields: [
      el('label', { class: 'field' }, $t('Type'), kind),
      el('label', { class: 'field' }, $t('Longest side'), el('select', { name: 'longest' }, ...[['', $t('Original size')], ['4096', '4096 pixels'], ['2048', '2048 pixels'], ['1080', '1080 pixels'], ['640', '640 pixels']].map(([value, label]) => el('option', { value }, label)))),
      row
    ]
  })
  return res && { type: res.data.type, quality: Number(res.data.quality) / 100, longest: Number(res.data.longest) || Infinity }
}

async function savePicture (v, where) {
  if (!v.whole) return
  try {
    const how = where === 'disk' ? await askHow(v) : { type: seesThrough(edits(v)) && where !== 'file' ? 'image/png' : typeFor(v.name) }
    if (!how) return
    toast($t('Creating the image…'))
    const { type } = how
    const blob = await makePicture(v, type, how)
    const bytes = new Uint8Array(await blob.arrayBuffer())
    const res = await cp.savePhoto(v.o.docId, editedName(v.name, type), bytes, where)
    if (!res) return
    if (v.local && where !== 'disk') { toast(where === 'file' ? $t('Saved. The previous version is under Earlier versions.') : $t('Saved {pop}', { pop: res.split('/').pop() })); v.local.saved(where, res); return }
    if (where === 'drive') { toast($t('Saved as a new image next to this one')); openFile(res) } else toast($t('Saved {res}', { res }))
  } catch (err) { toast(cleanError(err)) }
}

