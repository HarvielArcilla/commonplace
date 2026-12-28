// What the pointer does on a picture being edited: saying where a layer shows
// (a gradient, a circle, a brush, a loop), placing text and pictures, taking
// spots out, and picking up a color. photo-view.js draws, photo-layers.js has
// the layers' panel; the spots' is here.

import { $t, decimal } from '@commonplace/words'
import { readCrop, readLayers, readSpots, updateLayer, addStroke, addSpot, updateSpot, removeSpot, toSource, fromSource } from '@commonplace/photos/model'
import { placeFor } from '@commonplace/photos/heal'
import { contentBox } from '@commonplace/photos/content'
import { el, toast } from './ui.js'
import { slider } from './studio.js'

const press = (label, on, onclick, more = {}) => el('button', { type: 'button', class: 'btn btn-quiet', 'aria-pressed': on == null ? null : String(on), onclick, ...more }, label)

const layerOf = (v) => readLayers(v.ydoc).find((l) => l.id === v.layer)

// What the pointer does, from the tab that's open.
export function modeOf (v) {
  if (v.picking) return 'pick'
  if (v.tab === 'crop') return 'crop'
  if (v.tab === 'spots') return 'spots'
  const cur = v.tab === 'layers' && layerOf(v)
  if (!cur) return null
  const { tool } = v.brush
  if (tool === 'place') return cur.kind === 'text' || cur.kind === 'picture' ? 'place' : null
  if (tool === 'area') return cur.area ? 'area' : null
  return tool === 'loop' ? 'loop' : tool ? 'brush' : null
}

// The picture as it was taken, to read colors from: [r, g, b] at a place in
// it (0..1), the middle of a few points so a speck of noise isn't picked.
export function colorAt (v, [x, y]) {
  if (v.sample?.of !== v.image) {
    const c = document.createElement('canvas')
    const k = Math.min(1, 1600 / Math.max(v.image.width, v.image.height))
    c.width = Math.max(1, Math.round(v.image.width * k))
    c.height = Math.max(1, Math.round(v.image.height * k))
    const g = c.getContext('2d', { willReadFrequently: true })
    g.drawImage(v.image, 0, 0, c.width, c.height)
    v.sample = { of: v.image, g }
  }
  const { g } = v.sample
  const [px, py] = [Math.floor(x * g.canvas.width) - 1, Math.floor(y * g.canvas.height) - 1]
  const d = g.getImageData(px, py, 3, 3).data
  return [0, 1, 2].map((k) => { let sum = 0; let n = 0; for (let i = k; i < d.length; i += 4) if (d[i - k + 3]) { sum += d[i]; n++ } return Math.round(sum / (n || 1)) })
}
export const toHex = (rgb) => `#${rgb.map((n) => n.toString(16).padStart(2, '0')).join('')}`

// Asks for a color from the picture: the next click on it gives one.
export function pickColor (v, say, done) {
  v.picking = v.picking?.say === say ? null : { say, done }
  v.syncPanel(true)
}

// ---- spots ------------------------------------------------------------------------------

export function spotsTab (v, e, ro) {
  const cur = e.spots.find((s) => s.id === v.spot)
  const size = cur ? cur.r : v.spotSize
  return [
    el('p', { class: 'fineprint-plain' }, cur ? $t('Drag the dotted circle to choose a different source.') : $t('Click a speck, blemish or wire. It’s filled to match its surroundings.')),
    slider($t('Size'), Math.round(size * 1000) / 10, 0.2, 12, 0.1, (x) => { v.spotSize = x / 100; if (cur) updateSpot(v.ydoc, cur.id, { r: x / 100 }) }, ro, (x) => `${decimal(x)}%`),
    cur && !ro ? el('label', { class: 'check' }, el('input', { type: 'checkbox', checked: cur.exact ? '' : null, onchange: (ev) => updateSpot(v.ydoc, cur.id, { exact: ev.target.checked }) }), $t('Clone exactly, without matching the light')) : null,
    cur && !ro ? el('div', { class: 'photo-buttons' }, press($t('Remove this correction'), null, () => { removeSpot(v.ydoc, cur.id); v.spot = null; v.syncPanel(true) }), press($t('Done'), null, () => { v.spot = null; v.syncPanel(true) })) : null,
    e.spots.length ? el('p', { class: 'fineprint-plain' }, $t('{n, plural, one {# spot} other {# spots}} corrected.', { n: e.spots.length })) : null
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
  if (v.mode === 'place') { drawPlaced(v, e, W, H); return }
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
  } else if (v.mode === 'loop' && v.looping) {
    line(Array.from({ length: v.looping.length / 2 }, (_, i) => at(v.looping[i * 2], v.looping[i * 2 + 1]).map((n) => n.toFixed(1)).join(' ')).join('L') || '0 0')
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

// Text or a picture on the picture: a box to drag, turn and make larger.
let ruler = null
function drawPlaced (v, e, W, H) {
  const l = e.layers.find((x) => x.id === v.layer)
  if (!l) return
  ruler ||= document.createElement('canvas').getContext('2d')
  const b = contentBox(ruler, l, e, W, H, v.image)
  v.overlay.append(el('div', { class: 'photo-placed', style: `left:${b.x}px;top:${b.y}px;width:${b.w}px;height:${b.h}px;transform:translate(-50%,-50%) rotate(${b.turn}deg)` },
    el('span', { class: 'photo-crop-handle h-se', 'data-h': 'size' }), el('span', { class: 'photo-turn', 'data-h': 'turn' })))
}

// overlay: what lies over the picture. view(): the photo editor's state (in a
// video, the picked clip's; nothing when there's none). redraw draws again
// (after what's being painted grew).
export function wirePlaces (overlay, view, redraw) {
  let v = null

  // Follows the pointer until it lifts: move and up get where it is, as a
  // place in the picture as taken, 0..1.
  const follow = (ev, begin) => {
    const crop = readCrop(v.ydoc)
    const r = v.overlay.getBoundingClientRect()
    const { width, height } = v.image
    const src = (e) => toSource(crop, [(e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height], width, height)
    // How far apart two places are on screen, near enough.
    const apart = ([ax, ay], [bx, by]) => { const [p, q] = [[ax, ay], [bx, by]].map((s) => fromSource(crop, s, width, height)); return Math.hypot((p[0] - q[0]) * r.width, (p[1] - q[1]) * r.height) }
    const does = begin(src(ev), { crop, apart, ratio: width / height, on: ev })
    if (!does) return
    ev.preventDefault()
    v.overlay.setPointerCapture(ev.pointerId)
    v.held = true
    const move = (e) => does.move?.(src(e), e)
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

  const brush = (at, { crop, on }) => {
    // (Alt or Option: the other way, for as long as it's held as it starts.)
    v.painting = { layer: v.layer, points: [...at], size: v.brush.size * crop.box.w, soft: v.brush.soft, erase: (v.brush.tool === 'erase') !== on.altKey, keep: v.brush.keep ? colorAt(v, at) : null }
    return {
      move (p) { v.painting.points.push(...p); redraw() },
      up () {
        const s = v.painting
        v.painting = null
        if (s.points.length === 2) s.points.push(s.points[0] + 0.0001, s.points[1])
        addStroke(v.ydoc, s.layer, s)
      }
    }
  }

  const loop = (at, { crop, on }) => {
    v.looping = [...at]
    return {
      move (p) { v.looping.push(...p); redraw() },
      up () {
        addStroke(v.ydoc, v.layer, { points: v.looping, lasso: true, size: 0.05 * crop.box.w, soft: v.brush.soft, erase: on.altKey })
        v.looping = null
      }
    }
  }

  const place = (at, { on }) => {
    const l = layerOf(v)
    const h = on.target.dataset?.h
    if (!l) return null
    if (!h) return { move: ([x, y]) => updateLayer(v.ydoc, l.id, { x: l.x + x - at[0], y: l.y + y - at[1] }) }
    const box = on.target.parentNode.getBoundingClientRect()
    const mid = [box.left + box.width / 2, box.top + box.height / 2]
    const far = (e) => Math.hypot(e.clientX - mid[0], e.clientY - mid[1])
    const from = far(on)
    if (h === 'turn') return { move: (_, e) => { const a = Math.round(Math.atan2(e.clientX - mid[0], mid[1] - e.clientY) * 180 / Math.PI); updateLayer(v.ydoc, l.id, { turn: [0, 90, -90, 180, -180, 45, -45].find((k) => Math.abs(k - a) < 4) ?? a }) } }
    return { move: (_, e) => { const k = far(e) / from; updateLayer(v.ydoc, l.id, l.kind === 'text' ? { size: l.size * k } : { w: l.w * k }) } }
  }

  const pick = (at) => {
    const { done } = v.picking
    v.picking = null
    done(colorAt(v, at))
    return {}
  }

  const area = (at, { apart, ratio }) => {
    const l = layerOf(v)
    if (!l?.area) return null
    // (One that goes along with something: from where it is now.)
    const a = v.areaNow?.(l) || l.area
    if (l.follows) updateLayer(v.ydoc, l.id, { area: a, followFrom: v.moment() })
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

  overlay.addEventListener('pointerdown', (ev) => {
    v = view()
    if (!v) return
    const begin = { brush, loop, area, spots, place, pick }[v.mode]
    if (begin && v.writable() && v.image && ev.button === 0 && !v.space) follow(ev, begin)
  })
}
