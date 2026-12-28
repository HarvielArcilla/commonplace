// commonForms data model, on top of the file's Y.Doc. No DOM code, and no
// keys: sealing and opening answers is in responses.js (main process only).
//
//   ydoc.getMap('form')           description, accepting (bool), confirmation
//   ydoc.getArray('questions')    question ids, in order
//   ydoc.getMap('questionData')   id -> Y.Map {
//                                   type: see TYPES
//                                   title, help: text
//                                   required: bool
//                                   options: string[] (choice, checkboxes, dropdown)
//                                   low, high, lowLabel, highLabel (scale)
//                                 }
//   ydoc.getMap('keyGrants')      _public: the response key (hex X25519 public key);
//                                 userId -> its private half, sealed to that editor.
//                                 Kept apart from what version history restores,
//                                 so restoring never loses the key to old answers.
//   ydoc.getMap('responses')      one entry per answer, sealed (see
//                                 @commonplace/core respond.js)

import { $t } from '@commonplace/words'
import { mapAt } from '@commonplace/core/maps'
import { newId } from '@commonplace/core/ids'
import * as Y from 'yjs'
import { idsIn, placeAt, takeOut } from '@commonplace/core/order'

export const FORM = 'form'
export const QUESTIONS = 'questions'
export const QUESTION_DATA = 'questionData'
export const KEY_GRANTS = 'keyGrants'
export const PUBLIC_KEY = '_public'

export const TYPES = {
  short: { name: $t('Short answer') },
  long: { name: $t('Paragraph') },
  choice: { name: $t('Multiple choice'), options: true },
  checkboxes: { name: $t('Checkboxes'), options: true },
  dropdown: { name: $t('Dropdown'), options: true },
  scale: { name: $t('Linear scale') },
  date: { name: $t('Date') }
}


export function initForm (ydoc) {
  ydoc.transact(() => {
    const form = ydoc.getMap(FORM)
    form.set('description', '')
    form.set('accepting', true)
    form.set('confirmation', $t('Thank you. Your response was submitted.'))
    addQuestion(ydoc, { type: 'short', title: $t('Your name') })
  })
}

export function addQuestion (ydoc, { type = 'choice', title = '', after = null } = {}) {
  const id = newId()
  ydoc.transact(() => {
    const q = new Y.Map()
    ydoc.getMap(QUESTION_DATA).set(id, q)
    q.set('type', TYPES[type] ? type : 'short')
    q.set('title', title)
    q.set('help', '')
    q.set('required', false)
    if (TYPES[type]?.options) q.set('options', [$t('Option 1'), $t('Option 2')])
    if (type === 'scale') { q.set('low', 1); q.set('high', 5); q.set('lowLabel', ''); q.set('highLabel', '') }
    const order = ydoc.getArray(QUESTIONS)
    const at = after ? order.toArray().indexOf(after) + 1 : order.length
    order.insert(Math.max(0, at), [id])
  })
  return id
}

export function updateQuestion (ydoc, id, patch) {
  const q = ydoc.getMap(QUESTION_DATA).get(id)
  if (!q) return
  ydoc.transact(() => {
    for (const [k, v] of Object.entries(patch)) q.set(k, v)
    if (patch.type && TYPES[patch.type]?.options && !Array.isArray(q.get('options'))) q.set('options', [$t('Option 1'), $t('Option 2')])
    if (patch.type === 'scale' && q.get('low') == null) { q.set('low', 1); q.set('high', 5) }
  })
}

export function deleteQuestion (ydoc, id) {
  ydoc.transact(() => {
    takeOut(ydoc.getArray(QUESTIONS), id)
    ydoc.getMap(QUESTION_DATA).delete(id)
  })
}

export function moveQuestion (ydoc, id, by) {
  const questions = readQuestions(ydoc)
  const i = questions.findIndex((q) => q.id === id)
  const to = i + by
  if (i >= 0 && to >= 0 && to < questions.length) placeAt(ydoc.getArray(QUESTIONS), id, to)
}

export function readQuestions (ydoc) {
  const data = ydoc.getMap(QUESTION_DATA)
  const out = []
  for (const id of idsIn(ydoc.getArray(QUESTIONS))) {
    const q = mapAt(data, id)
    if (!q) continue
    out.push({ id, ...q.toJSON() })
  }
  return out
}

export function readForm (ydoc) {
  const f = ydoc.getMap(FORM)
  return {
    description: f.get('description') || '',
    accepting: f.get('accepting') !== false,
    confirmation: f.get('confirmation') || $t('Thank you. Your response was submitted.'),
    responseKey: ydoc.getMap(KEY_GRANTS).get(PUBLIC_KEY) || null
  }
}

export const responseCount = (ydoc) => ydoc.getMap('responses').size

// What's missing from a set of answers (ids of required questions left blank).
export function missingAnswers (questions, answers) {
  return questions.filter((q) => q.required && isBlank(answers[q.id])).map((q) => q.id)
}

export const isBlank = (v) => v == null || v === '' || (Array.isArray(v) && v.length === 0)

export function preview (ydoc) {
  const qs = readQuestions(ydoc)
  const n = responseCount(ydoc)
  const head = qs.length ? qs.slice(0, 3).map((q) => q.title || $t('Untitled question')).join(' · ') : $t('Empty form')
  return n ? $t('{head} · {n, plural, one {# response} other {# responses}}', { head, n }) : head
}

export function thumbnail (ydoc) {
  return {
    questions: readQuestions(ydoc).slice(0, 4).map((q) => ({ title: q.title || $t('Untitled question'), type: q.type, options: (q.options || []).slice(0, 3) })),
    responses: responseCount(ydoc)
  }
}

// ---- from outside -----------------------------------------------------------------
// Someone answering in a browser (desktop/src/web-links.js) is sent the
// questions as plain values, and what they send back is checked against them.

const MOST_LETTERS = 10000
const words = (x, most) => (typeof x === 'string' ? x.slice(0, most) : '')
const whole = (x, or, lo, hi) => (Number.isInteger(x) ? Math.max(lo, Math.min(hi, x)) : or)

export function questionsOut (ydoc) {
  return readQuestions(ydoc).filter((q) => Object.hasOwn(TYPES, q.type)).slice(0, 500).map((q) => ({
    id: q.id,
    type: q.type,
    title: words(q.title, 1000) || $t('Untitled question'),
    help: words(q.help, 2000),
    required: Boolean(q.required),
    ...(TYPES[q.type].options ? { options: (Array.isArray(q.options) ? q.options : []).filter((o) => typeof o === 'string').slice(0, 500).map((o) => o.slice(0, 1000)) } : {}),
    ...(q.type === 'scale' ? { low: whole(q.low, 1, 0, 1), high: whole(q.high, 5, 2, 10), lowLabel: words(q.lowLabel, 200), highLabel: words(q.highLabel, 200) } : {})
  }))
}

// What was sent, as answers to these questions: only what each can be
// answered with. null when a required one is missing.
export function answersIn (questions, sent) {
  const out = {}
  for (const q of questions) {
    const v = sent && typeof sent === 'object' && Object.hasOwn(sent, q.id) ? sent[q.id] : null
    const ok = q.type === 'checkboxes' ? Array.isArray(v) && q.options.filter((o) => v.includes(o))
      : q.type === 'choice' || q.type === 'dropdown' ? q.options.includes(v) && v
        : q.type === 'scale' ? Number.isInteger(v) && v >= q.low && v <= q.high && v
          : q.type === 'date' ? /^\d{4}-\d{2}-\d{2}$/.test(v) && v
            : typeof v === 'string' && v.trim().slice(0, MOST_LETTERS)
    if (ok !== false && !isBlank(ok)) out[q.id] = ok
    else if (q.required) return null
  }
  return out
}
