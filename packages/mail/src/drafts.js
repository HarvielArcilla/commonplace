// Writing mail together, and working through an inbox together.
//
//   ydoc.getMap('mail.drafts')  fields (core/fields.js): '<id>.<field>'.
//        to, cc, bcc: as they're typed; subject; quote: what's answered;
//        answers: { id, messageId, references }; ics, method: an invitation; by, byName, at: who started it, and when;
//        state (below); keeper: the computer that's to send it; asked, askedBy,
//        sentAt, error
//   ydoc.getMap('mail.words')   id -> Y.Text: what a draft says
//   ydoc.getMap('mail.files')   id -> { draft, name, size, bytes }: what goes
//        with a draft, in the mailbox itself, so whichever computer sends it
//        has it. Gone once it's sent.
//   ydoc.getMap('mail.work')    fields, by the id of a message in the
//        conversation: who, whoName, done, doneBy, later (when it's back), at
//   ydoc.getMap('mail.notes')   id -> { on: a message's id, by, name, at, text }:
//        what the team says to each other. Never sent.
//
// A draft is sent by one computer: the one named as its keeper, which has the
// account's password. So it can't go twice, however many have the mailbox
// open. It's marked as going before it goes; if that computer stops in
// between, it says it may have gone, and somebody decides.

import { $t, locale } from '@commonplace/words'
import * as Y from 'yjs'
import { drop, gather, put } from '@commonplace/core/fields'
import { newId } from '@commonplace/core/ids'

export const DRAFTS = 'mail.drafts'
export const WORDS = 'mail.words'
export const FILES = 'mail.files'
export const WORK = 'mail.work'
export const NOTES = 'mail.notes'
export const [DRAFT, WAITING, GOING, SENT, FAILED, UNSURE] = ['draft', 'waiting', 'going', 'sent', 'failed', 'unsure']
export const MOST_PEOPLE = 100 // in one message
export const MOST_A_DAY = 300 // messages others ask one computer to send
export const MOST_BYTES = 15 * 1024 * 1024 // of files, with one message

export function newDraft (ydoc, { text = '', ...fields } = {}) {
  const id = newId()
  ydoc.transact(() => {
    put(ydoc.getMap(DRAFTS), id, { state: DRAFT, at: Date.now(), to: '', subject: '', ...fields })
    ydoc.getMap(WORDS).set(id, new Y.Text(text))
  }, 'local')
  return id
}
export const readDrafts = (ydoc) => [...gather(ydoc.getMap(DRAFTS), 'state')].map(([id, d]) => ({ ...d, id })).sort((a, b) => (b.at || 0) - (a.at || 0))
export const filesOf = (ydoc, draft) => [...ydoc.getMap(FILES).entries()].filter(([, f]) => f?.draft === draft && f.bytes instanceof Uint8Array).map(([id, f]) => ({ ...f, id, name: String(f.name || 'file'), size: f.bytes.length }))
export function attach (ydoc, draft, { name, bytes }) {
  if (filesOf(ydoc, draft).reduce((n, f) => n + f.size, bytes.length) > MOST_BYTES) throw new Error($t('This message is too large for email. Share the file instead, and include its link in the message.'))
  ydoc.transact(() => ydoc.getMap(FILES).set(newId(), { draft, name: String(name).slice(0, 200), bytes }), 'local')
}
export const detach = (ydoc, id) => ydoc.transact(() => ydoc.getMap(FILES).delete(id), 'local')
export const readDraft = (ydoc, id) => readDrafts(ydoc).find((d) => d.id === id) || null
export const setDraft = (ydoc, id, fields) => ydoc.transact(() => { if (ydoc.getMap(DRAFTS).has(`${id}.state`)) put(ydoc.getMap(DRAFTS), id, fields) }, 'local')
export const dropDraft = (ydoc, id) => ydoc.transact(() => { drop(ydoc.getMap(DRAFTS), id); ydoc.getMap(WORDS).delete(id); for (const f of filesOf(ydoc, id)) ydoc.getMap(FILES).delete(f.id) }, 'local')
// (A record that isn't there is told apart by `state`, so a late change to
// one that's gone doesn't bring it back.)
export const wordsFor = (ydoc, id) => { const t = ydoc.getMap(WORDS).get(id); return t instanceof Y.Text ? t : null }

// Asks for it to be sent, by a computer that can.
export const askToSend = (ydoc, id, { keeper, by, byName }) => setDraft(ydoc, id, { state: WAITING, keeper, askedBy: by, askedName: byName, asked: Date.now(), error: null })

// "Maya Lin <maya@example.org>, tom@example.org" -> { people, wrong }.
export function peopleIn (typed) {
  const people = []
  const wrong = []
  for (const part of String(typed || '').match(/(?:"[^"]*"|<[^>]*>|[^,;\n])+/g) || []) {
    const s = part.trim()
    if (!s) continue
    const m = /^(?:"?([^"<]*?)"?\s*)<([^<>\s]+)>$/.exec(s)
    const [name, address] = m ? [m[1].trim(), m[2]] : ['', s]
    if (/^[^\s@,;<>"()]+@[^\s@,;<>"()]+\.[^\s@,;<>"()]+$/.test(address) && address.length < 255) people.push({ name: name.replace(/[\r\n]+/g, ' ').slice(0, 200), address: address.toLowerCase() })
    else wrong.push(s)
  }
  return { people: [...new Map(people.map((p) => [p.address, p])).values()], wrong }
}
export const typedAs = (list) => list.map((a) => (a.name && a.name !== a.address ? `${/[,;<>"]/.test(a.name) ? `"${a.name.replace(/"/g, '')}"` : a.name} <${a.address}>` : a.address)).join(', ')

// Why a draft can't go yet, or null.
export function notReady (d) {
  const all = [d.to, d.cc, d.bcc].map(peopleIn)
  const wrong = all.flatMap((x) => x.wrong)
  if (wrong.length) return $t('“{wrong}” isn’t an email address.', { wrong: wrong[0] })
  const n = all.reduce((s, x) => s + x.people.length, 0)
  if (!n) return $t('Add at least one recipient.')
  if (n > MOST_PEOPLE) return $t('A message can have up to {MOSTPEOPLE} recipients.', { MOSTPEOPLE: MOST_PEOPLE })
  return null
}

// An answer to a message: who it goes to, what it's called, what it quotes.
// all: everyone it went to, too. mine: the account's own address.
export function answer (m, { all = false, mine = '' } = {}) {
  const me = String(mine).toLowerCase()
  const back = m.from?.some((a) => a.address === me) ? m.to : m.from
  const others = all ? [...(m.to || []), ...(m.cc || [])].filter((a) => a.address !== me && !back.some((b) => b.address === a.address)) : []
  const when = m.date ? new Date(m.date).toLocaleString(locale(), { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' }) : ''
  const who = m.from?.[0]
  return {
    to: typedAs(back || []),
    cc: typedAs([...new Map(others.map((a) => [a.address, a])).values()]),
    subject: /^\s*re:/i.test(m.subject || '') ? m.subject : $t('Re: {subject}', { subject: m.subject || '' }).trim(),
    quote: `${when ? $t('On {when}, {name} wrote:', { when, name: who?.name || who?.address || $t('Someone') }) : $t('{name} wrote:', { name: who?.name || who?.address || $t('Someone') })}\n${String(m.text || '').slice(0, 20000).split('\n').map((l) => `> ${l}`).join('\n')}`,
    answers: { id: m.id, messageId: m.messageId || '', references: [...(m.references || []), m.messageId].filter(Boolean).slice(-30) }
  }
}
export function forward (m) {
  return {
    to: '',
    subject: /^\s*fwd?:/i.test(m.subject || '') ? m.subject : $t('Fwd: {subject}', { subject: m.subject || '' }).trim(),
    quote: ['---------- Forwarded message ----------', $t('From: {typedAs}', { typedAs: typedAs(m.from || []) }), m.date ? $t('Date: {toUTCString}', { toUTCString: new Date(m.date).toUTCString() }) : null, $t('Subject: {subject}', { subject: m.subject || '' }), $t('To: {typedAs}', { typedAs: typedAs(m.to || []) }), '', String(m.text || '').slice(0, 100000)].filter((l) => l != null).join('\n')
  }
}

// ---- the inbox, as work ------------------------------------------------------------

export const readWork = (ydoc) => gather(ydoc.getMap(WORK), 'at')
// How a conversation stands: { who, whoName, done, later }. (Said on any
// message in it, and the last to be said counts. One that's done, or put off
// until later, and then has a new message is back.)
export function workOn (work, messages, now = Date.now()) {
  const said = messages.map((m) => work.get(m.id)).filter(Boolean).sort((a, b) => (b.at || 0) - (a.at || 0))[0]
  if (!said) return { who: null, whoName: null, done: false, later: null }
  const last = Math.max(...messages.filter((m) => !m.sentFrom).map((m) => m.date || 0))
  return { who: said.who || null, whoName: said.whoName || null, done: Boolean(said.done && said.done >= last), doneBy: said.doneBy || null, later: said.later > now && said.at >= last ? said.later : null }
}
export function setWork (ydoc, messages, fields) {
  ydoc.transact(() => {
    const now = workOn(readWork(ydoc), messages)
    put(ydoc.getMap(WORK), messages[0].id, { who: now.who, whoName: now.whoName, done: now.done ? Date.now() : null, doneBy: now.doneBy, later: now.later, ...fields, at: Date.now() })
  }, 'local')
}

export const readNotes = (ydoc) => [...ydoc.getMap(NOTES).entries()].filter(([, n]) => n && typeof n.text === 'string').map(([id, n]) => ({ ...n, id })).sort((a, b) => (a.at || 0) - (b.at || 0))
export const addNote = (ydoc, { on, by, name, text }) => ydoc.transact(() => ydoc.getMap(NOTES).set(newId(), { on, by, name, at: Date.now(), text: String(text).slice(0, 10000) }), 'local')
export const dropNote = (ydoc, id) => ydoc.transact(() => ydoc.getMap(NOTES).delete(id), 'local')
