// commonDesign data model, on top of commonBoard's (each shape a Y.Map in
// ydoc.getMap('shapes'); see @commonplace/whiteboard/model). No DOM code.
//
// A design has commonBoard's shapes (rectangles, ellipses, text, lines,
// drawing) and these of its own:
//   path       drawn with the pen, or made by joining others (path.js)
//   polygon    { sides, star: how deep its notches are, 0 for none }
//   frame      a page of a set size (a poster, a post, a phone screen):
//              { x, y, w, h, name, color (its background) }
//   image      { x, y, w, h, src: a data: URL, kept in the file, fit, radius }
//   component  a design made once ({ name }), its shapes inside it
//   instance   a copy of a component ({ ref: componentId }), drawn from it,
//              so changing the component changes every copy
// A shape on a frame or in a component has parent: its id. Style is plain
// fields, each merging on its own (every one is in STYLE below): a frame can
// lay out what's on it (flow.js), a color can be one of the design's own
// (colors.js), and the lowest shape of a group can cut the rest to its
// outline (mask). In a copy of a component, 'say.<id>' is what the text with
// that id says instead.

import { addShape, readShape, allShapes, bounds, deleteShapes, regrouped, updateShape, SHAPES, BOXES, HAS_TEXT } from '@commonplace/whiteboard/model'
import { arranged, isFlow, keptIn } from './flow.js'
import { colored, readColors } from './colors.js'
import { combined } from './combine.js'

export const FRAME_SIZES = [
  ['Poster', [['A4', 794, 1123], ['US Letter', 816, 1056], ['A3', 1123, 1587]]],
  ['Social', [['Square post', 1080, 1080], ['Portrait post', 1080, 1350], ['Story', 1080, 1920], ['Wide post', 1200, 675]]],
  ['Screens', [['Phone', 390, 844], ['Tablet', 834, 1194], ['Laptop', 1440, 900], ['Slide', 1920, 1080]]]
]

export const FONTS = {
  serif: '"Iowan Old Style", Charter, "Sitka Text", Cambria, Georgia, serif',
  sans: '-apple-system, BlinkMacSystemFont, "Segoe UI Variable Display", "Segoe UI", system-ui, sans-serif',
  display: '"Didot", "Bodoni 72", "Bodoni MT", "Playfair Display", Georgia, serif',
  rounded: '"SF Pro Rounded", "Nunito", "Varela Round", system-ui, sans-serif',
  mono: 'ui-monospace, "SF Mono", Menlo, Consolas, monospace'
}
export const FONT_NAMES = { serif: 'Serif', sans: 'Sans serif', display: 'Display', rounded: 'Rounded', mono: 'Monospace' }

// Frames and components hold other shapes. Boxes are resized from a
// corner; some shapes hold words (as on a board).
export const CONTAINERS = new Set(['frame', 'component'])
export const BOX_TYPES = new Set([...BOXES, 'frame', 'image', 'component', 'instance', 'path', 'polygon'])
export const FILLED = new Set(['rect', 'ellipse', 'polygon', 'path'])

// How a shape can look, beyond where it is: what's copied from one to
// another with Copy style.
export const STYLE = ['color', 'color2', 'fillStyle', 'fillTurn', 'stroke', 'strokeWidth', 'dash', 'radius', 'opacity', 'blend', 'shadow', 'shadowX', 'shadowY', 'shadowColor', 'shadowStrength', 'blur', 'font', 'weight', 'size', 'align', 'ink', 'leading', 'track', 'caps', 'italic', 'under']
export const BLENDS = [['normal', 'Normal'], ['multiply', 'Multiply'], ['screen', 'Screen'], ['overlay', 'Overlay'], ['soft-light', 'Soft light'], ['hard-light', 'Hard light'], ['darken', 'Darken'], ['lighten', 'Lighten'], ['difference', 'Difference'], ['color', 'Color'], ['luminosity', 'Lightness']]
export const TEXT_TYPES = HAS_TEXT

// Everything as it's drawn: what's in a flow where it goes, colors looked
// up, and what's hidden left out. moving: ids being dragged now.
export const readyShapes = (ydoc, moving) => colored(arranged(allShapes(ydoc), moving), readColors(ydoc)).filter((s) => !s.hidden)

// ---- structure (plain shapes, as from allShapes) -----------------------------

// Shapes on a frame or in a component (and those on those...).
export function childrenOf (shapes, id) {
  const out = []
  const walk = (pid) => { for (const s of shapes) if (s.parent === pid) { out.push(s); walk(s.id) } }
  walk(id)
  return out
}

// The frame or component a point is on (the smallest, if they overlap).
export function containerAt (shapes, x, y, except = new Set()) {
  let best = null
  for (const s of shapes) {
    if (!CONTAINERS.has(s.type) || except.has(s.id)) continue
    if (x >= s.x && x <= s.x + s.w && y >= s.y && y <= s.y + s.h && (!best || s.w * s.h < best.w * best.h)) best = s
  }
  return best
}

// The order to draw in: by z, each frame or component followed straight
// away by what's on it (so a frame is never drawn over its own shapes).
export function paintOrder (shapes) {
  const ids = new Set(shapes.map((s) => s.id))
  const under = new Map()
  for (const s of shapes) {
    const p = s.parent && ids.has(s.parent) ? s.parent : null
    if (!under.has(p)) under.set(p, [])
    under.get(p).push(s)
  }
  const out = []
  const walk = (pid) => { for (const s of under.get(pid) || []) { out.push(s); walk(s.id) } }
  walk(null)
  return out
}

// ---- changes ----------------------------------------------------------------------

// A new design starts with one frame, a square post.
export function initDesign (ydoc) {
  if (ydoc.getMap(SHAPES).size) return
  addShape(ydoc, { type: 'frame', x: 0, y: 0, w: 1080, h: 1080, name: 'Square post', color: '#ffffff' })
}

// A selection with what's on its frames and in its components: they move,
// go and are copied together.
export function withChildren (ydoc, ids) {
  const shapes = allShapes(ydoc)
  const out = new Set(ids)
  for (const id of ids) for (const c of childrenOf(shapes, id)) out.add(c.id)
  return [...out]
}

// Puts shapes on the frame or into the component under their middle (or
// takes them off, onto the canvas). Frames and components stay on the canvas.
export function adopt (ydoc, ids) {
  const shapes = allShapes(ydoc)
  ydoc.transact(() => {
    for (const id of ids) {
      const s = readShape(ydoc, id)
      if (!s || CONTAINERS.has(s.type) || s.type === 'connector') continue
      const b = bounds(s)
      const mine = new Set([id, ...childrenOf(shapes, id).map((c) => c.id)])
      const parent = containerAt(shapes, b.x + b.w / 2, b.y + b.h / 2, mine)?.id || null
      if ((s.parent || null) === parent) continue
      const m = ydoc.getMap(SHAPES).get(id)
      if (parent) m.set('parent', parent)
      else m.delete('parent')
    }
    settle(ydoc)
  })
}

// Writes down where the flows put things, once something's been let go of, so
// the next drag begins from what everyone sees.
export function settle (ydoc) {
  const was = allShapes(ydoc)
  const now = arranged(was)
  was.forEach((s, i) => {
    const n = now[i]
    if (n === s) return
    updateShape(ydoc, s.id, Object.fromEntries(['x', 'y', 'w', 'h'].filter((k) => Math.abs(n[k] - s[k]) > 0.01).map((k) => [k, n[k]])))
  })
}

// A frame made larger or smaller takes along what's on it. from: its box
// before; kids: those on it, as they were then.
export function keepInside (ydoc, id, from, kids) {
  const to = readShape(ydoc, id)
  if (!to || isFlow(to)) return
  const boxes = new Map([[id, [from, to]]])
  ydoc.transact(() => {
    for (const k of kids) {
      const held = boxes.get(k.parent)
      if (!held) continue
      const box = keptIn(k, ...held)
      boxes.set(k.id, [k, { ...k, ...box }])
      updateShape(ydoc, k.id, box)
    }
  })
}

// Shapes joined, cut or overlapped into one path, which takes the place and
// the look of the lowest.
export function combine (ydoc, ids, how) {
  const list = allShapes(ydoc).filter((s) => ids.includes(s.id) && FILLED.has(s.type))
  if (list.length < 2) return null
  const fields = combined(list, how)
  if (!fields) return null
  const [low] = list
  let id
  ydoc.transact(() => {
    id = addShape(ydoc, { ...Object.fromEntries(STYLE.filter((k) => k in low && k !== 'radius').map((k) => [k, low[k]])), ...fields })
    const m = ydoc.getMap(SHAPES).get(id)
    if (low.parent) m.set('parent', low.parent)
    m.set('z', low.z || 0)
    deleteShapes(ydoc, list.map((s) => s.id))
  })
  return id
}

// Deleting a frame or component deletes what's on it, and a component's
// copies go with it.
export function removeShapes (ydoc, ids) {
  const gone = new Set(withChildren(ydoc, ids))
  for (const s of allShapes(ydoc)) if (s.type === 'instance' && gone.has(s.ref)) gone.add(s.id)
  deleteShapes(ydoc, [...gone])
}

// Copies, a little offset; a frame's shapes come along onto the new frame.
export function copyShapes (ydoc, ids, offset = 24) {
  const out = []
  const map = new Map()
  const groups = new Map()
  ydoc.transact(() => {
    const list = withChildren(ydoc, ids).map((id) => readShape(ydoc, id)).filter(Boolean)
    for (const s of paintOrder(list)) {
      const { id, parent, ...rest } = s
      const copy = addShape(ydoc, { ...rest, ...regrouped(s.group, groups), x: s.x + offset, y: s.y + offset, text: s.text || '' })
      const home = map.get(parent) || parent
      if (home) ydoc.getMap(SHAPES).get(copy).set('parent', home)
      map.set(id, copy)
      out.push(copy)
    }
  })
  return out
}

// Makes the selection a component: a box around it that the shapes go into.
export function makeComponent (ydoc, ids, name = 'Component') {
  const list = ids.map((id) => readShape(ydoc, id)).filter((s) => s && !CONTAINERS.has(s.type) && s.type !== 'instance')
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

// A copy of a component, drawn from it.
export function addInstance (ydoc, compId, at) {
  const c = readShape(ydoc, compId)
  if (c?.type !== 'component') return null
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
    const map = new Map([[c.id, s.parent || null]])
    for (const p of paintOrder(childrenOf(allShapes(ydoc), c.id))) {
      const { id: pid, parent, ...rest } = p
      const said = s[`say.${pid}`]
      const fields = { ...rest, ...(said != null ? { text: said } : {}), x: s.x + (p.x - c.x) * kx, y: s.y + (p.y - c.y) * ky, w: p.w * kx, h: p.h * ky }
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

export const components = (ydoc) => allShapes(ydoc).filter((s) => s.type === 'component')
export const frames = (ydoc) => allShapes(ydoc).filter((s) => s.type === 'frame')

export function preview (ydoc) {
  const list = frames(ydoc)
  if (!list.length) return 'No frames yet'
  return list.slice(0, 4).map((f) => f.name || 'Frame').join(' · ')
}
