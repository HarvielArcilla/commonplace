// What's to do on a board, for places outside it (a project, My work, the
// summary of a Drive). The Drive keeps this beside a closed board, so
// asking doesn't open it.

import { allCards, readLists } from './model.js'
import { activeSprint, blockedBy, epics, isFinished, isWork, issueKey, sprintTotals, LINKS, PRIORITIES } from './issues.js'

const MOST = 300
const YEAR = 366 * 864e5

const urgency = (c) => { const i = PRIORITIES.indexOf(c.priority); return i < 0 ? 2.5 : i }
// Soonest first, what has no date last; then by priority.
export const bySoonest = (a, b) => (a.due || '9').localeCompare(b.due || '9') || urgency(a) - urgency(b) || (a.id < b.id ? -1 : 1)

// { total, done, open: [{ id, key, title, due, assignee, priority, waits }],
//   finished: [{ id, key, title, assignee, at }], sprint,
//   epics: [{ id, title, total, done, due }], milestones: [{ id, title, due }] }
export function work (ydoc, now = Date.now()) {
  const all = allCards(ydoc)
  const cards = all.filter(isWork)
  const linked = ydoc.getMap(LINKS).size > 0
  const isDone = new Set(cards.filter((c) => isFinished(ydoc, c)).map((c) => c.id))
  const brief = (c) => ({ id: c.id, key: issueKey(ydoc, c), title: String(c.title || 'Untitled task').slice(0, 300), assignee: c.assignee || null })
  const sprint = activeSprint(ydoc)
  return {
    total: cards.length,
    done: isDone.size,
    open: cards.filter((c) => !isDone.has(c.id)).sort(bySoonest).slice(0, MOST).map((c) => ({ ...brief(c), due: c.due || null, priority: c.priority || null, waits: linked && blockedBy(ydoc, c.id).length > 0 })),
    finished: cards.filter((c) => isDone.has(c.id) && c.finishedAt > now - YEAR).sort((a, b) => b.finishedAt - a.finishedAt).slice(0, MOST).map((c) => ({ ...brief(c), at: c.finishedAt })),
    sprint: sprint ? { name: sprint.name, end: sprint.end, ...sprintTotals(ydoc, sprint.id) } : null,
    epics: epics(ydoc).filter((e) => !isFinished(ydoc, e)).slice(0, 50).map((e) => { const parts = cards.filter((c) => c.epic === e.id); return { id: e.id, title: String(e.title || 'Untitled epic').slice(0, 300), total: parts.length, done: parts.filter((c) => isDone.has(c.id)).length, due: e.due || null } }),
    milestones: all.filter((c) => c.type === 'milestone' && c.due && !isFinished(ydoc, c)).sort(bySoonest).slice(0, 20).map((c) => ({ id: c.id, title: String(c.title || 'Untitled milestone').slice(0, 300), due: c.due })),
    lists: readLists(ydoc).length
  }
}
