// A board over time: the timeline, and how sprints have gone. No DOM code.

import { $t } from '@commonplace/words'
import { allCards } from './model.js'
import { isFinished, isWork, readSprints, sprintCards } from './issues.js'
import { addDays, dayOf, daysBetween, isDay, weekday } from './days.js'

const points = (c) => Number(c.estimate) || 0

// What has a time: [{ card, start, end, kind, done, parts }], by start.
// An epic without dates of its own spans the tasks in it.
export function timeline (ydoc) {
  const cards = allCards(ydoc)
  const own = (c) => {
    const [s, e] = [isDay(c.start) ? c.start : null, isDay(c.due) ? c.due : null]
    return s || e ? { start: s && e && s > e ? e : s || e, end: e || s } : null
  }
  const out = []
  for (const c of cards) {
    const kids = c.type === 'epic' ? cards.filter((x) => x.epic === c.id) : []
    const spans = kids.map(own).filter(Boolean)
    const span = own(c) || (spans.length ? { start: spans.map((s) => s.start).sort()[0], end: spans.map((s) => s.end).sort().at(-1) } : null)
    if (span) out.push({ card: c, ...span, kind: c.type === 'milestone' ? 'milestone' : c.type === 'epic' ? 'epic' : 'task', given: Boolean(own(c)), done: isFinished(ydoc, c), parts: kids.length, partsDone: kids.filter((k) => isFinished(ydoc, k)).length })
  }
  return out.sort((a, b) => a.start.localeCompare(b.start) || a.end.localeCompare(b.end))
}

// What was left at the end of each day of a sprint: { unit, total, days:
// [{ day, left, ideal }] }; left is null for days to come. It counts what's
// in the sprint now (or was, when it was completed).
export function burndown (ydoc, sprint, today = dayOf()) {
  if (!isDay(sprint?.start) || !isDay(sprint?.end) || sprint.end < sprint.start) return null
  const cards = sprintCards(ydoc, sprint.id)
  const byPoints = cards.some((c) => points(c) > 0)
  const size = (c) => (byPoints ? points(c) : 1)
  const total = cards.reduce((n, c) => n + size(c), 0)
  const n = Math.min(daysBetween(sprint.start, sprint.end), 366)
  return {
    unit: byPoints ? $t('points') : $t('tasks'),
    total,
    days: Array.from({ length: n + 1 }, (_, i) => {
      const day = addDays(sprint.start, i)
      const left = day > today ? null : total - cards.filter((c) => isFinished(ydoc, c) && dayOf(c.finishedAt || 0) <= day).reduce((s, c) => s + size(c), 0)
      return { day, left, ideal: n ? total * (1 - i / n) : 0 }
    })
  }
}

// How much each completed sprint planned and finished, oldest first.
export function velocity (ydoc) {
  const done = readSprints(ydoc).filter((s) => s.state === 'closed').sort((a, b) => (a.completed || 0) - (b.completed || 0)).slice(-12)
  const byPoints = done.some((s) => s.points > 0)
  const sprints = done.map((s) => ({ name: s.name, planned: Number(byPoints ? s.plannedPoints : s.planned) || 0, finished: Number(byPoints ? s.points : s.finished) || 0 }))
  const last = sprints.slice(-3)
  return { unit: byPoints ? $t('points') : $t('tasks'), sprints, usual: last.length ? Math.round(last.reduce((n, s) => n + s.finished, 0) / last.length * 10) / 10 : null }
}

// Who has how much to do in each of the next n weeks: { unit, weeks: [{ from,
// to }], people: [{ id, weeks: [n], undated, tasks }], most }. id is null
// for what's nobody's. A task's work is spread over its working days that
// are still to come; one that's late is for this week.
export function workload (ydoc, { weeks: n = 4, today = dayOf() } = {}) {
  const cards = allCards(ydoc).filter((c) => isWork(c) && !isFinished(ydoc, c))
  const byPoints = cards.some((c) => points(c) > 0)
  const monday = addDays(today, -((weekday(today) + 6) % 7))
  const weeks = Array.from({ length: n }, (_, i) => ({ from: addDays(monday, 7 * i), to: addDays(monday, 7 * i + 6) }))
  const people = new Map()
  for (const c of cards) {
    const size = byPoints ? points(c) : 1
    const id = c.assignee || null
    if (!people.has(id)) people.set(id, { id, weeks: weeks.map(() => 0), undated: 0, tasks: 0 })
    const p = people.get(id)
    p.tasks++
    const [start, due] = [isDay(c.start) ? c.start : null, isDay(c.due) ? c.due : null]
    if (!start && !due) { p.undated += size; continue }
    const end = [due || start, today].sort()[1]
    const from = [start && start <= end ? start : end, today].sort()[1]
    const days = Array.from({ length: Math.min(daysBetween(from, end), 730) + 1 }, (_, i) => addDays(from, i))
    const working = days.filter((d) => weekday(d) % 6)
    const over = working.length ? working : days.slice(-1)
    for (const d of over) { const w = Math.floor(daysBetween(monday, d) / 7); if (w >= 0 && w < n) p.weeks[w] += size / over.length }
  }
  const all = [...people.values()].map((p) => ({ ...p, weeks: p.weeks.map((x) => Math.round(x * 10) / 10) }))
  return { unit: byPoints ? $t('points') : $t('tasks'), weeks, people: all, most: Math.max(0, ...all.filter((p) => p.id).flatMap((p) => p.weeks)) }
}

// Tasks added and finished in each of the last n weeks, and how long a task
// usually takes (the middle one, in days).
export function pace (ydoc, n = 12, now = Date.now()) {
  const cards = allCards(ydoc).filter(isWork)
  const WEEK = 7 * 864e5
  const weeks = Array.from({ length: n }, (_, i) => {
    const to = now - (n - 1 - i) * WEEK
    const within = (at) => at > to - WEEK && at <= to
    return { to, added: cards.filter((c) => within(c.created)).length, finished: cards.filter((c) => within(c.finishedAt)).length }
  })
  const took = cards.filter((c) => c.finishedAt > now - n * WEEK && c.created).map((c) => (c.finishedAt - c.created) / 864e5).sort((a, b) => a - b)
  return { weeks, days: took.length ? took[Math.floor((took.length - 1) / 2)] : null }
}
