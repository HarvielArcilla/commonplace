// Links between the apps, done in the background process because they
// reach into other files in your Drive: action items from a document
// become tasks in a project or a task list, a date in a document becomes a calendar
// event, cards with due dates show on your calendars, and documents link
// to each other as a wiki's pages (backlinks, lists of pages).
//
// Each file keeps its own people and keys, so nothing here shares a file
// with anyone: a card added to a board is seen by the board's people, and
// due dates are read only from boards you already have. You can only add
// to files you can edit.

import { canEdit } from '@commonplace/core'
import { readLists, readCard, allCards, addCard, updateCard, moveCard } from '@commonplace/tasks/model'
import { issueKey, isFinished, sprintDays } from '@commonplace/tasks/issues'
import { change } from '@commonplace/tasks/where'
import { addEvent, dayKey, fromDayKey, addDays } from '@commonplace/calendar/model'
import { readProps, linksIn, linkContext, queryPages } from '@commonplace/docs/wiki'

const MAX_ITEMS = 200
const DAY = /^\d{4}-\d{2}-\d{2}$/

export function linkServices (drive) {
  // Whatever keeps tasks: projects, and task lists.
  const TASKS = ['project', 'tasks']
  const files = (kinds, { editable = false } = {}) => drive.list()
    .filter((f) => kinds.includes(f.kind) && drive.getDoc(f.docId) && (!editable || canEdit(f.role)))
  const editableDoc = (docId, kinds) => {
    const f = drive.describe(docId)
    const doc = drive.getDoc(docId)
    if (!f || !doc || !kinds.includes(f.kind)) throw new Error('That file is no longer in your Drive.')
    if (!canEdit(f.role)) throw new Error('You can only view that file, so you can’t add to it.')
    return doc
  }
  // Somewhere tasks are kept that I can change: a project, a task list, or
  // (no id) my inbox.
  const board = (id) => {
    if (id) editableDoc(id, TASKS)
    return { ydoc: drive.workOf(id || null) }
  }

  const PAGE_KINDS = new Set(['markdown', 'paged'])
  const pages = () => drive.list().filter((f) => PAGE_KINDS.has(f.kind) && drive.getDoc(f.docId))
  // The pages in the same folder as a page (a wiki is a folder of pages).
  const pagesNear = (docId) => {
    const here = drive.describe(docId)
    if (!here) return []
    return pages().filter((f) => (f.folderId || null) === (here.folderId || null)).map((f) => ({ docId: f.docId, title: f.title || 'Untitled', props: readProps(drive.getDoc(f.docId).ydoc), at: f.lastChangeAt || f.addedAt || 0 }))
  }

  return {
    // commonWiki: the pages beside this one, for [[links]].
    wikiPages: (docId) => pagesNear(docId).map(({ docId: id, title }) => ({ docId: id, title })),

    // The pages beside this one that match a list's rule ({ where, sort }).
    wikiQuery: (docId, rule = {}) => queryPages(pagesNear(docId).filter((p) => p.docId !== docId), { where: String(rule.where || '').slice(0, 500), sort: String(rule.sort || 'title').slice(0, 60) }).slice(0, MAX_ITEMS),

    // Pages that link to this one: [{ docId, title, context }].
    backlinks: (docId) => pages().filter((f) => f.docId !== docId && linksIn(drive.getDoc(f.docId).ydoc).has(docId))
      .map((f) => ({ docId: f.docId, title: f.title || 'Untitled', context: linkContext(drive.getDoc(f.docId).ydoc, docId) }))
      .sort((a, b) => a.title.localeCompare(b.title)),

    // A new page beside this one, for a [[link]] to a page that isn't there yet.
    async newPage (docId, title) {
      const here = drive.describe(docId)
      const name = String(title || '').trim().slice(0, 200) || 'Untitled'
      return drive.create(here?.kind === 'paged' ? 'paged' : 'markdown', name, { folderId: here?.folderId || null })
    },

    // Projects and task lists you can add to, with their lists.
    boards: () => files(TASKS, { editable: true }).map((f) => ({ docId: f.docId, title: f.title || 'Untitled', lists: readLists(drive.getDoc(f.docId).ydoc) })),

    calendars: () => files(['calendar'], { editable: true }).map((f) => ({ docId: f.docId, title: f.title || 'Untitled calendar' })),

    // items: [{ title, due?: 'YYYY-MM-DD', assignee?: userId }], from a document.
    addCards (boardId, listId, items, from = null) {
      const { ydoc } = board(boardId)
      const lists = readLists(ydoc)
      const list = lists.find((l) => l.id === listId) || lists[0]
      if (!list) throw new Error('That has no lists to put a task in.')
      const clean = (items || []).slice(0, MAX_ITEMS)
        .map((x) => ({ title: String(x.title || '').trim().slice(0, 500), due: DAY.test(x.due || '') ? x.due : null, assignee: typeof x.assignee === 'string' ? x.assignee : null }))
        .filter((x) => x.title)
      change(ydoc, () => {
        for (const x of clean) {
          const id = addCard(ydoc, list.id, x.title)
          updateCard(ydoc, id, { due: x.due, assignee: x.assignee, notes: from?.title ? `From “${String(from.title).slice(0, 200)}”` : '' })
        }
      }, 'local')
      return { added: clean.length, list: list.name }
    },

    // From outside the board (My work, a project): ticks a task, or not
    // after all; one that's in the last list goes back to the first.
    setTaskDone (boardId, cardId, done) {
      const { ydoc } = board(boardId)
      const c = readCard(ydoc, cardId)
      if (!c) throw new Error('That task isn’t there any more.')
      change(ydoc, () => {
        updateCard(ydoc, cardId, { done })
        if (!done && isFinished(ydoc, readCard(ydoc, cardId))) moveCard(ydoc, cardId, readLists(ydoc)[0].id)
      }, 'local')
      if (boardId) drive.countEdit(boardId)
    },

    // An all-day event on a day.
    addEvent (calendarId, { title, day }) {
      if (!DAY.test(day || '')) throw new Error('That isn’t a date.')
      const { ydoc } = editableDoc(calendarId, ['calendar'])
      ydoc.transact(() => addEvent(ydoc, { title: String(title || '').trim().slice(0, 500) || 'Untitled event', allDay: true, start: day, end: dayKey(addDays(fromDayKey(day), 1)) }), 'local')
      return true
    },

    // Cards with due dates on every board you have, and when sprints start
    // and end, for your calendars.
    dueTasks () {
      const out = []
      for (const f of files(TASKS)) {
        const ydoc = drive.workOf(f.docId)
        for (const c of allCards(ydoc)) {
          const key = issueKey(ydoc, c)
          if (c.due && DAY.test(c.due)) out.push({ docId: f.docId, board: f.title || 'Untitled', cardId: c.id, title: `${key ? `${key} ` : ''}${c.title || 'Untitled task'}`, due: c.due, done: Boolean(c.done) })
        }
        for (const s of sprintDays(ydoc)) out.push({ docId: f.docId, board: f.title || 'Untitled', title: s.title, due: s.day, done: false, kind: 'sprint' })
      }
      for (const c of allCards(drive.workOf(null))) if (c.due && DAY.test(c.due)) out.push({ docId: c.id, board: 'Inbox', cardId: c.id, title: c.title || 'Untitled task', due: c.due, done: Boolean(c.done) })
      return out
    }
  }
}
