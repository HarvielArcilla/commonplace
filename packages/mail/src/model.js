// A mailbox, shared: the messages fetched from a connected account, and
// what the team sees about the connection. The sign-in itself never goes
// in here; it stays on the computer that connected (see the desktop app).

export const MESSAGES = 'messages' // id -> message (as parse.js makes it, plus uid, folder, seen)
export const ACCOUNT = 'account' // host, port, secure, user, folder; and status written by the computer that syncs

export const messagesMap = (ydoc) => ydoc.getMap(MESSAGES)
export const accountMap = (ydoc) => ydoc.getMap(ACCOUNT)

export function initMail () {}

export function readAccount (ydoc) {
  const a = accountMap(ydoc).toJSON()
  return a.host ? a : null
}

export function setAccount (ydoc, patch) {
  ydoc.transact(() => { for (const [k, v] of Object.entries(patch)) accountMap(ydoc).set(k, v) }, 'local')
}

export const readMessages = (ydoc) => [...messagesMap(ydoc).entries()]
  .map(([id, m]) => ({ id, ...m }))
  .sort((a, b) => (b.date || 0) - (a.date || 0))

export function addMessages (ydoc, list) {
  const map = messagesMap(ydoc)
  ydoc.transact(() => { for (const m of list) if (!map.has(m.id)) map.set(m.id, m) }, 'local')
}

// Messages gathered into conversations: by the references they carry,
// falling back to the subject without "Re:" / "Fwd:".
export function threads (list) {
  const byMsgId = new Map()
  const groups = new Map()
  const bare = (s) => String(s || '').replace(/^\s*((re|fwd?|aw|sv|wg)\s*(\[\d+\])?\s*:\s*)+/i, '').trim().toLowerCase()
  const sorted = [...list].sort((a, b) => (a.date || 0) - (b.date || 0))
  for (const m of sorted) {
    const parents = [m.inReplyTo, ...(m.references || [])].filter(Boolean)
    // A reply joins what it answers; one whose start we don't have joins
    // others with its subject; a new message starts its own.
    const key = parents.map((p) => byMsgId.get(p)).find(Boolean) ||
      (parents.length && bare(m.subject) ? `s:${bare(m.subject)}` : `m:${m.id}`)
    if (m.messageId) byMsgId.set(m.messageId, key)
    if (!groups.has(key)) groups.set(key, [])
    groups.get(key).push(m)
  }
  return [...groups.values()]
    .map((msgs) => ({ id: msgs[0].id, subject: msgs[0].subject, messages: msgs, last: msgs[msgs.length - 1], unread: msgs.some((x) => x.seen === false) }))
    .sort((a, b) => (b.last.date || 0) - (a.last.date || 0))
}

export const who = (a) => a?.name || a?.address || 'Unknown sender'

export function preview (ydoc) {
  const a = readAccount(ydoc)
  const n = messagesMap(ydoc).size
  if (!a) return 'Not connected yet'
  return `${a.user} · ${n} message${n === 1 ? '' : 's'}`
}
