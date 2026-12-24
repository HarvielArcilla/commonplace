// The pen in commonDesign: drawing a path point by point, and moving the
// points of one that's there. The sums are @commonplace/design/path.
//
// Drawing: click for a corner, drag for a curve, click the first point to
// close it, Enter to leave it open. Changing one (double-click it): drag
// points and their arms, click on the line for a new point, double-click a
// point to make it a corner or a curve, Delete to take it out.

import { addShape, readShape, updateShape, SHAPES } from '@commonplace/whiteboard/model'
import { around, middle, unturned } from '@commonplace/whiteboard/transform'
import { nodesOf, nodeField, newNode, onCanvas, toCanvas, pathFields, refit, nodesD, nearest, cutCurve, partsOf } from '@commonplace/design/path'
import { svgEl, finishCreate, render, setTool } from './canvas-view.js'

const near = (v, a, b) => Math.hypot(a.x - b.x, a.y - b.y) * v.cam.k < 9
// (Shift: at a slant of so many eighths of a turn, exactly.)
const straight = (from, p, on) => {
  if (!on) return p
  const [dx, dy] = [p.x - from.x, p.y - from.y]
  const a = Math.round(Math.atan2(dy, dx) / (Math.PI / 4)) * (Math.PI / 4)
  const far = Math.hypot(dx, dy)
  return { x: from.x + Math.cos(a) * far, y: from.y + Math.sin(a) * far }
}

// ---- drawing ------------------------------------------------------------------------

export function penDown (v, e, p) {
  const list = v.drawing ||= []
  const first = list[0]
  if (list.length > 1 && near(v, first, p)) {
    return {
      move (q) { Object.assign(first, { ix: first.x - q.x, iy: first.y - q.y }); render(v) },
      up () { finish(v, false) }
    }
  }
  const at = list.length ? straight(list.at(-1), p, e.shiftKey) : p
  const n = newNode(0, list.length, at.x, at.y)
  list.push(n)
  render(v)
  return { move (q, ev) { const h = straight(n, q, ev.shiftKey); Object.assign(n, { ox: h.x - n.x, oy: h.y - n.y, ix: n.x - h.x, iy: n.y - h.y }); render(v) } }
}

function finish (v, open) {
  const list = v.drawing
  v.drawing = null
  if (!list || list.length < 2) { render(v); return }
  const id = addShape(v.ydoc, { ...pathFields(list, open), ...(open ? { color: 'none', stroke: v.ink || '#1f2430', strokeWidth: 3 } : { color: v.fill || '#d9d2c3' }) })
  finishCreate(v, id)
}

// ---- changing ------------------------------------------------------------------------

export function editPath (v, id) {
  v.path = { id, on: null }
  render(v)
}
function leave (v) {
  const s = v.path && readShape(v.ydoc, v.path.id)
  v.path = null
  if (s) updateShape(v.ydoc, s.id, refit(s))
  render(v)
}

const shapeOf = (v) => (v.path ? v.shapeOf?.(v.path.id) || null : null)
const place = (s, x, y) => around({ x, y }, middle(s), s.turn || 0)

// A point, or an arm of the picked one, under a place: { node, arm }.
function under (v, s, p) {
  const nodes = onCanvas(s)
  const on = nodes.find((n) => n.id === v.path.on)
  if (on) for (const arm of ['i', 'o']) if ((on[`${arm}x`] || on[`${arm}y`]) && near(v, place(s, on.x + on[`${arm}x`], on.y + on[`${arm}y`]), p)) return { node: on, arm }
  const node = nodes.findLast((n) => near(v, place(s, n.x, n.y), p))
  return node ? { node, arm: null } : null
}

export function editDown (v, e, p) {
  const s = shapeOf(v)
  if (!s) { v.path = null; return null }
  const hit = under(v, s, p)
  const { kx, ky } = toCanvas(s)
  const stored = (id) => nodesOf(readShape(v.ydoc, s.id)).find((n) => n.id === id)
  if (hit) {
    v.path.on = hit.node.id
    const was = stored(hit.node.id)
    const from = unturned(s, p)
    render(v)
    return {
      move (q, ev) {
        const t = unturned(s, q)
        const [dx, dy] = [(t.x - from.x) / kx, (t.y - from.y) / ky]
        const next = { ...was }
        if (!hit.arm) Object.assign(next, { x: was.x + dx, y: was.y + dy })
        else {
          const [a, b] = hit.arm === 'i' ? ['i', 'o'] : ['o', 'i']
          next[`${a}x`] = was[`${a}x`] + dx
          next[`${a}y`] = was[`${a}y`] + dy
          // (The other arm turns with it, as long as it was. Alt: it doesn't.)
          const long = Math.hypot(was[`${b}x`], was[`${b}y`])
          const mine = Math.hypot(next[`${a}x`], next[`${a}y`])
          const inLine = Math.abs(was.ix * was.oy - was.iy * was.ox) < 0.02 * (Math.hypot(was.ix, was.iy) * long + 1e-9)
          if (!ev.altKey && inLine && long && mine) { next[`${b}x`] = -next[`${a}x`] / mine * long; next[`${b}y`] = -next[`${a}y`] / mine * long }
        }
        updateShape(v.ydoc, s.id, nodeField(next))
      },
      up () { fit(v); v.undo.stopCapturing() }
    }
  }
  const at = unturned(s, p)
  const on = nearest(onCanvas(s), s.open, at.x, at.y)
  if (on && on.far * v.cam.k < 8) {
    // On the line: a new point there, the curve staying as it is.
    const cut = cutCurve(on.c, on.t)
    const own = ([x, y]) => [x / kx, y / ky]
    const [a, b] = [stored(on.a.id), stored(on.b.id)]
    const [x, y] = toCanvas(s).in(...cut.at)
    const next = nodesOf(s).filter((n) => n.part === a.part && n.order > a.order).map((n) => n.order)
    const [[ox, oy], [ix, iy]] = [own(cut.atOut), own(cut.atIn)]
    const n = newNode(a.part, next.length ? (a.order + Math.min(...next)) / 2 : a.order + 1, x, y, { ix, iy, ox, oy })
    const [[aox, aoy], [bix, biy]] = [own(cut.out), own(cut.into)]
    updateShape(v.ydoc, s.id, { ...nodeField({ ...a, ox: aox, oy: aoy }), ...nodeField({ ...b, ix: bix, iy: biy }), ...nodeField(n) })
    v.path.on = n.id
    render(v)
    return {}
  }
  leave(v)
  return null
}

// The box written down again to fit the points.
function fit (v) {
  const s = readShape(v.ydoc, v.path?.id)
  if (s) updateShape(v.ydoc, s.id, refit(s))
}

// Double-click on a point: a corner, or a curve through it.
export function editOpen (v, p) {
  const s = shapeOf(v)
  const hit = s && under(v, s, p)
  if (!hit) return
  const list = partsOf(nodesOf(s)).find((q) => q.some((n) => n.id === hit.node.id))
  const i = list.findIndex((n) => n.id === hit.node.id)
  const n = list[i]
  const [a, b] = [list.at(i - 1), list[(i + 1) % list.length]]
  const [dx, dy] = [(b.x - a.x) / 6, (b.y - a.y) / 6]
  updateShape(v.ydoc, s.id, nodeField(n.ix || n.iy || n.ox || n.oy ? { ...n, ix: 0, iy: 0, ox: 0, oy: 0 } : { ...n, ix: -dx, iy: -dy, ox: dx, oy: dy }))
  fit(v)
}

// Returns whether the key was for the pen.
export function penKeys (v, e) {
  if (v.drawing) {
    if (e.key === 'Enter') { finish(v, true); return true }
    if (e.key === 'Escape') { v.drawing = null; setTool(v, 'select'); render(v); return true }
    if (e.key === 'Backspace') { v.drawing.pop(); render(v); return true }
    return false
  }
  if (!v.path) return false
  if (e.key === 'Escape' || e.key === 'Enter') { leave(v); return true }
  if ((e.key === 'Delete' || e.key === 'Backspace') && v.path.on) {
    const s = readShape(v.ydoc, v.path.id)
    if (nodesOf(s).length > 2) { v.ydoc.getMap(SHAPES).get(s.id).delete(`n.${v.path.on}`); v.path.on = null; fit(v) }
    e.preventDefault()
    return true
  }
  return false
}

// ---- over the canvas --------------------------------------------------------------------

// Returns whether it drew instead of the usual handles.
export function drawPen (v) {
  const k = v.cam.k
  const add = (tag, attrs) => v.overlay.append(svgEl(tag, { 'stroke-width': 1.5 / k, ...attrs }))
  const dot = (p, on = false) => add('rect', { x: p.x - 4 / k, y: p.y - 4 / k, width: 8 / k, height: 8 / k, class: `path-node${on ? ' on' : ''}` })
  const arm = (a, b) => { add('line', { x1: a.x, y1: a.y, x2: b.x, y2: b.y, class: 'path-arm' }); add('circle', { cx: b.x, cy: b.y, r: 4 / k, class: 'path-node' }) }
  if (v.drawing?.length) {
    const list = v.drawing
    if (list.length > 1) add('path', { d: nodesD(list, true), class: 'path-drawn' })
    const last = list.at(-1)
    if (last.ox || last.oy) { arm(last, { x: last.x + last.ox, y: last.y + last.oy }); arm(last, { x: last.x + last.ix, y: last.y + last.iy }) }
    list.forEach((n, i) => dot(n, i === list.length - 1))
    return true
  }
  const s = shapeOf(v)
  if (!s) return false
  add('path', { d: nodesD(onCanvas(s), s.open), class: 'path-drawn', transform: s.turn ? `rotate(${s.turn} ${s.x + s.w / 2} ${s.y + s.h / 2})` : null })
  for (const n of onCanvas(s)) {
    const on = n.id === v.path.on
    const at = place(s, n.x, n.y)
    if (on) for (const a of ['i', 'o']) if (n[`${a}x`] || n[`${a}y`]) arm(at, place(s, n.x + n[`${a}x`], n.y + n[`${a}y`]))
    dot(at, on)
  }
  return true
}
