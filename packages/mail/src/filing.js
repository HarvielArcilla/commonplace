// Where a message is, putting it somewhere else, and what to do with new mail
// by itself.
//
//   ydoc.getMap('mail.filed')   fields, by a message's id: to, by, byName, at.
//        Somebody put it there. A computer with the account does the same on
//        the mail server if it's allowed to (imap.js), and then this is gone:
//        the message says where it is itself, by `folder`.
//   ydoc.getMap('mail.rules')   id -> { name, ifs: [{ field, has }], who,
//        whoName, to, seen, done, at }: for each new message that's all of `ifs`
//
// A place is 'inbox', 'archive', 'trash', 'junk' or 'sent'; 'away' (it left
// the inbox somewhere else, such as on a phone); or 'in:<folder>'.

import { $t } from '@commonplace/words'
import { drop, gather, put } from '@commonplace/core/fields'
import { newId } from '@commonplace/core/ids'
import { messagesMap, readAccount } from './model.js'
import { setWork } from './drafts.js'

export const FILED = 'mail.filed'
export const RULES = 'mail.rules'
export const MOST_RULES = 200
export const PLACES = { inbox: $t('Inbox'), archive: $t('Archive'), junk: $t('Junk'), trash: $t('Trash') }
const IN = 'in:'

// The account's folders, as whoever connected it last saw them:
// [{ path, name, use }]. use: one of the places, or null.
export const foldersOf = (account) => (Array.isArray(account?.folders) ? account.folders : []).filter((f) => f && typeof f.path === 'string').slice(0, 500).map((f) => ({ path: f.path, name: String(f.name || f.path), use: typeof f.use === 'string' ? f.use : null }))
export const followed = (account) => (Array.isArray(account?.follow) ? account.follow : []).filter((p) => typeof p === 'string')

// A function that says where a message is.
export function placing (ydoc) {
  const account = readAccount(ydoc)
  const filed = gather(ydoc.getMap(FILED), 'to')
  const uses = new Map(foldersOf(account).filter((f) => f.use).map((f) => [f.path, f.use]))
  const inbox = account?.folder || 'INBOX'
  return (m) => {
    const said = filed.get(m.id)?.to
    if (typeof said === 'string') return said
    if (m.left) return 'away'
    if (m.sentFrom) return 'sent'
    if (!m.folder || m.folder === inbox) return 'inbox'
    return uses.get(m.folder) || `${IN}${m.folder}`
  }
}

export const isPlace = (to) => typeof to === 'string' && (Object.hasOwn(PLACES, to) || (to.startsWith(IN) && to.length < 500))
export const folderIn = (place) => (place.startsWith(IN) ? place.slice(IN.length) : null)
export const inFolder = (path) => `${IN}${path}`

// Puts messages somewhere. (What the account sent stays with what it sent,
// unless it's thrown away.)
export function file (ydoc, messages, to, { by = null, byName = null } = {}) {
  if (!isPlace(to)) return
  const at = Date.now()
  ydoc.transact(() => { for (const m of messages) if (!m.sentFrom || to === 'trash') put(ydoc.getMap(FILED), m.id, { to, by, byName, at }) }, 'local')
}
export const filedNow = (ydoc) => gather(ydoc.getMap(FILED), 'to')
export const unfile = (ydoc, id) => ydoc.transact(() => drop(ydoc.getMap(FILED), id), 'local')

// ---- rules -------------------------------------------------------------------------

export const FIELDS = { from: $t('From'), to: $t('To or Cc'), subject: $t('Subject'), words: $t('Message') }
const line = (list) => (list || []).map((a) => `${a.name} ${a.address}`).join(' ')
const says = { from: (m) => line(m.from), to: (m) => `${line(m.to)} ${line(m.cc)}`, subject: (m) => m.subject, words: (m) => m.text }

const sound = (r) => r && Array.isArray(r.ifs) && r.ifs.some((c) => Object.hasOwn(FIELDS, c?.field) && typeof c.has === 'string' && c.has.trim())
export const readRules = (ydoc) => [...ydoc.getMap(RULES).entries()].filter(([, r]) => sound(r)).map(([id, r]) => ({ ...r, id, name: String(r.name || ''), ifs: r.ifs.filter((c) => Object.hasOwn(FIELDS, c?.field) && typeof c.has === 'string' && c.has.trim()).slice(0, 10) })).sort((a, b) => (a.at || 0) - (b.at || 0)).slice(0, MOST_RULES)
export function setRule (ydoc, rule, id = newId()) { ydoc.transact(() => ydoc.getMap(RULES).set(id, { at: Date.now(), ...rule }), 'local'); return id }
export const dropRule = (ydoc, id) => ydoc.transact(() => ydoc.getMap(RULES).delete(id), 'local')
export const matches = (rule, m) => rule.ifs.every(({ field, has }) => String(says[field](m) || '').toLowerCase().includes(has.trim().toLowerCase()))

// Does what the rules say with new messages. (Twice does no more than once,
// so it doesn't matter if two computers with the account both do it.)
export function applyRules (ydoc, ids) {
  const rules = readRules(ydoc)
  if (!rules.length) return 0
  let n = 0
  for (const id of ids) {
    const m = messagesMap(ydoc).get(id)
    if (!m || m.sentFrom) continue
    for (const r of rules) {
      if (!matches(r, m)) continue
      n++
      const one = { ...m, id }
      if (r.who || r.done) setWork(ydoc, [one], { ...(r.who ? { who: String(r.who), whoName: String(r.whoName || '') } : {}), ...(r.done ? { done: Math.max(Date.now(), m.date || 0), doneBy: r.name || $t('A rule') } : {}) })
      if (r.seen && m.seen === false) messagesMap(ydoc).set(id, { ...messagesMap(ydoc).get(id), seen: true, tell: true })
      if (isPlace(r.to)) file(ydoc, [one], r.to, { byName: r.name || $t('A rule') })
    }
  }
  return n
}

// ---- answering while somebody's away -------------------------------------------------

export const AGAIN_AFTER = 4 * 864e5 // the same person is told at most this often
const ROBOT = /^(no-?reply|do-?not-?reply|mailer-daemon|postmaster|bounces?|notifications?)([+.@-]|$)/i

// Who to tell, or null. away: { on, from, to } (days). told: address -> when.
// Never a list, a robot, or another automatic answer: two of those could go
// on answering each other.
export function whoToTell (m, { mine, away, told = {}, now = Date.now() }) {
  if (!away?.on || !m || m.sentFrom || m.auto) return null
  const day = (at) => { const d = new Date(at); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}` }
  if ((away.from && day(now) < away.from) || (away.to && day(now) > away.to)) return null
  if ((m.date || 0) < now - 2 * 864e5) return null
  const who = m.from?.[0]?.address
  const me = String(mine || '').toLowerCase()
  if (!who || who === me || ROBOT.test(who)) return null
  if (![...(m.to || []), ...(m.cc || [])].some((a) => a.address === me)) return null
  return now - (told[who] || 0) < AGAIN_AFTER ? null : who
}
