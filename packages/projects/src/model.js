// commonProjects data model, on top of the file's Y.Doc. No DOM code.
//
//   ydoc.getMap('plan')    { goal: text, status, due: 'YYYY-MM-DD' or null,
//                            doneAt: ms or null, since: when it was made }
//   ydoc.getMap('linked')  docId -> { by: userId, at: ms }
//   ydoc.getMap('given')   "<docId>/<userId>" -> an invite to that file,
//                          sealed so only that person can read it
//   and how its work is arranged: lists, sprints, fields and types, as a
//   task list keeps them (@commonplace/tasks/model). Its tasks are files of
//   their own, in its folder (@commonplace/tasks/file).
//
// The folder a project's file is in is the project (drive/parts/projects.js):
// what's in the folder is in the project, and who has the folder has it all.
// Links are for what's kept elsewhere: linking moves nothing and gives nobody
// access (people see that something's linked, and who by, but open only what
// they've been given). Whoever may share a linked file can give it to the
// project's people from here; they choose to take it.

import * as Y from 'yjs'
import { addList, initTasks, readLists, allCards, updateCard, LISTS } from '@commonplace/tasks/model'
import { cardMap, change } from '@commonplace/tasks/where'
import { numberAll, setProjectKey, SPRINTS, LINKS } from '@commonplace/tasks/issues'
import { VIEWS } from '@commonplace/tasks/views'
import { FIELDS, TYPES_MAP } from '@commonplace/tasks/fields'
import { isDay } from '@commonplace/tasks/days'

export const PLAN = 'plan'
export const LINKED = 'linked'
export const GIVEN = 'given'
export const STATUSES = { planned: 'Planned', active: 'Going', paused: 'On hold', done: 'Done' }
const DOC = /^[0-9a-f]{32}$/
const MAX_LINKS = 500

// "Spring launch" -> SL, "Website" -> WEB: what its tasks' numbers start with.
export function keyFor (title) {
  const words = String(title || '').normalize('NFD').replace(/\p{M}/gu, '').toUpperCase().match(/[A-Z0-9]+/g) || []
  const key = (words.length > 1 ? words.map((w) => w[0]).join('') : (words[0] || '').slice(0, 3)).slice(0, 4)
  return /^[A-Z]/.test(key) ? key : 'P'
}

export function initProject (ydoc, title = '', now = Date.now()) {
  ydoc.transact(() => {
    ydoc.getMap(PLAN).set('status', 'active')
    ydoc.getMap(PLAN).set('since', now)
    initTasks(ydoc)
    setProjectKey(ydoc, keyFor(title))
  })
}

export function readProject (ydoc) {
  const p = ydoc.getMap(PLAN)
  const status = p.get('status') in STATUSES ? p.get('status') : 'active'
  return {
    goal: String(p.get('goal') || '').slice(0, 4000),
    status,
    due: isDay(p.get('due')) ? p.get('due') : null,
    doneAt: status === 'done' && Number.isFinite(p.get('doneAt')) ? p.get('doneAt') : null,
    since: Number(p.get('since')) || 0,
    linked: [...ydoc.getMap(LINKED)]
      .filter(([id, l]) => DOC.test(id) && l && typeof l === 'object')
      .map(([id, l]) => ({ id, by: typeof l.by === 'string' ? l.by : null, at: Number(l.at) || 0 }))
      .sort((a, b) => a.at - b.at || (a.id < b.id ? -1 : 1))
      .slice(0, MAX_LINKS)
  }
}

export function setPlan (ydoc, patch, now = Date.now()) {
  const p = ydoc.getMap(PLAN)
  ydoc.transact(() => {
    if ('goal' in patch) p.set('goal', String(patch.goal || '').slice(0, 4000))
    if ('due' in patch) p.set('due', isDay(patch.due) ? patch.due : null)
    if (patch.status in STATUSES && patch.status !== p.get('status')) {
      p.set('status', patch.status)
      p.set('doneAt', patch.status === 'done' ? now : null)
    }
  })
}

// Links files and folders to the project, or takes them off it again.
export function link (ydoc, ids, by, now = Date.now()) {
  const map = ydoc.getMap(LINKED)
  ydoc.transact(() => { for (const id of ids) if (DOC.test(id) && !map.has(id) && map.size < MAX_LINKS) map.set(id, { by, at: now }) })
}

export function unlink (ydoc, id) {
  ydoc.transact(() => {
    ydoc.getMap(LINKED).delete(id)
    for (const key of [...ydoc.getMap(GIVEN).keys()]) if (key.startsWith(`${id}/`)) ydoc.getMap(GIVEN).delete(key)
  })
}

const cloned = (v) => (v instanceof Y.AbstractType ? v.clone() : v)

// Brings all of another project's (or a task list's) work into this one:
// two people made this folder a project at once, or a list has outgrown
// being on its own. Lists of the same name become one, tasks keep who
// they're for, their epics and sprints, and take this project's numbers.
// Returns how many tasks came.
export function bringIn (ydoc, from) {
  const before = allCards(ydoc).length
  change(ydoc, () => {
    const lists = new Map()
    for (const l of readLists(from)) lists.set(l.id, readLists(ydoc).find((x) => x.name.toLowerCase() === l.name.toLowerCase())?.id || addBeforeLast(ydoc, l.name))
    for (const root of [SPRINTS, LINKS, FIELDS, TYPES_MAP, VIEWS, LINKED]) for (const [k, v] of from.getMap(root)) if (!ydoc.getMap(root).has(k)) ydoc.getMap(root).set(k, cloned(v))
    const cards = cardMap(ydoc)
    for (const [id, c] of cardMap(from)) {
      if (cards.has(id)) continue
      cards.set(id, cloned(c))
      cards.get(id).set('list', lists.get(c.get('list')) || readLists(ydoc)[0]?.id)
      cards.get(id).set('num', null)
    }
    // (Tasks that were files here already keep their lists, by name.)
    for (const c of allCards(ydoc)) if (lists.has(c.list) && lists.get(c.list) !== c.list) updateCard(ydoc, c.id, { list: lists.get(c.list) })
    if (!ydoc.getMap(PLAN).get('goal') && from.getMap(PLAN).get('goal')) ydoc.getMap(PLAN).set('goal', from.getMap(PLAN).get('goal'))
    numberAll(ydoc)
  })
  return allCards(ydoc).length - before
}

// (The last list is where finished tasks are, so a new one goes before it.)
function addBeforeLast (ydoc, name) {
  const ids = ydoc.getArray(LISTS).toArray()
  return addList(ydoc, name, { after: ids.length > 1 ? ids[ids.length - 2] : null })
}
