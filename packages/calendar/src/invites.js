// Invitations by email (iTIP): events people are asked to, and what they
// say. An event we ask people to is known by '<its id>@commonplace'
// everywhere, so their answers find it.
//
// Who's asked is on the event itself, each under 'guest:<address>' ->
// { name, says, at }: two answers at once are both kept. from: who asks.

import { $t } from '@commonplace/words'
import { EVENTS, addEvent, readEvent, updateEvent } from './model.js'
import { OURS, eventMessage, eventsIn } from './ics.js'

export const SAYS = { yes: $t('Accepted'), maybe: $t('Maybe'), no: $t('Declined'), '': $t('No reply yet') }
const plain = (address) => String(address || '').trim().toLowerCase()

// What an .ics that came in the mail asks or says:
// { method, id, event, title }, or null.
export function readInvite (text) {
  if (typeof text !== 'string' || !/BEGIN:VCALENDAR/i.test(text)) return null
  const lines = text.replace(/\r\n?/g, '\n')
  const method = (/^METHOD:\s*(\w+)/mi.exec(lines)?.[1] || '').toUpperCase()
  if (!['REQUEST', 'REPLY', 'CANCEL'].includes(method)) return null
  const first = eventsIn(lines)[0]
  if (!first) return null
  delete first.event.asked // (that's for our own files to say)
  const ours = first.uid.endsWith(OURS)
  const id = ours ? first.uid.slice(0, -OURS.length) : first.uid
  return { method, id, event: { ...first.event, ...(ours || /@/.test(id) ? {} : { uid: id }) }, title: first.event.title }
}

// Asks people to an event, tells them it's changed (a higher number), or
// that it's off.
export const inviteIcs = (id, e, { off = false } = {}) => eventMessage(off ? 'CANCEL' : 'REQUEST', id, off ? { ...e, off } : e)
// Says whether you're going.
export function replyIcs ({ id, event }, { address, name, says }) {
  const only = Object.fromEntries(Object.entries(event).filter(([k]) => !k.startsWith('guest:')))
  return eventMessage('REPLY', id, { ...only, notes: '', [`guest:${plain(address)}`]: { name, says } })
}
export const ANSWERS = { yes: $t('Accepted'), maybe: $t('Tentative'), no: $t('Declined') }

// ---- on an event -------------------------------------------------------------------

export const guestsOf = (e) => Object.entries(e || {})
  .filter(([k, g]) => k.startsWith('guest:') && g && typeof g === 'object')
  .map(([k, g]) => ({ address: k.slice(6), name: String(g.name || ''), says: Object.hasOwn(SAYS, g.says) ? g.says : '', at: g.at || 0 }))
  .sort((a, b) => (a.address < b.address ? -1 : 1))

// The people asked, as fields of the event: new ones added, ones left out
// gone, and what the others said kept.
export function guestFields (e, people) {
  const next = new Map(people.map((p) => [plain(p.address), p]))
  return {
    ...Object.fromEntries(guestsOf(e).filter((g) => !next.has(g.address)).map((g) => [`guest:${g.address}`, null])),
    ...Object.fromEntries([...next].filter(([a]) => !e?.[`guest:${a}`]).map(([a, p]) => [`guest:${a}`, { name: p.name || '', says: '', at: 0 }]))
  }
}

// Someone's answer, onto the event it's about. from: who the mail is from,
// who can answer only for themselves, and only if they were asked.
export function takeAnswer (ydoc, invite, { from, at = Date.now() }) {
  const e = readEvent(ydoc, invite.id)
  const key = `guest:${plain(from)}`
  const was = e?.[key]
  const says = invite.event[key]?.says
  if (invite.method !== 'REPLY' || !was || says == null || (was.at || 0) >= at) return false
  updateEvent(ydoc, invite.id, { [key]: { name: was.name || invite.event[key].name, says, at } })
  return true
}

// An event somebody asked you to, put in a calendar; or changed, or taken
// out, if it's theirs. (An invitation that has the name of an event of
// yours, or of somebody else's, can't touch it.) -> 'added', 'changed',
// 'gone' or null.
export function takeInvite (ydoc, invite) {
  const was = readEvent(ydoc, invite.id)
  const theirs = Boolean(was?.from) && !was.asked && was.from === invite.event.from
  if (was && !theirs) return null
  if (invite.method === 'CANCEL') { if (was) ydoc.getMap(EVENTS).delete(invite.id); return was ? 'gone' : null }
  if (was && (was.number || 0) > (invite.event.number || 0)) return null
  if (was) updateEvent(ydoc, invite.id, invite.event); else addEvent(ydoc, { ...invite.event, id: invite.id })
  return was ? 'changed' : 'added'
}
