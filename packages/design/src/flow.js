// Frames that lay out what's on them by themselves: in a row or a column,
// so far apart, lined up. And what's on a plain frame, staying put when the
// frame changes size. No DOM code.
//
//   on a frame or a component:
//     flow      '', 'row' or 'column'       gap, pad   in canvas units
//     lined     'start', 'center' or 'end', across the way it goes
//     hugs      as large as what's in it needs
//   on what's in it:
//     keepX, keepY   when a frame that doesn't flow is resized: 'start' (by
//               default), 'end', 'center', 'both' (stretches) or 'scale'
//
// Where things go in a flow is worked out wherever it's drawn, not written
// down as it changes: people adding and resizing things at once all see the
// same tidy row, with nobody's computer moving things about for the others.
// Things are in the order of where they were put (their own x or y).

import { $t } from '@commonplace/words'

const FLOWS = new Set(['row', 'column'])
export const isFlow = (s) => (s.type === 'frame' || s.type === 'component') && FLOWS.has(s.flow)
const num = (x, or) => (Number.isFinite(x) ? x : or)

// The shapes with everything in a flow where it goes. except: ids that stay
// where they are (being dragged now), while the rest makes room.
export function arranged (shapes, except = new Set()) {
  if (!shapes.some(isFlow)) return shapes
  const byId = new Map(shapes.map((s) => [s.id, s]))
  const under = new Map()
  for (const s of shapes) if (s.parent && byId.has(s.parent)) { if (!under.has(s.parent)) under.set(s.parent, []); under.get(s.parent).push(s) }
  const next = new Map(shapes.map((s) => [s.id, { x: s.x, y: s.y, w: s.w, h: s.h }]))
  const seen = new Set()
  const move = (id, dx, dy, deep = 0) => {
    if (!dx && !dy) return
    const b = next.get(id)
    b.x += dx
    b.y += dy
    if (deep < 40) for (const c of under.get(id) || []) move(c.id, dx, dy, deep + 1)
  }
  // The innermost first, since how large they turn out to be matters outside.
  const lay = (s) => {
    if (seen.has(s.id)) return
    seen.add(s.id)
    const kids = under.get(s.id) || []
    for (const c of kids) lay(c)
    if (!isFlow(s)) return
    const row = s.flow === 'row'
    const [at, size, across, wide] = row ? ['x', 'w', 'y', 'h'] : ['y', 'h', 'x', 'w']
    const inFlow = kids.filter((c) => c.type !== 'connector' && !c.hidden)
    // (By the middle of what's being dragged, so it changes places as it passes.)
    const place = (c) => (except.has(c.id) ? c[at] + c[size] / 2 : c[at])
    const list = inFlow.sort((a, b) => place(a) - place(b) || (a.id < b.id ? -1 : 1))
    const gap = num(s.gap, 16)
    const pad = num(s.pad, 16)
    const box = next.get(s.id)
    const most = Math.max(0, ...list.map((c) => next.get(c.id)[wide]))
    if (s.hugs) {
      box[size] = Math.max(1, pad * 2 + list.reduce((n, c) => n + next.get(c.id)[size], 0) + gap * Math.max(0, list.length - 1))
      box[wide] = Math.max(1, pad * 2 + most)
    }
    let p = box[at] + pad
    for (const c of list) {
      const b = next.get(c.id)
      const room = box[wide] - pad * 2 - b[wide]
      const q = box[across] + pad + (s.lined === 'center' ? room / 2 : s.lined === 'end' ? room : 0)
      if (!except.has(c.id)) move(c.id, row ? p - b.x : q - b.x, row ? q - b.y : p - b.y)
      p += b[size] + gap
    }
  }
  for (const s of shapes) lay(s)
  return shapes.map((s) => {
    const b = next.get(s.id)
    return b.x === s.x && b.y === s.y && b.w === s.w && b.h === s.h ? s : { ...s, ...b }
  })
}

export const KEEPS = [['start', $t('Left or top')], ['end', $t('To one side')], ['center', $t('Center')], ['both', $t('Stretch')], ['scale', $t('Scale')]]

function kept (how, at, size, from, fromSize, to, toSize) {
  const before = at - from
  const after = from + fromSize - at - size
  if (how === 'end') return [to + toSize - after - size, size]
  if (how === 'center') return [to + toSize / 2 + (at + size / 2 - from - fromSize / 2) - size / 2, size]
  if (how === 'both') return [to + before, Math.max(1, toSize - before - after)]
  if (how === 'scale') return [to + (before * toSize) / fromSize, (size * toSize) / fromSize]
  return [to + before, size]
}
// Where something on a frame goes when the frame goes from one box to another.
export function keptIn (s, from, to) {
  const [x, w] = kept(s.keepX, s.x, s.w, from.x, from.w || 1, to.x, to.w)
  const [y, h] = kept(s.keepY, s.y, s.h, from.y, from.h || 1, to.y, to.h)
  return { x, y, w, h }
}
