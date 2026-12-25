// Time spent reading, added up. What's kept (in my notes file, parts/notes.js)
// is one entry a day for each book on each of my computers. Only that computer
// writes it, and it only grows, so whichever order computers hear from each
// other in, nothing is lost or counted twice (proofs/Counts.lean). No DOM or
// file code.

import { dayKey, addDays, fromDayKey } from '@commonplace/calendar/model'

const BLANK = () => ({ seconds: 0, pages: 0, words: 0 })
const add = (to, r) => { for (const k of ['seconds', 'pages', 'words']) to[k] += r[k] || 0; return to }
const A_READ = 60 // seconds in a day that count as having read

// rows: [{ day, id, title, seconds, pages, words, hours: { hour: seconds } }]
export function readingSummary (rows, now = new Date()) {
  const days = new Map()
  const books = new Map()
  const hours = Array(24).fill(0)
  const all = BLANK()
  for (const r of rows) {
    if (!days.has(r.day)) days.set(r.day, BLANK())
    add(days.get(r.day), r)
    if (!books.has(r.id)) books.set(r.id, { id: r.id, title: r.title, last: r.day, days: new Set(), ...BLANK() })
    const book = add(books.get(r.id), r)
    book.days.add(r.day)
    if (r.day >= book.last) { book.last = r.day; book.title = r.title || book.title }
    for (const [h, s] of Object.entries(r.hours || {})) if (hours[h] !== undefined) hours[h] += s
    add(all, r)
  }
  return {
    all,
    days,
    hours,
    books: [...books.values()].map((b) => ({ ...b, days: b.days.size })).sort((a, b) => b.seconds - a.seconds),
    today: days.get(dayKey(now)) || BLANK(),
    ...streaks(days, now),
    pace: paceOf(rows)
  }
}

// Days in a row, now and at best. (Today not read yet doesn't end one.)
function streaks (days, now) {
  const read = (d) => (days.get(dayKey(d))?.seconds || 0) >= A_READ
  let d = read(now) ? now : addDays(now, -1)
  let streak = 0
  while (read(d)) { streak++; d = addDays(d, -1) }
  let best = 0
  let run = 0
  let before = null
  for (const key of [...days.keys()].filter((k) => days.get(k).seconds >= A_READ).sort()) {
    run = before === key ? run + 1 : 1
    best = Math.max(best, run)
    before = dayKey(addDays(fromDayKey(key), 1))
  }
  return { streak, best }
}

// Words a minute, from what's been read (this book's, once there's enough of
// it), or null until there's enough to tell.
export function paceOf (rows, id = null) {
  const of = (list) => {
    const { seconds, words } = list.filter((r) => r.words > 50 && r.seconds >= 60).reduce((to, r) => add(to, r), BLANK())
    return seconds >= 180 ? Math.max(60, Math.min(900, words / (seconds / 60))) : null
  }
  return (id && of(rows.filter((r) => r.id === id))) || of([...rows].sort((a, b) => (a.day < b.day ? -1 : 1)).slice(-60))
}
