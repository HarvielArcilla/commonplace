// One task in a window of its own: from the inbox, or in a folder that
// isn't a project. (A project's tasks open on its board.) It's the panel a
// board shows beside it, over a board with just this task.

import * as Y from 'yjs'
import { keepCards, cardMap, ELSEWHERE } from '@commonplace/tasks/where'
import { initTasks, readCard } from '@commonplace/tasks/model'
import { readTask, writeTask } from '@commonplace/tasks/file'
import { $, el } from './ui.js'
import { cp } from './state.js'
import { setToolbar } from './toolbar.js'
import { drawPanel } from './task-panel.js'
import { BoardUndo } from './task-cards.js'

export function mountTask (o) {
  const id = o.docId
  const board = new Y.Doc()
  initTasks(board)
  const cards = new Y.Doc()
  keepCards(board, cards)
  // The card follows the file, and the file the card.
  const read = () => cards.transact(() => {
    const task = readTask(o.ydoc)
    let c = cardMap(board).get(id)
    if (!c) cardMap(board).set(id, c = new Y.Map())
    for (const [k, x] of Object.entries(task)) if (JSON.stringify(c.get(k)) !== JSON.stringify(x)) c.set(k, x)
    for (const k of [...c.keys()]) if (!(k in task)) c.delete(k)
  }, 'file')
  read()
  const v = { o, ydoc: board, writable: true, alone: true, open: id, started: new Set(), only: {}, undo: new BoardUndo(board) }
  v.card = (x) => readCard(board, x)
  v.openCard = () => $('[data-action="back"]').click()
  v.panel = el('aside', { class: 'card-panel task-alone', 'aria-label': 'Task' })
  v.render = () => drawPanel(v)
  $('#desk').replaceChildren(el('div', { class: 'task-window' }, v.panel))
  setToolbar([])
  // (What it links to, wherever that is.)
  const around = async () => {
    const all = await cp.work('tasksAround', id).catch(() => null)
    if (!all || cards.isDestroyed) return
    const map = cards.getMap(ELSEWHERE)
    if (JSON.stringify(map.toJSON()) === JSON.stringify(all)) return
    cards.transact(() => { for (const x of [...map.keys()]) if (!all[x]) map.delete(x); for (const [x, t] of Object.entries(all)) map.set(x, t) }, 'file')
  }
  around()
  window.addEventListener('commonplace:files', around)
  const wrote = (_u, origin) => { if (origin !== 'file') { const c = readCard(board, id); if (c) writeTask(o.ydoc, c, null); setTimeout(around, 200) } v.render() }
  cards.on('update', wrote)
  const heard = (_u, origin) => { if (origin === 'main') read() }
  o.ydoc.on('update', heard)
  v.render()
  return {
    focus: () => {},
    margin: false,
    noToolbar: true,
    setEditable (writable) { if (writable !== v.writable) { v.writable = writable; drawPanel(v, true) } },
    notes: () => [],
    exportFormats: {},
    comments: false,
    noHistory: true,
    destroy () { window.removeEventListener('commonplace:files', around); cards.off('update', wrote); o.ydoc.off('update', heard); v.undo.destroy(); cards.destroy(); board.destroy() }
  }
}
