// commonMaps: places, routes and areas on a map, with what's to be said about
// them, for everyone the file is shared with. The map itself is map-plate.js,
// which every map here is drawn on; the margin has the layers, and the panel
// on the right what's picked.

import { arrive } from './arrive.js'
import { $t, locale } from '@commonplace/words'
import * as Y from 'yjs'
import { META } from '@commonplace/core/container'
import { lengthOf, measure } from '@commonplace/formats/geo-measure'
import { addItem, addLayer, boundsOf, COLORS, LEAST, MAP, MOST_ITEMS, putInPlaces, readItems, readLayers, removeItems, removeLayer, ROOTS, setItem, setLayer, sizeOf, thumbnail, TYPE_NAMES } from '@commonplace/maps/model'
import { $, cleanError, confirmAction, el, openMenu, promptText, svg, toast } from './ui.js'
import { cp } from './state.js'
import { icons } from './icons.js'
import { findCities, loadCities } from './cities.js'
import { far, latOf, lonOf, mapPlate, X, Y as yOf } from './map-plate.js'
import { closestTo, paintThings, thingsFrom, toXY } from './map-paint.js'
import { climbChart } from './map-view.js'
import { swatchMenu, setToolbar, toolbarGroups, toolButton } from './toolbar.js'

const I = (d) => `<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`
const TOOLS = [
  ['select', $t('Select and move the map'), 'V', I('<path d="M4 2.500 12.500 8 8.500 9 6.500 13z"/>')],
  ['place', $t('Add a place'), 'P', I('<path d="M8 14s4.500-4.300 4.500-7.700a4.500 4.500 0 0 0-9 0C3.500 9.700 8 14 8 14z"/><circle cx="8" cy="6.300" r="1.600"/>')],
  ['route', $t('Draw a route'), 'R', I('<circle cx="3.500" cy="12.500" r="1.500"/><circle cx="12.500" cy="3.500" r="1.500"/><path d="M5 12.500h4.500a2.300 2.300 0 0 0 0-4.600h-3a2.200 2.200 0 0 1 0-4.400H11"/>')],
  ['area', $t('Draw an area'), 'A', I('<path d="m3 5 5-2.500L13.500 6l-2 7H4.500z"/>')],
  ['measure', $t('Measure a distance'), 'M', I('<path d="m2 10.500 8.500-8.500 3.500 3.500L5.500 14z"/><path d="m4.500 8 1.500 1.500M6.800 5.700l1 1M9 3.500 10.500 5"/>')]
]
const CLOSE = 512 * 2 ** 14 // how far in a place found by name is shown
const HANDLES = 200 // points; a route with more (from a watch) is moved whole or not at all
const reach = (n) => (n >= 1e6 ? `${(n / 1e6).toLocaleString(locale(), { maximumFractionDigits: n < 1e8 ? 2 : 0 })} km²` : `${Math.round(n).toLocaleString(locale())} m²`)
const where = (p) => `${p[1].toFixed(5)}, ${p[0].toFixed(5)}`
const lonLat = ([x, y]) => [Math.round(lonOf(x - Math.floor(x)) * 1e6) / 1e6, Math.round(latOf(y) * 1e6) / 1e6]
export const nameOf = (i) => i.name || TYPE_NAMES[i.type]

export function mountMaps (o) {
  const v = open(o.ydoc, { o, awareness: o.awareness })
  $('#desk').replaceChildren(v.root)
  return {
    focus: () => v.root.focus({ preventScroll: true }),
    margin: { element: v.margin },
    setEditable (writable) { if (writable !== v.writable) { v.writable = writable; if (!writable) setTool(v, 'select'); v.say() } },
    foot: () => v.buttons,
    notes: () => footNotes(v),
    more: () => (v.writable ? [{ label: $t('Import places…'), hint: $t('From a GPX, KML or GeoJSON file'), icon: icons.import, onSelect: () => pickFile(v) }] : []),
    preview (update) {
      const ydoc = new Y.Doc()
      Y.applyUpdate(ydoc, update)
      const old = open(ydoc, {})
      v.root.hidden = true
      $('#desk').append(old.root)
      return { title: ydoc.getMap(META).get('title') || '', close () { old.destroy(); old.root.remove(); ydoc.destroy(); v.root.hidden = false; v.plate.draw() } }
    },
    async exportPayload (format) {
      if (format !== 'png') return { payload: {} }
      return { payload: { png: v.plate.picture(v.plate.W * 2).toDataURL('image/png').split(',')[1] } }
    },
    exportFormats: { gpx: 'GPX (.gpx)', kml: 'KML (.kml)', geojson: 'GeoJSON (.geojson)', png: $t('Image (.png)') },
    exportHints: { gpx: $t('For watches, bike computers and hiking apps'), kml: $t('For Google Earth and Google My Maps'), geojson: $t('For web maps, QGIS and code'), png: $t('The map as it is on the screen') },
    sight: {
      place: () => ({ at: lonLat([v.plate.view.x, v.plate.view.y]), k: Math.round(v.plate.view.k) }),
      go ({ at, k }) { Object.assign(v.plate.view, { x: X(at[0]), y: yOf(at[1]), k }); v.plate.draw() },
      point (x, y) { const r = v.plate.canvas.getBoundingClientRect(); const at = v.plate.at(x - r.left, y - r.top); return at ? lonLat(at) : [0, 0] },
      at ([lon, lat]) { const r = v.plate.canvas.getBoundingClientRect(); const [a, b] = v.plate.px([X(lon), yOf(lat)]); return [a + r.left, b + r.top] }
    },
    comments: {
      current () { const i = picked(v); return i ? { anchor: { kind: 'item', id: i.id }, label: labelOf(i) } : null },
      label: (a) => { const i = v.items.find((x) => x.id === a.id); return i ? labelOf(i) : null },
      reveal (a) { const i = v.items.find((x) => x.id === a.id); if (i) { pick(v, i.id); show(v, i) } }
    },
    destroy () { keepThumb(v); v.destroy() }
  }
}
const labelOf = (i) => (i.name ? `“${i.name.slice(0, 60)}”` : TYPE_NAMES[i.type])
const picked = (v) => v.items.find((i) => i.id === v.picked) || null

function open (ydoc, { o = null, awareness = null }) {
  const v = { ydoc, o, awareness, writable: Boolean(o), picked: null, tool: 'select', draft: null, over: null, items: [], things: [], layers: [], along: null, color: null, query: '' }
  v.panel = el('aside', { class: 'design-inspector maps-panel', 'aria-label': $t('Selection'), hidden: true })
  v.hint = el('p', { class: 'maps-hint', role: 'status', hidden: true })
  v.margin = el('nav', { class: 'maps-list', 'aria-label': $t('Places and layers') })
  read(v)
  v.plate = mapPlate({
    label: $t('Map'),
    bounds: () => boundsOf(v.things) || [-130, -50, 160, 68],
    closest: closestTo(() => v.things),
    lines: () => v.things.map((t) => t.xy),
    paint: (g, c) => paint(v, g, c),
    press: (ev, at) => press(v, ev, at)
  })
  v.buttons = v.plate.buttons()
  v.root = el('div', { class: 'design-app maps-app', tabindex: '-1' }, v.plate.stage, v.hint, v.panel)
  v.undo = new Y.UndoManager(ROOTS.map((n) => ydoc.getMap(n)), { trackedOrigins: new Set([null]), captureTimeout: 400 })
  v.say = () => { drawBar(v); drawList(v); drawPanel(v); drawHint(v); v.plate.draw(); o?.refreshMargin() }

  const changed = (_events, tr) => {
    if (tr.origin === 'thumb') return
    v.changed ||= tr.local
    read(v)
    if (v.picked && !picked(v)) v.picked = null
    drawList(v)
    // (Not from under someone typing in it.)
    if (!v.panel.contains(document.activeElement) || !tr.local) drawPanel(v)
    v.plate.draw()
    o?.refreshMargin()
  }
  for (const n of ROOTS) ydoc.getMap(n).observeDeep(changed)
  const people = () => v.plate.draw()
  awareness?.on('change', people)
  if (o) wire(v)
  v.destroy = () => {
    for (const n of ROOTS) ydoc.getMap(n).unobserveDeep(changed)
    awareness?.off('change', people)
    v.unwire?.()
    v.undo.destroy()
    v.plate.stop()
  }
  if (o) v.say()
  return v
}

function read (v) {
  v.layers = readLayers(v.ydoc)
  const hidden = new Set(v.layers.filter((l) => l.hidden).map((l) => l.id))
  const had = new Map(v.things.map((t) => [t.id, t]))
  v.items = readItems(v.ydoc)
  // (Where a line goes on the map is worked out again only when it's moved.)
  v.things = v.items.filter((i) => !hidden.has(i.layer)).map((i) => {
    const was = had.get(i.id)
    return was?.points === i.points && JSON.stringify(was.holes) === JSON.stringify(i.holes) ? { ...was, name: i.name, color: i.color } : thingsFrom([i])[0]
  })
}

// ---- drawing it --------------------------------------------------------------------

function paint (v, g, c) {
  const { plate } = v
  paintThings(plate, g, c, v.things, { color: c('--mark'), picked: (t) => t.id === v.picked })
  const knob = (at, r, fill) => { const [a, b] = plate.px(at); g.beginPath(); g.arc(a, b, r, 0, 7); g.fillStyle = fill; g.fill(); g.strokeStyle = c('--ink'); g.lineWidth = 1.25; g.stroke() }
  if (v.writable && !v.draft) {
    const h = handles(v)
    for (const p of h.between) { g.globalAlpha = 0.55; knob(p.xy, 3, c('--paper')); g.globalAlpha = 1 }
    for (const p of h.points) knob(p.xy, 4.5, c('--paper'))
  }
  if (v.draft) {
    const pts = [...v.draft.xy, ...(v.over ? [v.over] : [])]
    const line = pts.slice() // (a line of its own: it changes with every move)
    g.beginPath()
    plate.trace(g, line, v.draft.type === 'area' && line.length > 2)
    if (v.draft.type === 'area' && line.length > 2) { g.globalAlpha = 0.14; g.fillStyle = c('--mark'); g.fill(); g.globalAlpha = 1 }
    g.strokeStyle = c('--paper'); g.lineWidth = 5; g.stroke()
    g.setLineDash(v.draft.type === 'measure' ? [6, 6] : []); g.strokeStyle = c('--mark'); g.lineWidth = 2.5; g.stroke(); g.setLineDash([])
    for (const p of v.draft.xy) knob(p, 4, c('--paper'))
  }
  if (v.along) knob(v.along, 6, c('--ink'))
  if (v.awareness) {
    for (const [id, s] of v.awareness.getStates()) {
      if (id === v.ydoc.clientID || !s.user || !Array.isArray(s.map)) continue
      const [a, b] = plate.px([X(Number(s.map[0]) || 0), yOf(Number(s.map[1]) || 0)])
      g.beginPath(); g.moveTo(a, b); g.lineTo(a + 4, b + 13); g.lineTo(a + 7, b + 8); g.lineTo(a + 12, b + 7); g.closePath()
      g.fillStyle = s.user.color; g.fill(); g.strokeStyle = c('--paper'); g.lineWidth = 1; g.stroke()
      g.font = `600 12px ${c('--ui')}`
      g.strokeStyle = c('--paper'); g.lineWidth = 3; g.strokeText(s.user.name || '', a + 13, b + 19); g.fillStyle = s.user.color; g.fillText(s.user.name || '', a + 13, b + 19)
    }
  }
}

// The points of what's picked, to take hold of; and halfway between them,
// where there's room for another.
function handles (v) {
  const t = v.things.find((x) => x.id === v.picked)
  if (!t || t.type === 'place' || t.xy.length > HANDLES) return { points: [], between: [] }
  const between = []
  const n = t.type === 'area' ? t.xy.length : t.xy.length - 1
  for (let i = 0; i < n; i++) {
    const [a, b] = [t.xy[i], t.xy[(i + 1) % t.xy.length]]
    const [pa, pb] = [v.plate.px(a), v.plate.px(b)]
    if (Math.hypot(pa[0] - pb[0], pa[1] - pb[1]) > 44) between.push({ at: i + 1, xy: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2] })
  }
  // (Too close together to tell apart: only some, until it's closer.)
  let last = null
  const points = []
  t.xy.forEach((xy, at) => { const p = v.plate.px(xy); if (last && Math.hypot(p[0] - last[0], p[1] - last[1]) < 13) return; last = p; points.push({ at, xy }) })
  return { points, between }
}

// ---- the pointer ---------------------------------------------------------------------

const near = (v, xy, [a, b], r) => { const p = v.plate.px(xy); return Math.hypot(p[0] - a, p[1] - b) <= r }

// What's under the pointer: a place first, then a route, then an area.
function under (v, at) {
  const { plate } = v
  const places = v.things.filter((t) => t.type === 'place' && near(v, t.xy[0], at, 11))
  if (places.length) return places.at(-1)
  const g = plate.canvas.getContext('2d')
  g.save()
  g.setTransform(1, 0, 0, 1, 0, 0)
  g.lineWidth = 14
  const hit = (type, test) => v.things.filter((t) => t.type === type).reverse().find((t) => { g.beginPath(); for (const ring of [t.xy, ...t.inner]) plate.trace(g, ring, type === 'area'); return test() })
  const found = hit('route', () => g.isPointInStroke(...at)) || hit('area', () => g.isPointInPath(...at, 'evenodd') || g.isPointInStroke(...at))
  g.restore()
  return found || null
}

function press (v, ev, at) {
  if (v.o) v.root.focus({ preventScroll: true })
  v.pressed = at
  const here = v.plate.at(...at)
  if (!v.writable || !here || v.tool !== 'select') return false // (a click, once it's let go: see `click`)
  const h = handles(v)
  const t = v.things.find((x) => x.id === v.picked)
  let i = h.points.find((p) => near(v, p.xy, at, 9))?.at ?? -1
  let points = t && t.points.map((p) => p)
  if (i < 0) {
    const gap = h.between.find((p) => near(v, p.xy, at, 8))
    if (gap) { i = gap.at; points.splice(i, 0, lonLat(gap.xy)) }
  }
  if (i >= 0) { v.drag = { id: t.id, i, points }; return true }
  const place = v.things.filter((x) => x.type === 'place' && near(v, x.xy[0], at, 11)).at(-1)
  if (place) { v.drag = { id: place.id, i: 0, points: place.points.slice() }; return true }
  return false
}

function wire (v) {
  const { canvas } = v.plate
  const far4 = (at) => v.pressed && Math.hypot(at[0] - v.pressed[0], at[1] - v.pressed[1]) > 4
  canvas.addEventListener('pointermove', (ev) => {
    const at = v.plate.spot(ev)
    const here = v.plate.at(...at)
    tell(v, here)
    if (v.drag && (v.drag.moved ||= far4(at)) && here) {
      const { id, i, points } = v.drag
      const p = lonLat(here)
      points[i] = points[i].length > 2 ? [...p, points[i][2]] : p
      const t = v.things.find((x) => x.id === id)
      if (t) { t.points = points.slice(); t.xy = toXY(t.points); v.plate.draw() }
      return
    }
    v.over = v.draft && here
    if (v.draft) { drawHint(v); v.plate.draw(); return }
    if (!ev.buttons) canvas.style.cursor = v.tool !== 'select' ? 'crosshair' : handles(v).points.some((p) => near(v, p.xy, at, 9)) || under(v, at) ? 'pointer' : ''
  })
  canvas.addEventListener('pointerup', (ev) => {
    const at = v.plate.spot(ev)
    const { drag } = v
    const moved = drag?.moved || far4(at)
    v.drag = v.pressed = null
    if (drag?.moved) { v.undo.stopCapturing(); setItem(v.ydoc, drag.id, { points: drag.points }); pick(v, drag.id); return }
    if (!moved && ev.button === 0) click(v, at)
  })
  canvas.addEventListener('pointercancel', () => { v.drag = v.pressed = null; read(v); v.plate.draw() })
  canvas.addEventListener('pointerleave', () => { tell(v, null); v.over = null; v.plate.draw() })
  canvas.addEventListener('dblclick', (ev) => {
    if (v.draft) { finish(v); return }
    // Twice on a point of a route: without it.
    const t = v.things.find((x) => x.id === v.picked)
    const i = handles(v).points.find((p) => near(v, p.xy, v.plate.spot(ev), 9))?.at ?? -1
    if (v.writable && t && i >= 0 && t.points.length > LEAST[t.type]) { v.undo.stopCapturing(); setItem(v.ydoc, t.id, { points: t.points.filter((_, n) => n !== i) }) }
  })
  canvas.addEventListener('contextmenu', (ev) => {
    ev.preventDefault()
    const at = v.plate.spot(ev)
    const t = under(v, at)
    const here = v.plate.at(...at)
    if (t) pick(v, t.id)
    const anchor = { getBoundingClientRect: () => new DOMRect(ev.clientX, ev.clientY, 0, 0), focus () {}, setAttribute () {}, isConnected: true }
    openMenu(anchor, [
      here ? { label: $t('Copy coordinates'), hint: where(lonLat(here)), onSelect: () => cp.copyText(where(lonLat(here))).then(() => toast($t('Coordinates copied'))) } : null,
      here && v.writable ? { label: $t('Add a place here'), onSelect: () => addPlace(v, here) } : null,
      t && v.writable ? { label: $t('Delete “{name}”', { name: nameOf(t).slice(0, 40) }), danger: true, onSelect: () => remove(v, t.id) } : null
    ].filter(Boolean), { label: $t('Here') })
  })
  v.root.addEventListener('dragover', (ev) => { if (v.writable && ev.dataTransfer?.types.includes('Files')) { ev.preventDefault(); ev.stopPropagation() } })
  v.root.addEventListener('drop', (ev) => { if (v.writable && ev.dataTransfer?.files.length) { ev.preventDefault(); ev.stopPropagation(); bringIn(v, [...ev.dataTransfer.files]) } })
  const onKey = (ev) => keys(v, ev)
  document.addEventListener('keydown', onKey)
  v.unwire = () => document.removeEventListener('keydown', onKey)
}

// Where I'm pointing, for the others; a few times a second.
function tell (v, here) {
  const now = Date.now()
  if (here && now - (v.told || 0) < 80) return
  v.told = now
  v.awareness?.setLocalStateField('map', here ? lonLat(here) : null)
}

function click (v, at) {
  const here = v.plate.at(...at)
  if (v.tool === 'select') { pick(v, under(v, at)?.id || null); return }
  if (!here) return
  if (v.tool === 'place') { addPlace(v, here); setTool(v, 'select'); return }
  // (A second click on the last point is the end of a double-click.)
  if (v.draft && near(v, v.draft.xy.at(-1), at, 5)) return
  if (v.draft?.type === 'area' && v.draft.xy.length > 2 && near(v, v.draft.xy[0], at, 9)) { finish(v); return }
  v.draft ||= { type: v.tool, xy: [] }
  v.draft.xy.push(here)
  drawHint(v)
  v.plate.draw()
}

function finish (v) {
  const d = v.draft
  v.draft = null
  if (d && d.type !== 'measure') {
    if (d.xy.length >= LEAST[d.type]) {
      v.undo.stopCapturing()
      const id = addItem(v.ydoc, { type: d.type, points: d.xy.map(lonLat), color: v.color, layer: v.into })
      setTool(v, 'select')
      pick(v, id, { naming: true })
      return
    }
    toast(d.type === 'area' ? $t('An area needs at least three points.') : $t('A route needs at least two points.'))
  }
  setTool(v, 'select')
}

function keys (v, ev) {
  if (!v.root.isConnected || v.root.hidden || document.querySelector('dialog[open], .menu') || ev.target.closest?.('input, textarea, select, [contenteditable]')) return
  const mod = ev.metaKey || ev.ctrlKey
  const done = () => ev.preventDefault()
  if (mod && ev.key.toLowerCase() === 'z' && v.writable) { done(); if (ev.shiftKey) v.undo.redo(); else v.undo.undo(); return }
  if (mod || ev.altKey) return
  if (ev.key === 'Escape') { if (v.draft) { v.draft = null; setTool(v, 'select') } else if (v.tool !== 'select') setTool(v, 'select'); else pick(v, null); return }
  if (ev.key === 'Enter' && v.draft) { done(); finish(v); return }
  if ((ev.key === 'Backspace' || ev.key === 'Delete')) {
    if (v.draft) { done(); v.draft.xy.pop(); if (!v.draft.xy.length) v.draft = null; drawHint(v); v.plate.draw() } else if (v.picked && v.writable) { done(); remove(v, v.picked) }
    return
  }
  const tool = TOOLS.find(([, , key]) => key === ev.key.toUpperCase())
  if (tool && (v.writable || ['select', 'measure'].includes(tool[0]))) { done(); setTool(v, tool[0]) }
}

function setTool (v, tool) {
  v.tool = tool
  v.draft = null
  v.over = null
  v.plate.canvas.style.cursor = tool === 'select' ? '' : 'crosshair'
  drawBar(v)
  drawHint(v)
  v.plate.draw()
}

function pick (v, id, { naming = false } = {}) {
  v.picked = id
  v.along = null
  drawList(v)
  drawPanel(v)
  v.plate.draw()
  if (naming) v.panel.querySelector('input')?.focus()
}

function addPlace (v, here, name = '') {
  v.undo.stopCapturing()
  pick(v, addItem(v.ydoc, { type: 'place', points: [lonLat(here)], name, color: v.color, layer: v.into }), { naming: true })
}
function remove (v, id) { v.undo.stopCapturing(); removeItems(v.ydoc, [id]); toast($t('Deleted'), { label: $t('Undo'), run: () => v.undo.undo() }) }

// Moves the map to an item, as large as it fits.
function show (v, i) {
  const t = v.things.find((x) => x.id === i.id)
  if (!t) return
  if (t.type === 'place') { v.plate.goTo(t.xy[0], 512 * 2 ** 10); return }
  const xs = t.xy.map((p) => p[0])
  const ys = t.xy.map((p) => p[1])
  const wide = Math.max(Math.max(...xs) - Math.min(...xs), (Math.max(...ys) - Math.min(...ys)) * 1.4, 1e-7)
  v.plate.fly({ x: (Math.max(...xs) + Math.min(...xs)) / 2, y: (Math.max(...ys) + Math.min(...ys)) / 2, k: Math.min(2 ** 27, v.plate.W * 0.7 / wide) })
}

// ---- toolbar and foot -------------------------------------------------------------------

function drawBar (v) {
  if (!v.o || v.o.closePreview) return
  const tools = TOOLS.map(([id, label, key, icon]) => { const b = toolButton(`tool-${id}`, `${label} (${key})`, icon, () => setTool(v, id)); b.setAttribute('aria-pressed', String(v.tool === id)); return b })
  const color = toolButton('color', $t('Color'), I('<circle cx="8" cy="8" r="5.5" fill="var(--swatch)" stroke="currentColor"/>'), (b) => swatchMenu(b, $t('Color'), COLORS, (hex) => { v.color = hex; if (v.picked) setItem(v.ydoc, v.picked, { color: hex }); drawBar(v) }))
  color.style.setProperty('--swatch', picked(v)?.color || v.color || COLORS[0][1])
  setToolbar(toolbarGroups([
    tools,
    [color, toolButton('import', $t('Import a GPX, KML or GeoJSON file'), icons.import, () => pickFile(v))],
    [toolButton('undo', $t('Undo'), I('<path d="M5 4 2 7l3 3"/><path d="M2.5 7H10a3.5 3.5 0 0 1 0 7H7"/>'), () => v.undo.undo(), { key: 'Mod-Z' }),
      toolButton('redo', $t('Redo'), I('<path d="m11 4 3 3-3 3"/><path d="M13.5 7H6a3.5 3.5 0 0 0 0 7h3"/>'), () => v.undo.redo(), { key: 'Mod-Shift-Z' })]
  ]))
}

function drawHint (v) {
  const d = v.draft
  const so = d && [...d.xy, ...(v.over ? [v.over] : [])].map(lonLat)
  const says = d
    ? d.type === 'area' ? (so.length > 2 ? $t('{size}. Double-click to finish.', { size: reach(sizeOf({ type: 'area', points: so, holes: [] })) }) : $t('Click to add points.'))
      : d.type === 'measure' ? far(lengthOf(so)) : $t('{length}. Double-click to finish.', { length: far(lengthOf(so)) })
    : { place: $t('Click where the place is.'), route: $t('Click along the route.'), area: $t('Click around the area.'), measure: $t('Click where to measure from.') }[v.tool]
  v.hint.hidden = !says
  if (says) v.hint.textContent = says
}

function footNotes (v) {
  const n = (type) => v.items.filter((i) => i.type === type).length
  const [places, routes, areas] = ['place', 'route', 'area'].map(n)
  return [
    places ? { text: $t('{n, plural, one {# place} other {# places}}', { n: places }) } : null,
    routes ? { text: $t('{n, plural, one {# route} other {# routes}}', { n: routes }) } : null,
    areas ? { text: $t('{n, plural, one {# area} other {# areas}}', { n: areas }) } : null,
    v.items.length ? null : { text: $t('Empty map') }
  ].filter(Boolean)
}

// ---- the margin: finding places, and the layers ---------------------------------------------

function drawList (v) {
  if (!v.o) return
  if (!v.search) {
    v.search = el('input', { type: 'search', class: 'maps-search', placeholder: $t('Search places'), 'aria-label': $t('Search places'), oninput: () => { v.query = v.search.value; drawFound(v) }, onfocus: () => loadCities().then(() => drawFound(v)).catch(() => {}) })
    v.found = el('div', { class: 'maps-found' })
    v.tree = el('div', { class: 'maps-tree' })
    v.margin.append(v.search, v.found, v.tree)
  }
  const row = (i) => el('li', {}, el('button', { type: 'button', class: 'nav-row maps-row', 'aria-pressed': String(i.id === v.picked), style: `--c:${i.color}`, title: nameOf(i), onclick: () => { pick(v, i.id); show(v, i) } },
    el('i', { class: `maps-mark ${i.type}`, 'aria-hidden': 'true' }), el('span', { class: 'nav-row-label' }, nameOf(i))))
  const group = (l, items) => el('section', { class: `nav-group${l?.hidden ? ' off' : ''}` },
    l || v.layers.length ? el('div', { class: 'maps-layer' }, el('p', { class: 'margin-heading' }, l ? l.name : $t('No layer')),
      l ? el('button', { type: 'button', class: 'btn btn-quiet btn-icon', 'aria-label': l.hidden ? $t('Show {name}', { name: l.name }) : $t('Hide {name}', { name: l.name }), title: l.hidden ? $t('Show') : $t('Hide'), 'aria-pressed': String(!l.hidden), disabled: v.writable ? null : true, onclick: () => setLayer(v.ydoc, l.id, { hidden: l.hidden ? null : true }) }, svg(l.hidden ? HIDDEN : SHOWN)) : null,
      l && v.writable ? el('button', { type: 'button', class: 'btn btn-quiet btn-icon', 'aria-label': $t('Options for {name}', { name: l.name }), onclick: (e) => layerMenu(v, e.currentTarget, l) }, svg(icons.more)) : null) : null,
    el('ul', {}, ...items.slice(0, 500).map(row)))
  const loose = v.items.filter((i) => !i.layer)
  v.tree.replaceChildren(...[
    loose.length ? group(null, loose) : null,
    ...v.layers.map((l) => group(l, v.items.filter((i) => i.layer === l.id))),
    v.items.length || v.layers.length ? null : el('p', { class: 'nav-empty' }, $t('No places yet. Select a tool above, search for a town, or import a GPX, KML or GeoJSON file.')),
    v.writable ? el('button', { type: 'button', class: 'btn btn-quiet btn-small', onclick: () => newLayer(v) }, $t('New layer')) : null
  ].filter(Boolean))
}
const SHOWN = I('<path d="M1.500 8S4 3.500 8 3.500 14.500 8 14.500 8 12 12.500 8 12.500 1.500 8 1.500 8z"/><circle cx="8" cy="8" r="2"/>')
const HIDDEN = I('<path d="M1.500 8S4 3.500 8 3.500 14.500 8 14.500 8 12 12.500 8 12.500 1.500 8 1.500 8zM2.500 13.500l11-11"/>')

function drawFound (v) {
  const q = v.query.trim().toLowerCase()
  if (!q) { v.found.replaceChildren(); return }
  const own = v.items.filter((i) => `${i.name} ${i.note}`.toLowerCase().includes(q)).slice(0, 8)
  const towns = findCities(v.query, 8)
  // (Coordinates, typed or pasted.)
  const m = /^\s*(-?\d{1,2}(?:\.\d+)?)\s*°?\s*[,;\s]\s*(-?\d{1,3}(?:\.\d+)?)\s*°?\s*$/.exec(v.query)
  const spot = m && Math.abs(m[1]) <= 90 && Math.abs(m[2]) <= 180 ? { lat: Number(m[1]), lon: Number(m[2]) } : null
  const at = (c) => [X(c.lon), yOf(c.lat)]
  const row = (label, more, go, add) => el('li', { class: 'maps-hit' }, el('button', { type: 'button', class: 'nav-row', onclick: go }, el('span', { class: 'nav-row-label' }, label), more ? el('span', { class: 'maps-where' }, more) : null),
    add && v.writable ? el('button', { type: 'button', class: 'btn btn-quiet btn-icon', title: $t('Add to the map'), 'aria-label': $t('Add {label} to the map', { label }), onclick: add }, svg(icons.plus)) : null)
  const rows = [
    spot ? row(`${spot.lat}, ${spot.lon}`, null, () => v.plate.goTo(at(spot), CLOSE), () => { addPlace(v, at(spot)); v.plate.goTo(at(spot), CLOSE) }) : null,
    ...own.map((i) => row(nameOf(i), null, () => { pick(v, i.id); show(v, i) })),
    ...towns.map((c) => row(c.name, c.where, () => v.plate.goTo(at(c), 512 * 2 ** 9), () => { addPlace(v, at(c), c.name); v.plate.goTo(at(c), 512 * 2 ** 9) }))
  ].filter(Boolean)
  v.found.replaceChildren(rows.length ? el('ul', {}, ...rows) : el('p', { class: 'nav-empty' }, $t('No matches')))
}

async function newLayer (v) {
  const name = await promptText({ title: $t('New layer'), label: $t('Name'), value: $t('Layer {n}', { n: v.layers.length + 1 }), confirm: $t('Create') })
  if (name) { v.undo.stopCapturing(); v.into = addLayer(v.ydoc, name) }
}

function layerMenu (v, anchor, l) {
  const n = v.items.filter((i) => i.layer === l.id).length
  openMenu(anchor, [
    { label: $t('Add new items here'), checked: v.into === l.id, onSelect: () => { v.into = v.into === l.id ? null : l.id } },
    { label: $t('Rename…'), onSelect: async () => { const name = await promptText({ title: $t('Rename layer'), label: $t('Name'), value: l.name, confirm: $t('Rename') }); if (name) setLayer(v.ydoc, l.id, { name }) } },
    { sep: true },
    n ? { label: $t('Remove the layer, keep its items'), onSelect: () => { v.undo.stopCapturing(); removeLayer(v.ydoc, l.id, { keep: true }) } } : null,
    { label: n ? $t('Delete the layer and its items') : $t('Delete the layer'), danger: true, onSelect: async () => { if (n < 2 || await confirmAction({ title: $t('Delete “{name}”?', { name: l.name }), body: $t('{n, plural, one {# item is} other {# items are}} deleted with it. You can undo this.', { n }), confirm: $t('Delete') })) { v.undo.stopCapturing(); removeLayer(v.ydoc, l.id) } } }
  ].filter(Boolean), { label: l.name })
}

// ---- the panel: what's picked -------------------------------------------------------------------

function drawPanel (v) {
  const i = picked(v)
  const was = !v.panel.hidden
  v.panel.hidden = !i
  if (i && !was) arrive(v.panel, 16)
  v.root.classList.toggle('picking', Boolean(i))
  if (!i) return
  const ro = v.writable ? null : true
  const save = (fields) => setItem(v.ydoc, i.id, fields)
  // (Saved a moment after typing stops, and when it's left.)
  const typed = (key, node) => { let wait = 0; const now = () => { clearTimeout(wait); wait = 0; save({ [key]: node.value }) }; node.addEventListener('input', () => { clearTimeout(wait); wait = setTimeout(now, 400) }); node.addEventListener('change', now); return node }
  const row = (label, node) => el('label', { class: 'insp-row' }, el('span', {}, label), node)
  const note = typed('note', el('textarea', { class: 'insp-text maps-note', rows: '5', placeholder: $t('Notes'), 'aria-label': $t('Notes'), readonly: ro }))
  note.value = i.note
  const name = typed('name', el('input', { class: 'maps-name', value: i.name, placeholder: TYPE_NAMES[i.type], 'aria-label': $t('Name'), readonly: ro }))
  name.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); name.blur(); v.root.focus({ preventScroll: true }) } })
  const line = i.type === 'route' && measure([i])
  v.panel.replaceChildren(...[
    name,
    el('div', { class: 'maps-colors', role: 'group', 'aria-label': $t('Color') }, ...COLORS.map(([label, hex]) => el('button', { type: 'button', class: 'maps-swatch', style: `--c:${hex}`, title: label, 'aria-label': label, 'aria-pressed': String(i.color === hex), disabled: ro, onclick: () => { v.color = hex; save({ color: hex }); drawBar(v) } }))),
    note,
    el('section', { class: 'insp-section' },
      i.type === 'route' ? row($t('Length'), el('span', {}, far(line.distance))) : null,
      line && line.climb ? row($t('Elevation gain'), el('span', {}, `${Math.round(line.climb).toLocaleString(locale())} m`)) : null,
      i.type === 'area' ? row($t('Area'), el('span', {}, reach(sizeOf(i)))) : null,
      i.type === 'area' ? row($t('Perimeter'), el('span', {}, far(lengthOf([...i.points, i.points[0]])))) : null,
      i.type === 'place' ? row($t('Coordinates'), coordinates(v, i, ro)) : null,
      v.layers.length ? row($t('Layer'), el('select', { class: 'insp-select', disabled: ro, onchange: (e) => save({ layer: e.target.value || null }) }, el('option', { value: '' }, $t('None')), ...v.layers.map((l) => el('option', { value: l.id, selected: l.id === i.layer || null }, l.name)))) : null),
    line && line.profile.length > 5 ? climbChart(line.profile, (m) => { v.along = m == null ? null : along(i.points, m); v.plate.draw() }) : null,
    el('section', { class: 'insp-section' },
      el('button', { type: 'button', class: 'insp-button', onclick: () => show(v, i) }, $t('Show on the map')),
      ro ? null : el('button', { type: 'button', class: 'insp-button', onclick: () => remove(v, i.id) }, $t('Delete')))
  ].filter(Boolean))
}

function coordinates (v, i, ro) {
  const field = el('input', { class: 'insp-text', value: where(i.points[0]), readonly: ro, spellcheck: 'false', onchange: () => {
    const [lat, lon] = field.value.split(/[,;\s]+/).filter(Boolean).map(Number)
    if (Number.isFinite(lat) && Number.isFinite(lon) && Math.abs(lat) <= 90 && Math.abs(lon) <= 180) { v.undo.stopCapturing(); setItem(v.ydoc, i.id, { points: [[lon, lat]] }); show(v, picked(v)) } else { toast($t('Enter a latitude and a longitude, such as 47.37, 8.54.')); field.value = where(i.points[0]) }
  } })
  return field
}

// The point so many metres along a route, in map measure.
function along (points, m) {
  let run = 0
  for (let n = 1; n < points.length; n++) { run += lengthOf([points[n - 1], points[n]]); if (run >= m) return toXY([points[n]])[0] }
  return toXY([points.at(-1)])[0]
}

// ---- in, and a picture of it ------------------------------------------------------------------------

function pickFile (v) {
  const input = el('input', { type: 'file', accept: '.gpx,.kml,.kmz,.geojson,.json,.topojson', multiple: true, onchange: () => bringIn(v, [...input.files]) })
  input.click()
}

async function bringIn (v, files) {
  for (const f of files) {
    try {
      const { shapes } = await cp.readPlaces(new Uint8Array(await f.arrayBuffer()), f.name)
      v.undo.stopCapturing()
      const { added, left } = putInPlaces(v.ydoc, shapes, f.name.replace(/\.\w+$/, ''))
      toast(left ? $t('{name}: {n, plural, one {# item} other {# items}} added. A map holds up to {most} from one file, so {left} were left out.', { name: f.name, n: added, most: MOST_ITEMS, left }) : $t('{name}: {n, plural, one {# item} other {# items}} added', { name: f.name, n: added }))
    } catch (err) { toast(cleanError(err)) }
  }
  v.plate.home()
}

// A small picture for the Drive, once it's changed.
function keepThumb (v) {
  if (!v.writable || !(v.changed || (v.items.length && !thumbnail(v.ydoc).image))) return
  v.picked = null
  const image = v.plate.picture(420)?.toDataURL('image/webp', 0.8)
  if (image) v.ydoc.transact(() => v.ydoc.getMap(MAP).set('thumb', image), 'thumb')
}
