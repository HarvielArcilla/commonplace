// What's happened to a task: who moved it, gave it to someone, changed its
// dates. Kept in the task's own file, so it goes where the task goes, and
// read with what people have said on it (core/threads.js) as one story. No
// DOM code.
//
//   ydoc.getArray('log')   [{ at, by: userId, what, from, to }], oldest first
//
// What it was and became are kept as they read then (a list's name, an
// epic's title), since those mean nothing in another project; people are
// kept by id. Someone's change of the same thing soon after is one change,
// and one that's put back is none.

import { $t } from '@commonplace/words'
import { epics, readSprints } from './issues.js'
import { readLists } from './model.js'

export const LOG = 'log'
const MOST = 400
const SOON = 5 * 60e3
// How someone says it's going, with an update.
export const HOW = { good: $t('On track'), risk: $t('At risk'), stuck: $t('Off track') }

// What's worth telling, each with how its value reads. board: the document
// of the project it's in (or null).
const TOLD = {
  done: (v) => Boolean(v),
  list: (v, board) => (board && readLists(board).find((l) => l.id === v)?.name) || null,
  assignee: (v) => v || null,
  due: (v) => v || null,
  priority: (v) => v || null,
  type: (v) => v || 'task',
  epic: (v, board) => (v && board && epics(board).find((e) => e.id === v)?.title) || null,
  sprint: (v, board) => (v && board && readSprints(board).find((s) => s.id === v)?.name) || null
}

// was, now: the task before and after (file.js, readTask).
export function tell (ydoc, was, now, { by, board = null, at = Date.now() }) {
  const news = []
  for (const [what, read] of Object.entries(TOLD)) {
    if ((was[what] || null) === (now[what] || null)) continue
    const [from, to] = [read(was[what], board), read(now[what], board)]
    if (from !== to) news.push({ at, by, what, from, to })
  }
  add(ydoc, news)
}

export function add (ydoc, news) {
  if (!news.length) return
  const log = ydoc.getArray(LOG)
  ydoc.transact(() => {
    for (const n of news) {
      const all = log.toArray()
      const i = all.findLastIndex((x) => x.what === n.what)
      if (i >= 0 && all[i].by === n.by && n.at - all[i].at < SOON) {
        log.delete(i)
        if (all[i].from !== n.to) log.push([{ ...n, from: all[i].from }])
      } else log.push([n])
    }
    if (log.length > MOST) log.delete(0, log.length - MOST)
  }, 'local')
}

export const readLog = (ydoc) => ydoc.getArray(LOG).toArray().filter((x) => x && x.at && (x.what in TOLD || x.what === 'place'))
