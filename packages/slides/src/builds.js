// Animations: what boxes do one click at a time while presenting.
//
// A box can do one thing of each kind, kept under its name:
//
//   enter:  { how, n, with, lines }   how it arrives
//   stress: { how, n, with }          drawing the eye to it
//   travel: { x, y, bend, n, with }   moving to another place, that far away;
//                                     bend: how far the way there curves
//   exit:   { how, n, with }          how it leaves
//
// n is its turn (a number; between two others to go between them), with
// whether it goes along with the one before it, and lines whether a box's
// lines come one by one.

import { $t } from '@commonplace/words'
import { ACTS, slideMap, readSlide, paragraphs } from './model.js'

export const ENTRANCES = { appear: $t('Appear'), fade: $t('Fade in'), rise: $t('Slide up'), wipe: $t('Wipe'), grow: $t('Scale up') }
export const STRESSES = { pulse: $t('Pulse'), shake: $t('Shake'), spin: $t('Spin'), flash: $t('Flash') }
export const EXITS = { vanish: $t('Disappear'), fade: $t('Fade out'), sink: $t('Slide down'), wipe: $t('Wipe out'), shrink: $t('Scale down') }
const WAYS = { enter: ENTRANCES, stress: STRESSES, travel: { move: $t('Move') }, exit: EXITS }

const num = (x) => (Number.isFinite(Number(x)) ? Number(x) : 0)
// What a box does of a kind, or null.
export function readAct (e, kind) {
  const a = e[kind]
  if (!a || typeof a !== 'object') return null
  const about = { n: num(a.n), with: Boolean(a.with) }
  if (kind === 'travel') return { how: 'move', x: num(a.x), y: num(a.y), bend: num(a.bend), ...about }
  if (!Object.hasOwn(WAYS[kind], a.how)) return null
  return { how: a.how, ...about, ...(kind === 'enter' ? { lines: Boolean(a.lines && e.text) } : {}) }
}
export const readEnter = (e) => readAct(e, 'enter')

const acting = (slide) => slide.elements.flatMap((e) => ACTS.map((kind) => ({ e, kind, act: readAct(e, kind) }))).filter((x) => x.act)
  .sort((a, b) => a.act.n - b.act.n || (a.e.id < b.e.id ? -1 : a.e.id > b.e.id ? 1 : ACTS.indexOf(a.kind) - ACTS.indexOf(b.kind)))

// What each click does: [[{ id, kind, how, line, x, y, bend }]] (line: which
// paragraph arrives, or null for all of the box).
export function stepsOf (slide) {
  const steps = []
  for (const { e, kind, act } of acting(slide)) {
    const one = (line) => ({ id: e.id, kind, how: act.how, line, ...(kind === 'travel' ? { x: act.x, y: act.y, bend: act.bend } : {}) })
    const parts = act.lines ? paragraphs(e.text).map((_, line) => one(line)) : [one(null)]
    parts.forEach((part, i) => { if (i === 0 && act.with && steps.length) steps.at(-1).push(part); else steps.push([part]) })
  }
  return steps
}

// The turns of each box, from 1, for the numbers beside them: id -> [1, 4].
export function turnsOf (slide) {
  const turns = new Map()
  // (A box whose lines come one by one has the turn of its first.)
  stepsOf(slide).forEach((step, i) => { for (const { id, line } of step) if (!line && turns.get(id)?.at(-1) !== i + 1) turns.set(id, [...(turns.get(id) || []), i + 1]) })
  return turns
}

export { ACTS }

const write = (ydoc, slideId, fn) => {
  const slide = readSlide(ydoc, slideId)
  const elements = slideMap(ydoc, slideId)?.get('elements')
  if (slide && elements) ydoc.transact(() => fn(slide, (id, kind, act) => { const m = elements.get(id); if (!m) return; if (act) m.set(kind, act); else m.delete(kind) }))
}

// patch: any of how (null: no longer), with, lines, x, y, bend. New ones go last.
export function setAct (ydoc, slideId, ids, kind, patch) {
  write(ydoc, slideId, (slide, put) => {
    let last = Math.max(0, ...acting(slide).map((x) => x.act.n))
    for (const id of ids) {
      const e = slide.elements.find((x) => x.id === id)
      if (!e) continue
      if (patch.how === null) { put(id, kind, null); continue }
      const was = readAct(e, kind)
      if (!was && !patch.how) continue
      put(id, kind, { ...(was || { n: ++last, with: false, ...(kind === 'enter' ? { lines: false } : {}) }), ...patch })
    }
  })
}
export const setEnter = (ydoc, slideId, ids, patch) => setAct(ydoc, slideId, ids, 'enter', patch)

// One turn earlier (-1) or later (1).
export function moveAct (ydoc, slideId, id, kind, by) {
  write(ydoc, slideId, (slide, put) => {
    const list = acting(slide)
    const i = list.findIndex((x) => x.e.id === id && x.kind === kind)
    if (i < 0 || !list[i + by]) return
    list.splice(i + by, 0, ...list.splice(i, 1))
    list.forEach((x, n) => { if (x.act.n !== n + 1) put(x.e.id, x.kind, { ...x.act, n: n + 1 }) })
  })
}
export const moveEnter = (ydoc, slideId, id, by) => moveAct(ydoc, slideId, id, 'enter', by)

// Whether two versions of a slide move the same way.
export const sameActs = (a, b) => { const all = (s) => JSON.stringify(s.elements.flatMap((e) => ACTS.map((k) => [e.id, k, readAct(e, k)])).filter((x) => x[2])); return all(a) === all(b) }

// Where a box is along its way (t: 0..1), as how far from where it began.
export function alongWay ({ x, y, bend = 0 }, t) {
  const long = Math.hypot(x, y) || 1
  const [mx, my] = [x / 2 - y / long * bend, y / 2 + x / long * bend] // the curve's middle handle
  return { x: 2 * (1 - t) * t * mx + t * t * x, y: 2 * (1 - t) * t * my + t * t * y }
}
