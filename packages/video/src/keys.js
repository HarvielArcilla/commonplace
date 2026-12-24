// Values that change over time (keyframes): where a clip, an overlay or a
// title is, how large, how turned, how much it shows and how loud it is, at
// moments someone chose, and in between them on the way. No DOM code.
//
//   ydoc.getMap('video.keys')  '<id>.<field>.<at>': [value, ease]
//     at     when, in whole microseconds of the clip's own time (so trimming
//            or moving it keeps each on the frame it was put on)
//     ease   how it gets to the next: one of EASES
//
// The moment is part of the name, so two people setting the same thing at the
// same moment make one key, not two on top of each other.

import { gather, put } from '@commonplace/core/fields'

export const KEYS = 'video.keys'
export const EASES = [['smooth', 'Smoothly'], ['even', 'Evenly'], ['hold', 'All at once']]
// What can change over time: [least, most, what it is without].
export const MOVES = { x: [-1, 2, 0.5], y: [-1, 2, 0.5], size: [0.02, 8, 1], turn: [-1080, 1080, 0], opacity: [0, 1, 1], volume: [0, 2, 1] }

const clamp = (n, lo, hi) => Math.max(lo, Math.min(hi, n))

// Map(id -> { field: [{ at, value, ease }, in order] }).
export function readKeys (ydoc) {
  const out = new Map()
  for (const [id, record] of gather(ydoc.getMap(KEYS))) {
    const fields = {}
    for (const [name, x] of Object.entries(record)) {
      const [field, when] = name.split('.')
      const at = Number(when)
      if (!MOVES[field] || !Number.isInteger(at) || !Array.isArray(x) || !Number.isFinite(x[0])) continue
      ;(fields[field] ||= []).push({ at, value: clamp(x[0], ...MOVES[field]), ease: EASES.some(([e]) => e === x[1]) ? x[1] : 'smooth' })
    }
    for (const list of Object.values(fields)) list.sort((a, b) => a.at - b.at)
    if (Object.keys(fields).length) out.set(id, fields)
  }
  return out
}

export function valueAt (list, at) {
  if (at <= list[0].at) return list[0].value
  const i = list.findIndex((k) => k.at > at)
  if (i < 0) return list.at(-1).value
  const [a, b] = [list[i - 1], list[i]]
  if (a.ease === 'hold') return a.value
  const p = (at - a.at) / (b.at - a.at)
  return a.value + (b.value - a.value) * (a.ease === 'even' ? p : p * p * (3 - 2 * p))
}

// An item's own time at a moment of the video.
export const ownTime = (item, t) => (item.in || 0) + Math.round((t - item.start) * (item.speed || 1))

// One thing about an item at a moment: what its keys say, or what it is.
export const nowOf = (item, field, t) => (item.keys?.[field] ? valueAt(item.keys[field], ownTime(item, t)) : item[field])

export function setKey (ydoc, item, field, t, value, ease = null) {
  if (!MOVES[field]) return
  const at = ownTime(item, t)
  const had = ydoc.getMap(KEYS).get(`${item.id}.${field}.${at}`)
  put(ydoc.getMap(KEYS), item.id, { [`${field}.${at}`]: [clamp(value, ...MOVES[field]), ease || had?.[1] || 'smooth'] })
}
export const removeKey = (ydoc, id, field, at) => ydoc.getMap(KEYS).delete(`${id}.${field}.${at}`)
export function removeKeys (ydoc, id, field = null) {
  const map = ydoc.getMap(KEYS)
  for (const k of [...map.keys()]) if (k.startsWith(field ? `${id}.${field}.` : `${id}.`)) map.delete(k)
}
export function copyKeys (ydoc, from, to) {
  const map = ydoc.getMap(KEYS)
  for (const [k, x] of [...map.entries()]) if (k.startsWith(`${from}.`)) map.set(`${to}${k.slice(from.length)}`, x)
}
