// commonProjects data model, on top of the file's Y.Doc. No DOM code.
//
//   ydoc.getMap('plan')    { goal: text, status, due: 'YYYY-MM-DD' or null,
//                            doneAt: ms or null, since: when it was made,
//                            'room:<name>': whether it shows that room }
//   ydoc.getMap('linked')  docId -> { by: userId, at: ms }
//   ydoc.getMap('given')   "<docId>/<userId>" -> an invite to that file,
//                          sealed so only that person can read it
//   and how its work is arranged: lists, sprints, fields and types
//   (@commonplace/tasks/model). Its tasks are files of
//   their own, in its folder (@commonplace/tasks/file).
//
// The folder a project's file is in is the project (drive/parts/projects.js):
// what's in the folder is in the project, and who has the folder has it all.
// Links are for what's kept elsewhere: linking moves nothing and gives nobody
// access (people see that something's linked, and who by, but open only what
// they've been given). Whoever may share a linked file can give it to the
// project's people from here; they choose to take it.

import * as Y from 'yjs'
import { addList, initTasks, readLists, allCards, updateCard, LISTS, LIST_DATA } from '@commonplace/tasks/model'
import { cardMap, change, newTaskId } from '@commonplace/tasks/where'
import { numberAll, setProjectKey, SPRINTS, LINKS, WORKFLOW } from '@commonplace/tasks/issues'
import { VIEWS } from '@commonplace/tasks/views'
import { FIELDS, TYPES_MAP } from '@commonplace/tasks/fields'
import { isDay } from '@commonplace/tasks/days'

export const PLAN = 'plan'
export const LINKED = 'linked'
export const GIVEN = 'given'
// What a project can have besides its home, tasks and files, for everyone in
// it: its dates on a calendar, sprints, and requests from outside (once it
// has a queue). Turned off, a room is hidden and nothing in it is lost.
export const ROOMS = ['calendar', 'sprints', 'requests']
export const STATUSES = { planned: 'Planned', active: 'Going', paused: 'On hold', done: 'Done' }
const DOC = /^[0-9a-f]{32}$/
const MAX_LINKS = 500
const BOARD_MAPS = [LIST_DATA, SPRINTS, WORKFLOW, FIELDS, TYPES_MAP, VIEWS]

// "Spring launch" -> SL, "Website" -> WEB: what its tasks' numbers start with.
export function keyFor (title) {
  const words = String(title || '').normalize('NFD').replace(/\p{M}/gu, '').toUpperCase().match(/[A-Z0-9]+/g) || []
  const key = (words.length > 1 ? words.map((w) => w[0]).join('') : (words[0] || '').slice(0, 3)).slice(0, 4)
  return /^[A-Z]/.test(key) ? key : 'P'
}

// lists: false for one that's about to be filled (a template, an import).
export function initProject (ydoc, title = '', { now = Date.now(), lists = true } = {}) {
  ydoc.transact(() => {
    ydoc.getMap(PLAN).set('status', 'active')
    ydoc.getMap(PLAN).set('since', now)
    if (lists) initTasks(ydoc)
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
    rooms: roomsOf(ydoc),
    linked: [...ydoc.getMap(LINKED)]
      .filter(([id, l]) => DOC.test(id) && l && typeof l === 'object')
      .map(([id, l]) => ({ id, by: typeof l.by === 'string' ? l.by : null, at: Number(l.at) || 0 }))
      .sort((a, b) => a.at - b.at || (a.id < b.id ? -1 : 1))
      .slice(0, MAX_LINKS)
  }
}

// { calendar, sprints, requests }: which are on. (Requests are, once there
// are any to take, unless that's turned off.)
export function roomsOf (ydoc) {
  const p = ydoc.getMap(PLAN)
  return { calendar: p.get('room:calendar') === true, sprints: p.get('room:sprints') === true, requests: p.get('room:requests') !== false }
}

export function setRoom (ydoc, room, on) { if (ROOMS.includes(room)) ydoc.getMap(PLAN).set(`room:${room}`, Boolean(on)) }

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

// Brings all of another project's work into this one: two people made this
// folder a project at once. Lists of the same name become one, tasks keep who
// they're for, their epics and sprints, and take this project's numbers.
// Returns how many tasks came.
export function bringIn (ydoc, from) {
  const before = allCards(ydoc).length
  change(ydoc, () => {
    const lists = new Map()
    for (const l of readLists(from)) lists.set(l.id, readLists(ydoc).find((x) => x.name.toLowerCase() === l.name.toLowerCase())?.id || addBeforeLast(ydoc, l.name))
    for (const root of [SPRINTS, LINKS, FIELDS, TYPES_MAP, VIEWS, LINKED]) for (const [k, v] of from.getMap(root)) if (!ydoc.getMap(root).has(k)) ydoc.getMap(root).set(k, cloned(v))
    for (const room of ROOMS) if (from.getMap(PLAN).get(`room:${room}`) && !roomsOf(ydoc)[room]) setRoom(ydoc, room, true)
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

// Fills a new project with what another has, or a template: the same lists,
// sprints and tasks, as tasks of its own.
export function copyWork (ydoc, from) {
  change(ydoc, () => {
    for (const root of BOARD_MAPS) for (const [k, v] of from.getMap(root)) ydoc.getMap(root).set(k, cloned(v))
    ydoc.getArray(LISTS).push(from.getArray(LISTS).toArray())
    const ids = new Map([...cardMap(from).keys()].map((id) => [id, newTaskId()]))
    const now = (id) => ids.get(id) || id
    for (const [id, c] of cardMap(from)) {
      const copy = cloned(c)
      cardMap(ydoc).set(now(id), copy)
      for (const k of ['epic', 'parent']) if (c.get(k)) copy.set(k, now(c.get(k)))
      for (const k of [...c.keys()]) if (k.startsWith('ref:') && ids.has(k.slice(4))) { copy.set(`ref:${now(k.slice(4))}`, c.get(k)); copy.delete(k) }
      copy.delete('talk')
    }
    for (const [k, l] of from.getMap(LINKS)) ydoc.getMap(LINKS).set(k, { ...l, from: now(l.from), to: now(l.to) })
    for (const room of ROOMS) if (room !== 'requests' && roomsOf(from)[room]) setRoom(ydoc, room, true)
    if (from.getMap(PLAN).get('goal')) ydoc.getMap(PLAN).set('goal', from.getMap(PLAN).get('goal'))
  }, 'local')
}

// (The last list is where finished tasks are, so a new one goes before it.)
function addBeforeLast (ydoc, name) {
  const ids = ydoc.getArray(LISTS).toArray()
  return addList(ydoc, name, { after: ids.length > 1 ? ids[ids.length - 2] : null })
}
