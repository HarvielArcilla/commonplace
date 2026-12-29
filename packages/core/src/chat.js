// Chat: messages from everyone in a shared folder or a conversation,
// viewers too.
//
// A chat is a file (marked by its `chatInfo` map). Each message is one entry
// of its `chat` map, keyed `<author's userId>.<random id>`, holding plain JSON:
//
//   { text, at, name, replaces?, to?, file? }   to: the message it answers
//                                          file: { invite, title, type, picture? }
//
// (picture: { src, w, h }, a photo sent as it looks, small: a JPEG as a data
// URL. The photo itself is only downloaded by whoever opens it.)
//
// Like a form's answers (respond.js), an update from someone who can't edit
// is taken only if it adds new entries under their own name and changes
// nothing else, so nobody can write as someone else or touch what others
// said. Editing or deleting a message is a new entry that `replaces` one
// of your own (an empty text deletes it); readers show the latest.
//
// Entries without text aren't messages. In a conversation (drive/parts/
// messages.js):
//
//   { got: [ids], at }   the messages that arrived on this person's computer
//   { read: [ids], at }  the ones they've read, if they let others see that
//   { join: { secret, title }, at }   they were added to a group
//   { left: true, at }   they left
//
// And in any chat:
//
//   { on: id, mark, off?, at }   a reaction to a message, or (off) taken back
//
// (ids: a message's random part.) Whoever writes `got` has them, and nobody
// can write it for someone else, so "Delivered" is never a guess
// (proofs/Messages.lean).

import { $t } from '@commonplace/words'
import crypto from 'node:crypto'
import * as Y from 'yjs'
import { isHex64 } from './ids.js'

export const CHAT = 'chat'
export const CHAT_INFO = 'chatInfo'
export const MAX_CHAT_TEXT = 4000
export const MAX_CHAT_BYTES = 64 * 1024
const MAX_PICTURE = 40000 // characters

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

// Writes one entry into `ydoc` and returns it as an update, to send.
// (Written in place, as this computer's own client: a long chat doesn't
// grow the state vector a message at a time.)
export function addChatEntry (ydoc, userId, value, origin = 'chat') {
  const id = `${userId}.${crypto.randomBytes(8).toString('hex')}`
  let update = null
  const grab = (u, o) => { if (o === origin) update = u }
  ydoc.on('update', grab)
  try { ydoc.transact(() => ydoc.getMap(CHAT).set(id, value), origin) } finally { ydoc.off('update', grab) }
  return { id, update }
}

const isId = (x) => typeof x === 'string' && /^[0-9a-f]{64}\.[0-9a-f]{16}$/.test(x)

// A message, checked: { text, name, replaces?, to?, file? }.
export function chatMessage (userId, { text, name = '', replaces = null, to = null, file = null }) {
  const value = { text: String(text ?? '').slice(0, MAX_CHAT_TEXT), at: Date.now(), name: String(name).slice(0, 80) }
  if (file) value.file = cleanFile(file)
  if (isId(to) && !replaces) value.to = to
  if (replaces) {
    if (!keyRe(userId).test(replaces)) throw new Error($t('You can change only your own messages.'))
    value.replaces = replaces
  } else if (!value.text.trim() && !value.file) throw new Error($t('Enter a message first.'))
  return value
}

export const addChatMessage = (ydoc, userId, message, origin) => addChatEntry(ydoc, userId, chatMessage(userId, message), origin)

const cleanFile = (f) => (f && typeof f === 'object' && typeof f.invite === 'string' && f.invite.length <= 4000
  ? { invite: f.invite, title: String(f.title || '').slice(0, 200), type: String(f.type || '').slice(0, 40), ...(cleanPicture(f.picture) ? { picture: cleanPicture(f.picture) } : {}) }
  : null)
const cleanPicture = (p) => (typeof p?.src === 'string' && p.src.startsWith('data:image/jpeg;base64,') && p.src.length <= MAX_PICTURE && [p.w, p.h].every((n) => Number.isInteger(n) && n > 0 && n <= 4096) ? { src: p.src, w: p.w, h: p.h } : null)

// A small JPEG's data URL as a message's picture, or null if it won't do.
export function chatPicture (src) {
  const size = typeof src === 'string' && jpegSize(Buffer.from(src.slice(src.indexOf(',') + 1), 'base64'))
  return size ? cleanPicture({ src, ...size }) : null
}

// How big a JPEG is, from its frame header.
function jpegSize (b) {
  for (let at = 2; at + 9 < b.length && b[at] === 0xff; at += 2 + b.readUInt16BE(at + 2)) {
    const kind = b[at + 1]
    if (kind >= 0xc0 && kind <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(kind)) return { h: b.readUInt16BE(at + 5), w: b.readUInt16BE(at + 7) }
  }
  return null
}

// The messages, oldest first, each as last written:
// [{ id, userId, name, text, at, editedAt?, to?, file? }]. Deleted ones are left out.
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
    } else originals.push({ id, userId, name: v.name || '', text: v.text.slice(0, MAX_CHAT_TEXT), at: Number(v.at) || 0, ...(isId(v.to) ? { to: v.to } : {}), ...(cleanFile(v.file) ? { file: cleanFile(v.file) } : {}) })
  }
  const out = []
  for (const m of originals) {
    const r = latest.get(m.id)
    if (r ? !r.text.trim() : !m.text.trim() && !m.file) continue
    out.push(r ? { ...m, text: r.text.slice(0, MAX_CHAT_TEXT), editedAt: Number(r.at) || 0 } : m)
  }
  return out.sort((a, b) => a.at - b.at || (a.id < b.id ? -1 : 1))
}

// ---- reactions ----------------------------------------------------------------------

export const REACTIONS = ['👍', '❤️', '😂', '🎉', '😮', '😢', '👀', '✅']
const isMark = (x) => typeof x === 'string' && x.length <= 16 && /\p{Extended_Pictographic}/u.test(x) && !/[\p{L}\p{N}\s<>&]/u.test(x)

export function chatReaction (id, mark, off = false) {
  if (!isId(id) || !isMark(mark)) throw new Error($t('That reaction can’t be used.'))
  return { on: id, mark, ...(off ? { off: true } : {}), at: Date.now() }
}

// Reactions as they stand in some chats, message id -> [{ mark, by: [userId] }],
// the one used first on it first.
export function readReactions (ydocs) {
  const last = new Map() // who, on what, with what -> the latest said
  for (const ydoc of ydocs) for (const [id, v] of ydoc.getMap(CHAT).entries()) {
    if (!v || typeof v !== 'object' || !isId(v.on) || !isMark(v.mark)) continue
    const userId = id.split('.')[0]
    const key = `${userId} ${v.on} ${v.mark}`
    const [at, was] = [Number(v.at) || 0, last.get(key)]
    if (!was || was.at < at || (was.at === at && was.id < id)) last.set(key, { id, userId, on: v.on, mark: v.mark, off: v.off === true, at, first: Math.min(at, was?.first ?? at) }); else was.first = Math.min(was.first, at)
  }
  const out = new Map()
  for (const r of [...last.values()].filter((r) => !r.off).sort((a, b) => a.first - b.first || (a.id < b.id ? -1 : 1))) {
    if (!out.has(r.on)) out.set(r.on, [])
    const list = out.get(r.on)
    const same = list.find((x) => x.mark === r.mark)
    if (same) same.by.push(r.userId); else list.push({ mark: r.mark, by: [r.userId] })
  }
  return out
}

// The entries that aren't messages: [{ userId, at, got?, read?, join?, left? }].
export function readChatNotes (ydoc) {
  const ids = (list) => (Array.isArray(list) ? list.filter((x) => /^[0-9a-f]{16}$/.test(x)) : null)
  const out = []
  for (const [id, v] of ydoc.getMap(CHAT).entries()) {
    if (!v || typeof v !== 'object' || typeof v.text === 'string') continue
    out.push({ userId: id.split('.')[0], at: Number(v.at) || 0, got: ids(v.got), read: ids(v.read), join: v.join && typeof v.join === 'object' ? v.join : null, left: v.left === true })
  }
  return out
}

// Where a message is in the file: whose session wrote it and how far in.
// Someone who has that much of the session has the message.
export function chatPlace (ydoc, id) {
  const item = ydoc.getMap(CHAT)._map.get(id)
  return item ? { client: item.id.client, clock: item.id.clock } : null
}
