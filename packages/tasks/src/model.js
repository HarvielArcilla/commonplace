// Tasks, on top of a board's Y.Doc: a project's own
// (@commonplace/projects). No DOM code.
//
//   ydoc.getArray('lists')     list (column) ids, in order
//   ydoc.getMap('listData')    id -> Y.Map { name, limit: most cards at once, or null }
//   ydoc.getMap('cards')       (or beside it: where.js) id -> Y.Map {
//                                title, notes: text
//                                list:  the list it's in
//                                pos:   a number that orders cards within a list
//                                done:  bool
//                                start, due: 'YYYY-MM-DD' or null
//                                assignee: userId or null
//                                created: ms
//                                finishedAt: ms or null (kept by updateCard)
//                                and issue fields (issues.js): num, type,
//                                priority, estimate, epic, sprint, rank;
//                                labels, steps and more (parts.js), and the
//                                board's own fields (fields.js)
//                              }
//
// Cards are a map rather than arrays per list, so moving a card is setting
// two fields: two people moving different cards never collide, and moving
// the same card ends wherever the last move put it. A card's place within
// a list is a number between its neighbors'.

import { $t } from '@commonplace/words'
import { mapAt, mapsIn } from '@commonplace/core/maps'
import { newId } from '@commonplace/core/ids'
import { onceIn, forgetIn } from '@commonplace/core/once'
import * as Y from 'yjs'
import { idsIn, placeAt, takeOut } from '@commonplace/core/order'
import { cardMap, change, newTaskId, CARDS } from './where.js'
import { newCardFields, isFinished, isWork } from './issues.js'
import { comeRound, comeBack } from './parts.js'

export const LISTS = 'lists'
export const LIST_DATA = 'listData'


export function initTasks (ydoc) {
  change(ydoc, () => {
    for (const name of [$t('To do'), $t('Doing'), $t('Done')]) addList(ydoc, name)
  })
}

export function addList (ydoc, name = $t('New list'), { after = null } = {}) {
  const id = newId()
  change(ydoc, () => {
    const l = new Y.Map()
    ydoc.getMap(LIST_DATA).set(id, l)
    l.set('name', name)
    const order = ydoc.getArray(LISTS)
    const at = after ? order.toArray().indexOf(after) + 1 : order.length
    order.insert(Math.max(0, at), [id])
  })
  return id
}

export function renameList (ydoc, id, name) {
  ydoc.getMap(LIST_DATA).get(id)?.set('name', name)
}

// The most cards a list should hold at once (null: as many as you like).
export function limitList (ydoc, id, limit) {
  const n = Math.round(Number(limit))
  ydoc.getMap(LIST_DATA).get(id)?.set('limit', n > 0 ? n : null)
}

// Removes a list; its cards move to the first other list (or go, if none).
export function deleteList (ydoc, id) {
  change(ydoc, () => {
    const moving = allCards(ydoc).filter((c) => c.list === id)
    takeOut(ydoc.getArray(LISTS), id)
    ydoc.getMap(LIST_DATA).delete(id)
    const target = readLists(ydoc)[0]?.id
    for (const c of moving) {
      if (target) moveCard(ydoc, c.id, target, null)
      else cardMap(ydoc).delete(c.id)
    }
  })
}

export function moveList (ydoc, id, by) {
  const lists = readLists(ydoc)
  const i = lists.findIndex((l) => l.id === id)
  const to = i + by
  if (i >= 0 && to >= 0 && to < lists.length) change(ydoc, () => placeAt(ydoc.getArray(LISTS), id, to))
}

export function readLists (ydoc) {
  const data = ydoc.getMap(LIST_DATA)
  return idsIn(ydoc.getArray(LISTS)).filter((id) => mapAt(data, id)).map((id) => ({ id, name: data.get(id).get('name') || '', limit: data.get(id).get('limit') || null }))
}

export function readCard (ydoc, id) {
  const c = mapAt(cardMap(ydoc), id)
  return c ? { id, ...c.toJSON() } : null
}

export function allCards (ydoc) {
  return mapsIn(cardMap(ydoc)).map(([id]) => readCard(ydoc, id))
}

// Cards in a list, in order. Cards whose list is gone show in the first list.
export function cardsIn (ydoc, listId) {
  const lists = readLists(ydoc)
  const known = new Set(lists.map((l) => l.id))
  const home = (c) => (known.has(c.list) ? c.list : lists[0]?.id)
  return allCards(ydoc).filter((c) => home(c) === listId).sort((a, b) => (a.pos - b.pos) || (a.id < b.id ? -1 : 1))
}

export function addCard (ydoc, listId, title = '', { top = false, fields = {}, id = newTaskId() } = {}) {
  change(ydoc, (tr) => {
    const ends = onceIn(tr, `ends of ${listId}`, () => { const cards = cardsIn(ydoc, listId); return cards.length ? { first: cards[0].pos, last: cards.at(-1).pos } : { first: 1, last: 0 } })
    const pos = top ? --ends.first : ++ends.last
    if (ends.first > ends.last) ends.first = ends.last = pos
    const next = onceIn(tr, 'next task', () => newCardFields(ydoc))
    const issue = { ...next, ...fields }
    next.num++
    next.rank++
    const c = new Y.Map()
    cardMap(ydoc).set(id, c)
    c.set('title', title)
    c.set('notes', '')
    c.set('list', listId)
    c.set('pos', pos)
    c.set('done', false)
    c.set('due', null)
    c.set('assignee', null)
    c.set('created', Date.now())
    for (const [k, v] of Object.entries(issue)) c.set(k, v)
  })
  return id
}

export function updateCard (ydoc, id, patch) {
  const c = cardMap(ydoc).get(id)
  if (!c) return
  change(ydoc, () => {
    const moves = 'done' in patch || 'list' in patch
    const was = moves && isFinished(ydoc, c.toJSON())
    for (const [k, v] of Object.entries(patch)) if (v === undefined) c.delete(k); else c.set(k, v)
    // When it got finished (ticked, or into the last list), for summaries.
    const now = moves && isFinished(ydoc, c.toJSON())
    if (was === now) return
    c.set('finishedAt', now ? Date.now() : null)
    if (now) comeRound(ydoc, id); else comeBack(ydoc, id)
  })
}

// (And what linked to it doesn't any more.)
export function deleteCard (ydoc, id) {
  change(ydoc, () => {
    cardMap(ydoc).delete(id)
    for (const c of cardMap(ydoc).values()) if (c.has(`link:${id}`)) c.delete(`link:${id}`)
  })
}

// Moves a card into a list, before `beforeId` (or to the end).
export function moveCard (ydoc, id, listId, beforeId = null) {
  const others = cardsIn(ydoc, listId).filter((c) => c.id !== id)
  const i = beforeId ? others.findIndex((c) => c.id === beforeId) : -1
  let pos
  if (!others.length) pos = 1
  else if (i < 0) pos = others[others.length - 1].pos + 1
  else if (i === 0) pos = others[0].pos - 1
  else pos = (others[i - 1].pos + others[i].pos) / 2
  change(ydoc, (tr) => { forgetIn(tr, `ends of ${listId}`); updateCard(ydoc, id, { list: listId, pos }) })
}

export function counts (ydoc) {
  const cards = allCards(ydoc).filter(isWork)
  return { total: cards.length, done: cards.filter((c) => isFinished(ydoc, c)).length }
}

export function preview (ydoc) {
  const { total, done } = counts(ydoc)
  if (!total) return $t('No tasks yet')
  const open = allCards(ydoc).filter((c) => isWork(c) && !isFinished(ydoc, c)).slice(0, 3).map((c) => c.title || $t('Untitled task'))
  return $t('{done} of {total} done{hasOpenCount, select, true { · {open}} other {}}', { done, total, open: open.length ? open.join(' · ') : '', hasOpenCount: Boolean(open.length) })
}

export function thumbnail (ydoc) {
  return {
    lists: readLists(ydoc).slice(0, 4).map((l) => ({ name: l.name, cards: cardsIn(ydoc, l.id).slice(0, 4).map((c) => ({ title: c.title, done: c.done })), count: cardsIn(ydoc, l.id).length }))
  }
}

export { CARDS }
