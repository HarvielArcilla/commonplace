// What every view of tasks (board, backlog, table, timeline, panel) shares:
// how types, priorities and people look, and moving a task along.

import { $t, listed, locale } from '@commonplace/words'
import { readLists, allCards, readCard, moveCard } from '@commonplace/tasks/model'
import { projectKey, issueKey, canMove, nextStates, isWork, isFinished, activeSprints } from '@commonplace/tasks/issues'
import { readTypes } from '@commonplace/tasks/fields'
import { stepsOf } from '@commonplace/tasks/parts'
import { timesOf } from '@commonplace/tasks/time'
import { roomsOf } from '@commonplace/projects/model'
import { HOW } from '@commonplace/tasks/story'
import { matches } from '@commonplace/tasks/views'
import { dayOf } from '@commonplace/tasks/days'
import { el, toast } from './ui.js'
import { state } from './state.js'
import { knownPerson } from './people.js'
import { dayName } from './work-view.js'
import { waitMark } from './task-links.js'

// Marks have a shape as well as a colour.
const TYPE_MARK = { task: ['✓', $t('Task')], bug: ['●', $t('Bug')], story: ['▮', $t('Story')], epic: ['◆', $t('Epic')], milestone: ['⚑', $t('Milestone')] }
export const PRIORITY_MARK = { highest: ['⇈', $t('Highest')], high: ['↑', $t('High')], medium: ['=', $t('Medium')], low: ['↓', $t('Low')], lowest: ['⇊', $t('Lowest')] }

// The types a task can be: [{ id, name, mark, color }].
export const typesOf = (ydoc) => [
  ...Object.entries(TYPE_MARK).map(([id, [mark, name]]) => ({ id, name, mark, color: null })),
  ...readTypes(ydoc).map((t) => ({ ...t, mark: t.name[0].toUpperCase() }))
]
// The kinds of thing to do: labels, more than anything, all worked on the
// same way. An epic holds tasks and a milestone is a day, so those are made
// for themselves, not chosen among these.
export const kindsOf = (ydoc) => typesOf(ydoc).filter(isWorkType)
const isWorkType = (t) => isWork({ type: t.id })
export const typeOf = (ydoc, c) => { const all = typesOf(ydoc); return all.find((t) => t.id === c.type) || all[0] }
// (Only on what's not simply something to do, or every one of them has it.)
export function typeMark (ydoc, c) {
  const t = typeOf(ydoc, c)
  if (t.id === 'task' || t.id === 'story') return ''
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
  return [...shown.map(draw), left > 0 ? el('button', { type: 'button', class: 'add-card show-more', onclick: () => { v.further[key] = more + MANY * 3; v.render() } }, $t('Show more ({left} left)', { left: left.toLocaleString(locale()) })) : null].filter(Boolean)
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
    for (const id of [c.assignee, ...timesOf(c).map((t) => t.by)]) if (id && !out[id]) { const k = knownPerson(id); if (k) out[id] = k.name || k.person.name || $t('Someone') }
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
    const name = (lid) => lists.find((l) => l.id === lid)?.name || $t('that list')
    const next = nextStates(v.ydoc, c.list) || []
    toast(next.length ? $t('Tasks in “{name}” can move only to {lists}.', { name: name(c.list), lists: listed(next.map((n) => `“${name(n)}”`), 'disjunction') }) : $t('Tasks in “{name}” can’t be moved.', { name: name(c.list) }))
    return false
  }
  moveCard(v.ydoc, id, listId, before)
  return true
}

const chip = (cls, title, ...body) => el('span', { class: `chip ${cls}`, title }, ...body)
export const priorityChip = (c) => (PRIORITY_MARK[c.priority] ? chip(`priority p-${c.priority}`, `${PRIORITY_MARK[c.priority][1]} priority`, PRIORITY_MARK[c.priority][0]) : null)
export const dueChip = (c) => (c.due ? chip(!c.done && c.due < dayOf() ? 'due late' : c.due === dayOf() ? 'due today' : 'due', $t('Due'), dayName(c.due)) : null)
export const whoChip = (v, c) => { const name = c.assignee && (memberNames(v)[c.assignee] || $t('Someone')); return name ? chip('who', $t('Assigned to {name}', { name }), initials(name)) : null }
export const epicChip = (v, c) => { const e = c.epic && readCard(v.ydoc, c.epic); return e ? chip('epic', $t('Epic: {title}', { title: e.title }), e.title.length > 18 ? `${e.title.slice(0, 17)}…` : e.title) : null }

// One line about a task, for its card: its number and when it's due, whose
// it is, and only what someone should notice (that it's a bug, late, waiting).
export function briefly (v, c) {
  const inside = partsIn(v, c.id)
  const steps = [...stepsOf(c), ...inside]
  const kind = typeOf(v.ydoc, c)
  const mark = waitMark(v.ydoc, c)
  const words = [
    ['task', 'story'].includes(kind.id) ? null : el('span', { class: `brief-kind${kind.id === 'bug' ? ' bug' : ''}`, style: kind.color ? `color:${kind.color}` : null }, kind.name),
    issueKey(v.ydoc, c) && el('span', {}, issueKey(v.ydoc, c)),
    c.due ? el('span', { class: !c.done && c.due < dayOf() ? 'late' : null, title: $t('Due') }, dayName(c.due)) : null,
    steps.length ? el('span', { title: $t('Progress of its tasks') }, $t('{filterCount} of {stepsCount}', { filterCount: steps.filter((s) => s.done).length, stepsCount: steps.length })) : null
  ].filter(Boolean)
  const notice = isFinished(v.ydoc, c) ? [] : [
    ['highest', 'high'].includes(c.priority) ? el('span', { class: 'brief-flag', title: $t('Priority') }, PRIORITY_MARK[c.priority].join(' ')) : null,
    c.how && c.how.is !== 'good' ? el('span', { class: `how how-${c.how.is}`, title: c.how.text }, HOW[c.how.is]) : null,
    mark ? el('span', { class: `brief-flag ${mark[0]}`, title: mark[1] }, mark[2]) : null
  ].filter(Boolean)
  const who = whoChip(v, c)
  if (!words.length && !notice.length && !who) return null
  return el('div', { class: 'brief' }, el('p', { class: 'brief-words' }, ...words), ...notice, who)
}

export { isWork, dayName }
