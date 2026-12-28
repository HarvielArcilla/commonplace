// An AI at work, as others in the file see it: a cursor or a selection of
// its own, with its name and whose it is, for as long as it's working.
//
// It's presence like anyone's (y-protocols' awareness), under a number of
// its own in each file. Nothing of it is kept.

import { $t } from '@commonplace/words'
import { randomInt } from 'node:crypto'
import * as Y from 'yjs'
import * as awarenessProtocol from 'y-protocols/awareness'

const STAYS = 25e3 // after the last thing it did there
const AGAIN = 12e3 // others forget whoever says nothing for half a minute
const COLOR = '#7a5bb0'

// Who it is, in a file or a comment.
export const nameOf = (client, person) => $t('{name}, for {person}', { name: client.name, person }).slice(0, 80)

export class AiHere {
  constructor () { this.at = new Map() } // `${client} ${docId}` -> { awareness, number, state, until, clock, timer }

  // It's in this file. place: where, as the file's own editor would say it
  // ({ sheet }, { cursor }, { table }…), or null for wherever it was.
  seen (client, drive, docId, place = null) {
    const awareness = drive.getDoc(docId)?.awareness
    if (!awareness) return
    const key = `${client.id} ${docId}`
    let h = this.at.get(key)
    if (h && h.awareness !== awareness) { this._gone(key); h = null }
    if (!h) {
      h = { awareness, number: randomInt(1, 2 ** 32 - 1), clock: 0, state: { user: { userId: `ai:${client.id}`, name: nameOf(client, drive.identity.name), color: COLOR } } }
      h.timer = setInterval(() => (Date.now() > h.until ? this._gone(key) : this._say(h)), AGAIN)
      h.timer.unref?.()
      this.at.set(key, h)
    }
    h.until = Date.now() + STAYS
    if (place) h.state = { user: h.state.user, ...place }
    this._say(h)
  }

  // It was removed, paused, or everything's closing.
  leave (clientId = null) { for (const key of [...this.at.keys()]) if (!clientId || key.startsWith(`${clientId} `)) this._gone(key) }

  _say (h, state = h.state) {
    const one = { states: new Map([[h.number, state]]), meta: new Map([[h.number, { clock: ++h.clock }]]) }
    awarenessProtocol.applyAwarenessUpdate(h.awareness, awarenessProtocol.encodeAwarenessUpdate(one, [h.number]), 'ai')
  }

  _gone (key) {
    const h = this.at.get(key)
    this.at.delete(key)
    clearInterval(h.timer)
    this._say(h, null)
  }
}

// Runs work, and says where in a text it last wrote, as a cursor: or null.
export function cursorAfter (ydoc, work) {
  let at = null
  const watch = (tr) => {
    for (const [type, keys] of tr.changed) {
      if (!(type instanceof Y.Text) || !keys.has(null)) continue
      // (The end of the last thing put in.)
      let [index, last] = [0, null]
      for (let item = type._start; item; item = item.right) {
        if (item.deleted || !item.countable) continue
        index += item.length
        if (item.id.clock >= (tr.beforeState.get(item.id.client) || 0)) last = index
      }
      if (last !== null) at = Y.relativePositionToJSON(Y.createRelativePositionFromTypeIndex(type, last))
    }
  }
  ydoc.on('afterTransaction', watch)
  try { work() } finally { ydoc.off('afterTransaction', watch) }
  return at && { cursor: { anchor: at, head: at } }
}
