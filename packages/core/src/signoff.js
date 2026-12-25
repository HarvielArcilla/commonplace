// Asking people about a file, and what they said: to approve it, or to say
// they've read it. Kept in the file, for every kind of file, and no DOM or
// Node code here.
//
//   ydoc.getMap('signoff')
//     'ask:<id>'              { kind: 'approve' | 'read', people: [userId] or
//                               null for everyone, by, at, due, note, ended }
//     'answer:<id>:<userId>'  { yes, at, note, look, sig }
//
// Someone's answer is signed with their key, over which file and ask it's
// about and how the file looked then (`look`, a hash of what's in it). So
// nobody can answer for someone else, and it shows when a file has changed
// since it was approved. People who may comment may answer (threads.js).

import { $t } from '@commonplace/words'

export const SIGNOFF = 'signoff'
export const ASKS = { approve: 'Approve', read: 'Read' }
const ID = /^[a-z0-9]{4,24}$/
const DAY = /^\d{4}-\d{2}-\d{2}$/
const USER = /^[0-9a-f]{64}$/

export const signoffProof = (docId, askId, { yes, at, note, look }) => `commonplace/signoff|${docId}|${askId}|${yes ? 'yes' : 'no'}|${at}|${look || ''}|${note || ''}`

export function addAsk (ydoc, { id, kind, people = null, by, due = null, note = '' }) {
  if (!ASKS[kind]) throw new Error($t('Request either approval or a read confirmation.'))
  ydoc.transact(() => ydoc.getMap(SIGNOFF).set(`ask:${id}`, { kind, people: people ? [...new Set(people)].slice(0, 500) : null, by, at: Date.now(), due: DAY.test(due || '') ? due : null, note: String(note || '').trim().slice(0, 500) }), 'local-meta')
}

export function endAsk (ydoc, id) {
  const map = ydoc.getMap(SIGNOFF)
  const ask = map.get(`ask:${id}`)
  if (ask) ydoc.transact(() => map.set(`ask:${id}`, { ...ask, ended: Date.now() }), 'local-meta')
}

export const setAnswer = (ydoc, id, userId, answer) => ydoc.transact(() => ydoc.getMap(SIGNOFF).set(`answer:${id}:${userId}`, answer), 'local-meta')

// [{ id, kind, people, by, at, due, note, ended, answers: [{ userId, yes, at,
// note, look }] }], the newest first. verify(userId, proof, sig): whether an
// answer is really theirs; others are left out.
export function readSignoff (ydoc, docId, verify) {
  const map = ydoc.getMap(SIGNOFF)
  const asks = new Map()
  for (const [k, v] of map) {
    const id = k.startsWith('ask:') && k.slice(4)
    if (id && ID.test(id) && v && ASKS[v.kind]) asks.set(id, { id, kind: v.kind, people: Array.isArray(v.people) ? v.people.filter((p) => USER.test(p)) : null, by: String(v.by || ''), at: Number(v.at) || 0, due: DAY.test(v.due || '') ? v.due : null, note: String(v.note || '').slice(0, 500), ended: Number(v.ended) || null, answers: [] })
  }
  for (const [k, v] of map) {
    const [what, id, userId] = k.split(':')
    if (what !== 'answer' || !asks.has(id) || !USER.test(userId || '') || !v) continue
    const a = { yes: Boolean(v.yes), at: Number(v.at) || 0, note: String(v.note || '').slice(0, 1000), look: String(v.look || '') }
    if (verify(userId, signoffProof(docId, id, a), v.sig)) asks.get(id).answers.push({ userId, ...a })
  }
  return [...asks.values()].sort((a, b) => b.at - a.at)
}

// How one stands: 'changes' (someone said not yet), 'done' (everyone asked
// has said yes) or 'waiting'. people: who's asked, as ids.
export function stateOf (ask, people) {
  const said = new Map(ask.answers.map((a) => [a.userId, a.yes]))
  if (people.some((p) => said.get(p) === false)) return 'changes'
  return people.length && people.every((p) => said.get(p)) ? 'done' : 'waiting'
}
