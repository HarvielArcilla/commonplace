// commonCalendar data model, on top of the file's Y.Doc. No DOM code.
//
//   ydoc.getMap('events')   id -> Y.Map {
//     title, location, notes: text
//     allDay: bool
//     start, end: timed events: ISO times in UTC ('2026-10-16T17:00:00.000Z'),
//                 so everyone sees the same moment in their own time zone;
//                 all-day events: dates ('2026-10-16'), end not included
//     color: one of COLORS
//     repeat: 'none' | 'daily' | 'weekdays' | 'weekly' | 'monthly' | 'yearly',
//             or 'custom', said by `rule` (rules.js)
//     until: last date it repeats on ('YYYY-MM-DD') or null
//     skip: start keys of occurrences that were deleted on their own
//     reminder: minutes before (timed) or null
//     busy: whether the time is taken, if it's said (free.js)
//     created: ms
//     from: the address of who asks people to it; asked: they were asked
//           from here; number: how many times they've been told; 'guest:<address>': { name, says, at }
//           (invites.js)
//   }
//   ydoc.getMap('online')   where it's kept in step with, if it is (online.js):
//     kind, name, readOnly, by, byName, at, error
//
// Each event is its own map, so two people changing different events (or
// different fields of one) never collide.

import { $t, locale } from '@commonplace/words'
import { mapAt, mapsIn } from '@commonplace/core/maps'
import { newId } from '@commonplace/core/ids'
import * as Y from 'yjs'
import { eachStart, sayRule } from './rules.js'

export const EVENTS = 'events'
export const ONLINE = 'online'
export function readOnline (ydoc) { const o = ydoc.getMap(ONLINE).toJSON(); return typeof o.kind === 'string' ? o : null }
export const COLORS = ['#3b6fd8', '#2f8a5b', '#c2562f', '#8a4fb8', '#b88a1b', '#2d8aa3', '#c03a5b', '#5c6270']
export const REPEATS = { none: $t('Does not repeat'), daily: $t('Every day'), weekdays: $t('Every weekday'), weekly: $t('Every week'), monthly: $t('Every month'), yearly: $t('Every year'), custom: $t('Custom…') }
export const sayRepeat = (e) => (e.repeat === 'custom' ? sayRule(e.rule, e.allDay ? fromDayKey(e.start) : new Date(e.start)) : REPEATS[e.repeat])
const DAY = 864e5


export function initCalendar () {}

export function addEvent (ydoc, fields) {
  const id = fields.id || newId()
  ydoc.transact(() => {
    const e = new Y.Map()
    ydoc.getMap(EVENTS).set(id, e)
    const all = { title: '', location: '', notes: '', allDay: false, color: COLORS[0], repeat: 'none', until: null, skip: [], reminder: null, created: Date.now(), ...fields }
    delete all.id
    for (const [k, v] of Object.entries(all)) e.set(k, v)
  })
  return id
}

export function updateEvent (ydoc, id, patch) {
  const e = ydoc.getMap(EVENTS).get(id)
  if (!e) return
  ydoc.transact(() => { for (const [k, v] of Object.entries(patch)) { if (v === null && k.startsWith('guest:')) e.delete(k); else e.set(k, v) } })
}

// Moves an event some days on, all of it if it repeats.
export function moveEvent (ydoc, id, days) {
  const e = readEvent(ydoc, id)
  if (!e || !days) return
  const on = (at) => (!at ? null : e.allDay ? dayKey(addDays(fromDayKey(at), days)) : addDays(new Date(at), days).toISOString())
  updateEvent(ydoc, id, { start: on(e.start), end: on(e.end) })
}

export function deleteEvent (ydoc, id) {
  ydoc.getMap(EVENTS).delete(id)
}

// Deletes just one occurrence of a repeating event.
export function skipOccurrence (ydoc, id, key) {
  const e = ydoc.getMap(EVENTS).get(id)
  if (!e) return
  e.set('skip', [...new Set([...(e.get('skip') || []), key])])
}

export function readEvent (ydoc, id) {
  const e = mapAt(ydoc.getMap(EVENTS), id)
  return e ? { id, ...e.toJSON() } : null
}

export const allEvents = (ydoc) => mapsIn(ydoc.getMap(EVENTS)).map(([id]) => readEvent(ydoc, id))

// ---- times -------------------------------------------------------------------

// A date string for a local day, and back.
export const dayKey = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
export const fromDayKey = (key) => { const [y, m, d] = key.split('-').map(Number); return new Date(y, m - 1, d) }
export const addDays = (d, n) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n, d.getHours(), d.getMinutes())

// An event's first occurrence as local Dates.
function span (e) {
  if (e.allDay) {
    const start = fromDayKey(e.start)
    const end = e.end && e.end > e.start ? fromDayKey(e.end) : addDays(start, 1)
    return { start, end }
  }
  const start = new Date(e.start)
  const end = e.end ? new Date(e.end) : new Date(start.getTime() + 3600e3)
  return { start, end: end > start ? end : new Date(start.getTime() + 3600e3) }
}

// The nth occurrence's start, stepping in local time (so a 9am meeting
// stays at 9am across daylight-saving changes).
function step (start, repeat, n) {
  const d = new Date(start)
  if (repeat === 'daily') d.setDate(d.getDate() + n)
  else if (repeat === 'weekly') d.setDate(d.getDate() + 7 * n)
  else if (repeat === 'monthly') {
    const day = d.getDate()
    d.setDate(1)
    d.setMonth(d.getMonth() + n)
    const last = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate()
    if (day > last) return null // no 31st this month
    d.setDate(day)
  } else if (repeat === 'yearly') {
    const m = d.getMonth()
    d.setFullYear(d.getFullYear() + n)
    if (d.getMonth() !== m) return null // Feb 29
  }
  return d
}

// The key that names one occurrence (its local start day, plus the time for
// timed events), used to skip it.
export const occurrenceKey = (e, start) => (e.allDay ? dayKey(start) : start.toISOString())

// Every occurrence that overlaps [from, to), sorted by start.
// Each: { id, key, start, end, event }.
export function occurrences (ydoc, from, to) {
  const out = []
  for (const e of allEvents(ydoc)) {
    if (!e.start) continue
    const { start, end } = span(e)
    const length = end - start
    const repeat = REPEATS[e.repeat] && e.repeat !== 'none' ? e.repeat : null
    const until = e.until ? addDays(fromDayKey(e.until), 1) : null
    const skip = new Set(e.skip || [])
    const push = (s) => {
      const key = occurrenceKey(e, s)
      if (!skip.has(key)) out.push({ id: e.id, key, start: s, end: new Date(s.getTime() + length), event: e })
    }
    if (!repeat) { if (start < to && end > from) push(start); continue }
    if (repeat === 'custom') {
      eachStart(start, e.rule, new Date(from - length), (s) => { if (s >= to || (until && s >= until)) return false; if (s.getTime() + length > from.getTime()) push(s) })
      continue
    }
    if (repeat === 'weekdays') {
      // Start from the first week that could overlap, then day by day.
      let d = start
      if (from - length > start) d = new Date(Math.max(start.getTime(), from.getTime() - length - 7 * DAY))
      d = new Date(d.getFullYear(), d.getMonth(), d.getDate(), start.getHours(), start.getMinutes())
      const stop = until && until < to ? until : to
      for (let i = 0; i < 4000 && d < stop; i++, d = addDays(d, 1)) {
        if (d < start || d.getDay() === 0 || d.getDay() === 6) continue
        if (d.getTime() + length > from.getTime()) push(d)
      }
      continue
    }
    // Skip ahead to near `from` instead of walking from the first occurrence.
    const approx = { daily: DAY, weekly: 7 * DAY, monthly: 28 * DAY, yearly: 365 * DAY }[repeat]
    let n = Math.max(0, Math.floor((from - length - start) / approx) - 2)
    for (let guard = 0; guard < 2000; guard++, n++) {
      const s = step(start, repeat, n)
      if (s === null) continue
      if (s >= to || (until && s >= until)) break
      if (s.getTime() + length > from.getTime()) push(s)
    }
  }
  return out.sort((a, b) => (a.start - b.start) || (b.event.allDay - a.event.allDay))
}

export function preview (ydoc) {
  const now = new Date()
  const soon = occurrences(ydoc, now, addDays(now, 60)).slice(0, 3)
  const n = ydoc.getMap(EVENTS).size
  if (!n) return $t('No events yet')
  if (!soon.length) return $t('{n, plural, one {# event} other {# events}}, none upcoming', { n })
  return soon.map((o) => `${o.start.toLocaleDateString(locale(), { month: 'short', day: 'numeric' })} ${o.event.title || $t('Untitled event')}`).join(' · ')
}

export function thumbnail (ydoc) {
  const now = new Date()
  const first = new Date(now.getFullYear(), now.getMonth(), 1)
  const last = new Date(now.getFullYear(), now.getMonth() + 1, 1)
  const busy = {}
  for (const o of occurrences(ydoc, first, last)) busy[o.start.getDate()] = o.event.color || COLORS[0]
  return { year: now.getFullYear(), month: now.getMonth(), startsOn: first.getDay(), days: new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate(), busy, today: now.getDate() }
}
