// The parts of the photo editor that work on a place in the picture: layers
// (a gradient, a circle or what's painted) and spots taken out. photo-view.js
// draws; these are their tabs and what the pointer does on the picture.

import {
  readCrop, readLayers, readSpots, addLayer, updateLayer, removeLayer, addStroke, clearStrokes,
  addSpot, updateSpot, removeSpot, toSource, fromSource, ADJUSTMENTS, LAYER_ADJUSTMENTS, MAX_LAYERS
} from '@commonplace/photos/model'
import { placeFor } from '@commonplace/photos/heal'
import { el, toast, plural } from './ui.js'

const press = (label, on, onclick, more = {}) => el('button', { type: 'button', class: 'btn btn-quiet', 'aria-pressed': on == null ? null : String(on), onclick, ...more }, label)
const percent = (x) => `${Math.round(x)}%`

// What the pointer does on the picture, from the tab that's open.
export function modeOf (v) {
  if (v.tab === 'crop') return 'crop'
  if (v.tab === 'spots') return 'spots'
  const cur = v.tab === 'layers' && readLayers(v.ydoc).find((l) => l.id === v.layer)
  if (!cur) return null
  return cur.area && v.brush.tool === 'area' ? 'area' : 'brush'
}

// ---- layers ---------------------------------------------------------------------------

const AREAS = {
  line: { name: 'Gradient', area: { kind: 'line', x1: 0.5, y1: 0, x2: 0.5, y2: 0.5 }, hint: 'Drag on the photo from where it should be strongest to where it should end.' },
  round: { name: 'Circle', area: { kind: 'round', x: 0.5, y: 0.5, rx: 0.25, ry: 0.25, soft: 0.6 }, hint: 'Drag on the photo from the middle outward.' }
}

export function layersTab (v, e, ro, fmt) {
  const { layers } = e
  const again = () => v.syncPanel(true)
  if (!layers.some((l) => l.id === v.layer)) { v.layer = layers[0]?.id || null; v.brush.tool = layers[0]?.area ? 'area' : 'paint' }
  const cur = layers.find((l) => l.id === v.layer)
  if (cur && !cur.area && v.brush.tool === 'area') v.brush.tool = 'paint'
  const pick = (l) => { v.layer = l.id; v.brush.tool = l.area ? 'area' : 'paint'; again() }
  const add = (kind) => {
    try {
      const a = AREAS[kind]
      const n = layers.filter((l) => (l.area?.kind || 'paint') === kind).length
      v.brush.tool = a ? 'area' : 'paint'
      v.layer = addLayer(v.ydoc, { name: `${a?.name || 'Painted'}${n ? ` ${n + 1}` : ''}`, area: a && { ...a.area, ...(kind === 'round' ? { ry: Math.min(0.5, (0.25 * v.image.width) / v.image.height) } : {}) } })
      again()
    } catch (err) { toast(err.message) }
  }
  const tool = (id, label) => press(label, v.brush.tool === id, () => { v.brush.tool = id; again() })
  return [
    el('ul', { class: 'photo-layers' }, ...layers.map((l) => el('li', { class: l.id === v.layer ? 'on' : '' },
      el('input', { type: 'checkbox', checked: l.visible ? '' : null, disabled: ro || null, 'aria-label': `Show ${l.name}`, onchange: (ev) => updateLayer(v.ydoc, l.id, { visible: ev.target.checked }) }),
      el('button', { type: 'button', class: 'link-button', onclick: () => pick(l) }, l.name),
      ro ? null : el('button', { type: 'button', class: 'btn btn-quiet btn-icon', 'aria-label': `Remove ${l.name}`, onclick: () => removeLayer(v.ydoc, l.id) }, '×')))),
    ro || layers.length >= MAX_LAYERS ? null : el('div', { class: 'photo-buttons' }, press('+ Paint', null, () => add('paint')), press('+ Gradient', null, () => add('line')), press('+ Circle', null, () => add('round'))),
    cur
      ? el('div', { class: 'photo-layer' },
        ro ? null : el('div', { class: 'photo-buttons' }, cur.area ? tool('area', AREAS[cur.area.kind].name) : null, tool('paint', 'Paint'), tool('erase', 'Erase'), cur.strokes.length ? press('Clear the paint', null, () => clearStrokes(v.ydoc, cur.id)) : null),
        el('p', { class: 'fineprint-plain' }, v.brush.tool === 'area' ? AREAS[cur.area.kind].hint : v.brush.tool === 'erase' ? 'Paint where this layer shouldn’t change the photo.' : 'Paint on the photo where it should change.'),
        ...(v.brush.tool === 'area'
          ? cur.area.kind === 'round'
              ? [v.slider('Softness', Math.round(cur.area.soft * 100), 0, 100, 1, (x) => updateLayer(v.ydoc, cur.id, { area: { soft: x / 100 } }), ro, percent),
                  el('label', { class: 'check' }, el('input', { type: 'checkbox', checked: cur.area.outside ? '' : null, disabled: ro || null, onchange: (ev) => updateLayer(v.ydoc, cur.id, { area: { outside: ev.target.checked } }) }), 'Everything outside it instead')]
              : []
          : [v.slider('Brush size', Math.round(v.brush.size * 100), 1, 30, 1, (x) => { v.brush.size = x / 100 }, false, percent),
              v.slider('Softness', Math.round(v.brush.soft * 100), 0, 100, 1, (x) => { v.brush.soft = x / 100 }, false, percent)]),
        ...LAYER_ADJUSTMENTS.map((k) => {
          const [, label, lo, hi, step] = ADJUSTMENTS.find((a) => a[0] === k)
          return v.slider(label, cur.adjust[k], lo, hi, step, (x) => updateLayer(v.ydoc, cur.id, { adjust: { [k]: x } }), ro, fmt(k))
        }))
      : el('p', { class: 'fineprint-plain' }, 'A layer changes part of the photo: say where, then choose how.')
  ].filter(Boolean)
}

// ---- spots ------------------------------------------------------------------------------

export function spotsTab (v, e, ro) {
  const cur = e.spots.find((s) => s.id === v.spot)
  const size = cur ? cur.r : v.spotSize
  return [
    el('p', { class: 'fineprint-plain' }, cur ? 'Drag the dotted circle to fill it from somewhere else.' : 'Click a speck, a blemish or a wire: it’s filled from what’s around it.'),
    v.slider('Size', Math.round(size * 1000) / 10, 0.2, 12, 0.1, (x) => { v.spotSize = x / 100; if (cur) updateSpot(v.ydoc, cur.id, { r: x / 100 }) }, ro, (x) => `${Number(x).toFixed(1)}%`),
    cur && !ro ? el('label', { class: 'check' }, el('input', { type: 'checkbox', checked: cur.exact ? '' : null, onchange: (ev) => updateSpot(v.ydoc, cur.id, { exact: ev.target.checked }) }), 'Copy it exactly, without matching the light') : null,
    cur && !ro ? el('div', { class: 'photo-buttons' }, press('Put this spot back', null, () => { removeSpot(v.ydoc, cur.id); v.spot = null; v.syncPanel(true) }), press('Done with it', null, () => { v.spot = null; v.syncPanel(true) })) : null,
    e.spots.length ? el('p', { class: 'fineprint-plain' }, `${plural(e.spots.length, 'spot')} taken out.`) : null
  ].filter(Boolean)
}

// ---- on the picture -------------------------------------------------------------------------

// The area or the spots, drawn over the picture.
export function drawPlaces (v, e) {
  const { width: W, height: H } = v.overlay.getBoundingClientRect()
  const { image } = v
  if (!W || !image) return
  const at = (x, y) => { const [a, b] = fromSource(e.crop, [x, y], image.width, image.height); return [a * W, b * H] }
  // (Drawn through the crop's turns, so a circle is where it really is.)
  const loop = (x, y, rx, ry) => Array.from({ length: 49 }, (_, i) => at(x + Math.cos(i / 24 * Math.PI) * rx, y + Math.sin(i / 24 * Math.PI) * ry).map((n) => n.toFixed(1)).join(' ')).join('L')
  const shapes = []
  const line = (d, dotted = false) => shapes.push(`<path class="under" d="M${d}"/><path d="M${d}"${dotted ? ' class="dotted"' : ''}/>`)
  const dot = ([x, y], full = false) => shapes.push(`<circle class="${full ? 'full' : ''}" cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="6"/>`)
  if (v.mode === 'area') {
    const a = e.layers.find((l) => l.id === v.layer)?.area
    if (a?.kind === 'line') {
      line(`${at(a.x1, a.y1).join(' ')}L${at(a.x2, a.y2).join(' ')}`)
      dot(at(a.x1, a.y1), true)
      dot(at(a.x2, a.y2))
    } else if (a) {
      line(loop(a.x, a.y, a.rx, a.ry))
      dot(at(a.x, a.y), true)
      dot(at(a.x + a.rx, a.y))
      dot(at(a.x, a.y + a.ry))
    }
  } else if (v.mode === 'spots') {
    const k = image.width / image.height
    for (const s of e.spots) {
      line(loop(s.x, s.y, s.r, s.r * k))
      if (s.id !== v.spot) continue
      line(loop(s.fx, s.fy, s.r, s.r * k), true)
      line(`${at(s.fx, s.fy).join(' ')}L${at(s.x, s.y).join(' ')}`, true)
    }
  }
  if (shapes.length) v.overlay.insertAdjacentHTML('beforeend', `<svg class="photo-places" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" aria-hidden="true">${shapes.join('')}</svg>`)
}

// v: photo-view.js's; redraw draws again (strokes: while one is painted).
export function wirePlaces (v, redraw) {
  // Follows the pointer until it lifts: move and up get where it is, as a
  // place in the picture as taken, 0..1.
  const follow = (ev, begin) => {
    const crop = readCrop(v.ydoc)
    const r = v.overlay.getBoundingClientRect()
    const { width, height } = v.image
    const src = (e) => toSource(crop, [(e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height], width, height)
    // How far apart two places are on screen, near enough.
    const apart = ([ax, ay], [bx, by]) => { const [p, q] = [[ax, ay], [bx, by]].map((s) => fromSource(crop, s, width, height)); return Math.hypot((p[0] - q[0]) * r.width, (p[1] - q[1]) * r.height) }
    const does = begin(src(ev), { crop, apart, ratio: width / height })
    if (!does) return
    ev.preventDefault()
    v.overlay.setPointerCapture(ev.pointerId)
    v.held = true
    const move = (e) => does.move?.(src(e))
    const up = () => {
      v.overlay.removeEventListener('pointermove', move)
      v.overlay.removeEventListener('pointerup', up)
      v.overlay.removeEventListener('pointercancel', up)
      v.held = false
      does.up?.()
      v.syncPanel(true)
    }
    v.overlay.addEventListener('pointermove', move)
    v.overlay.addEventListener('pointerup', up)
    v.overlay.addEventListener('pointercancel', up)
  }

  const brush = (at, { crop }) => {
    v.painting = { layer: v.layer, points: [...at], size: v.brush.size * crop.box.w, soft: v.brush.soft, erase: v.brush.tool === 'erase' }
    return {
      move (p) { v.painting.points.push(...p); redraw(true) },
      up () {
        const s = v.painting
        v.painting = null
        if (s.points.length === 2) s.points.push(s.points[0] + 0.0001, s.points[1])
        addStroke(v.ydoc, s.layer, s)
      }
    }
  }

  const area = (at, { apart, ratio }) => {
    const a = readLayers(v.ydoc).find((l) => l.id === v.layer)?.area
    if (!a) return null
    const set = (patch) => updateLayer(v.ydoc, v.layer, { area: patch })
    const near = (x, y) => apart(at, [x, y]) < 14
    if (a.kind === 'line') {
      if (near(a.x1, a.y1)) return { move: ([x, y]) => set({ x1: x, y1: y }) }
      if (near(a.x2, a.y2)) return { move: ([x, y]) => set({ x2: x, y2: y }) }
      return { move: ([x, y]) => { if (apart(at, [x, y]) > 6) set({ x1: at[0], y1: at[1], x2: x, y2: y }) } }
    }
    if (near(a.x, a.y)) return { move: ([x, y]) => set({ x, y }) }
    if (near(a.x + a.rx, a.y)) return { move: ([x]) => set({ rx: Math.abs(x - a.x) }) }
    if (near(a.x, a.y + a.ry)) return { move: ([, y]) => set({ ry: Math.abs(y - a.y) }) }
    return { move: ([x, y]) => { if (apart(at, [x, y]) > 6) { const r = Math.hypot(x - at[0], (y - at[1]) / ratio); set({ x: at[0], y: at[1], rx: r, ry: r * ratio }) } } }
  }

  const spots = (at, { ratio }) => {
    const list = readSpots(v.ydoc)
    const within = (x, y, r) => Math.hypot(at[0] - x, (at[1] - y) / ratio) < Math.max(r, 0.008)
    const cur = list.find((s) => s.id === v.spot)
    const drag = (s, x, y) => ({ move: ([px, py]) => updateSpot(v.ydoc, s.id, { [x]: s[x] + px - at[0], [y]: s[y] + py - at[1] }) })
    if (cur && within(cur.fx, cur.fy, cur.r)) return drag(cur, 'fx', 'fy')
    const on = list.findLast((s) => within(s.x, s.y, s.r))
    if (on) { v.spot = on.id; v.spotSize = on.r; return drag(on, 'x', 'y') }
    const c = v.healedPicture().getContext('2d')
    const spot = { x: at[0], y: at[1], r: v.spotSize }
    try { v.spot = addSpot(v.ydoc, { ...spot, ...placeFor((x, y, w, h) => c.getImageData(x, y, w, h).data, c.canvas.width, c.canvas.height, spot) }) } catch (err) { toast(err.message) }
    return {}
  }

  v.overlay.addEventListener('pointerdown', (ev) => {
    const begin = { brush, area, spots }[v.mode]
    if (begin && v.writable() && v.image && ev.button === 0) follow(ev, begin)
  })
}
