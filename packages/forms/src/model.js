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
//                                   rows: string[] (grid); min, max (number)
//                                   low, high, lowLabel, highLabel (scale; a rating's high)
//                                   only: when it's asked (flow.js)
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
import { isBlank, shown, wrong, wrongIn } from './flow.js'

export { isBlank }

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
  rating: { name: $t('Rating') },
  grid: { name: $t('Grid'), options: true },
  ranking: { name: $t('Ranking'), options: true },
  number: { name: $t('Number') },
  email: { name: $t('Email address') },
  date: { name: $t('Date') },
  time: { name: $t('Time') },
  file: { name: $t('File upload') },
  page: { name: $t('New page') }
}
// What another question can be asked because of.
export const DECIDES = ['choice', 'checkboxes', 'dropdown']
// What a question of a kind begins with.
const begins = (type) => ({ ...(TYPES[type]?.options ? { options: type === 'grid' ? [$t('Column {n}', { n: 1 }), $t('Column {n}', { n: 2 })] : [$t('Option 1'), $t('Option 2')] } : {}), ...(type === 'scale' ? { low: 1, high: 5, lowLabel: '', highLabel: '' } : {}), ...(type === 'rating' ? { high: 5 } : {}), ...(type === 'grid' ? { rows: [$t('Row 1'), $t('Row 2')] } : {}) })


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
    for (const [k, v] of Object.entries(begins(type))) q.set(k, v)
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
    if (Array.isArray(patch.options)) renamed(ydoc, id, q.get('options') || [], patch.options)
    for (const [k, v] of Object.entries(patch)) v === undefined ? q.delete(k) : q.set(k, v)
    if (patch.type) for (const [k, v] of Object.entries(begins(patch.type))) if (q.get(k) == null) q.set(k, v)
  })
}

// A choice that's called something else now is so in what's asked because of it.
function renamed (ydoc, id, was, now) {
  if (was.length !== now.length) return
  for (const [, q] of ydoc.getMap(QUESTION_DATA)) {
    const only = q.get?.('only')
    if (only?.q === id && Array.isArray(only.has)) { const has = only.has.map((o) => now[was.indexOf(o)] ?? o); if (has.some((o, i) => o !== only.has[i])) q.set('only', { q: id, has }) }
  }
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

// What isn't right in a set of answers (ids of questions).
export const missingAnswers = (questions, answers) => [...wrongIn(questions, answers).keys()]

export function preview (ydoc) {
  const qs = readQuestions(ydoc).filter((q) => q.type !== 'page')
  const n = responseCount(ydoc)
  const head = qs.length ? qs.slice(0, 3).map((q) => q.title || $t('Untitled question')).join(' · ') : $t('Empty form')
  return n ? $t('{head} · {n, plural, one {# response} other {# responses}}', { head, n }) : head
}

export function thumbnail (ydoc) {
  return {
    questions: readQuestions(ydoc).filter((q) => q.type !== 'page').slice(0, 4).map((q) => ({ title: q.title || $t('Untitled question'), type: q.type, options: (q.options || []).slice(0, 3) })),
    responses: responseCount(ydoc)
  }
}

// ---- from outside -----------------------------------------------------------------
// Someone answering in a browser (desktop/src/web-links.js) is sent the
// questions as plain values, and what they send back is checked against them.

const MOST_LETTERS = 10000
const words = (x, most) => (typeof x === 'string' ? x.slice(0, most) : '')
const listed = (x) => [...new Set((Array.isArray(x) ? x : []).filter((o) => typeof o === 'string'))].slice(0, 500).map((o) => o.slice(0, 1000))
const whole = (x, or, lo, hi) => (Number.isInteger(x) ? Math.max(lo, Math.min(hi, x)) : or)

// (Also what's shown in the app, so that both ask the same.)
export function questionsOut (ydoc) {
  return readQuestions(ydoc).filter((q) => Object.hasOwn(TYPES, q.type)).slice(0, 500).map((q) => ({
    id: q.id,
    type: q.type,
    title: words(q.title, 1000) || (q.type === 'page' ? '' : $t('Untitled question')),
    help: words(q.help, 2000),
    required: Boolean(q.required),
    ...(TYPES[q.type].options ? { options: listed(q.options) } : {}),
    ...(q.type === 'grid' ? { rows: listed(q.rows).slice(0, 100) } : {}),
    ...(q.type === 'rating' ? { high: whole(q.high, 5, 3, 10) } : {}),
    ...(q.type === 'number' ? Object.fromEntries(['min', 'max'].filter((k) => q[k] !== '' && q[k] != null && Number.isFinite(Number(q[k]))).map((k) => [k, Number(q[k])])) : {}),
    ...(q.only && typeof q.only.q === 'string' && Array.isArray(q.only.has) ? { only: { q: q.only.q, has: listed(q.only.has) } } : {}),
    ...(q.type === 'scale' ? { low: whole(q.low, 1, 0, 1), high: whole(q.high, 5, 2, 10), lowLabel: words(q.lowLabel, 200), highLabel: words(q.highLabel, 200) } : {})
  }))
}

// What was sent, as answers to these questions: only what each can be
// answered with, and only those that were asked. null when a required one is
// missing. (Files can't be sent from a browser, so there they aren't.)
export function answersIn (questions, sent) {
  const out = {}
  for (const q of questions) {
    if (q.type === 'page' || q.type === 'file' || !shown(questions, out).has(q.id)) continue
    const v = sent && typeof sent === 'object' && Object.hasOwn(sent, q.id) ? sent[q.id] : null
    const ok = cleaned(q, v)
    if (!isBlank(ok)) out[q.id] = ok
    if (wrong(q, out[q.id])) return null
  }
  return out
}
function cleaned (q, v) {
  switch (q.type) {
    case 'checkboxes': return Array.isArray(v) ? q.options.filter((o) => v.includes(o)) : null
    case 'choice': case 'dropdown': return q.options.includes(v) ? v : null
    case 'scale': return Number.isInteger(v) && v >= q.low && v <= q.high ? v : null
    case 'rating': return Number.isInteger(v) && v >= 1 && v <= q.high ? v : null
    case 'number': return typeof v === 'number' && Number.isFinite(v) ? v : null
    case 'date': return /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : null
    case 'time': return /^([01]\d|2[0-3]):[0-5]\d$/.test(v) ? v : null
    case 'ranking': return Array.isArray(v) && v.length === q.options.length && q.options.every((o) => v.includes(o)) ? v : null
    case 'grid': return v && typeof v === 'object' ? Object.fromEntries(q.rows.filter((r) => Object.hasOwn(v, r) && q.options.includes(v[r])).map((r) => [r, v[r]])) : null
    default: return typeof v === 'string' ? v.trim().slice(0, MOST_LETTERS) : null
  }
}
