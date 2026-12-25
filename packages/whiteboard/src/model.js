// commonBoard data model, on top of the file's Y.Doc. No DOM code.
//
//   ydoc.getMap('shapes')   id -> Y.Map {
//     type:  'sticky' | 'rect' | 'ellipse' | 'text' | 'arrow' | 'line' | 'pen',
//            a diagram's boxes (diamond, terminal, cylinder, card, icon...)
//            'image' (src: a data: URL), 'kept' (something from a file that
//            isn't edited here: label), or 'connector' (see diagram.js)
//     x, y:  top-left (boxes), or start point (arrow, line, pen)
//     w, h:  size (boxes), or the end point relative to the start (arrow, line)
//     points: [dx, dy, dx, dy, ...] relative to x, y (pen)
//     color: fill (sticky, rect, ellipse) or ink (text, arrow, line, pen)
//     text:  Y.Text (sticky, rect, ellipse, text), so people can type together
//     size:  font size; nowrap: its lines break only where they're broken
//     z:     stacking order
//     turn:  degrees, about its middle
//     group: shapes with the same one are picked and moved together
//     locked, hidden: left alone, or not shown
//   }
//
// The board has no edges: coordinates are board units, any size. Each
// shape is its own map, so people moving or editing different shapes never
// collide.

import { $t } from '@commonplace/words'
import { mapAt, mapsIn } from '@commonplace/core/maps'
import { newId } from '@commonplace/core/ids'
import { onceIn } from '@commonplace/core/once'
import * as Y from 'yjs'
import { turnedBox } from './transform.js'
import { DIAGRAM_BOXES, connectorPoints, layout } from './diagram.js'

export const SHAPES = 'shapes'
export const STICKY_COLORS = ['#fff1a8', '#ffd6a5', '#ffc8dd', '#cde7ff', '#c9f2d9', '#e4d7ff', '#ececec']
export const INKS = ['#1f2430', '#3b6fd8', '#2f8a5b', '#c2562f', '#c03a5b', '#8a4fb8', '#8a8f9b']
const TEXT_BOXES = ['sticky', 'rect', 'ellipse', 'text', ...Object.keys(DIAGRAM_BOXES)]
export const BOXES = new Set([...TEXT_BOXES, 'image', 'kept'])
export const HAS_TEXT = new Set([...TEXT_BOXES, 'connector'])


export function initBoard () {}

export function topZ (ydoc) {
  let z = 0
  for (const [, s] of mapsIn(ydoc.getMap(SHAPES))) z = Math.max(z, number(s.get('z')) || 0)
  return z
}

export function addShape (ydoc, fields) {
  const id = newId()
  ydoc.transact((change) => {
    const top = onceIn(change, 'highest shape', () => ({ z: topZ(ydoc) }))
    const z = ++top.z
    const s = new Y.Map()
    ydoc.getMap(SHAPES).set(id, s)
    const { text = '', ...rest } = fields
    const defaults = {
      sticky: { w: 180, h: 160, color: STICKY_COLORS[0], size: 18 },
      rect: { w: 200, h: 120, color: '#ffffff', size: 18 },
      ellipse: { w: 180, h: 120, color: '#ffffff', size: 18 },
      text: { w: 240, h: 40, color: INKS[0], size: 24 },
      arrow: { w: 120, h: 0, color: INKS[0] },
      line: { w: 120, h: 0, color: INKS[0] },
      pen: { w: 0, h: 0, color: INKS[0], points: [] },
      connector: { w: 120, h: 0, color: INKS[0], from: null, to: null, route: 'straight', head: 'arrow', tail: 'none', size: 15 },
      ...Object.fromEntries(Object.entries(DIAGRAM_BOXES).map(([type, [w, h]]) => [type, { w, h, color: type === 'icon' ? '#ffffff' : type === 'card' ? '#ffffff' : '#ffffff', size: type === 'icon' ? 15 : 17 }]))
    }[fields.type] || {}
    for (const [k, v] of Object.entries({ x: 0, y: 0, ...defaults, ...rest, z })) s.set(k, v)
    if (HAS_TEXT.has(fields.type)) { const t = new Y.Text(); t.insert(0, text); s.set('text', t) }
  })
  return id
}

export function updateShape (ydoc, id, patch) {
  const s = ydoc.getMap(SHAPES).get(id)
  if (!s) return
  ydoc.transact(() => { for (const [k, v] of Object.entries(patch)) s.set(k, v) })
}

// Deleting a shape lets go of the connectors joined to it: their end stays
// where the shape was. A connector with neither end left goes too.
export function deleteShapes (ydoc, ids) {
  const gone = new Set(ids)
  ydoc.transact(() => {
    const shapes = ydoc.getMap(SHAPES)
    for (const [cid, c] of shapes.entries()) {
      if (gone.has(cid) || c.get('type') !== 'connector') continue
      const from = c.get('from')
      const to = c.get('to')
      if (!gone.has(from) && !gone.has(to)) continue
      if (gone.has(from) && (gone.has(to) || !to)) { gone.add(cid); continue }
      if (gone.has(to) && !from) { gone.add(cid); continue }
      const pts = connectorPoints(readShape(ydoc, cid), (sid) => readShape(ydoc, sid))
      const [a, b] = [pts[0], pts[pts.length - 1]]
      c.set('x', a.x); c.set('y', a.y); c.set('w', b.x - a.x); c.set('h', b.y - a.y)
      if (gone.has(from)) c.set('from', null)
      if (gone.has(to)) c.set('to', null)
    }
    for (const id of gone) shapes.delete(id)
  })
}

export function moveShapes (ydoc, ids, dx, dy, from) {
  ydoc.transact(() => {
    for (const id of ids) {
      const s = ydoc.getMap(SHAPES).get(id)
      const start = from?.get(id)
      if (s && start) { s.set('x', start.x + dx); s.set('y', start.y + dy) }
    }
  })
}

// (In the order they were in, over or under everything else.)
export function bringToFront (ydoc, ids) {
  let z = topZ(ydoc)
  const list = allShapes(ydoc).filter((s) => ids.includes(s.id))
  ydoc.transact(() => { for (const s of list) ydoc.getMap(SHAPES).get(s.id).set('z', ++z) })
}
export function sendToBack (ydoc, ids) {
  const all = allShapes(ydoc)
  let z = Math.min(0, ...all.map((s) => s.z || 0))
  ydoc.transact(() => { for (const s of all.filter((x) => ids.includes(x.id)).reverse()) ydoc.getMap(SHAPES).get(s.id).set('z', --z) })
}

// ---- groups ---------------------------------------------------------------------

export function makeGroup (ydoc, ids) {
  if (ids.length < 2) return null
  const group = newId()
  ydoc.transact(() => { for (const id of ids) ydoc.getMap(SHAPES).get(id)?.set('group', group) })
  return group
}
export function ungroup (ydoc, ids) {
  ydoc.transact(() => { for (const id of ids) { const s = ydoc.getMap(SHAPES).get(id); s?.delete('group'); s?.delete('mask') } })
}
// Those picked, and everything grouped with them.
export function withGroups (shapes, ids) {
  const picked = new Set(ids)
  const groups = new Set(shapes.filter((s) => s.group && picked.has(s.id)).map((s) => s.group))
  return shapes.filter((s) => picked.has(s.id) || groups.has(s.group)).map((s) => s.id)
}
// Copies are a group of their own. groups: a Map to use for all of them.
export const regrouped = (group, groups) => { if (!group) return {}; if (!groups.has(group)) groups.set(group, newId()); return { group: groups.get(group) } }

// Copies, a little offset. Connectors between copied shapes join the copies.
export function duplicateShapes (ydoc, ids, offset = 24) {
  const out = []
  const map = new Map()
  const groups = new Map()
  ydoc.transact(() => {
    const list = ids.map((id) => readShape(ydoc, id)).filter(Boolean).sort((a, b) => (a.type === 'connector') - (b.type === 'connector'))
    for (const s of list) {
      const { id, text, z, ...rest } = s
      if (s.type === 'connector') { rest.from = map.get(s.from) || null; rest.to = map.get(s.to) || null }
      const copy = addShape(ydoc, { ...rest, ...regrouped(s.group, groups), x: s.x + offset, y: s.y + offset, text: text || '' })
      map.set(id, copy)
      out.push(copy)
    }
  })
  return out
}

// A diagram added at (x, y): { nodes: [{ id, label, type, x?, y?, w?, h?,
// color? }], edges: [{ from, to, label, head, tail, route }], direction }.
// Nodes without places are laid out. Returns the new shapes' ids.
export function addDiagram (ydoc, { nodes, edges, direction = 'down' }, { x = 0, y = 0 } = {}) {
  const sized = nodes.map((n) => {
    const [w, h] = n.w && n.h ? [n.w, n.h] : DIAGRAM_BOXES[n.type] || ({ ellipse: [150, 90], text: [200, 40], sticky: [180, 160] }[n.type]) || [Math.max(140, Math.min(260, 40 + String(n.label || '').length * 9)), 70]
    return { ...n, w, h }
  })
  const placed = sized.every((n) => Number.isFinite(n.x) && Number.isFinite(n.y))
  const at = placed ? null : layout(sized, edges, { direction })
  const minX = placed ? Math.min(...sized.map((n) => n.x)) : 0
  const minY = placed ? Math.min(...sized.map((n) => n.y)) : 0
  const ids = new Map()
  const out = []
  ydoc.transact(() => {
    for (const n of sized) {
      const p = at ? at.get(n.id) : { x: n.x - minX, y: n.y - minY }
      const id = addShape(ydoc, { type: n.type || 'rect', x: x + p.x, y: y + p.y, w: n.w, h: n.h, text: n.label || '', ...(n.color ? { color: n.color } : {}), ...(n.icon ? { icon: n.icon } : {}) })
      ids.set(n.id, id)
      out.push(id)
    }
    for (const e of edges) {
      const from = ids.get(e.from) || null
      const to = ids.get(e.to) || null
      if (!from && !to) continue
      out.push(addShape(ydoc, { type: 'connector', from, to, x, y, w: 0, h: 0, text: e.label || '', head: e.head || 'arrow', tail: e.tail || 'none', route: e.route || (direction === 'down' ? 'elbow' : 'elbow') }))
    }
  })
  return out
}

// Lays out boxes joined by connectors again (ids: the boxes to move; their
// connectors come along). Keeps the group's top-left where it was.
export function tidy (ydoc, ids, { direction = 'down' } = {}) {
  const boxes = ids.map((id) => readShape(ydoc, id)).filter((s) => s && BOXES.has(s.type))
  if (boxes.length < 2) return false
  const set = new Set(boxes.map((b) => b.id))
  const edges = allShapes(ydoc).filter((s) => s.type === 'connector' && set.has(s.from) && set.has(s.to)).map((c) => ({ from: c.from, to: c.to }))
  const at = layout(boxes, edges, { direction })
  const x0 = Math.min(...boxes.map((b) => b.x))
  const y0 = Math.min(...boxes.map((b) => b.y))
  ydoc.transact(() => { for (const b of boxes) { const p = at.get(b.id); updateShape(ydoc, b.id, { x: x0 + p.x, y: y0 + p.y }) } })
  return true
}

// What's a number about a shape. Whoever may edit can write anything, so one
// that isn't a number is left out: it goes into the drawing as it is.
const PLACE = ['x', 'y', 'w', 'h']
const NUMBERS = ['z', 'size', 'radius', 'opacity', 'strokeWidth', 'fillTurn', 'shadow', 'shadowX', 'shadowY', 'shadowStrength', 'blur', 'weight', 'leading', 'track', 'turn', 'sides', 'star', 'gap', 'pad']
const COLORS = ['color', 'color2', 'stroke', 'ink', 'shadowColor'] // (never an address to fetch)
const FAR = 1e7
const number = (v) => (Number.isFinite(v) ? Math.max(-FAR, Math.min(FAR, v)) : undefined)

export function readShape (ydoc, id) {
  const s = mapAt(ydoc.getMap(SHAPES), id)
  if (!s) return null
  const out = { id }
  for (const [k, v] of s.entries()) out[k] = v instanceof Y.Text ? v.toString() : v
  for (const k of PLACE) if (k in out) out[k] = number(out[k]) ?? 0
  for (const k of NUMBERS) if (k in out && (out[k] = number(out[k])) === undefined) delete out[k]
  for (const k of COLORS) if (k in out && (typeof out[k] !== 'string' || /url\s*\(/i.test(out[k]))) delete out[k]
  if ('points' in out) out.points = Array.isArray(out.points) ? out.points.map((n) => number(n) ?? 0) : []
  return out
}

export const shapeText = (ydoc, id) => ydoc.getMap(SHAPES).get(id)?.get('text') || null

export function allShapes (ydoc) {
  const all = mapsIn(ydoc.getMap(SHAPES)).map(([id]) => readShape(ydoc, id)).sort((a, b) => (a.z || 0) - (b.z || 0) || (a.id < b.id ? -1 : 1))
  return all.some((s) => s.parent) ? outOfCircles(all) : all
}

// Two people can each put a frame inside the other's at the same moment.
// Then neither is inside anything: on every computer alike.
function outOfCircles (all) {
  const byId = new Map(all.map((s) => [s.id, s]))
  const round = all.filter((s) => { const seen = new Set(); for (let p = byId.get(s.parent); p && !seen.has(p.id); p = byId.get(p.parent)) { if (p.id === s.id) return true; seen.add(p.id) } return false })
  for (const s of round) delete s.parent
  return all
}

// The box a shape covers, normalized (for selection and fitting).
// (A connector's depends on the shapes it joins: shapeOf finds them.)
export function bounds (s, shapeOf = null) {
  if (s.type === 'connector' && shapeOf) {
    const pts = connectorPoints(s, shapeOf)
    const xs = pts.map((p) => p.x); const ys = pts.map((p) => p.y)
    return { x: Math.min(...xs), y: Math.min(...ys), w: Math.max(...xs) - Math.min(...xs), h: Math.max(...ys) - Math.min(...ys) }
  }
  if (s.type === 'pen') {
    const xs = []; const ys = []
    for (let i = 0; i < (s.points || []).length; i += 2) { xs.push(s.points[i]); ys.push(s.points[i + 1]) }
    if (!xs.length) return { x: s.x, y: s.y, w: 0, h: 0 }
    const minX = Math.min(...xs); const minY = Math.min(...ys)
    return { x: s.x + minX, y: s.y + minY, w: Math.max(...xs) - minX, h: Math.max(...ys) - minY }
  }
  if (s.type === 'arrow' || s.type === 'line' || s.type === 'connector') return { x: Math.min(s.x, s.x + s.w), y: Math.min(s.y, s.y + s.h), w: Math.abs(s.w), h: Math.abs(s.h) }
  return turnedBox(s)
}

export function extent (shapes) {
  if (!shapes.length) return null
  const byId = new Map(shapes.map((s) => [s.id, s]))
  const bs = shapes.map((s) => bounds(s, (id) => byId.get(id) || null))
  const x = Math.min(...bs.map((b) => b.x)); const y = Math.min(...bs.map((b) => b.y))
  return { x, y, w: Math.max(...bs.map((b) => b.x + b.w)) - x, h: Math.max(...bs.map((b) => b.y + b.h)) - y }
}

export function preview (ydoc) {
  const shapes = allShapes(ydoc)
  if (!shapes.length) return $t('Empty board')
  const words = shapes.map((s) => s.text).filter(Boolean).slice(0, 4)
  return words.length ? words.join(' · ') : $t('{n, plural, one {# shape} other {# shapes}}', { n: shapes.length })
}

// A small picture of the board: shapes scaled into 160 x 100.
export function thumbnail (ydoc, all = allShapes(ydoc)) {
  const shapes = all.slice(-60)
  const box = extent(shapes)
  if (!box) return { shapes: [] }
  const k = Math.min(160 / Math.max(box.w, 1), 100 / Math.max(box.h, 1), 0.5)
  return {
    shapes: shapes.map((s) => ({
      type: s.type,
      color: s.color,
      x: (s.x - box.x) * k,
      y: (s.y - box.y) * k,
      w: s.w * k,
      h: s.h * k,
      points: s.type === 'pen' ? (s.points || []).filter((_, i) => i % 4 < 2).map((n) => n * k) : undefined
    }))
  }
}
