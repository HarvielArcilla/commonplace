// The parts of a task that are lists: labels, a checklist, and what it
// links to. No DOM code. On a card (model.js):
//
//   labels       [text]
//   parent       the task it's a part of, or null
//   "step:<id>"  { text, done, pos }   the checklist, each step its own key
//                so two people ticking different ones both land
//   "ref:<x>"    { by, at }   x: a file's id, or a web address
//   repeat       { every, unit: day|week|month } or null
//   next         the id of the copy made when this one was finished

import { $t } from '@commonplace/words'
import { newId } from '@commonplace/core/ids'
import * as Y from 'yjs'
import { allCards, readCard, readLists, updateCard } from './model.js'
import { comesBefore, needs } from './links.js'
import { cardMap, idFrom } from './where.js'
import { newCardFields } from './issues.js'
import { addDays, addMonths, dayOf, isDay } from './days.js'

export const UNITS = { day: $t('days'), week: $t('weeks'), month: $t('months') }
const MAX_STEPS = 200
const MAX_REFS = 50
const REF = /^([0-9a-f]{32}|https?:\/\/\S{1,2000})$/i
const cardOf = (ydoc, id) => cardMap(ydoc).get(id)

// ---- labels ----------------------------------------------------------------------

export const cleanLabel = (v) => String(v ?? '').replace(/^#/, '').replace(/[\s,]+/g, ' ').trim().slice(0, 40)

export function cleanLabels (list) {
  const seen = new Set()
  return (Array.isArray(list) ? list : []).map(cleanLabel).filter((l) => l && !seen.has(l.toLowerCase()) && seen.add(l.toLowerCase())).slice(0, 20)
}

export const labelsOf = (c) => (Array.isArray(c?.labels) ? c.labels : [])

// Every label on a board, the most used first.
export function allLabels (cards) {
  const by = new Map()
  for (const c of cards) for (const l of labelsOf(c)) { const k = l.toLowerCase(); by.set(k, { name: by.get(k)?.name || l, n: (by.get(k)?.n || 0) + 1 }) }
  return [...by.values()].sort((a, b) => b.n - a.n || a.name.localeCompare(b.name))
}

// ---- the checklist -----------------------------------------------------------------

export function stepsOf (c) {
  return Object.entries(c || {}).filter(([k, s]) => k.startsWith('step:') && s && typeof s === 'object')
    .map(([k, s]) => ({ id: k.slice(5), text: String(s.text || ''), done: Boolean(s.done), pos: Number(s.pos) || 0 }))
    .sort((a, b) => a.pos - b.pos || (a.id < b.id ? -1 : 1))
}

export function addSteps (ydoc, cardId, texts) {
  const had = stepsOf(readCard(ydoc, cardId))
  let pos = had.reduce((m, s) => Math.max(m, s.pos), 0)
  const fresh = texts.map((t) => String(t).trim().slice(0, 500)).filter(Boolean).slice(0, MAX_STEPS - had.length)
  updateCard(ydoc, cardId, Object.fromEntries(fresh.map((text) => [`step:${newId()}`, { text, done: false, pos: ++pos }])))
}

export function setStep (ydoc, cardId, id, patch) {
  const s = cardOf(ydoc, cardId)?.get(`step:${id}`)
  if (s) updateCard(ydoc, cardId, { [`step:${id}`]: { ...s, ...patch } })
}

export const deleteStep = (ydoc, cardId, id) => cardOf(ydoc, cardId)?.delete(`step:${id}`)

// ---- parts that are tasks themselves ---------------------------------------------------

export const partsOf = (cards, id) => cards.filter((c) => c.parent === id)

// Whether `id` may be a part of `parent`: not itself, nor in a circle (it
// has to be done before `parent` is, so it can't be waiting for it).
export const canBePartOf = (ydoc, id, parent, needed = needs(allCards(ydoc))) => id !== parent && Boolean(readCard(ydoc, parent)) && !comesBefore(needed, parent, id)

// ---- what it links to ------------------------------------------------------------------

export function refsOf (c) {
  return Object.entries(c || {}).filter(([k]) => k.startsWith('ref:') && REF.test(k.slice(4)))
    .map(([k, r]) => ({ to: k.slice(4), at: Number(r?.at) || 0 })).sort((a, b) => a.at - b.at)
}

export function addRef (ydoc, cardId, to, by = null, now = Date.now()) {
  if (!REF.test(to)) throw new Error($t('That isn’t a web address. One starts with https://'))
  if (refsOf(readCard(ydoc, cardId)).length >= MAX_REFS) throw new Error($t('A task can link to up to {MAXREFS} items.', { MAXREFS: MAX_REFS }))
  updateCard(ydoc, cardId, { [`ref:${to}`]: { by, at: now } })
}

export const removeRef = (ydoc, cardId, to) => cardOf(ydoc, cardId)?.delete(`ref:${to}`)

// ---- tasks that come round again -------------------------------------------------------

export function cleanRepeat (r) {
  const every = Math.round(Number(r?.every))
  return r && UNITS[r.unit] && every >= 1 && every <= 365 ? { every, unit: r.unit } : null
}

const EVERY = {
  day: (n) => $t('{n, plural, one {Every day} other {Every # days}}', { n }),
  week: (n) => $t('{n, plural, one {Every week} other {Every # weeks}}', { n }),
  month: (n) => $t('{n, plural, one {Every month} other {Every # months}}', { n })
}
export const repeatName = (r) => (r ? EVERY[r.unit](r.every) : '')

export function nextDue (repeat, due, today = dayOf()) {
  const from = isDay(due) ? due : today
  const step = (n) => (repeat.unit === 'month' ? addMonths(from, n * repeat.every) : addDays(from, n * repeat.every * (repeat.unit === 'week' ? 7 : 1)))
  let n = 1
  while (step(n) < today) n++ // (missed ones aren't piled up)
  return step(n)
}

// A repeating task was finished: the next one is made. Its id says which
// one it is, so two computers finishing the same task make the same copy.
// (`series`: the first one's id.)
export function comeRound (ydoc, id, today = dayOf()) {
  const c = readCard(ydoc, id)
  const repeat = cleanRepeat(c?.repeat)
  if (!repeat) return
  const due = nextDue(repeat, c.due, today)
  const series = c.series || id
  const nextId = idFrom(`${series} ${due}`)
  if (!readCard(ydoc, nextId)) {
    const { finishedAt, done, num, next, talk, ...same } = c
    const steps = Object.fromEntries(stepsOf(c).map((s) => [`step:${s.id}`, { text: s.text, done: false, pos: s.pos }]))
    const copy = new Y.Map()
    cardMap(ydoc).set(nextId, copy)
    const fields = { ...same, ...steps, id: undefined, series, num: newCardFields(ydoc).num, list: readLists(ydoc)[0]?.id, sprint: null, start: null, due, done: false, created: Date.now() }
    for (const [k, v] of Object.entries(fields)) if (v !== undefined && !/^(link|timer?):/.test(k)) copy.set(k, v) // (what this one waited for is done; its time is its own)
  }
  cardOf(ydoc, id).set('next', nextId)
}

// ...or wasn't finished after all: the copy goes, unless it's been started.
export function comeBack (ydoc, id) {
  const card = cardOf(ydoc, id)
  const made = card?.get('next') && readCard(ydoc, card.get('next'))
  if (made && !made.done && made.list === readLists(ydoc)[0]?.id) cardMap(ydoc).delete(made.id)
  card?.delete('next')
}
