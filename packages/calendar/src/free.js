// When people are busy, and when they're all free.
//
// An event takes up its time unless it says it doesn't (`busy`). One that
// lasts all day doesn't unless it says it does: most are birthdays and
// notes, not absences.

import { addDays, addEvent, EVENTS, occurrences } from './model.js'

const takes = (e) => (typeof e.busy === 'boolean' ? e.busy : !e.allDay)

// The busy times in some calendars, joined where they meet: [[from, to]] ms.
export function busyTimes (ydocs, from, to) {
  const all = ydocs.flatMap((ydoc) => occurrences(ydoc, from, to)).filter((o) => takes(o.event)).map((o) => [Math.max(+o.start, +from), Math.min(+o.end, +to)]).filter(([a, b]) => b > a)
  return joined(all)
}
export function joined (list) {
  const out = []
  for (const [a, b] of [...list].sort((x, y) => x[0] - y[0])) { const last = out.at(-1); if (last && a <= last[1]) last[1] = Math.max(last[1], b); else out.push([a, b]) }
  return out
}

// The first `most` times of `minutes` that nobody is busy in, on days between
// two hours, starting on the hour or half hour. weekends: those days too.
export function freeTimes (busy, { from = new Date(), days = 14, minutes = 60, first = 9, last = 17, weekends = false, most = 12 }) {
  const out = []
  const long = minutes * 60e3
  for (let i = 0; i < days && out.length < most; i++) {
    const day = addDays(new Date(from.getFullYear(), from.getMonth(), from.getDate()), i)
    if (!weekends && [0, 6].includes(day.getDay())) continue
    const end = new Date(day.getFullYear(), day.getMonth(), day.getDate(), last)
    // (By the clock, half an hour at a time, so it's right on days it changes.)
    for (let half = first * 2; half < last * 2 && out.length < most; half++) {
      const at = new Date(day.getFullYear(), day.getMonth(), day.getDate(), Math.floor(half / 2), half % 2 ? 30 : 0)
      const till = +at + long
      if (at < from || till > +end) continue
      if (!busy.some(([a, b]) => a < till && b > +at)) out.push([+at, till])
    }
  }
  return out
}

// ---- telling others when you're busy, and nothing else --------------------------------

export const AHEAD = 90 // days

// Makes a calendar say only when some others are busy. (Each block is known
// by when it starts, so one that hasn't changed isn't written again.)
export function showBusy (ydoc, ydocs, { now = new Date(), title }) {
  const from = new Date(now.getFullYear(), now.getMonth(), now.getDate())
  const want = new Map(busyTimes(ydocs, from, addDays(from, AHEAD)).map(([a, b]) => [`busy-${a}`, { start: new Date(a).toISOString(), end: new Date(b).toISOString() }]))
  const map = ydoc.getMap(EVENTS)
  let n = 0
  ydoc.transact(() => {
    for (const id of [...map.keys()]) if (!want.has(id)) { map.delete(id); n++ }
    for (const [id, t] of want) {
      const e = map.get(id)
      if (!e) { addEvent(ydoc, { id, title, ...t, created: 0 }); n++ } else if (e.get('end') !== t.end || e.get('title') !== title) { e.set('end', t.end); e.set('title', title); n++ }
    }
  }, 'local')
  return n
}

