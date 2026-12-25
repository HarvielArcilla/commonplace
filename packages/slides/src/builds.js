// Animations: boxes that arrive one click at a time while presenting.
//
// A box's `enter` is { how, n, with, lines }: how it arrives, its turn (a
// number; between two others to go between them), whether it comes along
// with the one before it, and whether its lines come one by one.

import { $t } from '@commonplace/words'
import { slideMap, readSlide, paragraphs } from './model.js'

export const ENTRANCES = { appear: $t('Appear'), fade: $t('Fade in'), rise: $t('Slide up'), wipe: $t('Wipe'), grow: $t('Scale up') }

export const readEnter = (e) => (e.enter && ENTRANCES[e.enter.how] ? { how: e.enter.how, n: Number(e.enter.n) || 0, with: Boolean(e.enter.with), lines: Boolean(e.enter.lines && e.text) } : null)

const arriving = (slide) => slide.elements.map((e) => ({ e, enter: readEnter(e) })).filter((x) => x.enter).sort((a, b) => a.enter.n - b.enter.n || (a.e.id < b.e.id ? -1 : 1))

// What each click brings: [[{ id, how, line }]] (line: which paragraph, or
// null for all of the box).
export function stepsOf (slide) {
  const steps = []
  for (const { e, enter } of arriving(slide)) {
    const parts = enter.lines ? paragraphs(e.text).map((_, line) => ({ id: e.id, how: enter.how, line })) : [{ id: e.id, how: enter.how, line: null }]
    parts.forEach((part, i) => { if (i === 0 && enter.with && steps.length) steps.at(-1).push(part); else steps.push([part]) })
  }
  return steps
}

// The turn of each box, from 1, for the numbers beside them.
export function turnsOf (slide) {
  const turns = new Map()
  stepsOf(slide).forEach((step, i) => { for (const { id } of step) if (!turns.has(id)) turns.set(id, i + 1) })
  return turns
}

const write = (ydoc, slideId, fn) => {
  const slide = readSlide(ydoc, slideId)
  const elements = slideMap(ydoc, slideId)?.get('elements')
  if (slide && elements) ydoc.transact(() => fn(slide, (id, enter) => { const m = elements.get(id); if (!m) return; if (enter) m.set('enter', enter); else m.delete('enter') }))
}

// patch: any of how (null: no longer), with, lines. New ones go last.
export function setEnter (ydoc, slideId, ids, patch) {
  write(ydoc, slideId, (slide, put) => {
    let last = Math.max(0, ...arriving(slide).map((x) => x.enter.n))
    for (const id of ids) {
      const e = slide.elements.find((x) => x.id === id)
      if (!e) continue
      if (patch.how === null) { put(id, null); continue }
      const was = readEnter(e)
      if (!was && !patch.how) continue
      put(id, { ...(was || { n: ++last, with: false, lines: false }), ...patch })
    }
  })
}

// One turn earlier (-1) or later (1).
export function moveEnter (ydoc, slideId, id, by) {
  write(ydoc, slideId, (slide, put) => {
    const list = arriving(slide)
    const i = list.findIndex((x) => x.e.id === id)
    if (i < 0 || !list[i + by]) return
    list.splice(i + by, 0, ...list.splice(i, 1))
    list.forEach((x, n) => { if (x.enter.n !== n + 1) put(x.e.id, { ...x.enter, n: n + 1 }) })
  })
}

// Whether two versions of a slide arrive the same way.
export const sameEnters = (a, b) => { const all = (s) => JSON.stringify(s.elements.map((e) => [e.id, readEnter(e)]).filter((x) => x[1])); return all(a) === all(b) }
