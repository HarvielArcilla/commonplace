// Chat: messages in a shared folder, from everyone in it, viewers too.
//
// A chat is a file in the folder's space (type 'chat', marked by its
// `chatInfo` map). Each message is one entry of its `chat` map, keyed
// `<author's userId>.<random id>`, holding plain JSON:
//
//   { text, at, name, replaces? }
//
// Like a form's answers (respond.js), an update from someone who can't edit
// is taken only if it adds new entries under their own name and changes
// nothing else, so nobody can write as someone else or touch what others
// said. Editing or deleting a message is a new entry that `replaces` one
// of your own (an empty text deletes it); readers show the latest.

import { $t } from '@commonplace/words'
import crypto from 'node:crypto'
import * as Y from 'yjs'
import { isHex64 } from './ids.js'

export const CHAT = 'chat'
export const CHAT_INFO = 'chatInfo'
export const MAX_CHAT_TEXT = 4000
export const MAX_CHAT_BYTES = 16 * 1024

export const initChat = (ydoc) => ydoc.getMap(CHAT_INFO).set('v', 1)
export const isChatDoc = (ydoc) => ydoc.getMap(CHAT_INFO).get('v') === 1

const keyRe = (userId) => new RegExp(`^${userId}\\.[0-9a-f]{16}$`)

// Whether an update only adds messages written by userId.
export function isChatUpdate (update, userId) {
  if (!update || update.length > MAX_CHAT_BYTES || !isHex64(String(userId))) return false
  let decoded
  try { decoded = Y.decodeUpdate(update) } catch { return false }
  const { structs, ds } = decoded
  if (!structs.length || ds.clients.size) return false
  const key = keyRe(userId)
  return structs.every((s) => s instanceof Y.Item &&
    s.parent === CHAT &&
    typeof s.parentSub === 'string' && key.test(s.parentSub) &&
    s.origin === null && s.rightOrigin === null &&
    s.content instanceof Y.ContentAny && s.content.getLength() === 1)
}

// Writes one message into `ydoc` and returns it as an update, to send.
// (Written in place, as this computer's own client: a long chat doesn't
// grow the state vector a message at a time.)
export function addChatMessage (ydoc, userId, { text, name = '', replaces = null }, origin = 'chat') {
  const value = { text: String(text ?? '').slice(0, MAX_CHAT_TEXT), at: Date.now(), name: String(name).slice(0, 80) }
  if (replaces) {
    if (!keyRe(userId).test(replaces)) throw new Error($t('You can change only your own messages.'))
    value.replaces = replaces
  } else if (!value.text.trim()) throw new Error($t('Enter a message first.'))
  const id = `${userId}.${crypto.randomBytes(8).toString('hex')}`
  let update = null
  const grab = (u, o) => { if (o === origin) update = u }
  ydoc.on('update', grab)
  try { ydoc.transact(() => ydoc.getMap(CHAT).set(id, value), origin) } finally { ydoc.off('update', grab) }
  return { id, update }
}

// The messages, oldest first, each as last written:
// [{ id, userId, name, text, at, editedAt? }]. Deleted ones are left out.
export function readChat (ydoc) {
  const originals = []
  const latest = new Map() // id -> newest replacement
  for (const [id, v] of ydoc.getMap(CHAT).entries()) {
    if (!v || typeof v !== 'object' || typeof v.text !== 'string') continue
    const userId = id.split('.')[0]
    if (v.replaces) {
      // (Only the author's own replacements count.)
      if (v.replaces.split('.')[0] !== userId) continue
      const prev = latest.get(v.replaces)
      if (!prev || prev.at < v.at || (prev.at === v.at && prev.id < id)) latest.set(v.replaces, { ...v, id })
    } else originals.push({ id, userId, name: v.name || '', text: v.text, at: Number(v.at) || 0 })
  }
  const out = []
  for (const m of originals) {
    const r = latest.get(m.id)
    if (r && !r.text.trim()) continue
    out.push(r ? { ...m, text: r.text, editedAt: Number(r.at) || 0 } : m)
  }
  return out.sort((a, b) => a.at - b.at || (a.id < b.id ? -1 : 1))
}
