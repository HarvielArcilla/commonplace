// A task list (part of commonProjects): what commonDrive needs to create,
// preview, merge and restore one. Its views live in the desktop app.

import * as Y from 'yjs'
import { initTasks, preview, thumbnail, allCards, readLists, LISTS, LIST_DATA, CARDS } from './model.js'
import { cardMap } from './where.js'
import { PROJECT, SPRINTS, LINKS, WORKFLOW } from './issues.js'
import { FIELDS, TYPES_MAP } from './fields.js'
import { VIEWS } from './views.js'
import { work } from './work.js'
import { taskTemplates } from './templates.js'
import { chosenVersions } from '@commonplace/core/container'

// Conflict units: each card (everything but its exact place in the list and when it was finished),
// each list's name.
function units (ydoc) {
  const out = new Map()
  for (const c of allCards(ydoc)) {
    const { id, pos, finishedAt, next, ...props } = c
    out.set(`card|${id}`, { kind: 'card', sig: JSON.stringify(props), text: [c.title || 'Untitled task', c.notes].filter(Boolean).join('\n'), props: c, prev: null })
  }
  for (const l of readLists(ydoc)) out.set(`list|${l.id}`, { kind: 'list', sig: l.name, text: l.name, prev: null })
  return out
}

const snapshotUnit = (u) => (u?.props ? JSON.stringify(u.props) : null)

// The owner's decision: one version of a card (or list name).
// 'both' keeps the first and adds the second as another card.
function resolve (ydoc, rec, choice) {
  if (choice === 'current') return
  const present = chosenVersions(rec, choice)
  const [kind, id] = rec.unit.split('|')
  if (kind === 'list') { if (present.length) ydoc.getMap(LIST_DATA).get(id)?.set('name', present.map((v) => v.text).join(' / ')); return }
  const cards = cardMap(ydoc)
  if (!present.length) { cards.delete(id); return }
  present.forEach((v, n) => {
    const { id: _old, ...props } = JSON.parse(v.snapshot)
    const c = new Y.Map()
    cards.set(n === 0 ? id : `${id}-${n}`, c)
    for (const [k, val] of Object.entries(props)) c.set(k, n && k === 'pos' ? val + 0.5 : val) // the copy goes just below
  })
}

export const TASK_ROOTS = [{ name: LISTS, type: 'array' }, ...[LIST_DATA, CARDS, PROJECT, SPRINTS, LINKS, WORKFLOW, FIELDS, TYPES_MAP, VIEWS].map((name) => ({ name, type: 'map' }))]

export { taskApp } from './file.js'

export const tasksApp = {
  type: 'tasks',
  kind: 'tasks',
  name: 'Task list',
  description: 'Things to do, on their own: a small list that doesn’t need a project around it. Exports .csv and Markdown.',
  schemaVersion: 1,
  exports: ['csv', 'md'],
  initContent (ydoc) { initTasks(ydoc) },
  preview,
  thumbnail,
  work,
  units,
  resolve,
  snapshotUnit,
  templates: taskTemplates,
  history: { roots: TASK_ROOTS }
}

export default tasksApp
