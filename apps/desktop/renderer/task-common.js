// What every view of tasks (board, backlog, table, timeline, panel) shares:
// how types, priorities and people look, and moving a task along.

import { readLists, allCards, readCard, moveCard } from '@commonplace/tasks/model'
import { projectKey, issueKey, canMove, nextStates, isWork, isFinished, activeSprints } from '@commonplace/tasks/issues'
import { readTypes } from '@commonplace/tasks/fields'
import { labelsOf, stepsOf } from '@commonplace/tasks/parts'
import { roomsOf } from '@commonplace/projects/model'
import { matches } from '@commonplace/tasks/views'
import { dayOf } from '@commonplace/tasks/days'
import { el, toast } from './ui.js'
import { state } from './state.js'
import { knownPerson } from './people.js'
import { dayName } from './work-view.js'
import { waitMark } from './task-links.js'

// Marks have a shape as well as a colour.
const TYPE_MARK = { task: ['✓', 'Task'], bug: ['●', 'Bug'], story: ['▮', 'Story'], epic: ['◆', 'Epic'], milestone: ['⚑', 'Milestone'] }
export const PRIORITY_MARK = { highest: ['⇈', 'Highest'], high: ['↑', 'High'], medium: ['=', 'Medium'], low: ['↓', 'Low'], lowest: ['⇊', 'Lowest'] }

// The types a task can be: [{ id, name, mark, color }].
export const typesOf = (ydoc) => [
  ...Object.entries(TYPE_MARK).map(([id, [mark, name]]) => ({ id, name, mark, color: null })),
  ...readTypes(ydoc).map((t) => ({ ...t, mark: t.name[0].toUpperCase() }))
]
export const typeOf = (ydoc, c) => { const all = typesOf(ydoc); return all.find((t) => t.id === c.type) || all[0] }
// (Only on what isn't an ordinary task, or every one of them has it.)
export function typeMark (ydoc, c) {
  const t = typeOf(ydoc, c)
  if (t.id === 'task') return ''
  return el('span', { class: `issue-type type-${t.color ? 'own' : t.id}`, style: t.color ? `background:${t.color}` : null, title: t.name, 'aria-label': t.name }, t.mark)
}

export const initials = (name) => String(name || '?').split(/\s+/).map((w) => w[0]).join('').slice(0, 2).toUpperCase()
// What a drawing asks for again and again (once per card), worked out once
// for it: v.known starts afresh with each (tasks-view.js, render).
const once = (v, name, fn) => { const known = v.known ||= {}; if (!(name in known)) known[name] = fn(); return known[name] }

// Every task, by list and then in order.
export const allCardsOf = (v) => once(v, 'cards', () => {
  const lists = readLists(v.ydoc)
  const place = new Map(lists.map((l, i) => [l.id, i]))
  return allCards(v.ydoc).sort((a, b) => (place.get(a.list) ?? 0) - (place.get(b.list) ?? 0) || a.pos - b.pos || (a.id < b.id ? -1 : 1))
})
export const cardsOf = (v, listId) => (once(v, 'byList', () => {
  const lists = readLists(v.ydoc)
  const by = new Map(lists.map((l) => [l.id, []]))
  for (const c of allCardsOf(v)) (by.get(c.list) || by.get(lists[0]?.id))?.push(c)
  return by
}).get(listId) || [])
const partsIn = (v, id) => once(v, 'parts', () => { const by = new Map(); for (const c of allCardsOf(v)) if (c.parent) by.set(c.parent, [...(by.get(c.parent) || []), c]); return by }).get(id) || []

// A long list, as far as anyone's likely to look: the first MANY, and a
// button for more. key: what tells this list from the others on screen.
const MANY = 100
export function some (v, key, cards, draw) {
  const more = (v.further ||= {})[key] || 0
  const shown = cards.slice(0, MANY + more)
  const left = cards.length - shown.length
  return [...shown.map(draw), left > 0 ? el('button', { type: 'button', class: 'add-card show-more', onclick: () => { v.further[key] = more + MANY * 3; v.render() } }, `Show more (${left.toLocaleString()} left)`) : null].filter(Boolean)
}
export const listOf = (v, c) => { const lists = readLists(v.ydoc); return lists.find((l) => l.id === c.list) || lists[0] }
// A board that plans: tasks have numbers, types, points and epics.
export const planned = (v) => Boolean(projectKey(v.ydoc))

// Whether the project plans in sprints (its Sprints room, project-rooms.js).
export const sprintsOn = (v) => roomsOf(v.ydoc).sprints

export function members (v) {
  const f = state.files.find((x) => x.docId === v.o.docId)
  const list = f?.members?.length ? f.members : [{ userId: state.me.userId, name: state.me.name }]
  return list.filter((m) => m.role !== 'respondent')
}

// Everyone on the board, and anyone given a task here from your contacts
// before they joined (named as your contacts have them).
export const memberNames = (v) => once(v, 'names', () => {
  const out = Object.fromEntries(members(v).map((m) => [m.userId, m.userId === state.me.userId ? state.me.name : m.name]))
  for (const c of allCardsOf(v)) {
    if (c.assignee && !out[c.assignee]) { const k = knownPerson(c.assignee); if (k) out[c.assignee] = k.name || k.person.name || 'Someone' }
  }
  return out
})

// Whether a task is among those the margin and the filter narrowed to.
export const picked = (v, c) => matches(c, v.only, once(v, 'narrowing', () => {
  const running = new Set(activeSprints(v.ydoc).map((s) => s.id))
  return { me: state.me.userId, today: dayOf(), key: (x) => issueKey(v.ydoc, x), finished: (x) => isFinished(v.ydoc, x), running: (x) => running.has(x.sprint) }
}))

// Moves a task to a list if the workflow lets it go there.
export function moveChecked (v, id, listId, before = null) {
  const c = readCard(v.ydoc, id)
  if (c && !canMove(v.ydoc, c.list, listId)) {
    const lists = readLists(v.ydoc)
    const name = (lid) => lists.find((l) => l.id === lid)?.name || 'that list'
    const next = nextStates(v.ydoc, c.list) || []
    toast(next.length ? `From “${name(c.list)}” it can go to ${next.map((n) => `“${name(n)}”`).join(' or ')}.` : `Nothing can follow “${name(c.list)}”.`)
    return false
  }
  moveCard(v.ydoc, id, listId, before)
  return true
}

const chip = (cls, title, ...body) => el('span', { class: `chip ${cls}`, title }, ...body)
export const priorityChip = (c) => (PRIORITY_MARK[c.priority] ? chip(`priority p-${c.priority}`, `${PRIORITY_MARK[c.priority][1]} priority`, PRIORITY_MARK[c.priority][0]) : null)
export const dueChip = (c) => (c.due ? chip(`due${!c.done && c.due < dayOf() ? ' late' : c.due === dayOf() ? ' today' : ''}`, 'Due', dayName(c.due)) : null)
export const whoChip = (v, c) => { const name = c.assignee && (memberNames(v)[c.assignee] || 'Someone'); return name ? chip('who', `Assigned to ${name}`, initials(name)) : null }
export const epicChip = (v, c) => { const e = c.epic && readCard(v.ydoc, c.epic); return e ? chip('epic', `Epic: ${e.title}`, e.title.length > 18 ? `${e.title.slice(0, 17)}…` : e.title) : null }

// Everything worth seeing on a card without opening it.
export function chips (v, c) {
  const steps = stepsOf(c)
  const parts = partsIn(v, c.id)
  const parent = c.parent && readCard(v.ydoc, c.parent)
  const mark = waitMark(v.ydoc, c)
  const out = [
    dueChip(c),
    priorityChip(c),
    c.estimate != null ? chip('points', `${c.estimate} point${c.estimate === 1 ? '' : 's'}`, String(c.estimate)) : null,
    epicChip(v, c),
    parent ? chip('part', `Part of ${parent.title}`, `↳ ${parent.title.slice(0, 18)}`) : null,
    ...labelsOf(c).map((l) => chip('label', 'Label', l)),
    steps.length ? chip('steps', 'Checklist', `☑ ${steps.filter((s) => s.done).length}/${steps.length}`) : null,
    parts.length ? chip('steps', 'Tasks in it', `↳ ${parts.filter((p) => p.done).length}/${parts.length}`) : null,
    c.repeat ? chip('', 'Comes round again', '↻') : null,
    c.notes ? chip('', 'Has notes', '≡') : null,
    c.talk ? chip('steps', `${c.talk} comment${c.talk === 1 ? '' : 's'}`, `❝ ${c.talk}`) : null,
    mark ? chip(...mark) : null,
    whoChip(v, c)
  ].filter(Boolean)
  return out.length ? el('div', { class: 'task-meta' }, ...out) : null
}

export { isWork, dayName }
