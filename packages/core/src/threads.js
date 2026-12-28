// Comment threads, for every kind of file, stored in the file itself so they
// sync like everything else. No DOM or Node code: the window and the
// background process (for counts and activity) both read these.
//
//   ydoc.getMap('comments')  id -> Y.Map { quote, anchor, userId, at, resolved,
//                            resolvedBy, resolvedAt, messages: Y.Array }
//
// `anchor` says what the thread is about, in the app's own terms (a cell, a
// card, a slide...): { kind, ...ids }. Documents anchor threads to text with
// a mark instead, and leave it out. Each message is { id, userId, text, at,
// editedAt?, mentions?, files?, ai?, guest?, asks? } where ai is the name of the AI
// tool that wrote it for that person, guest the name of someone without
// commonplace who wrote it through that person's browser link, asks the names of their AI tools it's
// for (ai/access.js in the desktop app), mentions lists the userIds @-mentioned
// in it, and files the files ([{ id, name }]).
// Threads and their messages are separate CRDT types, so two people
// replying at once both land.

import * as Y from 'yjs'
import { isDocId, isHex64 } from './ids.js'
import { SIGNOFF } from './signoff.js'

export const COMMENTS = 'comments'
const MAX_TEXT = 4000
const MAX_MENTIONS = 20
const newId = () => Array.from(globalThis.crypto.getRandomValues(new Uint8Array(8)), (b) => b.toString(16).padStart(2, '0')).join('')
const clean = (text) => String(text ?? '').trim().slice(0, MAX_TEXT)
const cleanMentions = (list) => [...new Set((Array.isArray(list) ? list : []).filter((u) => typeof u === 'string' && isHex64(u)))].slice(0, MAX_MENTIONS)
const cleanFiles = (list) => (Array.isArray(list) ? list : []).filter((f) => f && isDocId(f.id) && f.name).slice(0, MAX_MENTIONS).map((f) => ({ id: f.id, name: String(f.name).slice(0, 200) }))
const cleanAnchor = (a) => {
  if (!a || typeof a !== 'object') return null
  const out = {}
  // (A place in a book, its CFI, can run longer than other names.)
  for (const [k, v] of Object.entries(a).slice(0, 8)) if (typeof v === 'string' || typeof v === 'number') out[k] = typeof v === 'string' ? v.slice(0, k === 'cfi' ? 500 : 100) : v
  return typeof out.kind === 'string' ? out : null
}

const cleanName = (n) => (typeof n === 'string' ? n.trim().slice(0, 40) : '')

// (how: with an update, how it's going; a word, and only on a task.)
function message ({ id = newId(), userId, text, mentions, files, how, ai, guest, asks }) {
  const m = { id, userId, text: clean(text), at: Date.now() }
  const list = cleanMentions(mentions)
  if (list.length) m.mentions = list
  const linked = cleanFiles(files)
  if (linked.length) m.files = linked
  if (typeof how === 'string' && how) m.how = how.slice(0, 20)
  if (cleanName(ai)) m.ai = cleanName(ai)
  if (cleanName(guest)) m.guest = cleanName(guest)
  const asked = (Array.isArray(asks) ? asks : []).map(cleanName).filter(Boolean).slice(0, MAX_MENTIONS)
  if (asked.length) m.asks = asked
  return m
}

// via: the browser link it was begun through. messageId: the first
// message's.
export function addThread (ydoc, { id = newId(), messageId, quote = '', anchor = null, via = null, ...said }) {
  const thread = new Y.Map()
  ydoc.transact(() => {
    ydoc.getMap(COMMENTS).set(id, thread)
    thread.set('quote', String(quote || '').slice(0, 300))
    const a = cleanAnchor(anchor)
    if (a) thread.set('anchor', a)
    if (typeof via === 'string') thread.set('via', via.slice(0, 40))
    thread.set('userId', said.userId)
    thread.set('at', Date.now())
    thread.set('resolved', false)
    const messages = new Y.Array()
    thread.set('messages', messages)
    messages.push([message({ ...said, id: messageId })])
  })
  return id
}

// Returns the message's id.
export function reply (ydoc, threadId, said) {
  const thread = ydoc.getMap(COMMENTS).get(threadId)
  if (!thread) return null
  const m = message(said)
  ydoc.transact(() => {
    thread.get('messages').push([m])
    if (thread.get('resolved')) thread.set('resolved', false) // a reply reopens it
  })
  return m.id
}

// Only the author of a message can change or delete it.
export function editMessage (ydoc, threadId, messageId, { userId, text, mentions, files }) {
  const messages = ydoc.getMap(COMMENTS).get(threadId)?.get('messages')
  const i = messages ? messages.toArray().findIndex((m) => m.id === messageId) : -1
  if (i < 0 || messages.get(i).userId !== userId) return
  ydoc.transact(() => {
    const m = messages.get(i)
    const next = { ...m, text: clean(text), editedAt: Date.now() }
    if (mentions) { const list = cleanMentions(mentions); if (list.length) next.mentions = list; else delete next.mentions }
    if (files) { const list = cleanFiles(files); if (list.length) next.files = list; else delete next.files }
    messages.delete(i, 1)
    messages.insert(i, [next])
  })
}

export function deleteMessage (ydoc, threadId, messageId, { userId }) {
  const comments = ydoc.getMap(COMMENTS)
  const messages = comments.get(threadId)?.get('messages')
  const i = messages ? messages.toArray().findIndex((m) => m.id === messageId) : -1
  if (i < 0 || messages.get(i).userId !== userId) return
  ydoc.transact(() => {
    messages.delete(i, 1)
    if (!messages.length) comments.delete(threadId)
  })
}

export function setResolved (ydoc, threadId, resolved, { userId }) {
  const thread = ydoc.getMap(COMMENTS).get(threadId)
  if (!thread) return
  ydoc.transact(() => {
    thread.set('resolved', Boolean(resolved))
    thread.set('resolvedBy', resolved ? userId : null)
    thread.set('resolvedAt', resolved ? Date.now() : null)
  })
}

export function readThreads (ydoc) {
  const out = []
  for (const [id, t] of ydoc.getMap(COMMENTS)) {
    if (!(t instanceof Y.Map)) continue
    const messages = (t.get('messages')?.toArray() || []).filter((m) => m && typeof m === 'object')
    if (!messages.length) continue
    out.push({
      id,
      quote: t.get('quote') || '',
      anchor: cleanAnchor(t.get('anchor')),
      via: typeof t.get('via') === 'string' ? t.get('via') : null,
      userId: t.get('userId'),
      at: t.get('at') || 0,
      resolved: Boolean(t.get('resolved')),
      resolvedBy: t.get('resolvedBy') || null,
      resolvedAt: t.get('resolvedAt') || null,
      messages
    })
  }
  return out.sort((a, b) => a.at - b.at)
}

export const openThreadCount = (ydoc) => readThreads(ydoc).filter((t) => !t.resolved).length

// Mentions are written "@Name" in the text; this finds who of `people`
// ([{ userId, name }]) is still mentioned, longest names first.
// "@Maya Lin" mentions Maya Lin, not Maya.
export const mentionsIn = (text, people) => cleanMentions(namedIn(text, people).map((p) => p.userId))
// The same for files ([{ id, name }]).
export const filesIn = (text, files) => cleanFiles(namedIn(text, files))
// And for AI tools ([{ id, name }]).
export const toolsIn = (text, tools) => namedIn(text, tools)
// The files any comment in a file points to.
export const commentLinks = (ydoc) => readThreads(ydoc).flatMap((t) => t.messages).flatMap((m) => cleanFiles(m.files)).map((f) => f.id)

function namedIn (text, named) {
  const out = []
  let rest = String(text)
  const sorted = [...named].filter((p) => p.name).sort((a, b) => b.name.length - a.name.length)
  for (const p of sorted) {
    const re = new RegExp(`@${p.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\p{L}\\p{N}])`, 'gu')
    if (!re.test(rest)) continue
    out.push(p)
    rest = rest.replace(re, ' ')
  }
  return out
}

// ---- commenters ----------------------------------------------------------------

// People with the commenter role may change the comment threads, and answer
// when they're asked about the file (signoff.js), and nothing else. Every computer checks each update from one by applying it to a copy
// of the file and looking at what changed: every changed type must sit
// under the 'comments' root (or be an answer), and nothing may be left waiting for parts it
// depends on (which could land somewhere else later).
export const MAX_COMMENT_UPDATE = 512 * 1024

export function isCommentUpdate (ydoc, update, userId = null) {
  if (!update || update.length > MAX_COMMENT_UPDATE) return false
  const copy = new Y.Doc({ gc: false })
  try {
    Y.applyUpdate(copy, Y.encodeStateAsUpdate(ydoc))
    let ok = true
    copy.on('afterTransaction', (tr) => {
      for (const [type, keys] of tr.changed) {
        const root = rootName(copy, type)
        if (root !== COMMENTS && !(root === SIGNOFF && userId && [...keys].every((k) => String(k).startsWith('answer:') && k.endsWith(`:${userId}`)))) ok = false
      }
    })
    Y.applyUpdate(copy, update)
    return ok && !copy.store.pendingStructs && !copy.store.pendingDs
  } catch {
    return false
  } finally {
    copy.destroy()
  }
}

function rootName (doc, type) {
  while (type?._item) type = type._item.parent
  for (const [name, t] of doc.share) if (t === type) return name
  return null
}
