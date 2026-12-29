// commonPaint window: a canvas to paint on, and a panel with the tools, the
// color and the layers. What's painted is kept as marks (packages/paint),
// so people paint together and anything can be undone. A picture on this
// computer is painted on with the same easel (local-view.js).

import { $t } from '@commonplace/words'
import * as Y from 'yjs'
import { readPage, setPage, readLayers, readLayer, layerIds, addLayer, updateLayer, removeLayer, moveLayer, copyLayer, addMark, maskLayer, removeMask, packStroke, packPoints, fitSize, middle, placed, readMoving, making, PAINT, LAYERS, BLENDS, SIZES } from '@commonplace/paint/model'
import { Painting, outline, fontOf, LINE } from '@commonplace/paint/draw'
import { flood, toRuns } from '@commonplace/paint/pixels'
import { byKey, INK, useBrush } from '@commonplace/paint/brushes'
import { META } from '@commonplace/core/container'
import { $, el, svg, toast, openMenu, dialog, promptText, cleanError } from './ui.js'
import { icons } from './icons.js'
import { facePicker } from './face-picker.js'
import { faceFor, useFaces } from './typefaces.js'
import { brushButton } from './paint-brushes.js'
import { colorBox } from './paint-color.js'
import { animation, frameItems, frameStrip, frameWith, lapse, shownAt, stop, watch } from './paint-moving.js'
import { photoshop } from './photoshop.js'
import { cp } from './state.js'

const I = (d) => `<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round">${d}</svg>`
const TOOLS = [
  ['brush', $t('Brush'), 'B', I('<path d="M13.5 2.5 7 9M7 9c-1.5-.7-3 .2-3.2 1.7-.1 1.2-.7 1.8-1.8 2.3 2.6.8 6 .3 6-2.2 0-.8-.4-1.4-1-1.8z"/>')],
  ['eraser', $t('Eraser'), 'E', I('<path d="m2.7 9.7 6-6 4.3 4.3-5.5 5.5H5.2zM5.7 6.7 10 11M7 13.5h6.5"/>')],
  ['fill', $t('Fill'), 'G', I('<path d="m7.5 2.5 5 5-5.5 5.5-5-5zM2.3 7.7h10M13.5 10c.8 1.2 1 1.8 1 2.3a1 1 0 0 1-2 0c0-.5.2-1.1 1-2.3z"/>')],
  ['pick', $t('Eyedropper'), 'I', I('<path d="m8.5 5.5 2 2-5.5 5.5H3v-2zM9.5 3.7l2.8 2.8M10.3 4.5l1.4-1.4a1.3 1.3 0 0 1 1.9 1.9l-1.4 1.4"/>')],
  ['line', $t('Line'), 'L', I('<path d="M3 13 13 3"/>')],
  ['arrow', $t('Arrow'), 'W', I('<path d="M3 13 13 3M7.5 3H13v5.5"/>')],
  ['rect', $t('Rectangle'), 'R', I('<path d="M2.5 4h11v8.5h-11z"/>')],
  ['ellipse', $t('Ellipse'), 'O', I('<ellipse cx="8" cy="8" rx="5.5" ry="4.5"/>')],
  ['text', $t('Text'), 'T', I('<path d="M3.5 4.5V3h9v1.5M8 3v10M6.5 13h3"/>')],
  ['select', $t('Rectangle select'), 'S', I('<path d="M2.5 4.5v-2h2M7 2.5h2M11.5 2.5h2v2M13.5 7v2M13.5 11.5v2h-2M9 13.5H7M4.5 13.5h-2v-2M2.5 9V7"/>')],
  ['lasso', $t('Lasso select'), 'Q', I('<path d="M4.5 10C2 8.5 2 5.5 4.5 4s7-1.3 8.5 1-1 5-4.5 5.5c-1.5.2-3 0-4-.5zM4.5 10c-1 .7-1 2 0 2.3S6 13.5 5 14"/>')],
  ['stamp', $t('Clone stamp: copy from one place to another'), 'C', I('<path d="M6 8.5c.5-2-.8-2.8-.8-4.2a2.8 2.8 0 0 1 5.6 0C10.8 5.7 9.5 6.5 10 8.5h3v2.5H3V8.5zM3.5 13.5h9"/>')],
  ['heal', $t('Healing brush: remove a blemish'), 'H', I('<path d="m5.2 2.8 8 8a2 2 0 0 1-2.8 2.8l-8-8a2 2 0 0 1 2.8-2.8z"/><path d="M7 8h.1M8 7h.1M8 9h.1M9 8h.1" stroke-width="1.5"/>')],
  ['blur', $t('Blur'), 'U', I('<path d="M8 2.3c2.5 3.2 4 5 4 7.2a4 4 0 0 1-8 0c0-2.2 1.5-4 4-7.2z"/>')],
  ['push', $t('Smudge: push paint along'), 'V', I('<path d="M2.5 5c3 0 3.5 3 6 3h5M10.5 5l3 3-3 3M2.5 11c2 0 3-1 4-2"/>')]
]
const BRUSH = new Set(['brush', 'eraser'])
const LOCK = I('<rect x="4" y="7" width="8" height="6"/><path d="M5.8 7V5.2a2.2 2.2 0 0 1 4.4 0V7"/>')
const RETOUCH = new Set(['stamp', 'heal', 'blur', 'push'])
const SHAPE = new Set(['line', 'arrow', 'rect', 'ellipse'])
const SIZE = { brush: INK.size, eraser: 40, line: 6, arrow: 6, rect: 6, ellipse: 6, text: 64, stamp: 60, heal: 40, blur: 60, push: 140 }
const COLORS = ['#23211e', '#5c574e', '#a39c8f', '#e8e3d8', '#ffffff', '#8c3b2e', '#c9583c', '#e08e45', '#e9c15a', '#f3e2a9', '#2e6b4f', '#6ba368', '#b8cf8a', '#2f6f73', '#7fb8b5', '#27466e', '#4f7fb8', '#a8c6e0', '#5f4a85', '#a07cb5', '#8e3f63', '#d98aa2', '#6b4a33', '#c49a6c']
const MAX_PICTURE = 3000

export const mountPaint = (o, { initialContent = null } = {}) => {
  // Started from a photo: its picture is the canvas.
  if (initialContent?.type === 'picture') startFrom(o.ydoc, initialContent)
  const v = easel({ parent: $('#desk'), ydoc: o.ydoc, awareness: o.awareness, footless: true })
  const using = { load: loadPicture, face: faceFor }
  const formats = {
    png: [$t('PNG image (.png)'), $t('Lossless, with transparency where there’s no paper')],
    jpg: [$t('JPEG image (.jpg)'), $t('Smaller, for photos')],
    psd: [$t('Photoshop (.psd)'), $t('With layers, for Photoshop and most other editors')],
    mp4: [$t('Animation (.mp4)'), $t('A video of the frames')],
    gif: [$t('Animation (.gif)'), $t('Plays anywhere, in fewer colors')],
    lapse: [$t('Time-lapse (.mp4)'), $t('How it was painted, as a video')]
  }
  const offered = () => Object.entries(formats).filter(([id]) => (id === 'mp4' || id === 'gif' ? readMoving(o.ydoc).on : id !== 'lapse' || making(readLayers(o.ydoc)).length > 1))
  return {
    foot: () => [v.foot],
    focus: () => v.root.focus(),
    margin: false,
    noToolbar: true,
    setEditable: (on) => v.setWritable(on),
    notes: () => [],
    preview (update) {
      const past = new Y.Doc()
      Y.applyUpdate(past, update)
      const holder = el('div', { class: 'paint-past' })
      v.root.replaceWith(holder)
      const shown = easel({ parent: holder, ydoc: past, writable: false })
      return { title: past.getMap(META).get('title') || '', close () { shown.destroy(); holder.replaceWith(v.root); v.fit(); past.destroy() } }
    },
    async exportPayload (format) {
      if (format === 'psd') return { payload: { bytes: await v.photoshop() } }
      if (['mp4', 'gif', 'lapse'].includes(format)) {
        v.settle()
        const { saveFrames } = await import('./motion-save.js')
        return saveFrames(await (format === 'lapse' ? lapse(o.ydoc, using) : animation(o.ydoc, using, format === 'gif' ? 800 : 1920)), format === 'gif' ? 'gif' : 'mp4')
      }
      return { payload: { bytes: await v.picture(format === 'jpg' ? 'image/jpeg' : 'image/png') } }
    },
    get exportFormats () { return Object.fromEntries(offered().map(([id, [name]]) => [id, name])) },
    get exportHints () { return Object.fromEntries(offered().map(([id, [, hint]]) => [id, hint])) },
    comments: false,
    destroy () { v.keepThumb(); v.destroy() }
  }
}

// A painting made of one picture, to paint on: { src, w, h }.
export function startFrom (ydoc, { src, w, h }) {
  const size = fitSize(w, h)
  ydoc.transact(() => {
    setPage(ydoc, { x: 0, y: 0, ...size, paper: null })
    for (const id of layerIds(ydoc)) ydoc.getMap(LAYERS).delete(id)
    addLayer(ydoc, { name: $t('Photo'), marks: [{ t: 'image', src, x: 0, y: 0, ...size }] })
  }, 'start')
}

// actions: buttons at the foot of the panel (saving a picture on this
// computer). footless: whoever shows it puts its foot somewhere else.
export function easel ({ parent, ydoc, awareness = null, writable = true, actions = [], footless = false }) {
  const v = { ydoc, awareness, writable, tool: 'brush', color: COLORS[0], on: 'marks', brushes: { brush: INK, eraser: { ...INK, pressSize: 0.3 } }, sizes: { ...SIZE }, alpha: { push: 0.8 }, filled: false, mirror: '', font: 'Inter', bold: false, tol: 32, layer: null, zoom: 1, x: 0, y: 0, area: null, floating: null, changed: false, painting: null }
  v.canvas = el('canvas', { class: 'paint-canvas', role: 'img', 'aria-label': $t('Painting') })
  v.above = el('canvas', { class: 'paint-above', 'aria-hidden': 'true' })
  v.sheet = el('div', { class: 'paint-sheet' }, v.canvas)
  v.stage = el('div', { class: 'paint-stage' }, v.sheet, v.above)
  v.panel = el('aside', { class: 'paint-panel', 'aria-label': $t('Tools, color and layers') })
  v.rail = el('div', { class: 'paint-rail', role: 'radiogroup', 'aria-label': $t('Tools') })
  v.foot = el('div', { class: 'paint-foot' })
  v.inPanel = !footless // (nowhere else for it)
  v.middle = el('div', { class: 'paint-middle' }, v.stage)
  v.root = el('div', { class: 'paint-app studio', tabindex: '-1' }, v.rail, v.middle, v.panel)
  parent.replaceChildren(v.root)
  v.p = new Painting(ydoc, { load: loadPicture, face: faceFor, changed: () => redraw() })
  v.undo = new Y.UndoManager([ydoc.getMap(LAYERS), ydoc.getMap(PAINT)], { captureTimeout: 0 })

  let frame = 0
  const redraw = () => { if (!frame) frame = requestAnimationFrame(() => { frame = 0; if (!v.gone) draw(v) }) }
  v.redraw = redraw
  const onDoc = (_e, tr) => { if (tr.origin !== 'thumb') { if (tr.local) v.changed = true; redraw(); drawLayers(v) } }
  ydoc.getMap(LAYERS).observeDeep(onDoc)
  ydoc.getMap(PAINT).observe(onDoc)
  const people = () => drawAbove(v)
  awareness?.on('change', people)
  const seen = new ResizeObserver(() => { if (v.moved) place(v); else fit(v) })
  seen.observe(v.stage)
  const onKey = (e) => keys(v, e)
  const onUp = (e) => { if (e.key === ' ') { v.panning = false; v.stage.classList.remove('panning') } }
  document.addEventListener('keydown', onKey)
  document.addEventListener('keyup', onUp)
  const onPaste = (e) => paste(v, e)
  document.addEventListener('paste', onPaste)
  wire(v)
  v.layer = layerIds(ydoc).at(-1)
  drawPanel(v, actions)
  redraw()

  return {
    root: v.root,
    foot: v.foot,
    fit: () => fit(v),
    settle: () => settle(v),
    get changed () { return v.changed },
    setWritable (on) { if (v.writable === on) return; v.writable = on; drawPanel(v, actions) },
    async picture (type) { settle(v); v.p.update(); return new Uint8Array(await (await picture(v, type)).arrayBuffer()) },
    // Its layers, each as a picture, with the finished one beside them.
    async photoshop () {
      settle(v)
      v.p.update()
      if (v.p.waiting) throw new Error($t('Images are still loading. Try again in a moment.'))
      const [{ writePsdUint8Array }, { theirs }] = await Promise.all([photoshop(), import('@commonplace/paint/psd')])
      const { w, h, paper } = v.p.page
      const plain = (canvas) => { const c = document.createElement('canvas'); c.width = w; c.height = h; const g = c.getContext('2d'); if (canvas) g.drawImage(canvas, 0, 0); else { g.fillStyle = paper; g.fillRect(0, 0, w, h) } return c }
      const all = document.createElement('canvas')
      all.width = w
      all.height = h
      v.p.compose(all.getContext('2d'))
      return writePsdUint8Array({
        width: w,
        height: h,
        canvas: all,
        children: [...(paper ? [{ name: $t('Paper'), canvas: plain(null) }] : []), ...v.p.list.map((l) => ({ name: l.name, hidden: !l.visible, opacity: l.opacity, blendMode: theirs(l.blend), clipping: l.clips, transparencyProtected: l.lock, canvas: plain(v.p.canvasOf(l.id)), ...(l.masked ? { mask: { top: 0, left: 0, bottom: h, right: w, defaultColor: 255, canvas: shows(v.p.canvasOf(l.id, 'mask'), w, h) } } : {}) }))]
      }, { generateThumbnail: false })
    },
    // A small picture for the Drive, once it's been changed here.
    keepThumb () {
      if (!v.changed || !v.writable) return
      settle(v)
      v.p.update()
      const { w, h } = v.p.page
      const k = 320 / Math.max(w, h)
      const c = document.createElement('canvas')
      c.width = Math.max(1, Math.round(w * k)); c.height = Math.max(1, Math.round(h * k))
      const g = c.getContext('2d')
      g.imageSmoothingQuality = 'high'
      const full = new OffscreenCanvas(w, h)
      v.p.compose(full.getContext('2d'))
      g.drawImage(full, 0, 0, c.width, c.height)
      const src = c.toDataURL('image/webp', 0.72)
      if (src.length < 60000) ydoc.transact(() => ydoc.getMap(PAINT).set('thumb', src), 'thumb')
    },
    destroy () {
      v.gone = true
      cancelAnimationFrame(frame)
      seen.disconnect()
      ydoc.getMap(LAYERS).unobserveDeep(onDoc)
      ydoc.getMap(PAINT).unobserve(onDoc)
      awareness?.off('change', people)
      document.removeEventListener('keydown', onKey)
      document.removeEventListener('keyup', onUp)
      document.removeEventListener('paste', onPaste)
      v.undo.destroy()
    }
  }
}

// (Kept inside the painting: one that says it's somewhere else isn't looked for.)
async function loadPicture (src) { if (!/^data:image\/(png|jpeg|webp|gif|avif|bmp);base64,/.test(src)) throw new Error($t('Not an image')); return createImageBitmap(await (await fetch(src)).blob()) }

// A mask as Photoshop has it: white where the layer shows, black where not.
function shows (hidden, w, h) {
  const c = document.createElement('canvas')
  c.width = w; c.height = h
  const g = c.getContext('2d')
  g.drawImage(hidden, 0, 0)
  g.globalCompositeOperation = 'source-in'
  g.fillStyle = '#000000'
  g.fillRect(0, 0, w, h)
  g.globalCompositeOperation = 'destination-over'
  g.fillStyle = '#ffffff'
  g.fillRect(0, 0, w, h)
  return c
}

async function picture (v, type) {
  if (v.p.waiting) throw new Error($t('Images are still loading. Try again in a moment.'))
  const { w, h, paper } = v.p.page
  const c = new OffscreenCanvas(w, h)
  const g = c.getContext('2d')
  v.p.compose(g)
  if (type === 'image/jpeg' && !paper) { g.globalCompositeOperation = 'destination-over'; g.fillStyle = '#fff'; g.fillRect(0, 0, w, h) }
  return c.convertToBlob({ type, quality: 0.93 })
}

// ---- drawing it ------------------------------------------------------------------------

function draw (v) {
  v.p.update()
  const { w, h } = v.p.page
  if (!v.p.list.some((l) => l.id === v.layer)) { v.layer = v.p.list.at(-1)?.id || null; drawLayers(v) }
  if (v.canvas.width !== w || v.canvas.height !== h) { v.canvas.width = w; v.canvas.height = h; if (v.moved) place(v); else fit(v) }
  const moving = readMoving(v.ydoc).on
  if (moving !== Boolean(v.strip)) {
    v.strip?.remove()
    v.strip = moving ? frameStrip(v) : null
    if (moving) { v.middle.append(v.strip); v.frame = Math.max(0, frameWith(v.p.list, v.layer)) }
    v.playing = false
  }
  if (moving && !v.playing) { const i = frameWith(v.p.list, v.layer); if (i >= 0) v.frame = i }
  v.p.compose(v.canvas.getContext('2d'), {
    ...(v.painting ? { extra: v.painting, extraOn: v.layer, extraIn: onOf(v), live: v.live } : {}),
    ...(moving ? { only: shownAt(v.p.list, v.frame, !v.playing && v.onion !== false) } : {})
  })
  if (!v.painting) v.strip?.draw()
  drawAbove(v)
}

// The whole of it in sight.
function fit (v) {
  const { w, h } = readPage(v.ydoc)
  const r = v.stage.getBoundingClientRect()
  if (r.width < 50) return
  v.moved = false
  v.zoom = Math.min(1, (r.width - 64) / w, (r.height - 64) / h)
  v.x = (r.width - w * v.zoom) / 2
  v.y = (r.height - h * v.zoom) / 2
  place(v)
}
function place (v) {
  v.sheet.style.transform = `translate(${v.x}px, ${v.y}px)`
  const { w, h } = readPage(v.ydoc)
  v.canvas.style.width = `${w * v.zoom}px`
  v.canvas.style.height = `${h * v.zoom}px`
  v.canvas.classList.toggle('close', v.zoom > 2)
  if (v.zoomSays) v.zoomSays.textContent = `${Math.round(v.zoom * 100)}%`
  drawAbove(v)
}
function zoomTo (v, zoom, cx = null, cy = null) {
  const r = v.stage.getBoundingClientRect()
  cx ??= r.width / 2; cy ??= r.height / 2
  const to = Math.max(0.05, Math.min(16, zoom))
  v.x = cx - (cx - v.x) * to / v.zoom
  v.y = cy - (cy - v.y) * to / v.zoom
  v.zoom = to
  v.moved = true
  place(v)
}
// The painting's own pixel under a point of the window.
function at (v, e) {
  const r = v.stage.getBoundingClientRect()
  const page = v.p.page || readPage(v.ydoc)
  return [(e.clientX - r.left - v.x) / v.zoom + page.x, (e.clientY - r.top - v.y) / v.zoom + page.y]
}

// Over the painting: the piece picked up, where the brush is, the mirror,
// and who else is painting where.
function drawAbove (v) {
  const r = v.stage.getBoundingClientRect()
  const k = window.devicePixelRatio || 1
  if (v.above.width !== Math.round(r.width * k) || v.above.height !== Math.round(r.height * k)) { v.above.width = Math.round(r.width * k); v.above.height = Math.round(r.height * k) }
  const g = v.above.getContext('2d')
  g.setTransform(1, 0, 0, 1, 0, 0)
  g.clearRect(0, 0, v.above.width, v.above.height)
  const page = v.p.page || readPage(v.ydoc)
  g.setTransform(k * v.zoom, 0, 0, k * v.zoom, k * (v.x - page.x * v.zoom), k * (v.y - page.y * v.zoom))
  const px = 1 / v.zoom
  const line = (fn) => { for (const [color, dash] of [['rgba(255,255,255,.9)', []], ['rgba(35,33,30,.9)', [4 * px, 4 * px]]]) { g.setLineDash(dash); g.strokeStyle = color; g.lineWidth = px; g.beginPath(); fn(); g.stroke() } g.setLineDash([]) }
  const m = mirrorOf(v)
  if (m) line(() => { if (m.x != null) { g.moveTo(m.x, page.y); g.lineTo(m.x, page.y + page.h) } if (m.y != null) { g.moveTo(page.x, m.y); g.lineTo(page.x + page.w, m.y) } })
  const area = v.drawingArea || v.area
  if (area?.length > 4) {
    const now = v.carried ? placed(area, v.carried) : area
    line(() => { for (let i = 0; i < now.length; i += 2) g.lineTo(now[i], now[i + 1]); g.closePath() })
    // (A corner to size it by, and a round one to turn it.)
    const h = !v.drawingArea && !v.carried && handles(v)
    if (h) for (const [name, [x, y]] of Object.entries(h)) { g.fillStyle = '#fff'; g.strokeStyle = '#23211e'; g.lineWidth = px; g.beginPath(); if (name === 'turn') g.arc(x, y, 5 * px, 0, Math.PI * 2); else g.rect(x - 5 * px, y - 5 * px, 10 * px, 10 * px); g.fill(); g.stroke() }
  }
  if (v.floating) { const f = v.floating; g.drawImage(f.img, f.x, f.y, f.w, f.h); line(() => g.rect(f.x, f.y, f.w, f.h)); g.fillStyle = '#fff'; g.strokeStyle = '#23211e'; g.lineWidth = px; g.beginPath(); g.rect(f.x + f.w - 5 * px, f.y + f.h - 5 * px, 10 * px, 10 * px); g.fill(); g.stroke() }
  if (v.stampFrom && v.tool === 'stamp') { const [sx, sy] = v.stampAt || v.stampFrom; line(() => { g.moveTo(sx - 7 * px, sy); g.lineTo(sx + 7 * px, sy); g.moveTo(sx, sy - 7 * px); g.lineTo(sx, sy + 7 * px) }) }
  if (v.over && v.writable && (BRUSH.has(v.tool) || RETOUCH.has(v.tool))) { const rad = (v.sizes[v.tool] || 10) / 2; if (rad * v.zoom > 2) line(() => g.arc(v.over[0], v.over[1], rad, 0, Math.PI * 2)) }
  for (const [client, s] of v.awareness?.getStates() || []) {
    if (client === v.ydoc.clientID || !s.paint || !s.user) continue
    g.fillStyle = s.user.color
    g.beginPath(); g.arc(s.paint[0], s.paint[1], 4 * px, 0, Math.PI * 2); g.fill()
    g.font = `${12 * px}px Inter, sans-serif`
    g.fillText(s.user.name || '', s.paint[0] + 8 * px, s.paint[1] + 4 * px)
  }
}

// ---- painting ---------------------------------------------------------------------------

const mirrorOf = (v) => { if (!v.mirror) return null; const p = v.p.page || readPage(v.ydoc); return { ...(v.mirror !== 'y' ? { x: p.x + p.w / 2 } : {}), ...(v.mirror !== 'x' ? { y: p.y + p.h / 2 } : {}) } }
// What's painted on: the layer, or what hides parts of it.
const onOf = (v) => (v.on === 'mask' && v.p.list.find((l) => l.id === v.layer)?.masked ? 'mask' : 'marks')
const put = (v, mark) => { const { own, ...m } = mark; addMark(v.ydoc, v.layer, own ? { ...m, brush: useBrush(v.ydoc, own) } : m, onOf(v)) }
const extras = (v) => ({ ...(onOf(v) === 'marks' && v.p.list.find((l) => l.id === v.layer)?.lock ? { within: true } : {}), ...(v.area ? { clip: v.area } : {}), ...(v.mirror && !RETOUCH.has(v.tool) ? { mirror: mirrorOf(v) } : {}) })
// Where the piece picked up is sized and turned by.
function handles (v) {
  if (!v.area || !v.writable || (v.tool !== 'select' && v.tool !== 'lasso')) return null
  const [cx, cy] = middle(v.area)
  const xs = v.area.filter((_n, i) => !(i % 2)); const ys = v.area.filter((_n, i) => i % 2)
  const [right, top] = [Math.max(...xs), Math.min(...ys)]
  return { grow: [right, 2 * cy - top], turn: [cx, top - 22 / v.zoom] }
}
const alphaOf = (v) => v.alpha[v.tool] ?? 1
const inside = (area, x, y) => { const p = new Path2D(); for (let i = 0; i < area.length; i += 2) p.lineTo(area[i], area[i + 1]); p.closePath(); return document.createElement('canvas').getContext('2d').isPointInPath(p, x, y) }

function mayPaint (v) {
  const l = readLayer(v.ydoc, v.layer)
  if (!v.writable || !l) return false
  if (!l.visible) { toast($t('“{name}” is hidden. Show it to paint on it.', { name: l.name })); return false }
  return true
}

function wire (v) {
  let held = null
  v.stage.addEventListener('pointerdown', (e) => {
    if (e.target.closest('.paint-text')) return
    v.root.focus({ preventScroll: true })
    if (e.button === 1 || v.panning) { held = { pan: [e.clientX - v.x, e.clientY - v.y] }; v.stage.setPointerCapture(e.pointerId); return }
    if (e.button) return
    const [x, y] = at(v, e)
    if (v.floating) {
      const f = v.floating
      const reach = 12 / v.zoom
      if (Math.abs(x - f.x - f.w) < reach && Math.abs(y - f.y - f.h) < reach) held = { size: true }
      else if (x >= f.x && y >= f.y && x <= f.x + f.w && y <= f.y + f.h) held = { carry: [x - f.x, y - f.y] }
      else { settle(v); return }
      v.stage.setPointerCapture(e.pointerId)
      return
    }
    settle(v)
    if (v.tool === 'pick' || (e.altKey && (BRUSH.has(v.tool) || v.tool === 'fill' || SHAPE.has(v.tool)))) { pickColor(v, x, y); return }
    if (!mayPaint(v)) return
    if (v.tool === 'fill') { pour(v, x, y); return }
    if (v.tool === 'text') { e.preventDefault(); write(v, x, y); return }
    v.stage.setPointerCapture(e.pointerId)
    if (v.tool === 'select' || v.tool === 'lasso') {
      const [on] = Object.entries(handles(v) || {}).find(([, [hx, hy]]) => Math.hypot(hx - x, hy - y) < 10 / v.zoom) || []
      if (on) held = { move: [x, y], how: on }
      else if (v.area && inside(v.area, x, y)) held = { move: [x, y], copy: e.altKey }
      else { v.area = null; held = { area: [x, y] }; v.drawingArea = v.tool === 'lasso' ? [x, y] : null }
      drawAbove(v)
      return
    }
    if (v.tool === 'stamp') {
      if (e.altKey || !v.stampFrom) { v.stampFrom = [x, y]; v.stampOff = null; drawAbove(v); v.stage.releasePointerCapture(e.pointerId); if (!e.altKey) toast($t('Clone source set. Now brush where you want the copy. Alt-click to choose another source.')); return }
      v.stampOff ||= [x - v.stampFrom[0], y - v.stampFrom[1]]
    }
    stop(v)
    v.live = {}
    held = { points: [[x, y, pressOf(e), ...leanOf(e)]], from: [x, y], last: [x, y] }
    progress(v, held, e)
  })
  v.stage.addEventListener('pointermove', (e) => {
    const [x, y] = at(v, e)
    v.over = [x, y]
    if (!held) { drawAbove(v); if (v.awareness && Date.now() - (v.told || 0) > 60) { v.told = Date.now(); v.awareness.setLocalStateField('paint', [Math.round(x), Math.round(y)]) } return }
    if (held.pan) { v.x = e.clientX - held.pan[0]; v.y = e.clientY - held.pan[1]; v.moved = true; place(v); return }
    if (held.carry) { v.floating.x = x - held.carry[0]; v.floating.y = y - held.carry[1]; drawAbove(v); return }
    if (held.size) { const f = v.floating; const k = Math.max(0.02, Math.max((x - f.x) / f.w, (y - f.y) / f.h)); f.w *= k; f.h *= k; drawAbove(v); return }
    if (held.area) {
      if (v.tool === 'lasso') v.drawingArea.push(Math.round(x), Math.round(y))
      else { const [a, b] = held.area.map(Math.round); const [c, d] = [Math.round(x), Math.round(y)]; v.drawingArea = [a, b, c, b, c, d, a, d] }
      drawAbove(v)
      return
    }
    if (held.move) {
      const [cx, cy] = middle(v.area)
      const [fx, fy] = held.move
      const angle = (px, py) => Math.atan2(py - cy, px - cx) * 180 / Math.PI
      const turned = angle(x, y) - angle(fx, fy)
      v.carried = held.how === 'grow' ? { dx: 0, dy: 0, grow: Math.max(0.02, Math.round(1000 * Math.hypot(x - cx, y - cy) / Math.max(1, Math.hypot(fx - cx, fy - cy))) / 1000) }
        : held.how === 'turn' ? { dx: 0, dy: 0, turn: e.shiftKey ? Math.round(turned / 15) * 15 : Math.round(turned * 10) / 10 }
          : { dx: Math.round(x - fx), dy: Math.round(y - fy) }
      v.painting = { t: 'move', area: v.area, ...v.carried, copy: Boolean(held.copy) }
      v.redraw()
      return
    }
    const all = e.getCoalescedEvents?.() || []
    for (const c of all.length ? all : [e]) {
      const [cx, cy] = at(v, c)
      // (A hand's small shakes, evened out.)
      follow(held, cx, cy, c, steady(v))
    }
    progress(v, held, e)
  })
  const end = (e) => {
    if (!held) return
    const h = held
    held = null
    if (h.pan || h.carry || h.size) return
    if (h.area) { v.area = v.drawingArea?.length > 5 ? v.drawingArea.map(Math.round) : null; v.drawingArea = null; drawAbove(v); drawPanelSoon(v); return }
    if (h.move) {
      const mark = v.painting
      v.painting = null; v.carried = null
      if (mark && (mark.dx || mark.dy || mark.turn || (mark.grow ?? 1) !== 1)) { put(v, mark); v.area = placed(v.area, mark) }
      v.redraw()
      return
    }
    const [x, y] = at(v, e)
    // (It catches up with the hand, the same way it followed.)
    if (h.points.length > 1) { for (let i = 0; i < 40 && Math.hypot(x - h.last[0], y - h.last[1]) > 1; i++) follow(h, x, y, null, steady(v)); h.points.push([x, y, ...h.points.at(-1).slice(2)]) }
    progress(v, h, e)
    const mark = v.painting
    v.painting = null
    v.live = null
    if (mark && !(mark.t === 'shape' && Math.hypot(mark.x1 - mark.x0, mark.y1 - mark.y0) < 2)) put(v, mark)
    if (mark?.t === 'stroke' && !mark.erase) used(v)
    v.redraw()
  }
  v.stage.addEventListener('pointerup', end)
  v.stage.addEventListener('pointercancel', () => { held = null; v.painting = null; v.carried = null; v.drawingArea = null; v.redraw() })
  v.stage.addEventListener('pointerleave', () => { v.over = null; drawAbove(v); v.awareness?.setLocalStateField('paint', null) })
  v.stage.addEventListener('wheel', (e) => {
    e.preventDefault()
    const r = v.stage.getBoundingClientRect()
    if (e.ctrlKey || e.metaKey) zoomTo(v, v.zoom * Math.exp(-e.deltaY * 0.01), e.clientX - r.left, e.clientY - r.top)
    else { v.x -= e.shiftKey ? e.deltaY : e.deltaX; v.y -= e.shiftKey ? 0 : e.deltaY; v.moved = true; place(v) }
  }, { passive: false })
  v.stage.addEventListener('dragover', (e) => { if (v.writable && e.dataTransfer.types.includes('Files')) e.preventDefault() })
  v.stage.addEventListener('drop', (e) => { const f = [...e.dataTransfer.files].find((x) => x.type.startsWith('image/')); if (f && v.writable) { e.preventDefault(); float(v, f) } })
}

// (A mouse always presses the same.)
const pressOf = (e) => (e.pointerType === 'pen' && e.pressure ? e.pressure : 0.5)
// How far a pen leans, and which way, in degrees.
const leanOf = (e) => (e.pointerType === 'pen' && e.altitudeAngle != null ? [90 - e.altitudeAngle * 180 / Math.PI, e.azimuthAngle * 180 / Math.PI] : [0, 0])
const steady = (v) => (BRUSH.has(v.tool) ? v.smooth ?? v.brushes[v.tool].smooth : 0.4)
// One step towards the hand: all the way, or a little for a steadier line.
function follow (h, x, y, e, smooth) {
  const k = (1 - smooth) ** 1.6 * 0.96 + 0.04
  h.last = [h.last[0] + (x - h.last[0]) * k, h.last[1] + (y - h.last[1]) * k]
  h.points.push([...h.last, ...(e ? [pressOf(e), ...leanOf(e)] : h.points.at(-1).slice(2))])
}

// What's being made, as it stands.
function progress (v, h, e) {
  const size = v.sizes[v.tool]
  const [x, y] = h.last
  if (BRUSH.has(v.tool)) {
    // Shift: a straight line.
    const straight = e.shiftKey && h.points.length > 1
    if (straight || h.straight) v.live = {}
    h.straight = straight
    v.painting = { t: 'stroke', own: v.brushes[v.tool], ...(v.tool === 'eraser' ? { erase: true } : {}), color: v.color, size, alpha: alphaOf(v), ...packStroke(straight ? [h.points[0], h.points.at(-1)] : h.points, size), ...extras(v) }
  } else if (RETOUCH.has(v.tool)) {
    const [dx, dy] = v.tool === 'stamp' ? v.stampOff : v.tool === 'heal' ? (h.beside ||= beside(v, h.from, size)) : [0, 0]
    if (v.tool === 'stamp') v.stampAt = [x - dx, y - dy]
    v.painting = { t: 'retouch', how: v.tool, size, points: packPoints(h.points, size), dx, dy, strength: v.tool === 'push' ? alphaOf(v) : 0.5, ...(v.area ? { clip: v.area } : {}) }
    // (Shown as a stamp while it's brushed; healed once it's let go.)
  } else if (SHAPE.has(v.tool)) {
    let [x1, y1] = [...at(v, e)]
    const [x0, y0] = h.from
    if (e.shiftKey) {
      if (v.tool === 'line' || v.tool === 'arrow') { const a = Math.round(Math.atan2(y1 - y0, x1 - x0) / (Math.PI / 12)) * (Math.PI / 12); const r = Math.hypot(x1 - x0, y1 - y0); [x1, y1] = [x0 + r * Math.cos(a), y0 + r * Math.sin(a)] } else { const r = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0)); [x1, y1] = [x0 + Math.sign(x1 - x0 || 1) * r, y0 + Math.sign(y1 - y0 || 1) * r] }
    }
    const n = (a) => Math.round(a * 10) / 10
    v.painting = { t: 'shape', shape: v.tool, color: v.color, size, alpha: alphaOf(v), filled: v.filled, x0: n(x0), y0: n(y0), x1: n(x1), y1: n(y1), ...extras(v) }
  }
  v.redraw()
}

// Healing takes from beside the spot: whichever side is most even.
function beside (v, [x, y], size) {
  const c = v.p.canvasOf(v.layer)
  const page = v.p.page
  const far = Math.round(size * 1.6 + 6)
  const n = Math.max(2, Math.min(96, Math.round(size)))
  let best = null
  for (let i = 0; i < 8; i++) {
    const [dx, dy] = [Math.round(Math.cos(i * Math.PI / 4) * far), Math.round(Math.sin(i * Math.PI / 4) * far)]
    const [sx, sy] = [Math.round(x + dx - page.x - n / 2), Math.round(y + dy - page.y - n / 2)]
    if (sx < 0 || sy < 0 || sx + n > page.w || sy + n > page.h) continue
    const d = c.getContext('2d').getImageData(sx, sy, n, n).data
    let [sum, sq, k] = [0, 0, 0]
    for (let j = 0; j < d.length; j += 16) { if (d[j + 3] < 250) { sq = Infinity; break } const l = d[j] * 0.3 + d[j + 1] * 0.6 + d[j + 2] * 0.1; sum += l; sq += l * l; k++ }
    const uneven = sq / k - (sum / k) ** 2
    if (Number.isFinite(uneven) && (!best || uneven < best.uneven)) best = { uneven, off: [-dx, -dy] }
  }
  return best?.off || [-far, 0]
}

// Everything seen, as pixels.
function pixels (v) {
  const { w, h } = v.p.page
  const c = new OffscreenCanvas(w, h)
  const g = c.getContext('2d', { willReadFrequently: true })
  v.p.compose(g)
  return g.getImageData(0, 0, w, h)
}

function pickColor (v, x, y) {
  const { page } = v.p
  const g = v.canvas.getContext('2d')
  const d = g.getImageData(Math.floor(x - page.x), Math.floor(y - page.y), 1, 1).data
  if (!d[3]) return
  v.color = `#${[...d].slice(0, 3).map((n) => n.toString(16).padStart(2, '0')).join('')}`
  if (v.tool === 'pick') v.tool = v.wasTool || 'brush'
  drawPanelSoon(v)
}

function pour (v, x, y) {
  const { page } = v.p
  const img = pixels(v)
  const f = flood(img.data, page.w, page.h, x - page.x, y - page.y, v.tol)
  if (!f) return
  const runs = toRuns(f.mask, page.w, f.box, page.x, page.y)
  if (runs.runs.length > 400000) { toast($t('This area is too complex to fill. Fill a smaller area, or raise the tolerance.')); return }
  put(v, { t: 'fill', color: v.color, alpha: alphaOf(v), ...runs, ...(v.area ? { clip: v.area } : {}) })
  used(v)
}

// Writing, where it was clicked; put on the layer when it's left.
function write (v, x, y) {
  const m = { t: 'text', x: Math.round(x), y: Math.round(y - v.sizes.text * 0.7), size: v.sizes.text, color: v.color, alpha: alphaOf(v), font: v.font, bold: v.bold }
  const page = v.p.page
  const area = el('textarea', { class: 'paint-text', spellcheck: 'false', rows: '1', 'aria-label': $t('Text') })
  const style = () => {
    Object.assign(m, { size: v.sizes.text, color: v.color, font: v.font, bold: v.bold })
    Object.assign(area.style, { left: `${v.x + (m.x - page.x) * v.zoom}px`, top: `${v.y + (m.y - page.y) * v.zoom}px`, font: fontOf({ ...m, size: m.size * v.zoom }), lineHeight: String(LINE), color: m.color })
    area.style.width = '20px'; area.style.width = `${area.scrollWidth + 20}px`
    area.style.height = '0'; area.style.height = `${area.scrollHeight}px`
  }
  area.addEventListener('input', style)
  area.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Escape' || (e.key === 'Enter' && (e.metaKey || e.ctrlKey))) { e.preventDefault(); settle(v) } })
  v.writing = { area, style, done () { const text = area.value.replace(/\s+$/, ''); area.remove(); if (text) addMark(v.ydoc, v.layer, { ...m, text: text.slice(0, 5000), ...(v.area ? { clip: v.area } : {}) }) } }
  v.stage.append(area)
  style()
  area.focus()
}

// Puts down what's being held: words, or a picture brought in.
function settle (v) {
  const w = v.writing
  v.writing = null
  w?.done()
  const f = v.floating
  if (!f) return
  v.floating = null
  const n = Math.round
  addMark(v.ydoc, v.layer, { t: 'image', src: f.src, x: n(f.x), y: n(f.y), w: Math.max(1, n(f.w)), h: Math.max(1, n(f.h)) })
}

// A picture brought in, on a layer of its own, to move and size before it's put down.
async function float (v, file) {
  try {
    const { src, w, h } = await pictureInside(file)
    if (!mayPaint(v)) return
    settle(v)
    const img = await loadPicture(src)
    v.layer = addLayer(v.ydoc, { name: (file.name || $t('Picture')).replace(/\.\w+$/, '').slice(0, 40), after: v.layer })
    const { page } = v.p
    const k = Math.min(1, page.w * 0.9 / w, page.h * 0.9 / h)
    v.floating = { src, img, w: w * k, h: h * k, x: page.x + (page.w - w * k) / 2, y: page.y + (page.h - h * k) / 2 }
    drawAbove(v)
  } catch (err) { toast(cleanError(err)) }
}

// A picture file as something to keep inside a painting: { src, w, h }.
export async function pictureInside (blob) {
  let img
  try { img = await createImageBitmap(blob) } catch { throw new Error($t('That image couldn’t be read.')) }
  const k = Math.min(1, MAX_PICTURE / Math.max(img.width, img.height))
  const c = document.createElement('canvas')
  c.width = Math.round(img.width * k); c.height = Math.round(img.height * k)
  const g = c.getContext('2d')
  g.imageSmoothingQuality = 'high'
  g.drawImage(img, 0, 0, c.width, c.height)
  let src = c.toDataURL('image/webp', 0.92)
  if (src.length > 6e6) src = c.toDataURL('image/webp', 0.75)
  return { src, w: c.width, h: c.height }
}

const busyElsewhere = (v, e) => !v.root.isConnected || e.target.closest?.('input:not([type=range]), textarea, select, [contenteditable=true], dialog') || document.querySelector('dialog[open]')

function paste (v, e) {
  if (busyElsewhere(v, e) || !v.writable) return
  const f = [...(e.clipboardData?.files || [])].find((x) => x.type.startsWith('image/'))
  if (f) { e.preventDefault(); float(v, f) }
}

async function copyArea (v, cut) {
  if (!v.area) return
  v.p.update()
  const xs = v.area.filter((_n, i) => !(i % 2)); const ys = v.area.filter((_n, i) => i % 2)
  const [x, y] = [Math.min(...xs), Math.min(...ys)]
  const c = new OffscreenCanvas(Math.max(1, Math.max(...xs) - x), Math.max(1, Math.max(...ys) - y))
  const g = c.getContext('2d')
  g.translate(-x, -y)
  outline(g, v.area)
  g.clip()
  g.drawImage(v.p.canvasOf(v.layer), v.p.page.x, v.p.page.y)
  await navigator.clipboard.write([new ClipboardItem({ 'image/png': await c.convertToBlob() })]).catch(() => toast($t('That couldn’t be copied.')))
  if (cut) addMark(v.ydoc, v.layer, { t: 'clear', area: v.area })
}

function keys (v, e) {
  if (busyElsewhere(v, e)) return
  const mod = e.metaKey || e.ctrlKey
  const k = e.key.toLowerCase()
  const go = (fn) => { e.preventDefault(); fn() }
  if (mod && k === 'z') return go(() => { settle(v); if (v.writable) v.undo[e.shiftKey ? 'redo' : 'undo']() })
  if (mod && k === 'y') return go(() => { if (v.writable) v.undo.redo() })
  if (mod && k === '0') return go(() => fit(v))
  if (mod && (k === '=' || k === '+')) return go(() => zoomTo(v, v.zoom * 1.25))
  if (mod && k === '-') return go(() => zoomTo(v, v.zoom / 1.25))
  if (mod && k === 'a' && v.writable) return go(() => { const { x, y, w, h } = v.p.page; v.area = [x, y, x + w, y, x + w, y + h, x, y + h]; setTool(v, 'select') })
  if (mod && (k === 'c' || k === 'x') && v.area) return go(() => copyArea(v, k === 'x' && v.writable))
  if (mod || e.altKey || !v.writable) return
  if (k === ' ') return go(() => { v.panning = true; v.stage.classList.add('panning') })
  if (e.key === 'Enter' && v.floating) return go(() => settle(v))
  if (e.key === 'Escape') return go(() => { if (v.floating) { v.floating = null; removeLayer(v.ydoc, v.layer) } v.area = null; drawAbove(v); drawPanelSoon(v) })
  if ((e.key === 'Delete' || e.key === 'Backspace') && v.area) return go(() => { if (mayPaint(v)) put(v, { t: 'clear', area: v.area }) })
  if (k === '[' || k === ']') return go(() => { v.sizes[v.tool] = Math.max(1, Math.min(400, Math.round(v.sizes[v.tool] * (k === ']' ? 1.15 : 1 / 1.15) + (k === ']' ? 0.5 : -0.5)))); drawPanelSoon(v); drawAbove(v) })
  if (byKey[k] && !e.shiftKey) return go(() => { setTool(v, 'brush'); takeBrush(v, byKey[k]) })
  const tool = TOOLS.find((t) => t[2].toLowerCase() === k)
  if (tool && !e.shiftKey) go(() => setTool(v, tool[0]))
}

function setTool (v, tool) {
  settle(v)
  if (tool === 'pick' && v.tool !== 'pick') v.wasTool = v.tool
  v.tool = tool
  // (These copy from the layer itself.)
  if (RETOUCH.has(tool) || tool === 'text') v.on = 'marks'
  drawPanelSoon(v)
  drawAbove(v)
}

function takeBrush (v, brush) {
  v.brushes[v.tool] = brush
  v.sizes[v.tool] = Math.round(brush.size)
  v.smooth = null
  drawPanelSoon(v)
  drawAbove(v)
}

// The colors used lately come first in the palette.
function used (v) {
  if (COLORS.includes(v.color) || v.mine?.[0] === v.color) return
  v.mine = [v.color, ...(v.mine || []).filter((c) => c !== v.color)].slice(0, 6)
  drawPanelSoon(v)
}

// ---- the panel ---------------------------------------------------------------------------

const drawPanelSoon = (v) => { v.redrawPanel?.() }

// The tools down the side, and undo, zoom and the canvas for the foot.
function drawTools (v) {
  v.rail.hidden = !v.writable
  const t = v.tool
  v.rail.replaceChildren(...TOOLS.map(([id, label, key, icon]) => el('button', { type: 'button', role: 'radio', 'aria-checked': String(id === t), title: `${label} (${key})`, 'aria-label': label, onclick: () => setTool(v, id) }, svg(icon))))
  v.foot.replaceChildren(...[
      v.writable ? el('button', { type: 'button', class: 'nb-tool', title: $t('Undo'), 'aria-label': $t('Undo'), onclick: () => { settle(v); v.undo.undo() } }, svg(icons.undo)) : null,
      v.writable ? el('button', { type: 'button', class: 'nb-tool', title: $t('Redo'), 'aria-label': $t('Redo'), onclick: () => v.undo.redo() }, svg(icons.redo)) : null,
    v.zoomSays,
      v.writable ? el('button', { type: 'button', class: 'nb-tool', title: $t('Canvas'), 'aria-label': $t('Canvas'), onclick: (e) => pageMenu(v, e.currentTarget) }, svg(icons.more)) : null
  ].filter(Boolean))
}

function drawPanel (v, actions) {
  v.zoomSays = el('button', { type: 'button', class: 'btn btn-quiet', title: $t('Fit to window (Ctrl or ⌘ 0)'), onclick: () => fit(v) }, `${Math.round(v.zoom * 100)}%`)
  drawTools(v)
  v.redrawPanel = () => drawPanel(v, actions)
  v.stage.dataset.tool = v.tool
  v.root.classList.toggle('paint-only', !v.writable)
  const slide = (label, value, min, max, fmt, on, curve = 1) => {
    const out = el('output', {}, fmt(value))
    // (Small sizes need finer steps than big ones.)
    const to = (x) => min + (max - min) * (x / 1000) ** curve
    const input = el('input', { type: 'range', min: '0', max: '1000', step: '1', value: String(Math.round(((value - min) / (max - min)) ** (1 / curve) * 1000)), 'aria-label': label })
    const mark = () => input.style.setProperty('--to', `${input.value / 10}%`)
    mark()
    input.addEventListener('input', () => { mark(); const x = to(Number(input.value)); out.textContent = fmt(x); on(x); drawAbove(v); v.writing?.style() })
    return el('label', { class: 'photo-slider' }, el('span', {}, label), input, out)
  }
  const pct = (x) => `${Math.round(x * 100)}%`
  const t = v.tool
  v.layerBox = el('div', { class: 'paint-layers' })
  const scroll = v.panel.querySelector('.paint-scroll')?.scrollTop || 0
  v.panel.replaceChildren(...[
  v.writable ? el('div', { class: 'paint-scroll' },
      el('div', { class: 'paint-options' }, ...[
        BRUSH.has(t) ? brushButton(v, v.brushes[t], (b) => { v.tool = t; const from = v.brushes[t]; v.brushes[t] = b; if (b.name !== from.name) takeBrush(v, b); else drawPanelSoon(v) }) : null,
        v.sizes[t] ? slide($t('Size'), v.sizes[t], 1, t === 'text' ? 400 : 300, (x) => String(Math.round(x)), (x) => { v.sizes[t] = Math.max(1, Math.round(x)) }, 2) : null,
        BRUSH.has(t) || SHAPE.has(t) || t === 'fill' || t === 'text' || t === 'push' ? slide($t('Strength'), alphaOf(v), 0.02, 1, pct, (x) => { v.alpha[t] = Math.round(x * 100) / 100 }) : null,
        BRUSH.has(t) ? slide($t('Smoothing'), steady(v), 0, 1, pct, (x) => { v.smooth = x }) : null,
        t === 'fill' ? slide($t('Tolerance'), v.tol, 0, 160, (x) => String(Math.round(x)), (x) => { v.tol = Math.round(x) }) : null,
        t === 'rect' || t === 'ellipse' ? el('label', { class: 'paint-check' }, el('input', { type: 'checkbox', checked: v.filled ? '' : null, onchange: (e) => { v.filled = e.target.checked } }), $t('Filled')) : null,
        t === 'text' ? el('div', { class: 'paint-row' }, facePicker(v.font, (x) => { v.font = x; useFaces([x]); v.writing?.style() }, { class: 'tool-select' }), el('label', { class: 'paint-check' }, el('input', { type: 'checkbox', checked: v.bold ? '' : null, onchange: (e) => { v.bold = e.target.checked; v.writing?.style() } }), $t('Bold'))) : null,
        BRUSH.has(t) || SHAPE.has(t) ? el('div', { class: 'paint-row' }, el('span', {}, $t('Symmetry')), el('div', { class: 'seg', role: 'group', 'aria-label': $t('Symmetry') }, ...[['', $t('Off')], ['x', $t('Sides')], ['both', $t('Both')]].map(([id, label]) => el('button', { type: 'button', 'aria-pressed': String(v.mirror === id), onclick: () => { v.mirror = id; drawPanelSoon(v); drawAbove(v) } }, label)))) : null,
        t === 'stamp' ? el('p', { class: 'fineprint-plain' }, $t('Alt-click to set the clone source, then brush where you want the copy.')) : null,
        t === 'heal' ? el('p', { class: 'fineprint-plain' }, $t('Brush over a blemish and release. It’s filled to match its surroundings, on this layer.')) : null,
        t === 'push' ? el('p', { class: 'fineprint-plain' }, $t('Drag to push the paint on this layer.')) : null,
        t === 'select' || t === 'lasso' ? el('p', { class: 'fineprint-plain' }, v.area ? $t('Drag to move, Alt-drag to copy, use the corner to resize and the round handle to rotate. Delete clears the selection. Painting stays inside it.') : $t('Drag to select part of this layer.')) : null,
        v.area ? el('button', { type: 'button', class: 'btn btn-quiet', onclick: () => { v.area = null; drawAbove(v); drawPanelSoon(v) } }, $t('Deselect')) : null
      ].filter(Boolean)),
      colorBox({ get: () => v.color, set: (c, done) => { v.color = c; if (v.tool === 'eraser') setTool(v, 'brush'); v.writing?.style(); if (done) markSwatch(v) } }),
      el('div', { class: 'paint-swatches' }, ...[...(v.mine || []), ...COLORS].slice(0, 24).map((c) => el('button', { type: 'button', style: `--swatch:${c}`, title: c, 'aria-label': c, 'data-color': c, 'aria-pressed': String(c === v.color), onclick: () => { v.color = c; if (v.tool === 'eraser') v.tool = 'brush'; drawPanelSoon(v); v.writing?.style() } }))),
      el('p', { class: 'margin-heading' }, $t('Layers')),
      v.layerBox) : null,
    v.inPanel ? v.foot : null,
    actions.length && v.writable ? el('div', { class: 'photo-actions' }, ...actions) : null
  ].filter(Boolean))
  drawLayers(v)
  const s = v.panel.querySelector('.paint-scroll')
  if (s) s.scrollTop = scroll
}

const markSwatch = (v) => { for (const b of v.panel.querySelectorAll('[data-color]')) b.setAttribute('aria-pressed', String(b.dataset.color === v.color)) }

function drawLayers (v) {
  if (!v.layerBox || !v.writable) return
  const list = readLayers(v.ydoc)
  const key = JSON.stringify([v.layer, v.on, list.map((l) => [l.id, l.name, l.visible, l.opacity, l.blend, l.clips, l.lock, l.masked, l.still, l.hold])])
  if (v.layerBox.childElementCount && key === v.layerKey) return
  // (Not under a slider being dragged.)
  if (v.layerBox.contains(document.activeElement) && document.activeElement.type === 'range' && v.layerBox.childElementCount) return
  v.layerKey = key
  const cur = list.find((l) => l.id === v.layer)
  const pick = (id, on = 'marks') => { settle(v); stop(v); v.layer = id; v.on = on; if (on === 'mask' && !BRUSH.has(v.tool)) setTool(v, 'brush'); drawLayers(v); v.redraw() }
  v.layerBox.replaceChildren(...[
    el('ul', { class: 'photo-layers' }, ...list.slice().reverse().map((l) => el('li', { class: [l.id === v.layer && 'on', l.clips && 'clips'].filter(Boolean).join(' ') || null },
      el('input', { type: 'checkbox', checked: l.visible ? '' : null, 'aria-label': $t('Show {name}', { name: l.name }), onchange: (e) => updateLayer(v.ydoc, l.id, { visible: e.target.checked }) }),
      el('button', { type: 'button', class: 'paint-layer', 'aria-current': l.id === v.layer ? 'true' : null, onclick: () => pick(l.id), ondblclick: () => rename(v, l) }, l.name),
      l.lock ? el('span', { class: 'paint-locked', title: $t('Transparency is locked') }, svg(LOCK)) : null,
      l.masked ? el('button', { type: 'button', class: 'paint-mask', 'aria-pressed': String(l.id === v.layer && v.on === 'mask'), title: $t('Paint on the mask'), onclick: () => pick(l.id, 'mask') }, $t('Mask')) : null,
      l.id === v.layer ? el('button', { type: 'button', class: 'nb-tool', 'aria-label': $t('More for {name}', { name: l.name }), title: $t('Layer options'), onclick: (e) => layerMenu(v, l, e.currentTarget, list.length) }, svg(icons.more)) : null))),
    v.on === 'mask' && cur?.masked ? el('p', { class: 'fineprint-plain' }, $t('You’re painting on the mask. The brush hides the layer, and the eraser brings it back.')) : null,
    el('button', { type: 'button', class: 'btn btn-quiet', onclick: () => pick(addLayer(v.ydoc, { after: v.layer })) }, $t('Add a layer')),
    cur ? el('div', { class: 'paint-row' },
      el('select', { class: 'tool-select', 'aria-label': $t('Blend mode'), title: $t('Blend mode'), onchange: (e) => updateLayer(v.ydoc, cur.id, { blend: e.target.value }) }, ...BLENDS.map(([id, label]) => el('option', { value: id, selected: id === cur.blend || null }, label))),
      el('input', { type: 'range', min: '0', max: '100', value: String(Math.round(cur.opacity * 100)), 'aria-label': $t('Opacity'), title: $t('Opacity'), oninput: (e) => updateLayer(v.ydoc, cur.id, { opacity: Number(e.target.value) / 100 }) })) : null
  ].filter(Boolean))
}

async function rename (v, l) {
  const name = await promptText({ title: $t('Rename the layer'), label: $t('Name'), value: l.name, confirm: $t('Rename') })
  if (name) updateLayer(v.ydoc, l.id, { name: name.slice(0, 60) })
}

function layerMenu (v, l, anchor, many) {
  openMenu(anchor, [
    { label: $t('Move up'), icon: icons.up, onSelect: () => moveLayer(v.ydoc, l.id, 1) },
    { label: $t('Move down'), icon: icons.down, onSelect: () => moveLayer(v.ydoc, l.id, -1) },
    { label: $t('Make a copy'), icon: icons.front, onSelect: () => { v.layer = copyLayer(v.ydoc, l.id); drawLayers(v) } },
    { label: $t('Rename…'), icon: icons.suggest, onSelect: () => rename(v, l) },
    { label: $t('Clear layer'), icon: icons.rule, onSelect: () => { const { x, y, w, h } = v.p.page; addMark(v.ydoc, l.id, { t: 'clear', area: [x, y, x + w, y, x + w, y + h, x, y + h] }) } },
    { sep: true },
    l.masked ? { label: $t('Remove the mask'), icon: icons.looks, onSelect: () => { v.on = 'marks'; removeMask(v.ydoc, l.id) } } : { label: v.area ? $t('Mask to the selection') : $t('Add a mask'), icon: icons.looks, onSelect: () => { maskLayer(v.ydoc, l.id, v.area); v.area = null; v.on = 'mask'; if (!BRUSH.has(v.tool)) v.tool = 'brush'; drawPanelSoon(v); drawAbove(v) } },
    { label: $t('Clip to the layer below'), hint: $t('Shows only where that layer has paint'), checked: l.clips, onSelect: () => updateLayer(v.ydoc, l.id, { clips: !l.clips }) },
    { label: $t('Lock transparency'), hint: $t('Paint only where there’s paint already'), checked: l.lock, onSelect: () => updateLayer(v.ydoc, l.id, { lock: !l.lock }) },
    ...frameItems(v, l),
    many > 1 ? { sep: true } : null,
    many > 1 ? { label: $t('Delete'), icon: icons.trash, danger: true, onSelect: () => removeLayer(v.ydoc, l.id) } : null
  ].filter(Boolean), { align: 'end', label: l.name })
}

function pageMenu (v, anchor) {
  const page = readPage(v.ydoc)
  openMenu(anchor, [
    { label: $t('Import an image…'), icon: icons.image, onSelect: async () => { const p = await cp.pickImage().catch((err) => { toast(cleanError(err)); return null }); if (p) float(v, Object.assign(await (await fetch(p.src)).blob(), { name: p.name })) } },
    { label: $t('Canvas size…'), hint: `${page.w} × ${page.h}`, icon: icons.pageSetup, onSelect: () => sizeDialog(v, page) },
    v.area ? { label: $t('Crop to selection'), icon: icons.shape, onSelect: () => { const xs = v.area.filter((_n, i) => !(i % 2)); const ys = v.area.filter((_n, i) => i % 2); const [x, y] = [Math.max(page.x, Math.min(...xs)), Math.max(page.y, Math.min(...ys))]; const [w, h] = [Math.min(page.x + page.w, Math.max(...xs)) - x, Math.min(page.y + page.h, Math.max(...ys)) - y]; if (w > 0 && h > 0) { v.area = null; v.moved = false; setPage(v.ydoc, { x, y, w, h }) } } } : null,
    { sep: true },
    { label: $t('Animate the layers'), hint: $t('Each layer becomes a frame'), checked: readMoving(v.ydoc).on, onSelect: () => { settle(v); setPage(v.ydoc, { frames: !readMoving(v.ydoc).on }) } },
    { label: $t('Watch how it was painted'), icon: icons.play, disabled: making(readLayers(v.ydoc)).length < 2, onSelect: () => { settle(v); watch(v.ydoc, { load: loadPicture, face: faceFor }) } },
    { sep: true },
    { label: $t('White paper'), checked: page.paper === '#ffffff', onSelect: () => setPage(v.ydoc, { paper: '#ffffff' }) },
    { label: $t('Paper in this color'), checked: Boolean(page.paper) && page.paper !== '#ffffff', onSelect: () => setPage(v.ydoc, { paper: v.color }) },
    { label: $t('Transparent'), checked: !page.paper, onSelect: () => setPage(v.ydoc, { paper: null }) }
  ].filter(Boolean), { align: 'end', label: $t('Canvas') })
}

async function sizeDialog (v, page) {
  const field = (name, label, value) => el('label', { class: 'field' }, label, el('input', { type: 'number', name, value: String(value), min: '1', max: '8192' }))
  const ready = el('select', { class: 'tool-select', 'aria-label': $t('Preset sizes'), onchange: (e) => { const s = SIZES[Number(e.target.value)]; const f = e.target.closest('form'); if (s) { f.querySelector('[name=w]').value = s[1]; f.querySelector('[name=h]').value = s[2] } } }, el('option', { value: '' }, $t('Preset sizes')), ...SIZES.map(([name, w, h], i) => el('option', { value: String(i) }, `${name}, ${w} × ${h}`)))
  const res = await dialog({ title: $t('Canvas size'), body: el('p', {}, $t('In pixels. Painting outside the canvas is kept, and reappears if the canvas is enlarged.')), fields: [ready, field('w', $t('Width'), page.w), field('h', $t('Height'), page.h)], confirm: $t('Apply') })
  if (res?.action !== 'confirm') return
  const [w, h] = [Number(res.data.w), Number(res.data.h)]
  if (!(w >= 1 && h >= 1)) return
  v.moved = false
  setPage(v.ydoc, fitSize(w, h))
}
