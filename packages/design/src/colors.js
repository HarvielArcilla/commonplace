// A design's own colors: named, and used by name, so changing one changes it
// everywhere it's used. No DOM code.
//
//   ydoc.getMap('design.colors')  '<id>.<field>' (core/fields.js): order,
//                                 name, value ('#rrggbb')
//   on a shape, any color can be 'use:<id>'

import { $t } from '@commonplace/words'
import { newId } from '@commonplace/core/ids'
import { gather, put, drop, inOrder } from '@commonplace/core/fields'

export const COLORS = 'design.colors'
export const COLOR_FIELDS = ['color', 'color2', 'stroke', 'ink', 'shadowColor']
const HEX = /^#[0-9a-f]{6}$/i

export const readColors = (ydoc) => inOrder([...gather(ydoc.getMap(COLORS), 'order')].filter(([, c]) => HEX.test(c.value)).map(([id, c]) => ({ id, order: Number(c.order) || 0, name: String(c.name || $t('Color')).slice(0, 60), value: c.value })))

export function addColor (ydoc, value, name) {
  const list = readColors(ydoc)
  const id = newId()
  ydoc.transact(() => put(ydoc.getMap(COLORS), id, { order: (list.at(-1)?.order ?? 0) + 1, name: name || $t('Color {listCount}', { listCount: list.length + 1 }), value }))
  return id
}
export const setColor = (ydoc, id, patch) => ydoc.transact(() => { if (ydoc.getMap(COLORS).has(`${id}.order`)) put(ydoc.getMap(COLORS), id, patch) })

// Taken out of the list; what used it keeps how it looked.
export function removeColor (ydoc, shapesMap, id) {
  const gone = readColors(ydoc).find((c) => c.id === id)
  if (!gone) return
  ydoc.transact(() => {
    for (const s of shapesMap.values()) for (const k of COLOR_FIELDS) if (s.get(k) === `use:${id}`) s.set(k, gone.value)
    drop(ydoc.getMap(COLORS), id)
  })
}

// Shapes with their colors looked up. (One that's gone: gray.)
export function colored (shapes, colors) {
  const by = new Map(colors.map((c) => [`use:${c.id}`, c.value]))
  return shapes.map((s) => {
    let out = s
    for (const k of COLOR_FIELDS) if (typeof s[k] === 'string' && s[k].startsWith('use:')) { if (out === s) out = { ...s }; out[k] = by.get(s[k]) || '#8a8f9b' }
    return out
  })
}
