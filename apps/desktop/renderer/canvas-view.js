// The canvas that commonBoard and commonDesign are both drawn on: panning
// and zooming, selecting, moving and resizing shapes, typing in them,
// drawing new ones, connectors, everyone's cursors and selections, undo, and
// comments on a shape. It knows nothing of either app: each passes an `app`
// that says what its tools are, how its shapes are drawn and picked, what
// moves together, and what its toolbar and exports are (whiteboard-view.js,
// design-view.js). Everything edits the file's Y.Doc through
// @commonplace/whiteboard/model.

import * as Y from 'yjs'
import { allShapes, readShape, addShape, updateShape, moveShapes, shapeText, bounds, extent, INKS, SHAPES } from '@commonplace/whiteboard/model'
import { hits, textBox, FONT, DEFS } from '@commonplace/whiteboard/render'
import { connectorPoints, midpoint } from '@commonplace/whiteboard/diagram'
import { $, el } from './ui.js'
import { press } from './toolbar.js'
import { META } from '@commonplace/core/container'

const NS = 'http://www.w3.org/2000/svg'
export const I = (d) => `<svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round">${d}</svg>`
export const SELECT_TOOL = ['select', 'Select', 'V', I('<path d="m3 2 9.5 6-4.5 1 2.5 4.5-1.5.8-2.5-4.5L3 12.5z"/>')]
export const HAND_TOOL = ['hand', 'Move around', 'H', I('<path d="M5.5 8V3.5a1 1 0 0 1 2 0V7m0-3.5V3a1 1 0 0 1 2 0v4m0-3a1 1 0 0 1 2 0v4.5m0-2a1 1 0 0 1 2 0V10a4.5 4.5 0 0 1-4.5 4.5h-.5A4.5 4.5 0 0 1 4.2 12L2.6 9.3a1 1 0 0 1 1.7-1l1.2 1.4"/>')]
const MIN_K = 0.1
const MAX_K = 4

export function mountCanvas (o, app) {
  const v = {
    o,
    app,
    ydoc: o.ydoc,
    writable: true,
    tool: 'select',
    cam: { x: 0, y: 0, k: 1 },
    selected: new Set(),
    editing: null, // shape id whose text is being typed
    nodes: new Map(), // id -> { g, sig }
    undo: new Y.UndoManager([o.ydoc.getMap(SHAPES)], { trackedOrigins: new Set([null]) }),
    clip: null
  }
  v.tools = app.tools
  v.svg = svgEl('svg', { class: 'board-svg', tabindex: '0', 'aria-label': app.label })
  v.svg.innerHTML = DEFS
  v.defs = svgEl('defs')
  v.svg.append(v.defs)
  v.world = svgEl('g')
  v.shapesLayer = svgEl('g')
  v.overlay = svgEl('g', { class: 'board-overlay' })
  v.world.append(v.shapesLayer, v.overlay)
  v.svg.append(v.world)
  v.cursors = el('div', { class: 'board-cursors', 'aria-hidden': 'true' })
  v.zoomLabel = el('button', { type: 'button', class: 'board-zoom-label', title: 'Fit the board', onclick: () => fit(v) }, '100%')
  v.zoom = el('div', { class: 'board-zoom' },
    el('button', { type: 'button', class: 'tool', title: 'Zoom out', 'aria-label': 'Zoom out', onclick: () => zoomBy(v, 1 / 1.25) }, '−'),
    v.zoomLabel,
    el('button', { type: 'button', class: 'tool', title: 'Zoom in', 'aria-label': 'Zoom in', onclick: () => zoomBy(v, 1.25) }, '+'))
  v.empty = el('p', { class: 'board-empty' }, app.empty)
  v.root = el('div', { class: `board-app ${app.rootClass || ''}`.trim() }, v.svg, v.cursors, v.zoom, v.empty)
  $('#desk').replaceChildren(v.root)
  const ctx = document.createElement('canvas').getContext('2d')
  v.measure = (text, size, font, weight) => { ctx.font = `${weight || ''} ${size}px ${app.fontFamily?.(font) || FONT}`; return ctx.measureText(text).width }
  app.setup?.(v)

  let frame = 0
  const schedule = () => { if (!frame) frame = requestAnimationFrame(() => { frame = 0; render(v); o.refreshMargin() }) }
  o.ydoc.getMap(SHAPES).observeDeep(schedule)
  const onAwareness = () => drawPeers(v)
  o.awareness.on('change', onAwareness)
  const onKey = (e) => keydown(v, e)
  document.addEventListener('keydown', onKey)
  const onUp = (e) => { if (e.key === ' ') v.space = false }
  document.addEventListener('keyup', onUp)
  const fitObserver = new ResizeObserver(() => { applyCamera(v) })
  fitObserver.observe(v.root)
  wirePointer(v)
  v.destroy = () => {
    cancelAnimationFrame(frame)
    o.ydoc.getMap(SHAPES).unobserveDeep(schedule)
    o.awareness.off('change', onAwareness)
    document.removeEventListener('keydown', onKey)
    document.removeEventListener('keyup', onUp)
    fitObserver.disconnect()
    stopEditing(v)
    v.undo.destroy()
  }
  app.toolbar(v)
  v.toolbarReady = true
  render(v)
  requestAnimationFrame(() => fit(v, { maxK: 1 }))

  return {
    focus: () => v.svg.focus({ preventScroll: true }),
    setEditable (writable) {
      if (writable === v.writable) return
      v.writable = writable
      if (!writable) { stopEditing(v); setTool(v, 'hand') } else if (v.tool === 'hand') setTool(v, 'select')
      render(v)
    },
    margin: v.margin ? { element: v.margin } : app.margin, // (an app's setup can give it one)
    notes: () => app.notes(v),
    preview (update) {
      const ydoc = new Y.Doc()
      Y.applyUpdate(ydoc, update)
      v.root.hidden = true
      const shown = el('div', { class: 'board-app board-preview' })
      shown.innerHTML = app.previewSvg(allShapes(ydoc), v.measure)
      $('#desk').append(shown)
      return { title: ydoc.getMap(META).get('title') || '', close () { shown.remove(); ydoc.destroy(); v.root.hidden = false } }
    },
    exportPayload: (format) => app.exportPayload(v, format),
    // (What's on screen, as its middle and how much of the board shows.)
    sight: {
      place () { const r = v.svg.getBoundingClientRect(); const k = v.cam.k; return { x: Math.round(v.cam.x + r.width / 2 / k), y: Math.round(v.cam.y + r.height / 2 / k), w: Math.round(r.width / k), h: Math.round(r.height / k) } },
      go (p) { const r = v.svg.getBoundingClientRect(); const k = Math.max(MIN_K, Math.min(MAX_K, Math.min(r.width / p.w, r.height / p.h))); v.cam = { k, x: p.x - r.width / 2 / k, y: p.y - r.height / 2 / k }; applyCamera(v) },
      point (x, y) { const p = toBoard(v, x, y); return [Math.round(p.x * 10) / 10, Math.round(p.y * 10) / 10] },
      at (x, y) { const r = v.svg.getBoundingClientRect(); return [(x - v.cam.x) * v.cam.k + r.left, (y - v.cam.y) * v.cam.k + r.top] }
    },
    comments: {
      current () {
        const s = v.selected.size === 1 && readShape(v.ydoc, [...v.selected][0])
        return s ? { anchor: { kind: 'shape', id: s.id }, label: app.shapeLabel(s) } : null
      },
      label: (a) => { const s = readShape(v.ydoc, a.id); return s ? app.shapeLabel(s).replace(/^t/, 'T') : null },
      reveal (a) {
        const s = readShape(v.ydoc, a.id)
        if (!s) return
        const b = bounds(s)
        const r = v.svg.getBoundingClientRect()
        v.cam = { ...v.cam, x: b.x + b.w / 2 - r.width / 2 / v.cam.k, y: b.y + b.h / 2 - r.height / 2 / v.cam.k }
        applyCamera(v)
        v.selected = new Set([s.id])
        render(v)
      }
    },
    exportFormats: app.exportFormats,
    exportHints: app.exportHints,
    destroy: () => v.destroy()
  }
}

export function svgEl (tag, attrs = {}) {
  const n = document.createElementNS(NS, tag)
  for (const [k, val] of Object.entries(attrs)) if (val != null) n.setAttribute(k, val)
  return n
}

// Draws the SVG onto a canvas at 2x and returns it as base64 PNG.
export async function toPng (svg) {
  const w = Number(/width="(\d+)"/.exec(svg)[1])
  const h = Number(/height="(\d+)"/.exec(svg)[1])
  const scale = Math.min(2, 8000 / Math.max(w, h))
  const img = new Image()
  img.src = `data:image/svg+xml;base64,${btoa(unescape(encodeURIComponent(svg)))}`
  await img.decode()
  const canvas = document.createElement('canvas')
  canvas.width = Math.round(w * scale)
  canvas.height = Math.round(h * scale)
  const c = canvas.getContext('2d')
  c.scale(scale, scale)
  c.drawImage(img, 0, 0, w, h)
  return canvas.toDataURL('image/png').split(',')[1]
}

// ---- camera ----------------------------------------------------------------------

export const toBoard = (v, cx, cy) => {
  const r = v.svg.getBoundingClientRect()
  return { x: (cx - r.left) / v.cam.k + v.cam.x, y: (cy - r.top) / v.cam.k + v.cam.y }
}

export function applyCamera (v) {
  v.world.setAttribute('transform', `scale(${v.cam.k}) translate(${-v.cam.x} ${-v.cam.y})`)
  v.zoomLabel.textContent = `${Math.round(v.cam.k * 100)}%`
  v.svg.style.setProperty('--grid', `${24 * v.cam.k}px`)
  v.svg.style.backgroundPosition = `${-v.cam.x * v.cam.k}px ${-v.cam.y * v.cam.k}px`
  placeEditor(v)
  drawPeers(v)
}

function zoomAt (v, k, cx, cy) {
  const before = toBoard(v, cx, cy)
  v.cam.k = Math.max(MIN_K, Math.min(MAX_K, k))
  const r = v.svg.getBoundingClientRect()
  v.cam.x = before.x - (cx - r.left) / v.cam.k
  v.cam.y = before.y - (cy - r.top) / v.cam.k
  applyCamera(v)
}

function zoomBy (v, f) {
  const r = v.svg.getBoundingClientRect()
  zoomAt(v, v.cam.k * f, r.left + r.width / 2, r.top + r.height / 2)
}

// Moves the view to show a box whole.
export function showBox (v, b) {
  const r = v.svg.getBoundingClientRect()
  if (!r.width) return
  const k = Math.max(MIN_K, Math.min(1, (r.width - 160) / b.w, (r.height - 160) / b.h))
  v.cam = { k, x: b.x + b.w / 2 - r.width / 2 / k, y: b.y + b.h / 2 - r.height / 2 / k }
  applyCamera(v)
}

// Shows everything on the board (or the start, if it's empty).
export function fit (v, { maxK = 2 } = {}) {
  const box = extent(allShapes(v.ydoc))
  const r = v.svg.getBoundingClientRect()
  if (!box || !r.width) { v.cam = { x: -r.width / 2 + 200, y: -120, k: 1 }; applyCamera(v); return }
  const k = Math.max(MIN_K, Math.min(maxK, (r.width - 120) / Math.max(box.w, 1), (r.height - 120) / Math.max(box.h, 1)))
  v.cam = { k, x: box.x + box.w / 2 - r.width / 2 / k, y: box.y + box.h / 2 - r.height / 2 / k }
  applyCamera(v)
}

// ---- drawing ---------------------------------------------------------------------

export function render (v) {
  const { app } = v
  const shapes = app.order ? app.order(allShapes(v.ydoc)) : allShapes(v.ydoc)
  const byId = new Map(shapes.map((s) => [s.id, s]))
  v.shapes = shapes
  v.shapeOf = (id) => byId.get(id) || null
  const defs = app.defs?.(shapes) || ''
  if (v.defsSig !== defs) { v.defs.innerHTML = defs; v.defsSig = defs }
  const keep = new Set(shapes.map((s) => s.id))
  for (const [id, n] of v.nodes) if (!keep.has(id)) { n.g.remove(); v.nodes.delete(id) }
  for (const id of v.selected) if (!keep.has(id)) v.selected.delete(id)
  if (v.editing && !keep.has(v.editing)) stopEditing(v)
  shapes.forEach((s, i) => {
    let n = v.nodes.get(s.id)
    if (!n) { n = { g: svgEl('g', { 'data-id': s.id }), sig: '' }; v.nodes.set(s.id, n) }
    // (A connector is drawn again when a shape it joins moves.)
    const ends = s.type === 'connector' ? JSON.stringify([byId.get(s.from), byId.get(s.to)].map((x) => x && [x.x, x.y, x.w, x.h, x.type])) : ''
    const sig = JSON.stringify(s) + ends + (app.depends?.(v, s) || '') + (v.editing === s.id)
    if (n.sig !== sig) {
      n.g.innerHTML = app.draw(v, s, { editing: v.editing === s.id })
      const clip = app.clip?.(v, s)
      if (clip) n.g.setAttribute('clip-path', clip)
      else n.g.removeAttribute('clip-path')
      n.sig = sig
    }
    if (v.shapesLayer.children[i] !== n.g) v.shapesLayer.insertBefore(n.g, v.shapesLayer.children[i] || null)
  })
  v.empty.hidden = shapes.length > 0
  drawSelection(v)
  applyCamera(v)
  syncToolbar(v)
}

function drawSelection (v) {
  v.overlay.replaceChildren()
  const peers = peerSelections(v)
  for (const [id, user] of peers) {
    const s = readShape(v.ydoc, id)
    if (!s) continue
    const b = bounds(s, v.shapeOf)
    v.overlay.append(svgEl('rect', { x: b.x - 6, y: b.y - 6, width: b.w + 12, height: b.h + 12, rx: 6, class: 'peer-outline', style: `stroke:${user.color}` }))
  }
  if (v.marquee) v.overlay.append(svgEl('rect', { ...rectOf(v.marquee), class: 'marquee' }))
  if (!v.selected.size || !v.writable) return
  const shapes = [...v.selected].map((id) => readShape(v.ydoc, id)).filter(Boolean)
  const pad = 6 / v.cam.k
  for (const s of shapes) {
    if (s.type === 'connector') {
      const pts = connectorPoints(s, v.shapeOf)
      v.overlay.append(svgEl('path', { d: pts.map((p, i) => `${i ? 'L' : 'M'}${p.x} ${p.y}`).join(' '), class: 'sel-outline sel-path', 'stroke-width': 6 / v.cam.k }))
      continue
    }
    const b = bounds(s)
    v.overlay.append(svgEl('rect', { x: b.x - pad, y: b.y - pad, width: b.w + pad * 2, height: b.h + pad * 2, class: 'sel-outline', 'stroke-width': 1.5 / v.cam.k }))
  }
  if (v.target) {
    const t = readShape(v.ydoc, v.target)
    if (t) { const b = bounds(t); v.overlay.append(svgEl('rect', { x: b.x - pad * 1.5, y: b.y - pad * 1.5, width: b.w + pad * 3, height: b.h + pad * 3, rx: 8 / v.cam.k, class: 'connect-target', 'stroke-width': 2.5 / v.cam.k })) }
  }
  if (shapes.length !== 1) return
  const s = shapes[0]
  const hs = 9 / v.cam.k
  const handle = (x, y, kind) => v.overlay.append(svgEl('rect', { x: x - hs / 2, y: y - hs / 2, width: hs, height: hs, class: `handle handle-${kind}`, 'data-handle': kind, 'stroke-width': 1.5 / v.cam.k }))
  if (v.app.boxes.has(s.type)) handle(s.x + s.w, s.y + s.h, 'se')
  else if (s.type === 'line' || s.type === 'arrow') { handle(s.x, s.y, 'start'); handle(s.x + s.w, s.y + s.h, 'end') } else if (s.type === 'connector') {
    const pts = connectorPoints(s, v.shapeOf)
    handle(pts[0].x, pts[0].y, 'start')
    handle(pts[pts.length - 1].x, pts[pts.length - 1].y, 'end')
  }
}

const rectOf = (m) => ({ x: Math.min(m.x0, m.x1), y: Math.min(m.y0, m.y1), width: Math.abs(m.x1 - m.x0), height: Math.abs(m.y1 - m.y0) })

function peerSelections (v) {
  const out = new Map()
  for (const [clientId, s] of v.o.awareness.getStates()) {
    if (clientId === v.ydoc.clientID || !s.user) continue
    for (const id of s.board?.sel || []) out.set(id, s.user)
  }
  return out
}

function drawPeers (v) {
  const r = v.svg.getBoundingClientRect()
  const rr = v.root.getBoundingClientRect()
  const nodes = []
  for (const [clientId, s] of v.o.awareness.getStates()) {
    if (clientId === v.ydoc.clientID || !s.user || !s.board?.at) continue
    const x = (s.board.at.x - v.cam.x) * v.cam.k + (r.left - rr.left)
    const y = (s.board.at.y - v.cam.y) * v.cam.k + (r.top - rr.top)
    if (x < -20 || y < -20 || x > rr.width || y > rr.height) continue
    nodes.push(el('div', { class: 'board-cursor', style: `--c:${s.user.color};transform:translate(${x}px,${y}px)` },
      el('span', { class: 'cursor-arrow' }), el('span', { class: 'cursor-name' }, s.user.name)))
  }
  v.cursors.replaceChildren(...nodes)
  drawSelection(v)
}

let lastShared = 0
export function shareSelf (v, at) {
  const now = performance.now()
  if (at && now - lastShared < 40) return // about 25 a second is plenty
  lastShared = now
  const prev = v.o.awareness.getLocalState()?.board || {}
  v.o.awareness.setLocalStateField('board', { at: at || prev.at || null, sel: [...v.selected] })
}

// ---- pointer --------------------------------------------------------------------

// The topmost shape under a point. An app can decide for a shape first
// (true: this one; false: not this one), or leave it to its outline.
export function shapeAt (v, p) {
  const shapes = v.app.order ? v.app.order(allShapes(v.ydoc)) : allShapes(v.ydoc)
  for (let i = shapes.length - 1; i >= 0; i--) {
    const s = shapes[i]
    const own = v.app.pick?.(v, s, p, shapes)
    if (own === true) return s
    if (own === false) continue
    if (hits(s, p.x, p.y, 6 / v.cam.k, v.shapeOf)) return s
  }
  return null
}

// The box under a point that a connector could join (not `except`).
function boxAt (v, p, except = null) {
  const shapes = allShapes(v.ydoc)
  for (let i = shapes.length - 1; i >= 0; i--) {
    const s = shapes[i]
    if (s.id !== except && v.app.boxes.has(s.type) && s.type !== 'text' && hits(s, p.x, p.y, 8 / v.cam.k)) return s
  }
  return null
}

function wirePointer (v) {
  let drag = null
  v.svg.addEventListener('pointerdown', (e) => {
    if (e.button === 2) return
    v.svg.focus({ preventScroll: true })
    const p = toBoard(v, e.clientX, e.clientY)
    if (v.editing) stopEditing(v)
    const panning = v.tool === 'hand' || v.space || e.button === 1 || !v.writable
    if (panning) {
      drag = { kind: 'pan', cx: e.clientX, cy: e.clientY, cam: { ...v.cam } }
    } else if (v.tool === 'select') {
      const handle = e.target.closest?.('[data-handle]')?.dataset.handle
      const id = [...v.selected][0]
      if (handle && id) {
        const start = readShape(v.ydoc, id)
        drag = { kind: start.type === 'connector' ? 'connector-end' : 'handle', handle, id, start }
      } else {
        const hit = shapeAt(v, p)
        if (hit) {
          if (e.shiftKey) { v.selected.has(hit.id) ? v.selected.delete(hit.id) : v.selected.add(hit.id) } else if (!v.selected.has(hit.id)) { v.selected = new Set([hit.id]) }
          const from = new Map(together(v, [...v.selected]).map((sid) => { const s = readShape(v.ydoc, sid); return [sid, { x: s.x, y: s.y }] }))
          drag = { kind: 'move', p0: p, from, moved: false }
        } else {
          if (!e.shiftKey) v.selected.clear()
          v.marquee = { x0: p.x, y0: p.y, x1: p.x, y1: p.y }
          drag = { kind: 'marquee', base: new Set(v.selected) }
        }
        shareSelf(v)
        render(v)
      }
    } else if (v.tool === 'pen') {
      const id = addShape(v.ydoc, { type: 'pen', x: p.x, y: p.y, points: [0, 0], color: v.ink || INKS[0] })
      drag = { kind: 'pen', id, p0: p, points: [0, 0] }
    } else if (v.tool === 'connect') {
      const from = boxAt(v, p)
      const id = addShape(v.ydoc, { type: 'connector', from: from?.id || null, x: p.x, y: p.y, w: 0, h: 0, color: v.ink || INKS[0], route: v.route || 'straight' })
      drag = { kind: 'connect', id, from: from?.id || null, p0: p }
    } else if (v.tool === 'arrow' || v.tool === 'line') {
      const id = addShape(v.ydoc, { type: v.tool, x: p.x, y: p.y, w: 0, h: 0, color: v.ink || INKS[0] })
      drag = { kind: 'create-line', id, p0: p }
    } else {
      drag = { kind: 'create-box', type: v.tool, p0: p, id: null }
    }
    v.svg.setPointerCapture(e.pointerId)
    v.svg.classList.toggle('panning', drag?.kind === 'pan')
  })
  v.svg.addEventListener('pointermove', (e) => {
    const p = toBoard(v, e.clientX, e.clientY)
    shareSelf(v, { x: Math.round(p.x), y: Math.round(p.y) })
    if (!drag) { v.svg.style.cursor = v.tool === 'select' && shapeAt(v, p) ? 'move' : ''; return }
    if (drag.kind === 'pan') {
      v.cam.x = drag.cam.x - (e.clientX - drag.cx) / v.cam.k
      v.cam.y = drag.cam.y - (e.clientY - drag.cy) / v.cam.k
      applyCamera(v)
    } else if (drag.kind === 'move') {
      const dx = p.x - drag.p0.x
      const dy = p.y - drag.p0.y
      if (!drag.moved && Math.hypot(dx, dy) * v.cam.k < 3) return
      if (!drag.moved) { drag.moved = true; v.undo.stopCapturing() }
      moveShapes(v.ydoc, [...drag.from.keys()], dx, dy, drag.from)
    } else if (drag.kind === 'marquee') {
      v.marquee.x1 = p.x
      v.marquee.y1 = p.y
      const box = rectOf(v.marquee)
      v.selected = new Set(drag.base)
      for (const s of allShapes(v.ydoc)) {
        const b = bounds(s, v.shapeOf)
        if (b.x >= box.x && b.y >= box.y && b.x + b.w <= box.x + box.width && b.y + b.h <= box.y + box.height) v.selected.add(s.id)
      }
      drawSelection(v)
    } else if (drag.kind === 'handle') {
      const s = drag.start
      if (drag.handle === 'se') updateShape(v.ydoc, drag.id, { w: Math.max(30, p.x - s.x), h: Math.max(24, p.y - s.y) })
      else if (drag.handle === 'end') updateShape(v.ydoc, drag.id, { w: p.x - s.x, h: p.y - s.y })
      else updateShape(v.ydoc, drag.id, { x: p.x, y: p.y, w: s.x + s.w - p.x, h: s.y + s.h - p.y })
    } else if (drag.kind === 'pen') {
      const dx = p.x - drag.p0.x
      const dy = p.y - drag.p0.y
      const n = drag.points.length
      if (Math.hypot(dx - drag.points[n - 2], dy - drag.points[n - 1]) * v.cam.k < 2) return
      drag.points.push(Math.round(dx * 10) / 10, Math.round(dy * 10) / 10)
      updateShape(v.ydoc, drag.id, { points: drag.points.slice() })
    } else if (drag.kind === 'connect') {
      const over = boxAt(v, p, drag.from)
      v.target = over?.id || null
      updateShape(v.ydoc, drag.id, { w: p.x - drag.p0.x, h: p.y - drag.p0.y, to: null })
    } else if (drag.kind === 'connector-end') {
      // An end being moved: free, until it's let go over a shape.
      const s = readShape(v.ydoc, drag.id)
      const pts = connectorPoints(s, v.shapeOf)
      const other = drag.handle === 'end' ? pts[0] : pts[pts.length - 1]
      const otherId = drag.handle === 'end' ? s.from : s.to
      v.target = boxAt(v, p, otherId)?.id || null
      if (drag.handle === 'end') updateShape(v.ydoc, drag.id, { to: null, x: s.from ? other.x : s.x, y: s.from ? other.y : s.y, w: p.x - (s.from ? other.x : s.x), h: p.y - (s.from ? other.y : s.y) })
      else updateShape(v.ydoc, drag.id, { from: null, x: p.x, y: p.y, w: (s.to ? other.x : s.x + s.w) - p.x, h: (s.to ? other.y : s.y + s.h) - p.y })
    } else if (drag.kind === 'create-line') {
      updateShape(v.ydoc, drag.id, { w: p.x - drag.p0.x, h: p.y - drag.p0.y })
    } else if (drag.kind === 'create-box') {
      const w = Math.abs(p.x - drag.p0.x)
      const h = Math.abs(p.y - drag.p0.y)
      if (!drag.id && Math.hypot(w, h) * v.cam.k < 6) return
      const box = { x: Math.min(p.x, drag.p0.x), y: Math.min(p.y, drag.p0.y), w: Math.max(30, w), h: Math.max(24, h) }
      if (!drag.id) drag.id = addShape(v.ydoc, { type: drag.type, ...box, ...v.app.styleFor(v, drag.type) })
      else updateShape(v.ydoc, drag.id, box)
    }
  })
  const end = (e) => {
    if (!drag) return
    const d = drag
    drag = null
    v.svg.classList.remove('panning')
    try { v.svg.releasePointerCapture(e.pointerId) } catch {}
    if (d.kind === 'marquee') { v.marquee = null; shareSelf(v); render(v) }
    if (d.kind === 'connect' || d.kind === 'connector-end') {
      const target = v.target
      v.target = null
      const s = readShape(v.ydoc, d.id)
      if (d.kind === 'connect') {
        if (target) updateShape(v.ydoc, d.id, { to: target })
        else if (s && Math.hypot(s.w, s.h) < 4) updateShape(v.ydoc, d.id, { w: 140, h: 0 })
        finishCreate(v, d.id)
      } else {
        if (target) updateShape(v.ydoc, d.id, d.handle === 'end' ? { to: target } : { from: target })
        v.undo.stopCapturing()
        render(v)
      }
    }
    if (d.kind === 'create-line') {
      const s = readShape(v.ydoc, d.id)
      if (s && Math.hypot(s.w, s.h) < 4) updateShape(v.ydoc, d.id, { w: 140, h: 0 })
      finishCreate(v, d.id)
    }
    if (d.kind === 'pen') { v.selected = new Set(); render(v) }
    if (d.kind === 'create-box') {
      let id = d.id
      if (!id) {
        // A click: a shape of the usual size, centered on it.
        const size = v.app.clickSize?.(d.type) || { sticky: [180, 160], rect: [200, 120], ellipse: [180, 120], text: [240, 40] }[d.type] || [200, 120]
        id = addShape(v.ydoc, { type: d.type, x: d.p0.x - size[0] / 2, y: d.p0.y - size[1] / 2, w: size[0], h: size[1], ...v.app.styleFor(v, d.type) })
      }
      finishCreate(v, id)
      if (v.app.hasText.has(d.type) && (v.app.typesOnCreate?.(d.type) ?? true)) startEditing(v, id)
    }
    if (d.kind === 'move' && d.moved) v.app.placed?.(v, [...v.selected])
    if (d.kind === 'move' || d.kind === 'handle') v.undo.stopCapturing()
  }
  v.svg.addEventListener('pointerup', end)
  v.svg.addEventListener('pointercancel', end)
  v.svg.addEventListener('pointerleave', () => { if (!drag) v.o.awareness.setLocalStateField('board', { at: null, sel: [...v.selected] }) })
  v.svg.addEventListener('dblclick', (e) => {
    if (!v.writable) return
    const p = toBoard(v, e.clientX, e.clientY)
    const hit = shapeAt(v, p)
    if (hit && v.app.hasText.has(hit.type)) { v.selected = new Set([hit.id]); startEditing(v, hit.id); return }
    if (!hit) {
      const id = addShape(v.ydoc, { type: 'text', x: p.x - 8, y: p.y - 20, ...v.app.styleFor(v, 'text') })
      finishCreate(v, id)
      startEditing(v, id)
    }
  })
  // Scrolling pans; pinching or Ctrl/Cmd-scrolling zooms.
  v.svg.addEventListener('wheel', (e) => {
    e.preventDefault()
    if (e.ctrlKey || e.metaKey) zoomAt(v, v.cam.k * Math.exp(-e.deltaY * 0.01), e.clientX, e.clientY)
    else { v.cam.x += e.deltaX / v.cam.k; v.cam.y += e.deltaY / v.cam.k; applyCamera(v) }
  }, { passive: false })
}

// What moves with a selection (a design's frame takes what's on it).
const together = (v, ids) => (v.app.together ? v.app.together(v, ids) : ids)

export function finishCreate (v, id) {
  v.app.placed?.(v, [id])
  v.selected = new Set([id])
  setTool(v, 'select')
  v.undo.stopCapturing()
  shareSelf(v)
  render(v)
}

// ---- typing in a shape ----------------------------------------------------------

export function startEditing (v, id) {
  stopEditing(v)
  const ytext = shapeText(v.ydoc, id)
  if (!ytext) return
  v.editing = id
  const ta = el('textarea', { class: 'board-editor', spellcheck: 'true', 'aria-label': 'Text' })
  ta.value = ytext.toString()
  // Typing changes only what changed, so two people can type in one note.
  ta.addEventListener('input', () => {
    const before = ytext.toString()
    const after = ta.value
    let a = 0
    while (a < before.length && a < after.length && before[a] === after[a]) a++
    let b = 0
    while (b < before.length - a && b < after.length - a && before[before.length - 1 - b] === after[after.length - 1 - b]) b++
    v.ydoc.transact(() => {
      if (before.length - a - b > 0) ytext.delete(a, before.length - a - b)
      if (after.length - a - b > 0) ytext.insert(a, after.slice(a, after.length - b))
    })
    grow(v, id, ta)
  })
  ta.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.preventDefault(); stopEditing(v); v.svg.focus() } })
  ta.addEventListener('blur', () => setTimeout(() => { if (v.editing === id && document.activeElement !== ta) stopEditing(v) }, 0))
  // Someone else typing here: keep my caret where it was in the text.
  const onRemote = (event) => {
    if (event.transaction.local) return
    const sel = [ta.selectionStart, ta.selectionEnd]
    let i = 0
    let shift = [0, 0]
    for (const d of event.delta) {
      if (d.retain) {
        i += d.retain
      } else if (d.insert) {
        shift = shift.map((s, k) => s + (i <= sel[k] ? d.insert.length : 0))
        i += d.insert.length
      } else if (d.delete) {
        shift = shift.map((s, k) => s - (i < sel[k] ? Math.min(d.delete, sel[k] - i) : 0))
      }
    }
    ta.value = ytext.toString()
    ta.setSelectionRange(sel[0] + shift[0], sel[1] + shift[1])
  }
  ytext.observe(onRemote)
  v.editor = { ta, ytext, onRemote, id }
  v.root.append(ta)
  render(v)
  placeEditor(v)
  ta.focus()
  ta.select()
}

// A text shape grows to fit what's typed in it.
function grow (v, id, ta) {
  const s = readShape(v.ydoc, id)
  if (s?.type !== 'text') return
  const h = Math.ceil(ta.scrollHeight / v.cam.k)
  if (h > s.h + 2) updateShape(v.ydoc, id, { h })
}

function placeEditor (v) {
  const ed = v.editor
  if (!ed) return
  const s = readShape(v.ydoc, ed.id)
  if (!s) return
  const r = v.svg.getBoundingClientRect()
  const rr = v.root.getBoundingClientRect()
  const k = v.cam.k
  // Where the words go: a connector's middle, or the shape's text area.
  let box
  if (s.type === 'connector') { const m = midpoint(connectorPoints(s, v.shapeOf || (() => null))); box = { x: m.x - 90, y: m.y - 20, w: 180, h: 40, pad: 6 } } else box = textBox(s)
  Object.assign(ed.ta.style, {
    left: `${(box.x - v.cam.x) * k + r.left - rr.left}px`,
    top: `${(box.y - v.cam.y) * k + r.top - rr.top}px`,
    width: `${box.w * k}px`,
    height: `${box.h * k}px`,
    fontSize: `${(s.size || 18) * k}px`,
    padding: `${box.pad * k}px`,
    textAlign: s.type === 'text' || s.type === 'card' ? 'left' : 'center',
    color: s.type === 'text' ? s.color : '#1f2430',
    background: s.type === 'connector' ? '#fbfbf9' : '',
    fontFamily: '',
    fontWeight: '',
    ...v.app.editorStyle?.(s)
  })
}

function stopEditing (v) {
  const ed = v.editor
  if (!ed) return
  ed.ytext.unobserve(ed.onRemote)
  ed.ta.remove()
  v.editor = null
  const id = v.editing
  v.editing = null
  // An empty text shape isn't kept.
  const s = readShape(v.ydoc, id)
  if (s?.type === 'text' && !s.text.trim()) { v.app.remove(v, [id]); v.selected.delete(id) }
  render(v)
}

// ---- keys -----------------------------------------------------------------------

function keydown (v, e) {
  if (e.target.closest?.('input, textarea, select, dialog, [contenteditable]')) return
  if (!v.root.isConnected) return
  const mod = e.metaKey || e.ctrlKey
  if (e.key === ' ') { v.space = true; e.preventDefault(); return }
  if (!v.writable) return
  if (mod && e.key.toLowerCase() === 'z') { e.preventDefault(); e.shiftKey ? v.undo.redo() : v.undo.undo(); return }
  if (mod && e.key.toLowerCase() === 'a') { e.preventDefault(); v.selected = new Set(allShapes(v.ydoc).map((s) => s.id)); shareSelf(v); render(v); return }
  if (mod && e.key.toLowerCase() === 'd') { e.preventDefault(); v.selected = new Set(v.app.copy(v, [...v.selected])); render(v); return }
  if (mod && e.key.toLowerCase() === 'c' && v.selected.size) { v.clip = [...v.selected]; return }
  if (mod && e.key.toLowerCase() === 'v' && v.clip?.length) { e.preventDefault(); v.selected = new Set(v.app.copy(v, v.clip, 32)); render(v); return }
  if ((e.key === 'Delete' || e.key === 'Backspace') && v.selected.size) { e.preventDefault(); removeSelected(v); return }
  if (e.key === 'Enter' && v.selected.size === 1) { const id = [...v.selected][0]; if (v.app.hasText.has(readShape(v.ydoc, id)?.type)) { e.preventDefault(); startEditing(v, id) } return }
  if (e.key === 'Escape') { v.selected.clear(); setTool(v, 'select'); shareSelf(v); render(v); return }
  const arrows = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }
  if (arrows[e.key] && v.selected.size) {
    e.preventDefault()
    const step = e.shiftKey ? 20 : 2
    const from = new Map(together(v, [...v.selected]).map((id) => { const s = readShape(v.ydoc, id); return [id, { x: s.x, y: s.y }] }))
    moveShapes(v.ydoc, [...from.keys()], arrows[e.key][0] * step, arrows[e.key][1] * step, from)
    v.app.placed?.(v, [...v.selected])
    return
  }
  if (mod || e.altKey) return
  const tool = v.tools.find((t) => t[2].toLowerCase() === e.key.toLowerCase())
  if (tool) setTool(v, tool[0])
}

// ---- toolbar ---------------------------------------------------------------------

export function setTool (v, tool) {
  v.tool = tool
  v.root.dataset.tool = tool
  syncToolbar(v)
}

export function removeSelected (v) {
  v.app.remove(v, [...v.selected])
  v.selected.clear()
  shareSelf(v)
}

// ---- placing new things ------------------------------------------------------------

// The middle of what's on screen, in board units.
export function viewCenter (v) {
  const r = v.svg.getBoundingClientRect()
  return toBoard(v, r.left + r.width / 2, r.top + r.height / 2)
}

// The nearest place to the middle of the view where a w x h box covers
// nothing (the middle itself, if it's free).
export function freeSpot (v, w, h) {
  const c = viewCenter(v)
  const boxes = allShapes(v.ydoc).filter((s) => s.type !== 'connector').map((s) => bounds(s))
  const free = (x, y) => boxes.every((b) => x + w + 16 <= b.x || x >= b.x + b.w + 16 || y + h + 16 <= b.y || y >= b.y + b.h + 16)
  const x0 = Math.round((c.x - w / 2) / 8) * 8
  const y0 = Math.round((c.y - h / 2) / 8) * 8
  for (let r = 0; r < 40; r++) {
    for (let i = -r; i <= r; i++) {
      for (const [dx, dy] of [[i, -r], [i, r], [-r, i], [r, i]]) {
        const x = x0 + dx * 32
        const y = y0 + dy * 32
        if (free(x, y)) return { x, y }
      }
    }
  }
  return { x: x0, y: y0 }
}

function syncToolbar (v) {
  if (!v.toolbarReady) return
  for (const [id] of v.tools) press(`tool-${id}`, v.tool === id)
  for (const id of ['front', 'delete']) { const b = document.querySelector(`.tool[data-cmd="${id}"]`); if (b) b.disabled = !v.selected.size }
  v.app.sync?.(v)
}
