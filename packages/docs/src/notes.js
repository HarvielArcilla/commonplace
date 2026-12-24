// Notes kept as Markdown that are also written together as a document (a
// task's: @commonplace/tasks/file). No DOM code.

import * as Y from 'yjs'
import { applyMarkdown } from './markdown-in.js'
import { toMarkdown } from './markdown-out.js'

const FIELD = 'content'
export const hashOf = (s) => { let h = 5381; for (let i = 0; i < s.length; i++) h = ((h * 33) ^ s.charCodeAt(i)) >>> 0; return h }
export const notesOf = (ydoc) => toMarkdown(ydoc.getXmlFragment(FIELD)).trim()

// Makes the document say what the notes do. The first time, it's made the
// same on every computer (key: what tells this file from others), so two
// people who open it at once don't each put it in.
export function bringNotes (ydoc, notes, key) {
  if (ydoc.getXmlFragment(FIELD).length) { applyMarkdown(ydoc, notes); return }
  const fresh = new Y.Doc()
  fresh.clientID = hashOf(`${key} ${notes}`)
  applyMarkdown(fresh, notes)
  Y.applyUpdate(ydoc, Y.encodeStateAsUpdate(fresh))
  fresh.destroy()
}
