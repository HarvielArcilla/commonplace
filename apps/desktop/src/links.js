// Links between the apps, done in the background process because they
// reach into other files in your Drive: action items from a document
// become tasks in a project, a date in a document becomes a calendar event,
// and documents link to each other as a wiki's pages (backlinks, lists of
// pages).
//
// Each file keeps its own people and keys, so nothing here shares a file
// with anyone: a task added to a project is seen by the project's people.
// You can only add to files you can edit.

import { $t } from '@commonplace/words'
import { canEdit } from '@commonplace/core'
import { readLists, readCard, addCard, updateCard, moveCard } from '@commonplace/tasks/model'
import { isFinished } from '@commonplace/tasks/issues'
import { change } from '@commonplace/tasks/where'
import { addEvent, dayKey, fromDayKey, addDays } from '@commonplace/calendar/model'
import { readProps, setProp, linkContext, queryPages, opening } from '@commonplace/docs/wiki'

const MAX_ITEMS = 200
const DAY = /^\d{4}-\d{2}-\d{2}$/

export function linkServices (drive) {
  const files = (kinds, { editable = false } = {}) => drive.list()
    .filter((f) => kinds.includes(f.kind) && drive.getDoc(f.docId) && (!editable || canEdit(f.role)))
  const editableDoc = (docId, kinds) => {
    const f = drive.describe(docId)
    const doc = drive.getDoc(docId)
    if (!f || !doc || !kinds.includes(f.kind)) throw new Error($t('This file is no longer in your Drive.'))
    if (!canEdit(f.role)) throw new Error($t('You can only view this file, so you can’t add to it.'))
    return doc
  }
  // Somewhere tasks are kept that I can change: a project, or (no id)
  // my inbox.
  const board = (id) => {
    if (id) editableDoc(id, ['project'])
    return { ydoc: drive.workOf(id || null) }
  }

  const PAGE_KINDS = new Set(['markdown', 'paged'])
  const pages = () => drive.list().filter((f) => PAGE_KINDS.has(f.kind) && drive.getDoc(f.docId))
  // (Whether it's approved is a property too, for lists of pages.)
  const SAYS = { done: 'approved', changes: $t('not yet'), waiting: 'waiting' }
  const propsOf = (f) => ({ ...(f.signoff?.approve ? { approval: SAYS[f.signoff.approve.state] } : {}), ...readProps(drive.getDoc(f.docId).ydoc) })
  // The pages in the same folder as a page (a wiki is a folder of pages).
  const pagesNear = (docId) => {
    const here = drive.describe(docId)
    if (!here) return []
    return pages().filter((f) => (f.folderId || null) === (here.folderId || null)).map((f) => ({ docId: f.docId, title: f.title || $t('Untitled'), props: propsOf(f), at: f.lastChangeAt || f.addedAt || 0 }))
  }

  return {
    // commonWiki: the pages beside this one, for [[links]].
    wikiPages: (docId) => pagesNear(docId).map(({ docId: id, title }) => ({ docId: id, title })),

    // The pages beside this one that match a list's rule ({ where, sort }).
    wikiQuery: (docId, rule = {}) => queryPages(pagesNear(docId).filter((p) => p.docId !== docId), { where: String(rule.where || '').slice(0, 500), sort: String(rule.sort || 'title').slice(0, 60) }).slice(0, MAX_ITEMS),

    // The files that point to this one: [{ docId, title, kind, context }].
    backlinks: async (docId) => (await drive.words.linking(docId)).map((id) => drive.describe(id)).filter(Boolean)
      .map((f) => ({ docId: f.docId, title: f.title || $t('Untitled'), kind: f.kind, context: PAGE_KINDS.has(f.kind) ? linkContext(drive.getDoc(f.docId).ydoc, docId) : '' }))
      .sort((a, b) => a.title.localeCompare(b.title)),

    // The page at the top of a folder, and the folder's latest updates.
    front (folderId) {
      const home = drive.homeOf(folderId)
      if (!home) return null
      const { title, kind } = drive.describe(home)
      const updates = queryPages(pagesNear(home), { where: 'kind = update', sort: '-date' }).slice(0, 3).map((p) => ({ docId: p.docId, title: p.title, date: p.props.date || null, by: drive.describe(p.docId).owner?.name || null, asked: Boolean(drive.describe(p.docId).signoff?.mine.length) }))
      return { docId: home, title: title || $t('Untitled'), preview: PAGE_KINDS.has(kind) ? opening(drive.getDoc(home).ydoc) : '', updates }
    },

    // A new page beside this one, for a [[link]] to a page that isn't there yet,
    // or one more in a list of pages (props: what puts it in the list).
    async newPage (docId, title, { props = {} } = {}) {
      const here = drive.describe(docId)
      const name = String(title || '').trim().slice(0, 200) || $t('Untitled')
      const template = props.kind && drive.templates.forKind(props.kind)
      const id = template
        ? await drive.templates.create(template, { title: name, folderId: here?.folderId || null })
        : await drive.create(here?.kind === 'paged' ? 'paged' : 'markdown', name, { folderId: here?.folderId || null })
      for (const [k, v] of Object.entries(props)) if (k !== 'approval') setProp(drive.getDoc(id).ydoc, k, v)
      return id
    },

    // Projects you can add to, with their lists.
    boards: () => files(['project'], { editable: true }).map((f) => ({ docId: f.docId, title: f.title || $t('Untitled'), lists: readLists(drive.getDoc(f.docId).ydoc) })),

    calendars: () => files(['calendar'], { editable: true }).map((f) => ({ docId: f.docId, title: f.title || $t('Untitled calendar') })),

    // items: [{ title, due?: 'YYYY-MM-DD', assignee?: userId }], from a document.
    addCards (boardId, listId, items, from = null) {
      const { ydoc } = board(boardId)
      const lists = readLists(ydoc)
      const list = lists.find((l) => l.id === listId) || lists[0]
      if (!list) throw new Error($t('This project has no task lists.'))
      const clean = (items || []).slice(0, MAX_ITEMS)
        .map((x) => ({ title: String(x.title || '').trim().slice(0, 500), due: DAY.test(x.due || '') ? x.due : null, assignee: typeof x.assignee === 'string' ? x.assignee : null }))
        .filter((x) => x.title)
      change(ydoc, () => {
        for (const x of clean) {
          const id = addCard(ydoc, list.id, x.title)
          updateCard(ydoc, id, { due: x.due, assignee: x.assignee, notes: from?.title ? $t('From “{title}”', { title: String(from.title).slice(0, 200) }) : '' })
        }
      }, 'local')
      return { added: clean.length, list: list.name }
    },

    // One task, with whatever's known of it. Returns its id.
    addTask (boardId, listId, title, fields = {}) {
      const { ydoc } = board(boardId)
      const lists = readLists(ydoc)
      let id
      change(ydoc, () => {
        id = addCard(ydoc, (lists.find((l) => l.id === listId) || lists[0]).id, title.slice(0, 500))
        updateCard(ydoc, id, fields)
      }, 'local')
      drive.countEdit(boardId)
      return id
    },

    // From outside the board (My work, a project): ticks a task, or not
    // after all; one that's in the last list goes back to the first.
    setTaskDone (boardId, cardId, done) {
      const { ydoc } = board(boardId)
      const c = readCard(ydoc, cardId)
      if (!c) throw new Error($t('This task no longer exists.'))
      change(ydoc, () => {
        updateCard(ydoc, cardId, { done })
        if (!done && isFinished(ydoc, readCard(ydoc, cardId))) moveCard(ydoc, cardId, readLists(ydoc)[0].id)
      }, 'local')
      if (boardId) drive.countEdit(boardId)
    },

    // An all-day event on a day.
    addEvent (calendarId, { title, day }) {
      if (!DAY.test(day || '')) throw new Error($t('This isn’t a valid date.'))
      const { ydoc } = editableDoc(calendarId, ['calendar'])
      ydoc.transact(() => addEvent(ydoc, { title: String(title || '').trim().slice(0, 500) || $t('Untitled event'), allDay: true, start: day, end: dayKey(addDays(fromDayKey(day), 1)) }), 'local')
      return true
    }
  }
}
