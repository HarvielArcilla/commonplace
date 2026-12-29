// A mailbox, shared: the messages fetched from a connected account, and
// what the team sees about the connection. The sign-in itself never goes
// in here; it stays on the computer that connected (see the desktop app).

import { $t } from '@commonplace/words'

export const MESSAGES = 'messages' // id -> message (as parse.js makes it, plus uid, folder, seen; sentFrom: one that went out)
export const ACCOUNT = 'account' // host, port, secure, user, folder; smtp: { host, port, user }; signature; keepers: which computers can send; and status written by the computer that syncs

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

// Read by somebody here: read, for everyone with the mailbox. tell: the mail
// server isn't told yet (imap.js does, where it may).
export function markSeen (ydoc, list) {
  const map = messagesMap(ydoc)
  const fresh = list.filter((m) => map.get(m.id)?.seen === false)
  if (fresh.length) ydoc.transact(() => { for (const m of fresh) map.set(m.id, { ...map.get(m.id), seen: true, tell: true }) }, 'local')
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

export const who = (a) => a?.name || a?.address || $t('Unknown sender')

// The server an account sends through, as far as one can guess.
export function smtpFor (user, imapHost) {
  const domain = String(user).toLowerCase().split('@')[1] || ''
  const known = [[/^(gmail|googlemail)\.com$/, 'smtp.gmail.com', 465], [/^(icloud|me|mac)\.com$/, 'smtp.mail.me.com', 587], [/^yahoo\./, 'smtp.mail.yahoo.com', 465], [/^aol\.com$/, 'smtp.aol.com', 465], [/^fastmail\.(com|fm)$/, 'smtp.fastmail.com', 465], [/^(outlook|hotmail|live|msn)\./, 'smtp-mail.outlook.com', 587]].find(([re]) => re.test(domain))
  if (known) return { host: known[1], port: known[2] }
  if (/gmail\.com$/.test(imapHost)) return { host: 'smtp.gmail.com', port: 465 }
  if (/office365\.com$/.test(imapHost)) return { host: 'smtp.office365.com', port: 587 }
  return { host: String(imapHost || '').replace(/^(imap|mail)\./, (m, w) => (w === 'imap' ? 'smtp.' : m)), port: 465 }
}

export function preview (ydoc) {
  const a = readAccount(ydoc)
  const n = messagesMap(ydoc).size
  if (!a) return $t('Not connected yet')
  return $t('{user} · {n, plural, one {# message} other {# messages}}', { user: a.user, n })
}
