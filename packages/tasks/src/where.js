// Where a board's tasks are. Each is a file of its own, so that it can move;
// a project's are gathered in a document beside the project's own
// (drive/parts/tasks.js), in a `cards` map. A board on its own (one being
// imported, a template) has that map itself. Everything that works on tasks
// takes the board's document and asks here, so it needn't know which.

export const CARDS = 'cards'
export const ELSEWHERE = 'elsewhere' // beside a project's tasks: those in other places they link to (links.js)
const beside = new WeakMap() // a board's Y.Doc -> the one with its tasks

export const keepCards = (ydoc, cards) => { beside.set(ydoc, cards); return ydoc }
export const cardsDoc = (ydoc) => beside.get(ydoc) || ydoc
export const cardMap = (ydoc) => cardsDoc(ydoc).getMap(CARDS)

// Changes to a board and its tasks, as one change to each.
export function change (ydoc, fn, origin = null) {
  const cards = cardsDoc(ydoc)
  return cards === ydoc ? ydoc.transact(fn, origin) : ydoc.transact(() => cards.transact(fn, origin), origin)
}

// Ids are those of files, since a task can be one.
const hex = (bytes) => Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')
export const newTaskId = () => hex(globalThis.crypto.getRandomValues(new Uint8Array(16)))

// The same id for the same text, on every computer (four 32-bit FNV-1a
// hashes: for telling things apart, not for keeping secrets).
export function idFrom (text) {
  return [0x811c9dc5, 0x01000193, 0x9e3779b9, 0x5bd1e995].map((h) => {
    for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193)
    h = Math.imul(h ^ (h >>> 15), 0x85ebca6b)
    return ((h ^ (h >>> 13)) >>> 0).toString(16).padStart(8, '0')
  }).join('')
}
