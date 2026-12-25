// Values that change over time, at moments someone chose and in between them
// on the way: a video's keyframes and a design's motion are both kept so.
//
//   '<id>.<field>.<at>': [value, ease]     in one shared map
//     at     when, a whole number (of whatever the app counts in)
//     ease   how it gets to the next: one of EASES
//
// The moment is part of the name, so two people setting the same thing at the
// same moment make one value, not two on top of each other. No DOM code.

import { $t } from '@commonplace/words'
import { gather, put } from './fields.js'

export const EASES = [['smooth', $t('Ease in and out')], ['even', $t('Linear')], ['in', $t('Ease in')], ['out', $t('Ease out')], ['back', $t('Back')], ['spring', $t('Spring')], ['bounce', $t('Bounce')], ['hold', $t('Hold')]]
const known = new Set(EASES.map(([e]) => e))

const bounce = (p) => {
  if (p < 1 / 2.75) return 7.5625 * p * p
  if (p < 2 / 2.75) return 7.5625 * (p - 1.5 / 2.75) ** 2 + 0.75
  if (p < 2.5 / 2.75) return 7.5625 * (p - 2.25 / 2.75) ** 2 + 0.9375
  return 7.5625 * (p - 2.625 / 2.75) ** 2 + 0.984375
}
const CURVES = {
  smooth: (p) => p * p * (3 - 2 * p),
  even: (p) => p,
  in: (p) => p ** 3,
  out: (p) => 1 - (1 - p) ** 3,
  back: (p) => 1 + 2.7 * (p - 1) ** 3 + 1.7 * (p - 1) ** 2,
  spring: (p) => (p >= 1 ? 1 : 1 - Math.exp(-6.5 * p) * Math.cos(p * 14)),
  bounce,
  hold: () => 0
}
// How far along something is, p of the way in time (0..1).
export const eased = (ease, p) => (CURVES[ease] || CURVES.smooth)(Math.max(0, Math.min(1, p)))

const HEX = /^#[0-9a-f]{6}$/i
const mix = (a, b, k) => {
  if (typeof a === 'number') return a + (b - a) * k
  const part = (i) => Math.round(Math.max(0, Math.min(255, parseInt(a.slice(i, i + 2), 16) + (parseInt(b.slice(i, i + 2), 16) - parseInt(a.slice(i, i + 2), 16)) * k))).toString(16).padStart(2, '0')
  return `#${part(1)}${part(3)}${part(5)}`
}

const held = (limits, x) => (limits === 'color' ? (HEX.test(x) ? x : null) : Number.isFinite(x) ? Math.max(limits[0], Math.min(limits[1], x)) : null)

// Map(id -> { field: [{ at, value, ease }, in order] }). limits: what each
// field can be, [least, most] or 'color'.
export function readMoments (map, limits) {
  const out = new Map()
  for (const [id, record] of gather(map)) {
    const fields = {}
    for (const [name, x] of Object.entries(record)) {
      const [field, when] = name.split('.')
      const at = Number(when)
      if (!Object.hasOwn(limits, field) || !Number.isInteger(at) || !Array.isArray(x)) continue
      const value = held(limits[field], x[0])
      if (value != null) (fields[field] ||= []).push({ at, value, ease: known.has(x[1]) ? x[1] : 'smooth' })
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
  return a.ease === 'hold' ? a.value : mix(a.value, b.value, eased(a.ease, (at - a.at) / (b.at - a.at)))
}

// ease: null to keep the one that's there.
export function setMoment (map, limits, id, field, at, value, ease = null) {
  const x = Object.hasOwn(limits, field) ? held(limits[field], value) : null
  if (x == null || !Number.isInteger(at)) return
  put(map, id, { [`${field}.${at}`]: [x, ease || map.get(`${id}.${field}.${at}`)?.[1] || 'smooth'] })
}
export const removeMoment = (map, id, field, at) => map.delete(`${id}.${field}.${at}`)
export function removeMoments (map, id, field = null) {
  for (const k of [...map.keys()]) if (k.startsWith(field ? `${id}.${field}.` : `${id}.`)) map.delete(k)
}
export function copyMoments (map, from, to) {
  for (const [k, x] of [...map.entries()]) if (k.startsWith(`${from}.`)) map.set(`${to}${k.slice(from.length)}`, x)
}
