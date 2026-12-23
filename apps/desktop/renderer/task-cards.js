// A project's tasks in the window: kept beside the project's document
// (@commonplace/tasks/where) and in step with the background process, which
// keeps each in a file of its own. And undoing across the two.

import * as Y from 'yjs'
import { keepCards, cardMap, cardsDoc } from '@commonplace/tasks/where'
import { LISTS, LIST_DATA } from '@commonplace/tasks/model'
import { SPRINTS, LINKS } from '@commonplace/tasks/issues'
import { FIELDS, TYPES_MAP } from '@commonplace/tasks/fields'
import { VIEWS } from '@commonplace/tasks/views'
import { cp } from './state.js'

// Returns { ready, stop }: ready resolves once they're here.
export function projectCards (projectId, ydoc) {
  const cards = new Y.Doc()
  keepCards(ydoc, cards)
  cards.on('update', (update, origin) => { if (origin !== 'main') cp.sendCards(projectId, update) })
  const off = cp.onCards((id, update) => { if (id === projectId) Y.applyUpdate(cards, update, 'main') })
  const ready = cp.work('cards', projectId).then((state) => { if (!cards.isDestroyed) Y.applyUpdate(cards, state, 'main') })
  return { ready, stop () { off(); cards.destroy() } }
}

// One undo for a board and its tasks, though they can be two documents:
// each keeps its own steps, and this keeps the order they came in. (A
// change to both at once is one step in each, undone together.)
export class BoardUndo {
  constructor (ydoc) {
    const board = [ydoc.getArray(LISTS), ...[LIST_DATA, SPRINTS, LINKS, FIELDS, TYPES_MAP, VIEWS].map((n) => ydoc.getMap(n))]
    const options = { trackedOrigins: new Set([null]) }
    this.parts = cardsDoc(ydoc) === ydoc ? [new Y.UndoManager([...board, cardMap(ydoc)], options)] : [new Y.UndoManager(board, options), new Y.UndoManager(cardMap(ydoc), options)]
    this.order = { undo: [], redo: [] }
    this.busy = false
    for (const m of this.parts) {
      m.on('stack-item-added', ({ type }) => {
        this.order[type].push({ m, at: Date.now() })
        if (type === 'undo' && !this.busy) this.order.redo = []
      })
    }
  }

  _step (type) {
    const last = this.order[type].pop()
    if (!last) return
    const both = this.order[type].at(-1)
    const with_ = both && both.m !== last.m && Math.abs(both.at - last.at) < 30 ? this.order[type].pop() : null
    this.busy = true
    for (const x of [last, with_]) x?.m[type]()
    this.busy = false
  }

  undo () { this._step('undo') }
  redo () { this._step('redo') }
  destroy () { for (const m of this.parts) m.destroy() }
}
