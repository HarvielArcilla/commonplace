// Time spent on tasks. No DOM code. On a card (model.js):
//
//   "time:<id>"     { by: userId, day, minutes, note, at }   each its own
//                   key, so two people's never collide
//   "timer:<user>"  { since: ms }   that person's timer, going now. Everyone
//                   sees it, and it goes on while the app is closed.
//   planned         how long it's meant to take, in minutes, or null

import { $t } from '@commonplace/words'
import { newId } from '@commonplace/core/ids'
import { allCards, readCard, readLists, cardsIn, updateCard } from './model.js'
import { cardMap, change } from './where.js'
import { addDays, dayOf, isDay, weekday } from './days.js'
import { issueKey } from './issues.js'

const MOST = 500 // entries on a task
const LONGEST = 60 * 24 * 31 // minutes in one
const whole = (n) => Math.round(Number(n)) || 0
const cardOf = (ydoc, id) => cardMap(ydoc).get(id)

// '1h 30m', '1:30', '90m', '1.5h' or just '2' (hours) as minutes, or null.
export function minutesIn (text) {
  const t = String(text ?? '').trim().toLowerCase().replace(/(\d),(\d)/g, '$1.$2')
  const n = (v) => Math.round(v) || null
  let m = /^(\d+):([0-5]\d)$/.exec(t)
  if (m) return n(Number(m[1]) * 60 + Number(m[2]))
  m = /^(\d+(?:\.\d+)?)$/.exec(t)
  if (m) return n(Number(m[1]) * 60)
  m = /^(?:(\d+(?:\.\d+)?)\s*(?:h|hrs?|hours?|std\.?|heures?|horas?|stunden?))?\s*(?:(\d+)\s*(?:m|mins?|minutes?|minuten?|minutos?)?)?$/.exec(t)
  return m && (m[1] || m[2]) ? n(Number(m[1] || 0) * 60 + Number(m[2] || 0)) : null
}

export const showMinutes = (n) => (n < 60 ? $t('{m}m', { m: n }) : n % 60 ? $t('{h}h {m}m', { h: Math.floor(n / 60), m: n % 60 }) : $t('{h}h', { h: n / 60 }))

// What's been put down on a task, newest first: [{ id, by, day, minutes, note, at }].
export function timesOf (c) {
  return Object.entries(c || {}).filter(([k, t]) => k.startsWith('time:') && t && typeof t === 'object' && isDay(t.day) && whole(t.minutes) > 0)
    .map(([k, t]) => ({ id: k.slice(5), by: String(t.by || ''), day: t.day, minutes: Math.min(LONGEST, whole(t.minutes)), note: String(t.note || ''), at: Number(t.at) || 0 }))
    .sort((a, b) => b.day.localeCompare(a.day) || b.at - a.at)
}
export const spentOn = (c) => timesOf(c).reduce((n, t) => n + t.minutes, 0)
export const plannedFor = (c) => { const n = whole(c?.planned); return n > 0 ? n : null }

export function addTime (ydoc, cardId, { by, minutes, day = dayOf(), note = '' }, now = Date.now()) {
  const n = whole(minutes)
  if (!(n > 0) || n > LONGEST || !isDay(day) || !by) throw new Error($t('Enter a time such as 1h 30m.'))
  if (timesOf(readCard(ydoc, cardId)).length >= MOST) throw new Error($t('A task can hold up to {MOST} time entries.', { MOST }))
  updateCard(ydoc, cardId, { [`time:${newId()}`]: { by, day, minutes: n, note: String(note).trim().slice(0, 300), at: now } })
}
export const deleteTime = (ydoc, cardId, id) => cardOf(ydoc, cardId)?.delete(`time:${id}`)
export const setPlanned = (ydoc, cardId, minutes) => updateCard(ydoc, cardId, { planned: whole(minutes) > 0 ? Math.min(whole(minutes), LONGEST * 12) : null })

// ---- timers ------------------------------------------------------------------------

// Whose timers are going on a task: [{ by, since }].
export const timersOn = (c) => Object.entries(c || {}).filter(([k, t]) => k.startsWith('timer:') && Number(t?.since) > 0).map(([k, t]) => ({ by: k.slice(6), since: Number(t.since) }))
export const timerOf = (cards, by) => { for (const c of cards) { const t = timersOn(c).find((x) => x.by === by); if (t) return { card: c, since: t.since } } return null }

// Starts someone's timer. Another they have going stops, and is put down.
export function startTimer (ydoc, cardId, by, now = Date.now()) {
  change(ydoc, () => {
    const going = timerOf(allCards(ydoc), by)
    if (going?.card.id === cardId) return
    if (going) stopTimer(ydoc, going.card.id, by, now)
    updateCard(ydoc, cardId, { [`timer:${by}`]: { since: now } })
  })
}

// Stops it and puts down how long it's been (from half a minute). Returns
// the minutes.
export function stopTimer (ydoc, cardId, by, now = Date.now()) {
  const since = Number(cardOf(ydoc, cardId)?.get(`timer:${by}`)?.since)
  if (!since) return 0
  const minutes = Math.min(LONGEST, Math.round((now - since) / 60e3))
  change(ydoc, () => {
    cardOf(ydoc, cardId).delete(`timer:${by}`)
    if (minutes > 0) addTime(ydoc, cardId, { by, minutes, day: dayOf(since) }, now)
  })
  return Math.max(0, minutes)
}

// ---- together -----------------------------------------------------------------------

// Every entry on a board, newest first, each with its card.
export const allTimes = (ydoc) => allCards(ydoc).flatMap((card) => timesOf(card).map((t) => ({ ...t, card }))).sort((a, b) => b.day.localeCompare(a.day) || b.at - a.at)

// Who spent how much in each of the last weeks (from Monday), and the tasks
// that took the most: { weeks: [day], people: [{ id, weeks, total }], most,
// tasks: [{ card, spent, planned }], total }.
export function timeReport (ydoc, { today = dayOf(), weeks: n = 8 } = {}) {
  const monday = addDays(today, -((weekday(today) + 6) % 7))
  const weeks = Array.from({ length: n }, (_, i) => addDays(monday, (i - n + 1) * 7))
  const by = new Map()
  const tasks = new Map()
  for (const t of allTimes(ydoc)) {
    if (!tasks.has(t.card.id)) tasks.set(t.card.id, { card: t.card, spent: 0, planned: plannedFor(t.card) })
    tasks.get(t.card.id).spent += t.minutes
    if (!by.has(t.by)) by.set(t.by, { id: t.by, weeks: weeks.map(() => 0), total: 0 })
    const p = by.get(t.by)
    p.total += t.minutes
    const at = weeks.findLastIndex((w) => w <= t.day)
    if (at >= 0 && t.day <= addDays(weeks[at], 6)) p.weeks[at] += t.minutes
  }
  const people = [...by.values()].sort((a, b) => b.total - a.total)
  return { weeks, people, most: Math.max(0, ...people.flatMap((p) => p.weeks)), tasks: [...tasks.values()].sort((a, b) => b.spent - a.spent), total: people.reduce((x, p) => x + p.total, 0) }
}

// Each entry as a row, for a timesheet or an invoice.
export function timeRows (ydoc, names = {}) {
  const lists = readLists(ydoc)
  const place = new Map(lists.flatMap((l) => cardsIn(ydoc, l.id).map((c) => [c.id, l.name])))
  return [[$t('Day'), $t('Person'), $t('Key'), $t('Task'), $t('List'), $t('Hours'), $t('Note')],
    ...allTimes(ydoc).reverse().map((t) => [t.day, names[t.by] || '', issueKey(ydoc, t.card) || '', t.card.title, place.get(t.card.id) || '', Math.round(t.minutes / 60 * 100) / 100, t.note])]
}
