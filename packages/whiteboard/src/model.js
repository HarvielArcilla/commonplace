// commonBoard data model, on top of the file's Y.Doc. No DOM code.
//
//   ydoc.getMap('shapes')   id -> Y.Map {
//     type:  'sticky' | 'rect' | 'ellipse' | 'text' | 'arrow' | 'line' | 'pen',
//            a diagram's boxes (diamond, terminal, cylinder, card, icon...)
//            or 'connector' (see diagram.js)
//     x, y:  top-left (boxes), or start point (arrow, line, pen)
//     w, h:  size (boxes), or the end point relative to the start (arrow, line)
//     points: [dx, dy, dx, dy, ...] relative to x, y (pen)
//     color: fill (sticky, rect, ellipse) or ink (text, arrow, line, pen)
//     text:  Y.Text (sticky, rect, ellipse, text), so people can type together
//     size:  font size
//     z:     stacking order
//   }
//
// The board has no edges: coordinates are board units, any size. Each
// shape is its own map, so people moving or editing different shapes never
// collide.

import * as Y from 'yjs'
import { DIAGRAM_BOXES, connectorPoints, layout } from './diagram.js'
import { DESIGN_BOXES, childrenOf, containerAt } from './design.js'

export const SHAPES = 'shapes'
export const STICKY_COLORS = ['#fff1a8', '#ffd6a5', '#ffc8dd', '#cde7ff', '#c9f2d9', '#e4d7ff', '#ececec']
export const INKS = ['#1f2430', '#3b6fd8', '#2f8a5b', '#c2562f', '#c03a5b', '#8a4fb8', '#8a8f9b']
export const BOXES = new Set(['sticky', 'rect', 'ellipse', 'text', ...Object.keys(DIAGRAM_BOXES), ...Object.keys(DESIGN_BOXES)])
export const HAS_TEXT = new Set([...BOXES, 'connector'].filter((t) => !['frame', 'image', 'component', 'instance'].includes(t)))

const newId = () => Math.random().toString(36).slice(2, 8) + Math.random().toString(36).slice(2, 6)

export function initBoard () {}

export function topZ (ydoc) {
  let z = 0
  for (const s of ydoc.getMap(SHAPES).values()) z = Math.max(z, s.get('z') || 0)
  return z
}

export function addShape (ydoc, fields) {
  const id = newId()
  ydoc.transact(() => {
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
      frame: { w: 1080, h: 1080, color: '#ffffff', name: 'Frame' },
      image: { w: 320, h: 240, color: 'transparent' },
      component: { w: 320, h: 200, color: 'transparent', name: 'Component' },
      instance: { w: 320, h: 200, color: 'transparent' },
      ...Object.fromEntries(Object.entries(DIAGRAM_BOXES).map(([type, [w, h]]) => [type, { w, h, color: type === 'icon' ? '#ffffff' : type === 'card' ? '#ffffff' : '#ffffff', size: type === 'icon' ? 15 : 17 }]))
    }[fields.type] || {}
    for (const [k, v] of Object.entries({ x: 0, y: 0, ...defaults, ...rest, z: topZ(ydoc) + 1 })) s.set(k, v)
    if (HAS_TEXT.has(fields.type)) { const t = new Y.Text(); t.insert(0, text); s.set('text', t) }
  })
  return id
}

export function updateShape (ydoc, id, patch) {
  const s = ydoc.getMap(SHAPES).get(id)
  if (!s) return
  ydoc.transact(() => { for (const [k, v] of Object.entries(patch)) s.set(k, v) })
}

// A selection with what's on its frames and in its components (they move,
// go and are copied together).
export function withChildren (ydoc, ids) {
  const shapes = allShapes(ydoc)
  const out = new Set(ids)
  for (const id of ids) for (const c of childrenOf(shapes, id)) out.add(c.id)
  return [...out]
}

// Deleting a shape lets go of the connectors joined to it: their end stays
// where the shape was. A connector with neither end left goes too. What's
// on a frame or in a component goes with it, and so do a component's copies.
export function deleteShapes (ydoc, ids) {
  const gone = new Set(withChildren(ydoc, ids))
  for (const s of allShapes(ydoc)) if (s.type === 'instance' && gone.has(s.ref)) gone.add(s.id)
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

export function bringToFront (ydoc, ids) {
  let z = topZ(ydoc)
  ydoc.transact(() => { for (const id of ids) ydoc.getMap(SHAPES).get(id)?.set('z', ++z) })
}

// Copies, a little offset. Connectors between copied shapes join the copies;
// a frame's shapes come along onto the new frame.
export function duplicateShapes (ydoc, ids, offset = 24) {
  const out = []
  const map = new Map()
  ydoc.transact(() => {
    const order = (s) => (s.type === 'connector' ? 2 : s.parent ? 1 : 0)
    const list = withChildren(ydoc, ids).map((id) => readShape(ydoc, id)).filter(Boolean).sort((a, b) => order(a) - order(b) || (a.z || 0) - (b.z || 0))
    for (const s of list) {
      const { id, text, z, ...rest } = s
      if (s.type === 'connector') { rest.from = map.get(s.from) || null; rest.to = map.get(s.to) || null }
      if (s.parent) rest.parent = map.get(s.parent) || s.parent
      const copy = addShape(ydoc, { ...rest, x: s.x + offset, y: s.y + offset, text: text || '' })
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

export function readShape (ydoc, id) {
  const s = ydoc.getMap(SHAPES).get(id)
  if (!s) return null
  const out = { id }
  for (const [k, v] of s.entries()) out[k] = v instanceof Y.Text ? v.toString() : v
  return out
}

export const shapeText = (ydoc, id) => ydoc.getMap(SHAPES).get(id)?.get('text') || null

export function allShapes (ydoc) {
  return [...ydoc.getMap(SHAPES).keys()].map((id) => readShape(ydoc, id)).sort((a, b) => (a.z || 0) - (b.z || 0) || (a.id < b.id ? -1 : 1))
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
  return { x: s.x, y: s.y, w: s.w, h: s.h }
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
  if (!shapes.length) return 'Empty board'
  const words = shapes.map((s) => s.text).filter(Boolean).slice(0, 4)
  return words.length ? words.join(' · ') : `${shapes.length} shape${shapes.length === 1 ? '' : 's'}`
}

// A small picture of the board: shapes scaled into 160 x 100.
export function thumbnail (ydoc) {
  const shapes = allShapes(ydoc).slice(-60)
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

// ---- designs --------------------------------------------------------------------------

// A new design starts with one frame, a square post.
export function initDesign (ydoc) {
  if (ydoc.getMap(SHAPES).size) return
  addShape(ydoc, { type: 'frame', x: 0, y: 0, w: 1080, h: 1080, name: 'Square post' })
}

// Puts shapes on the frame or into the component under their middle (or
// takes them off, onto the board). Frames and components stay on the board.
export function adopt (ydoc, ids) {
  const shapes = allShapes(ydoc)
  ydoc.transact(() => {
    for (const id of ids) {
      const s = readShape(ydoc, id)
      if (!s || s.type === 'frame' || s.type === 'component' || s.type === 'connector') continue
      const b = bounds(s)
      const mine = new Set([id, ...childrenOf(shapes, id).map((c) => c.id)])
      const home = containerAt(shapes, b.x + b.w / 2, b.y + b.h / 2, mine)
      const parent = home?.id || null
      if ((s.parent || null) === parent) continue
      const m = ydoc.getMap(SHAPES).get(id)
      if (parent) m.set('parent', parent)
      else m.delete('parent')
    }
  })
}

// Makes the selection a component: a box around it that the shapes go into.
export function makeComponent (ydoc, ids, name = 'Component') {
  const list = ids.map((id) => readShape(ydoc, id)).filter((s) => s && s.type !== 'frame' && s.type !== 'component' && s.type !== 'instance')
  if (!list.length) return null
  const all = list.map((s) => bounds(s))
  const x = Math.min(...all.map((b) => b.x))
  const y = Math.min(...all.map((b) => b.y))
  const w = Math.max(...all.map((b) => b.x + b.w)) - x
  const h = Math.max(...all.map((b) => b.y + b.h)) - y
  let comp
  ydoc.transact(() => {
    comp = addShape(ydoc, { type: 'component', x, y, w: Math.max(w, 8), h: Math.max(h, 8), name })
    for (const s of list) ydoc.getMap(SHAPES).get(s.id).set('parent', comp)
  })
  return comp
}

// A copy of a component, drawn from it: change the component and every
// copy changes.
export function addInstance (ydoc, compId, at) {
  const c = readShape(ydoc, compId)
  if (!c || c.type !== 'component') return null
  const id = addShape(ydoc, { type: 'instance', ref: compId, x: at.x, y: at.y, w: c.w, h: c.h })
  adopt(ydoc, [id])
  return id
}

// Turns a copy into shapes of its own, no longer tied to the component.
export function detachInstance (ydoc, id) {
  const s = readShape(ydoc, id)
  const c = s?.type === 'instance' && readShape(ydoc, s.ref)
  if (!c) return []
  const kx = s.w / (c.w || 1)
  const ky = s.h / (c.h || 1)
  const out = []
  ydoc.transact(() => {
    const parts = childrenOf(allShapes(ydoc), c.id)
    const map = new Map([[c.id, s.parent || null]])
    for (const p of parts) {
      const { id: pid, text, z, parent, ...rest } = p
      const fields = { ...rest, text, x: s.x + (p.x - c.x) * kx, y: s.y + (p.y - c.y) * ky, w: p.w * kx, h: p.h * ky }
      if (p.points) fields.points = p.points.map((n, i) => n * (i % 2 ? ky : kx))
      const nid = addShape(ydoc, fields)
      const home = map.get(parent)
      if (home) ydoc.getMap(SHAPES).get(nid).set('parent', home)
      map.set(pid, nid)
      out.push(nid)
    }
    ydoc.getMap(SHAPES).delete(id)
  })
  return out
}

// The components in a design, for the Components menu.
export function components (ydoc) {
  return allShapes(ydoc).filter((s) => s.type === 'component')
}
