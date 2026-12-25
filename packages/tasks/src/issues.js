// Issues and sprints, on top of tasks (model.js). No DOM code.
//
//   ydoc.getMap('project')   { key: 'WEB' }   (no key: a plain board)
//   cards (model.js) also carry:
//     num       the number in the issue's key (WEB-142)
//     type      'task' | 'bug' | 'story' | 'epic' | 'milestone', or one of
//               the board's own (fields.js)
//     priority  'highest' | 'high' | 'medium' | 'low' | 'lowest' | null
//     estimate  story points, a number, or null
//     epic      the id of the epic it belongs to, or null
//     sprint    the id of its sprint, or null (the backlog)
//     rank      a number ordering the backlog and each sprint
//   ydoc.getMap('sprints')   id -> Y.Map { name, goal, start, end
//                              ('YYYY-MM-DD'), state: future|active|closed,
//                              created }
//   ydoc.getMap('workflow')  listId -> [listIds a card may move to], or
//                            nothing (anywhere)
//
// Lists are the issue's states (To do, In progress, Done...).
//
// Issue numbers: a new card takes the next number. Two people adding cards
// apart can take the same one; whoever's editing next renumbers the later
// card (by when it was made, then its id), the same way on every computer,
// so they agree without asking each other.

import { $t } from '@commonplace/words'
import { newId } from '@commonplace/core/ids'
import * as Y from 'yjs'
import { allCards, readCard, readLists, updateCard, CARDS } from './model.js'
import { change } from './where.js'
import { readTypes } from './fields.js'
import { addDays, dayOf, daysBetween, DAY } from './days.js'

export const PROJECT = 'project'
export const SPRINTS = 'sprints'
export const WORKFLOW = 'workflow'
export const TYPES = ['task', 'bug', 'story', 'epic', 'milestone']
// Something to do, rather than an epic (what a set of tasks adds up to) or a
// milestone (a day by which): those two are planned around, not worked on.
export const isWork = (c) => c.type !== 'epic' && c.type !== 'milestone'
export const PRIORITIES = ['highest', 'high', 'medium', 'low', 'lowest']
const KEY = /^[A-Z][A-Z0-9]{0,9}$/

// ---- the project and its keys ----------------------------------------------------

export const projectKey = (ydoc) => ydoc.getMap(PROJECT).get('key') || null

export function setProjectKey (ydoc, key) {
  const k = String(key || '').trim().toUpperCase()
  if (k && !KEY.test(k)) throw new Error($t('A prefix starts with a letter, followed by up to nine letters or digits (WEB, APP2).'))
  change(ydoc, () => {
    if (k) ydoc.getMap(PROJECT).set('key', k)
    else ydoc.getMap(PROJECT).delete('key')
    numberAll(ydoc)
  })
}

export const issueKey = (ydoc, c) => (projectKey(ydoc) && c?.num ? `${projectKey(ydoc)}-${c.num}` : null)

export function findByKey (ydoc, text) {
  const m = /^([A-Z][A-Z0-9]*)-(\d+)$/i.exec(String(text || '').trim())
  if (!m || m[1].toUpperCase() !== projectKey(ydoc)) return null
  return allCards(ydoc).find((c) => c.num === Number(m[2])) || null
}

const maxNum = (cards) => cards.reduce((m, c) => Math.max(m, Number(c.num) || 0), 0)

// Numbers cards that have none, and renumbers clashes (see the top).
// Returns how many it changed.
export function numberAll (ydoc) {
  const cards = allCards(ydoc).sort((a, b) => (a.created || 0) - (b.created || 0) || (a.id < b.id ? -1 : 1))
  let next = maxNum(cards)
  const seen = new Set()
  let changed = 0
  change(ydoc, () => {
    for (const c of cards) {
      if (c.num && !seen.has(c.num)) { seen.add(c.num); continue }
      updateCard(ydoc, c.id, { num: ++next })
      seen.add(next)
      changed++
    }
  })
  return changed
}

// Fields a new card gets (model.js's addCard calls this).
export function newCardFields (ydoc) {
  const cards = allCards(ydoc)
  return { num: maxNum(cards) + 1, type: 'task', priority: null, estimate: null, epic: null, sprint: null, rank: cards.reduce((m, c) => Math.max(m, Number(c.rank) || 0), 0) + 1 }
}

export function setIssueFields (ydoc, id, patch) {
  const clean = {}
  if ('type' in patch) clean.type = TYPES.includes(patch.type) || readTypes(ydoc).some((t) => t.id === patch.type) ? patch.type : 'task'
  if ('priority' in patch) clean.priority = PRIORITIES.includes(patch.priority) ? patch.priority : null
  if ('estimate' in patch) {
    const n = patch.estimate === '' || patch.estimate == null ? null : Number(patch.estimate)
    clean.estimate = Number.isFinite(n) && n >= 0 ? Math.round(n * 10) / 10 : null
  }
  if ('epic' in patch) {
    const epic = patch.epic && readCard(ydoc, patch.epic)
    clean.epic = epic?.type === 'epic' && epic.id !== id ? epic.id : null
  }
  updateCard(ydoc, id, clean)
}

// ---- epics ----------------------------------------------------------------------

export const epics = (ydoc) => allCards(ydoc).filter((c) => c.type === 'epic').sort(byRank)

export function epicProgress (ydoc, epicId) {
  const parts = allCards(ydoc).filter((c) => c.epic === epicId)
  return { total: parts.length, done: parts.filter((c) => isFinished(ydoc, c)).length }
}

// Done: ticked, or in the last list (the workflow's end).
export function isFinished (ydoc, c) {
  const lists = readLists(ydoc)
  return Boolean(c.done) || (lists.length > 1 && c.list === lists[lists.length - 1].id)
}

// ---- sprints --------------------------------------------------------------------

const byRank = (a, b) => (Number(a.rank) || 0) - (Number(b.rank) || 0) || (a.id < b.id ? -1 : 1)

export function readSprints (ydoc) {
  const order = { active: 0, future: 1, closed: 2 }
  return [...ydoc.getMap(SPRINTS).entries()]
    .filter(([, s]) => s instanceof Y.Map)
    .map(([id, s]) => ({ id, ...s.toJSON() }))
    .sort((a, b) => order[a.state] - order[b.state] || (a.start || '').localeCompare(b.start || '') || (a.created || 0) - (b.created || 0))
}

// The ones going now: two teams in one project can each have theirs.
export const activeSprints = (ydoc) => readSprints(ydoc).filter((s) => s.state === 'active')

export function addSprint (ydoc, { name = null, goal = '', start = null, end = null } = {}) {
  const id = newId()
  const n = readSprints(ydoc).length + 1
  change(ydoc, () => {
    const s = new Y.Map()
    ydoc.getMap(SPRINTS).set(id, s)
    s.set('name', name || $t('{projectKey}{hasProjectKey, select, true { Sprint} other {}} {n}', { projectKey: projectKey(ydoc) || $t('Sprint'), hasProjectKey: Boolean(projectKey(ydoc)), n }))
    s.set('goal', goal)
    s.set('start', DAY.test(start || '') ? start : null)
    s.set('end', DAY.test(end || '') ? end : null)
    s.set('state', 'future')
    s.set('created', Date.now())
  })
  return id
}

export function updateSprint (ydoc, id, patch) {
  const s = ydoc.getMap(SPRINTS).get(id)
  if (!s) return
  change(ydoc, () => {
    if ('name' in patch) s.set('name', String(patch.name || '').slice(0, 120) || s.get('name'))
    if ('goal' in patch) s.set('goal', String(patch.goal || '').slice(0, 1000))
    for (const k of ['start', 'end']) if (k in patch) s.set(k, DAY.test(patch[k] || '') ? patch[k] : null)
  })
}

// Starts a sprint, from today for two weeks unless it has dates.
export function startSprint (ydoc, id, { start, end } = {}) {
  const s = ydoc.getMap(SPRINTS).get(id)
  if (!s) return
  const from = start || s.get('start') || dayOf()
  const to = end || s.get('end') || addDays(from, 13)
  if (to < from) throw new Error($t('The end date must be after the start date.'))
  change(ydoc, () => { s.set('start', from); s.set('end', to); s.set('state', 'active') })
}

// Completes a sprint. What isn't finished moves to `moveTo` (another sprint)
// or the backlog (null). Returns { finished, moved }.
export function completeSprint (ydoc, id, { moveTo = null } = {}) {
  const s = ydoc.getMap(SPRINTS).get(id)
  if (!s) return { finished: 0, moved: 0 }
  const cards = sprintCards(ydoc, id)
  const open = cards.filter((c) => !isFinished(ydoc, c))
  const target = moveTo && ydoc.getMap(SPRINTS).get(moveTo)?.get('state') !== 'closed' ? moveTo : null
  change(ydoc, () => {
    s.set('state', 'closed')
    s.set('completed', Date.now())
    s.set('planned', cards.length)
    s.set('plannedPoints', cards.reduce((n, c) => n + (Number(c.estimate) || 0), 0))
    s.set('finished', cards.length - open.length)
    s.set('points', cards.filter((c) => isFinished(ydoc, c)).reduce((n, c) => n + (Number(c.estimate) || 0), 0))
    for (const c of open) updateCard(ydoc, c.id, { sprint: target })
  })
  return { finished: cards.length - open.length, moved: open.length }
}

// Ends a sprint and goes on to the next, as teams mostly do: what isn't
// finished moves to `to` (a planned sprint, 'new' for one made now, or null
// for the backlog), and with `start` that one begins today, as long as the
// last. Returns { finished, moved, next }.
export function nextSprint (ydoc, id, { to = 'new', start = true } = {}) {
  const last = readSprints(ydoc).find((s) => s.id === id)
  if (!last) return { finished: 0, moved: 0, next: null }
  const next = to === 'new' ? addSprint(ydoc, { name: nameAfter(last.name, readSprints(ydoc).map((s) => s.name)) }) : to
  const done = completeSprint(ydoc, id, { moveTo: next })
  const planned = next && readSprints(ydoc).find((s) => s.id === next)
  if (start && planned) {
    const days = last.start && last.end ? daysBetween(last.start, last.end) : 13
    const from = dayOf()
    startSprint(ydoc, next, { start: from, end: planned.end && planned.end > from ? planned.end : addDays(from, days) })
  }
  return { ...done, next: next || null }
}

// "Sprint 4" -> "Sprint 5"; a name without a number gets the usual one.
function nameAfter (name, taken) {
  const m = /^(.*?)(\d+)$/.exec(name || '')
  if (!m) return null
  let n = Number(m[2]) + 1
  while (taken.includes(m[1] + n)) n++
  return m[1] + n
}

// Deleting a sprint puts its cards back in the backlog.
export function deleteSprint (ydoc, id) {
  change(ydoc, () => {
    for (const c of sprintCards(ydoc, id)) updateCard(ydoc, c.id, { sprint: null })
    ydoc.getMap(SPRINTS).delete(id)
  })
}

// A sprint's cards (or the backlog's, for null), in rank order. Cards in a
// sprint that's gone count as the backlog's.
export function sprintCards (ydoc, sprintId) {
  const sprints = ydoc.getMap(SPRINTS)
  const home = (c) => (c.sprint && sprints.has(c.sprint) ? c.sprint : null)
  return allCards(ydoc).filter((c) => home(c) === sprintId && isWork(c)).sort(byRank)
}

// Moves a card to a sprint (or the backlog), before `beforeId` or last.
export function moveToSprint (ydoc, id, sprintId, beforeId = null) {
  const others = sprintCards(ydoc, sprintId).filter((c) => c.id !== id)
  const i = beforeId ? others.findIndex((c) => c.id === beforeId) : -1
  let rank
  if (!others.length) rank = 1
  else if (i < 0) rank = (Number(others[others.length - 1].rank) || 0) + 1
  else if (i === 0) rank = (Number(others[0].rank) || 0) - 1
  else rank = ((Number(others[i - 1].rank) || 0) + (Number(others[i].rank) || 0)) / 2
  updateCard(ydoc, id, { sprint: sprintId, rank })
}

export function sprintTotals (ydoc, sprintId) {
  const cards = sprintCards(ydoc, sprintId)
  const done = cards.filter((c) => isFinished(ydoc, c))
  const points = (list) => list.reduce((n, c) => n + (Number(c.estimate) || 0), 0)
  return { cards: cards.length, done: done.length, points: points(cards), donePoints: points(done) }
}

// ---- workflow -------------------------------------------------------------------

// Which lists a card in `listId` may move to (null: any).
export function nextStates (ydoc, listId) {
  const next = ydoc.getMap(WORKFLOW).get(listId)
  return Array.isArray(next) ? next : null
}

export function setNextStates (ydoc, listId, ids) {
  if (!ids) ydoc.getMap(WORKFLOW).delete(listId)
  else ydoc.getMap(WORKFLOW).set(listId, [...new Set(ids.filter((x) => x !== listId))])
}

export function canMove (ydoc, fromList, toList) {
  if (!fromList || fromList === toList) return true
  const next = nextStates(ydoc, fromList)
  return !next || next.includes(toList)
}

// ---- for commonCalendar ------------------------------------------------------------

export { CARDS }
