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
//   ydoc.getMap('links')     id -> { from, to, type: blocks|relates|duplicates }
//   ydoc.getMap('workflow')  listId -> [listIds a card may move to], or
//                            nothing (anywhere)
//
// Lists are the issue's states (To do, In progress, Done...). Links are a
// map of their own so two people linking at once both land.
//
// Issue numbers: a new card takes the next number. Two people adding cards
// apart can take the same one; whoever's editing next renumbers the later
// card (by when it was made, then its id), the same way on every computer,
// so they agree without asking each other.

import * as Y from 'yjs'
import { allCards, readCard, readLists, updateCard, CARDS } from './model.js'
import { change } from './where.js'
import { readTypes } from './fields.js'
import { addDays, dayOf, DAY } from './days.js'

export const PROJECT = 'project'
export const SPRINTS = 'sprints'
export const LINKS = 'links'
export const WORKFLOW = 'workflow'
export const TYPES = ['task', 'bug', 'story', 'epic', 'milestone']
// Something to do, rather than an epic (what a set of tasks adds up to) or a
// milestone (a day by which): those two are planned around, not worked on.
export const isWork = (c) => c.type !== 'epic' && c.type !== 'milestone'
export const PRIORITIES = ['highest', 'high', 'medium', 'low', 'lowest']
export const LINK_TYPES = {
  blocks: ['blocks', 'is blocked by'],
  relates: ['relates to', 'relates to'],
  duplicates: ['duplicates', 'is duplicated by']
}
const KEY = /^[A-Z][A-Z0-9]{0,9}$/
const newId = () => Math.random().toString(36).slice(2, 8) + Math.random().toString(36).slice(2, 6)

// ---- the project and its keys ----------------------------------------------------

export const projectKey = (ydoc) => ydoc.getMap(PROJECT).get('key') || null

export function setProjectKey (ydoc, key) {
  const k = String(key || '').trim().toUpperCase()
  if (k && !KEY.test(k)) throw new Error('A key is a letter, then up to nine letters or digits (WEB, APP2).')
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

export const activeSprint = (ydoc) => readSprints(ydoc).find((s) => s.state === 'active') || null

export function addSprint (ydoc, { name = null, goal = '', start = null, end = null } = {}) {
  const id = newId()
  const n = readSprints(ydoc).length + 1
  change(ydoc, () => {
    const s = new Y.Map()
    ydoc.getMap(SPRINTS).set(id, s)
    s.set('name', name || `${projectKey(ydoc) || 'Sprint'}${projectKey(ydoc) ? ' Sprint' : ''} ${n}`)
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

// Starts a sprint (one at a time), from today for two weeks unless it has dates.
export function startSprint (ydoc, id, { start, end } = {}) {
  const s = ydoc.getMap(SPRINTS).get(id)
  if (!s) return
  const other = activeSprint(ydoc)
  if (other && other.id !== id) throw new Error(`“${other.name}” is still going. Complete it first.`)
  const from = start || s.get('start') || dayOf()
  const to = end || s.get('end') || addDays(from, 13)
  if (to < from) throw new Error('A sprint ends after it starts.')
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

// ---- links ----------------------------------------------------------------------

export function addLink (ydoc, from, to, type = 'relates') {
  if (from === to) throw new Error('An issue can’t link to itself.')
  if (!LINK_TYPES[type]) throw new Error('Unknown link.')
  if (!readCard(ydoc, from) || !readCard(ydoc, to)) throw new Error('That issue isn’t on this board.')
  const links = ydoc.getMap(LINKS)
  for (const l of links.values()) if (l.type === type && ((l.from === from && l.to === to) || (type === 'relates' && l.from === to && l.to === from))) return null
  const id = newId()
  links.set(id, { from, to, type })
  return id
}

export const removeLink = (ydoc, id) => ydoc.getMap(LINKS).delete(id)

// The links of an issue, from its side: [{ id, type, label, other }].
export function linksOf (ydoc, cardId) {
  const out = []
  for (const [id, l] of ydoc.getMap(LINKS).entries()) {
    if (!LINK_TYPES[l?.type]) continue
    const other = l.from === cardId ? l.to : l.to === cardId ? l.from : null
    if (!other || !readCard(ydoc, other)) continue
    out.push({ id, type: l.type, label: LINK_TYPES[l.type][l.from === cardId ? 0 : 1], other })
  }
  return out
}

// Whether an issue is waiting on another that isn't finished.
export function blockedBy (ydoc, cardId) {
  return linksOf(ydoc, cardId).filter((l) => l.label === 'is blocked by' && !isFinished(ydoc, readCard(ydoc, l.other))).map((l) => l.other)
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

// Sprint starts and ends, as days: [{ day, title, kind: 'sprint' }].
export function sprintDays (ydoc) {
  const out = []
  for (const s of readSprints(ydoc)) {
    if (s.state === 'closed') continue
    if (s.start) out.push({ day: s.start, title: `${s.name} starts`, kind: 'sprint' })
    if (s.end) out.push({ day: s.end, title: `${s.name} ends`, kind: 'sprint' })
  }
  return out
}

export { CARDS }
