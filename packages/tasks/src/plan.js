// A board over time: the timeline, and how sprints have gone. No DOM code.

import { $t } from '@commonplace/words'
import { allCards } from './model.js'
import { isFinished, isWork, readSprints, sprintCards } from './issues.js'
import { addDays, dayOf, daysBetween, isDay } from './days.js'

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
