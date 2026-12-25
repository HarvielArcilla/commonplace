// Sealing and opening requests (main process only: it holds the identity).

import { $t } from '@commonplace/words'
import crypto from 'node:crypto'
import * as Y from 'yjs'
import { responseUpdate, sealForEditors, openForEditors, answerKey, openAnswers, sealTo, RESPONSES } from '@commonplace/core'
import { HANDLED, REPLIES, STATES } from './model.js'

// The update that adds something of mine: a request, or a message on one
// ({ what: 'message', on, text, src }: src, the message it repeats, for one
// brought from the queue it was passed from) or taking one back ({ what: 'withdraw', on }).
export function sendUpdate (ydoc, identity, body) {
  const full = { ...body, by: identity.userId, name: identity.name, enc: identity.encPublic, at: Date.now() }
  return responseUpdate(identity.userId, { v: 1, box: sealForEditors(ydoc, full), mine: sealTo(identity.encPublic, Buffer.from(JSON.stringify(full))) })
}

// As the group: a message to whoever asked.
// from: another queue's message brought back here: { id, by, name, at }.
export function addReply (ydoc, identity, request, text, from = null) {
  const body = { by: from?.by || identity.userId, name: from?.name || identity.name, at: from?.at || Date.now(), text: String(text).trim().slice(0, 20000) }
  ydoc.getMap(REPLIES).set(from?.id || crypto.randomBytes(8).toString('hex'), { on: request.id, at: body.at, team: sealForEditors(ydoc, body), them: sealTo(request.enc, Buffer.from(JSON.stringify(body))) })
}

function openMine (ydoc, identity) {
  const out = []
  for (const [id, value] of ydoc.getMap(RESPONSES)) {
    if (!id.startsWith(`${identity.userId}.`) || typeof value?.mine !== 'string') continue
    try { out.push({ id, by: identity.userId, body: JSON.parse(identity.openSealed(value.mine).toString('utf8')) }) } catch {}
  }
  return out
}

// The requests I may read, newest first: all of them for the group, my own
// for anyone else. Each: { id, by, name, enc, at, title, kind, details, need,
// answers, state, who, handledAt, handledBy, task, messages: [{ id, by, name,
// at, text, team }], mine }.
export function readRequests (ydoc, identity) {
  const key = answerKey(ydoc, identity)
  const sent = (key && openAnswers(ydoc, identity)) || openMine(ydoc, identity)
  const handled = ydoc.getMap(HANDLED)
  const out = new Map()
  for (const { id, by, body } of sent) {
    if (body.what !== 'request' || !body.title) continue
    const h = handled.get(id) || {}
    out.set(id, { id, by, name: String(body.for || body.name || $t('Someone')).slice(0, 40), through: body.for ? String(body.name || '').slice(0, 40) : null, file: /^[0-9a-f]{32}$/.test(body.file || '') ? body.file : null, enc: body.enc, at: Number(body.at) || 0, title: String(body.title).slice(0, 300), kind: body.kind || null, details: String(body.details || ''), need: body.need || null, answers: Array.isArray(body.answers) ? body.answers : [], state: STATES[h.state] ? h.state : 'new', who: h.who || null, handledAt: Number(h.at) || 0, handledBy: h.by || null, task: h.task?.doc && h.task?.card ? h.task : null, passed: h.passed?.queue && h.passed?.id ? h.passed : null, messages: [], mine: by === identity.userId })
  }
  for (const { id, by, body } of sent) {
    const r = out.get(body.on)
    if (!r || r.by !== by) continue // (on someone else's request)
    if (body.what === 'withdraw') r.state = 'withdrawn'
    if (body.what === 'message' && body.text) r.messages.push({ id, by, name: r.name, at: Number(body.at) || 0, text: String(body.text), src: body.src || null, team: false })
  }
  for (const [id, m] of ydoc.getMap(REPLIES)) {
    const r = out.get(m?.on)
    if (!r) continue
    let body = key && openForEditors(key, m.team)
    if (!body && r.mine) { try { body = JSON.parse(identity.openSealed(m.them).toString('utf8')) } catch {} }
    if (body?.text) r.messages.push({ id, by: body.by, name: String(body.name || $t('Someone')).slice(0, 40), at: Number(body.at) || 0, text: String(body.text), team: true })
  }
  for (const r of out.values()) {
    r.messages.sort((a, b) => a.at - b.at)
    // They've answered: it's the group's turn again.
    if (r.state === 'waiting' && r.messages.some((m) => !m.team && m.at > r.handledAt)) { r.state = 'new'; r.answered = true }
  }
  return [...out.values()].sort((a, b) => b.at - a.at)
}

// Puts an update of mine into the file when I'm one of the group (anyone
// else's goes by engine.respond).
export const addOwn = (ydoc, update) => Y.applyUpdate(ydoc, update, 'local')
