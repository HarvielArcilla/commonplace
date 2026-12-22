// Placing boxes beside each other: lining up, spacing out, and what a box
// being dragged holds on to. Plain numbers, no DOM.

import { WIDTH, HEIGHT } from './model.js'

export const boundsOf = (list) => {
  const x = Math.min(...list.map((b) => b.x))
  const y = Math.min(...list.map((b) => b.y))
  return { x, y, w: Math.max(...list.map((b) => b.x + b.w)) - x, h: Math.max(...list.map((b) => b.y + b.h)) - y }
}

// side: 'left', 'center', 'right', 'top', 'middle' or 'bottom'. One box
// lines up with the slide, several with each other. Returns Map(id -> { x } or { y }).
export function lineUp (list, side) {
  const to = list.length > 1 ? boundsOf(list) : { x: 0, y: 0, w: WIDTH, h: HEIGHT }
  const place = {
    left: () => ({ x: to.x }),
    center: (b) => ({ x: to.x + (to.w - b.w) / 2 }),
    right: (b) => ({ x: to.x + to.w - b.w }),
    top: () => ({ y: to.y }),
    middle: (b) => ({ y: to.y + (to.h - b.h) / 2 }),
    bottom: (b) => ({ y: to.y + to.h - b.h })
  }[side]
  return new Map(list.map((b) => { const p = place(b); return [b.id, Object.fromEntries(Object.entries(p).map(([k, n]) => [k, Math.round(n)]))] }))
}

// The same gap between each and the next, the outer two staying put.
export function spaceOut (list, axis) {
  const size = axis === 'x' ? 'w' : 'h'
  const sorted = [...list].sort((a, b) => a[axis] - b[axis] || a[size] - b[size])
  if (sorted.length < 3) return new Map()
  const all = boundsOf(sorted)
  const gap = (all[size] - sorted.reduce((n, b) => n + b[size], 0)) / (sorted.length - 1)
  let at = all[axis]
  return new Map(sorted.map((b) => { const p = [b.id, { [axis]: Math.round(at) }]; at += b[size] + gap; return p }))
}

// Where a box being moved would rather be: its edges and middle against
// those of the others and the slide. Returns { dx, dy, lines } to add to it.
export function snapTo (box, others, near) {
  const lines = []
  const along = (axis, size, across, wide, whole, far) => {
    const mine = [box[axis], box[axis] + box[size] / 2, box[axis] + box[size]]
    let best = null
    const look = (at, from, to) => {
      for (const m of mine) { const d = at - m; if (Math.abs(d) <= near && (!best || Math.abs(d) < Math.abs(best.d) - 0.01)) best = { d, at, from, to } }
    }
    for (const p of [0, whole / 2, whole]) look(p, 0, far)
    for (const o of others) for (const p of [o[axis], o[axis] + o[size] / 2, o[axis] + o[size]]) look(p, Math.min(o[across], box[across]), Math.max(o[across] + o[wide], box[across] + box[wide]))
    // (The same gap on both sides, between two neighbors.)
    const row = others.filter((o) => o[across] < box[across] + box[wide] && o[across] + o[wide] > box[across])
    const before = row.filter((o) => o[axis] + o[size] <= box[axis] + near).sort((a, b) => b[axis] + b[size] - a[axis] - a[size])[0]
    const after = row.filter((o) => o[axis] >= box[axis] + box[size] - near).sort((a, b) => a[axis] - b[axis])[0]
    if (before && after && !best) {
      const at = (before[axis] + before[size] + after[axis] - box[size]) / 2
      if (Math.abs(at - box[axis]) <= near) best = { d: at - box[axis], gap: [[before[axis] + before[size], at], [at + box[size], after[axis]]] }
    }
    if (!best) return 0
    if (best.gap) for (const [from, to] of best.gap) lines.push({ axis: across, at: box[across] + box[wide] / 2, from, to })
    else lines.push({ axis, at: best.at, from: best.from, to: best.to })
    return best.d
  }
  const dx = along('x', 'w', 'y', 'h', WIDTH, HEIGHT)
  const dy = along('y', 'h', 'x', 'w', HEIGHT, WIDTH)
  return { dx, dy, lines }
}
