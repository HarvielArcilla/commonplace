// commonForms window. People who can edit build the form and read the
// answers; respondents fill it in; viewers see it. Questions edit the file's
// Y.Doc through @commonplace/forms/model. Answers are sealed and opened in
// the background process, which holds the keys.

import { $t, locale } from '@commonplace/words'
import * as Y from 'yjs'
import {
  readQuestions, questionsOut, readForm, addQuestion, updateQuestion, deleteQuestion, moveQuestion, isBlank,
  DECIDES, TYPES, FORM, QUESTIONS, QUESTION_DATA
} from '@commonplace/forms/model'
import { fillIn } from '@commonplace/forms/fill'
import { answerText } from '@commonplace/forms/convert'
import { $, el, toast, openMenu, cleanError, ago, dialog, selectField } from './ui.js'
import { state, cp, editorRole, formatBytes, openFile } from './state.js'
import { toolButton, labeledButton, toolbarGroups, setToolbar } from './toolbar.js'
import { countBy, badges } from './comment-marks.js'
import { META } from '@commonplace/core/container'

const PLUS = '<svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"><path d="M8 3v10M3 8h10"/></svg>'

export function mountForm (o) {
  const v = {
    o,
    ydoc: o.ydoc,
    mode: null, // 'build' | 'answer' | 'view'
    tab: 'questions', // when building: 'questions' | 'answers' | 'preview'
    answers: {}, // what I've filled in so far
    sent: false,
    responses: null, // opened answers (editors)
    undo: new Y.UndoManager([o.ydoc.getArray(QUESTIONS), o.ydoc.getMap(QUESTION_DATA), o.ydoc.getMap(FORM)], { trackedOrigins: new Set([null]) })
  }
  v.root = el('div', { class: 'form-app' })
  v.margin = el('nav', { class: 'form-nav', 'aria-label': $t('Questions') })
  $('#desk').replaceChildren(v.root)

  let frame = 0
  const schedule = () => { if (!frame) frame = requestAnimationFrame(() => { frame = 0; render(v); o.refreshMargin() }) }
  const roots = [o.ydoc.getArray(QUESTIONS), o.ydoc.getMap(QUESTION_DATA), o.ydoc.getMap(FORM), o.ydoc.getMap('responses')]
  roots.forEach((r) => r.observeDeep(schedule))
  // New answers arrive sealed; open them again when the count changes.
  const onResponses = () => { if (v.mode === 'build') loadResponses(v) }
  o.ydoc.getMap('responses').observe(onResponses)
  v.destroy = () => {
    cancelAnimationFrame(frame)
    roots.forEach((r) => r.unobserveDeep(schedule))
    o.ydoc.getMap('responses').unobserve(onResponses)
    v.undo.destroy()
  }

  return {
    focus: () => v.root.querySelector('input, textarea')?.focus({ preventScroll: true }),
    margin: { get element () { return drawMargin(v) } },
    setEditable (writable) {
      const file = state.files.find((f) => f.docId === o.docId)
      const mode = writable ? 'build' : file?.role === 'respondent' ? 'answer' : 'view'
      if (mode === v.mode) return
      v.mode = mode
      if (mode === 'build') { renderToolbar(v); loadResponses(v) } else setToolbar([])
      v.root.replaceChildren()
      render(v)
    },
    comments: {
      current () {
        const q = v.lastQuestion && readQuestions(v.ydoc).find((x) => x.id === v.lastQuestion)
        return q ? { anchor: { kind: 'question', id: q.id }, label: `“${q.title || $t('Untitled question')}”` } : null
      },
      label: (a) => { const q = readQuestions(v.ydoc).find((x) => x.id === a.id); return q ? $t('Question “{title}”', { title: q.title || $t('Untitled question') }) : null },
      reveal (a) {
        const node = v.root.querySelector(`.q-edit[data-q="${CSS.escape(a.id)}"]`)
        node?.scrollIntoView({ block: 'center', behavior: 'smooth' })
        node?.querySelector('input, textarea')?.focus({ preventScroll: true })
      },
      mark: (threads) => { v.commentCounts = countBy(threads, 'question'); badges(v.root, '.q-edit[data-q]', 'data-q', v.commentCounts) }
    },
    notes () {
      const n = v.ydoc.getMap('responses').size
      const form = readForm(v.ydoc)
      const out = [{ text: $t('{n, plural, one {# question} other {# questions}}', { n: readQuestions(v.ydoc).filter((q) => q.type !== 'page').length }) }]
      if (v.mode === 'build') {
        out.push({ text: n ? $t('{n, plural, one {# answer} other {# answers}}', { n }) : $t('No responses yet') })
        if (!form.accepting) out.push({ text: $t('Not accepting responses'), cls: 'warn' })
      }
      return out
    },
    preview (update) {
      const ydoc = new Y.Doc()
      Y.applyUpdate(ydoc, update)
      v.root.hidden = true
      const shown = el('div', { class: 'form-app' }, fillForm(ydoc, { disabled: true }))
      $('#desk').append(shown)
      return { title: ydoc.getMap(META).get('title') || '', close () { shown.remove(); ydoc.destroy(); v.root.hidden = false } }
    },
    async exportPayload () { return { payload: {} } },
    exportFormats: { csv: $t('Responses (.csv)') },
    exportHints: { csv: $t('One row per response, for commonSheets, Excel or Google Sheets') },
    destroy: () => v.destroy()
  }
}

async function loadResponses (v) {
  try {
    v.responses = await cp.formResponses(v.o.docId)
  } catch { v.responses = null }
  if (state.open?.view && v.mode === 'build' && v.tab !== 'questions') render(v)
}

// ---- the margin: the questions, to jump between ---------------------------------

function drawMargin (v) {
  const questions = readQuestions(v.ydoc)
  const go = (id) => {
    if (v.mode === 'build' && v.tab !== 'questions') { v.tab = 'questions'; render(v) }
    if (v.mode !== 'build') v.filling?.show(id)
    const node = v.root.querySelector(`[data-q="${CSS.escape(id)}"]`)
    node?.scrollIntoView({ block: 'center', behavior: 'smooth' })
    node?.querySelector('input, textarea')?.focus({ preventScroll: true })
  }
  v.margin.replaceChildren(...[
    el('section', { class: 'nav-group' },
      el('p', { class: 'margin-heading' }, $t('Questions')),
      questions.length
        ? el('ol', { class: 'q-list' }, ...questions.map((q) => el('li', { class: q.type === 'page' ? 'q-list-page' : null }, el('button', { type: 'button', class: 'nav-row', title: q.title || $t('Untitled question'), onclick: () => go(q.id) },
          el('span', { class: 'nav-row-label' }, q.title || (q.type === 'page' ? $t('New page') : $t('Untitled question')), q.required ? el('span', { class: 'req', 'aria-label': ' ' + $t('(required)') }, ' *') : null)))))
        : el('p', { class: 'nav-empty' }, $t('Questions you add appear here.')))
  ].filter(Boolean))
  return v.margin
}

// ---- drawing --------------------------------------------------------------------

function render (v) {
  if (!v.mode) return
  if (v.mode === 'build') return renderBuilder(v)
  const form = readForm(v.ydoc)
  if (v.mode === 'view') {
    v.root.replaceChildren(el('p', { class: 'form-banner' }, $t('You can view this form but can’t answer it.')), fillForm(v.ydoc, { disabled: true }))
    return
  }
  if (v.sent) {
    const mine = [...v.ydoc.getMap('responses').keys()].filter((k) => k.startsWith(`${state.me.userId}.`)).length
    v.root.replaceChildren(el('div', { class: 'form-page' },
      el('div', { class: 'form-card form-head' },
        el('h1', { class: 'form-title' }, v.ydoc.getMap(META).get('title') || $t('Untitled form')),
        el('p', { class: 'form-description' }, form.confirmation),
        el('p', { class: 'form-fine' }, sentNote(v)),
        mine > 1 ? el('p', { class: 'form-fine' }, $t('You’ve submitted {mine} responses.', { mine })) : null,
        form.accepting ? el('button', { type: 'button', class: 'btn', onclick: () => { v.sent = false; v.answers = {}; render(v) } }, $t('Submit another response')) : null)))
    return
  }
  if (!form.accepting) {
    v.root.replaceChildren(el('p', { class: 'form-banner' }, $t('This form isn’t accepting responses.')), fillForm(v.ydoc, { disabled: true }))
    return
  }
  if (!form.responseKey) {
    const owner = state.files.find((f) => f.docId === v.o.docId)?.owner?.name || $t('its owner')
    v.root.replaceChildren(el('p', { class: 'form-banner' }, $t('This form isn’t ready for responses yet. It will be after {owner} opens it.', { owner })), fillForm(v.ydoc, { disabled: true }))
    return
  }
  // Keep what's been typed: only rebuild when the questions change.
  const sig = JSON.stringify(questionsOut(v.ydoc)) + form.description
  if (v.fillSig === sig && v.root.firstChild) return
  v.fillSig = sig
  v.root.replaceChildren(fillForm(v.ydoc, { v, answers: v.answers, onSubmit: () => submit(v) }))
}

function sentNote (v) {
  const file = state.files.find((f) => f.docId === v.o.docId)
  const owner = file?.owner?.name || $t('the form’s owner')
  if ((file?.sync?.peers || []).some((p) => editorRole(p.role))) return $t('{owner} received your response.', { owner })
  return (file?.kept || []).length
    ? $t('It will reach {owner} through an always-on computer, even if they’re offline now.', { owner })
    : $t('It will reach {owner} the next time you’re both online. Keep commonplace open until then, or come back later.', { owner })
}

async function submit (v) {
  if (!v.filling.check() || v.sending) return
  v.sending = true
  try {
    const answers = v.filling.answered()
    // (Files go along as what's in them.)
    for (const [id, a] of Object.entries(answers)) if (Array.isArray(a) && a[0] instanceof File) { toast($t('Sending your files…'), null, { timeout: 60000 }); answers[id] = await Promise.all(a.map(async (f) => ({ name: f.name, bytes: await f.arrayBuffer() }))) }
    await cp.submitForm(v.o.docId, answers)
    v.sent = true
    v.fillSig = null
    render(v)
  } catch (err) { toast(cleanError(err)) } finally { v.sending = false }
}

const WORDS = () => ({
  answer: $t('Your answer'),
  email: $t('name@example.com'),
  choose: $t('Choose'),
  required: $t('required'),
  back: $t('Back'),
  next: $t('Next'),
  page: (n, of) => $t('Page {n} of {of}', { n, of }),
  up: (o) => $t('Move {name} up', { name: o }),
  down: (o) => $t('Move {name} down', { name: o }),
  addFile: $t('Attach a file…'),
  remove: $t('Remove'),
  tooBig: $t('You can attach up to 5 files of 25 MB each.'),
  needsApp: '',
  wrong: (what, q) => ({
    missing: $t('Answer this question to continue.'),
    number: $t('Enter a number.'),
    low: $t('Enter {n} or more.', { n: q.min }),
    high: $t('Enter {n} or less.', { n: q.max }),
    email: $t('Enter a valid email address.')
  }[what])
})

// The form as people fill it in. answers is filled in place.
function fillForm (ydoc, { v = {}, answers = {}, disabled = false, onSubmit = null }) {
  const form = readForm(ydoc)
  const questions = questionsOut(ydoc)
  v.filling = fillIn({
    el,
    words: WORDS(),
    questions,
    answers,
    disabled,
    head: el('div', { class: 'form-card form-head' },
      el('h1', { class: 'form-title' }, ydoc.getMap(META).get('title') || $t('Untitled form')),
      form.description ? el('p', { class: 'form-description' }, form.description) : null,
      questions.some((q) => q.required) ? el('p', { class: 'form-fine' }, el('span', { class: 'req' }, '*'), ' ' + $t('Required')) : null),
    foot: () => (onSubmit ? el('div', { class: 'form-actions' }, el('button', { type: 'button', class: 'btn btn-primary', onclick: onSubmit }, $t('Submit'))) : null)
  })
  return v.filling.node
}

// ---- building ---------------------------------------------------------------------

function renderBuilder (v) {
  if (!v.root.querySelector(':scope > .form-tabs')) {
    v.tabs = el('div', { class: 'form-tabs seg', role: 'tablist' })
    v.body = el('div', { class: 'form-body' })
    v.root.replaceChildren(v.tabs, v.body)
  }
  const n = v.ydoc.getMap('responses').size
  v.tabs.replaceChildren(...[['questions', $t('Questions')], ['answers', n ? $t('Responses ({n})', { n }) : $t('Responses')], ['preview', $t('Preview')]].map(([id, label]) =>
    el('button', { type: 'button', role: 'tab', 'aria-pressed': String(v.tab === id), 'aria-selected': String(v.tab === id), onclick: () => { v.tab = id; v.body.replaceChildren(); render(v) } }, label)))
  if (v.tab === 'answers') { v.body.replaceChildren(answersView(v)); return }
  if (v.tab === 'preview') { v.body.replaceChildren(el('p', { class: 'form-banner' }, $t('This is a preview. Responses can’t be submitted here.')), fillForm(v.ydoc, { onSubmit: () => {} })); return }
  drawQuestions(v)
}

// Question cards are kept between renders and updated in place, so typing
// in one isn't disturbed by someone else's change to another.
function drawQuestions (v) {
  let page = v.body.querySelector('.form-page')
  if (!page) {
    page = el('div', { class: 'form-page' })
    v.cards = new Map()
    v.body.replaceChildren(page)
  }
  const form = readForm(v.ydoc)
  const head = page.querySelector('.form-head') || headCard(v)
  const desc = head.querySelector('textarea')
  if (document.activeElement !== desc) desc.value = form.description
  head.querySelector('input[type=checkbox]').checked = form.accepting
  const questions = readQuestions(v.ydoc)
  const keep = new Set(questions.map((q) => q.id))
  for (const [id, card] of v.cards) if (!keep.has(id)) { card.node.remove(); v.cards.delete(id) }
  const nodes = [head]
  for (const q of questions) {
    let card = v.cards.get(q.id)
    if (!card) { card = { node: el('div', { class: 'form-card q-edit', 'data-q': q.id, onfocusin: () => { v.lastQuestion = q.id } }) }; v.cards.set(q.id, card) }
    updateCard(v, card, q)
    nodes.push(card.node)
  }
  nodes.push(page.querySelector('.form-add') || el('div', { class: 'form-add' }, addButton(v, null)))
  // Reorder only what moved, so focus stays put.
  nodes.forEach((node, i) => { if (page.children[i] !== node) page.insertBefore(node, page.children[i] || null) })
  badges(page, '.q-edit[data-q]', 'data-q', v.commentCounts)
}

function headCard (v) {
  return el('div', { class: 'form-card form-head' },
    el('textarea', { class: 'form-desc-input', rows: '2', placeholder: $t('Description (optional)'), 'aria-label': $t('Form description'), oninput: (e) => v.ydoc.getMap(FORM).set('description', e.target.value) }),
    el('label', { class: 'check' }, el('input', { type: 'checkbox', onchange: (e) => v.ydoc.getMap(FORM).set('accepting', e.target.checked) }), $t('Accepting responses')))
}

function updateCard (v, card, q) {
  // Rebuilt only when its shape changes; text is updated in place below.
  const sig = JSON.stringify({ type: q.type, options: (q.options || []).length, rows: (q.rows || []).length, low: q.low, high: q.high, only: saysOnly(v, q) })
  if (card.sig !== sig || !card.node.firstChild) {
    card.sig = sig
    card.node.replaceChildren(...cardContents(v, q))
  }
  const set = (sel, value) => { const n = card.node.querySelector(sel); if (n && document.activeElement !== n) n.value = value ?? '' }
  set('.q-title-input', q.title)
  set('.q-help-input', q.help)
  set('.q-type', q.type)
  set('.q-low-label', q.lowLabel)
  set('.q-high-label', q.highLabel)
  const req = card.node.querySelector('.q-required')
  if (req) req.checked = Boolean(q.required)
  set('.q-min', q.min)
  set('.q-max', q.max)
  for (const key of ['options', 'rows']) card.node.querySelectorAll(`.opt-input[data-list=${key}]`).forEach((input, i) => { if (document.activeElement !== input) input.value = (q[key] || [])[i] ?? '' })
}

function cardContents (v, q) {
  const patch = (p) => updateQuestion(v.ydoc, q.id, p)
  const head = el('div', { class: 'q-head' },
    el('input', { class: 'q-title-input', placeholder: $t('Question'), 'aria-label': $t('Question'), oninput: (e) => patch({ title: e.target.value }) }),
    el('select', { class: 'tool-select q-type', 'aria-label': $t('Question type'), onchange: (e) => patch({ type: e.target.value }) },
      ...Object.entries(TYPES).map(([id, t]) => el('option', { value: id }, t.name))))
  const help = el('input', { class: 'q-help-input', placeholder: $t('Help text (optional)'), 'aria-label': $t('Help text'), oninput: (e) => patch({ help: e.target.value }) })
  // Always from the file, not from when this card was drawn: others may have changed them since.
  const lines = (key, { mark, said, add, remove, fresh }) => {
    const current = () => [...(readQuestions(v.ydoc).find((x) => x.id === q.id)?.[key] || [])]
    const change = (fn) => { const next = current(); fn(next); patch({ [key]: next }) }
    const insert = (at) => change((n) => n.splice(at, 0, fresh(n.length + 1)))
    const list = q[key] || []
    return el('div', { class: 'q-options' },
      ...list.map((_, i) => el('div', { class: 'q-option' },
        el('span', { class: `opt-mark opt-${mark}`, 'aria-hidden': 'true' }),
        el('input', { class: 'opt-input', 'data-list': key, 'aria-label': said(i + 1), oninput: (e) => change((n) => { n[i] = e.target.value }), onkeydown: (e) => { if (e.key === 'Enter') { e.preventDefault(); insert(i + 1); requestAnimationFrame(() => v.cards.get(q.id)?.node.querySelectorAll(`.opt-input[data-list=${key}]`)[i + 1]?.select()) } } }),
        list.length > 1 ? el('button', { type: 'button', class: 'btn btn-quiet btn-icon', title: remove, 'aria-label': `${remove} ${i + 1}`, onclick: () => change((n) => n.splice(i, 1)) }, '×') : null)),
      el('button', { type: 'button', class: 'link-button', onclick: () => insert(current().length) }, add))
  }
  const options = (mark) => lines('options', { mark, said: (i) => $t('Option {i}', { i }), add: q.type === 'grid' ? $t('Add column') : $t('Add option'), remove: q.type === 'grid' ? $t('Remove column') : $t('Remove option'), fresh: (n) => (q.type === 'grid' ? $t('Column {n}', { n }) : $t('Option {nextCount}', { nextCount: n })) })
  let body
  if (q.type === 'page') body = null
  else if (q.type === 'grid') {
    body = el('div', { class: 'q-grid' },
      el('div', {}, el('p', { class: 'q-help' }, $t('Rows')), lines('rows', { mark: 'dropdown', said: (i) => $t('Row {i}', { i }), add: $t('Add row'), remove: $t('Remove row'), fresh: (n) => $t('Row {i}', { i: n }) })),
      el('div', {}, el('p', { class: 'q-help' }, $t('Columns')), options('choice')))
  } else if (TYPES[q.type]?.options) body = options(q.type === 'ranking' ? 'dropdown' : q.type)
  else if (q.type === 'number') {
    const limit = (key, label) => el('label', { class: 'q-limit' }, label, el('input', { class: `a-text q-${key}`, inputmode: 'decimal', oninput: (e) => { const n = e.target.value.trim(); patch({ [key]: n === '' || !Number.isFinite(Number(n)) ? undefined : Number(n) }) } }))
    body = el('div', { class: 'q-limits' }, limit('min', $t('Minimum (optional)')), limit('max', $t('Maximum (optional)')))
  } else if (q.type === 'rating') {
    body = el('div', { class: 'q-scale-range' }, $t('Stars'), el('select', { class: 'tool-select', 'aria-label': $t('Stars'), onchange: (e) => patch({ high: Number(e.target.value) }) }, ...Array.from({ length: 8 }, (_, i) => i + 3).map((n) => el('option', { value: String(n), selected: Number(q.high) === n || null }, String(n)))))
  } else if (q.type === 'scale') {
    const num = (key, from, to) => el('select', { class: 'tool-select', 'aria-label': key === 'low' ? $t('Lowest value') : $t('Highest value'), onchange: (e) => patch({ [key]: Number(e.target.value) }) },
      ...Array.from({ length: to - from + 1 }, (_, i) => from + i).map((n) => el('option', { value: String(n), selected: Number(q[key]) === n || null }, String(n))))
    body = el('div', { class: 'q-scale' },
      el('div', { class: 'q-scale-range' }, num('low', 0, 1), el('span', {}, $t('to')), num('high', 2, 10)),
      el('input', { class: 'q-low-label', placeholder: $t('Label for the lowest (optional)'), oninput: (e) => patch({ lowLabel: e.target.value }) }),
      el('input', { class: 'q-high-label', placeholder: $t('Label for the highest (optional)'), oninput: (e) => patch({ highLabel: e.target.value }) }))
  } else {
    body = el('div', { class: 'q-sample' }, { long: $t('Long answer'), date: $t('Date'), time: $t('Time'), email: $t('An email address, checked for typing mistakes'), file: $t('Up to 5 files of 25 MB each. People need commonplace to attach files. In a browser, this question is skipped.') }[q.type] || $t('Short answer'))
  }
  const foot = el('div', { class: 'q-foot' },
    q.type === 'page' ? null : el('label', { class: 'check' }, el('input', { type: 'checkbox', class: 'q-required', onchange: (e) => patch({ required: e.target.checked }) }), $t('Required')),
    el('button', { type: 'button', class: 'btn btn-quiet', onclick: () => onlyDialog(v, q.id) }, $t('Show only if…')),
    el('span', { class: 'spacer' }),
    el('button', { type: 'button', class: 'btn btn-quiet btn-icon', title: $t('Move up'), 'aria-label': $t('Move up'), onclick: () => moveQuestion(v.ydoc, q.id, -1) }, '↑'),
    el('button', { type: 'button', class: 'btn btn-quiet btn-icon', title: $t('Move down'), 'aria-label': $t('Move down'), onclick: () => moveQuestion(v.ydoc, q.id, 1) }, '↓'),
    el('button', { type: 'button', class: 'btn btn-quiet', onclick: () => duplicate(v, q) }, $t('Duplicate')),
    el('button', { type: 'button', class: 'btn btn-quiet btn-danger', onclick: () => deleteQuestion(v.ydoc, q.id) }, $t('Delete')))
  const only = saysOnly(v, q)
  return [q.type === 'page' ? el('p', { class: 'q-page-mark' }, $t('New page')) : null, head, help, body, only ? el('p', { class: 'q-only' }, el('span', {}, only), el('button', { type: 'button', class: 'link-button', onclick: () => patch({ only: undefined }) }, $t('Always show'))) : null, foot, el('div', { class: 'q-add-after' }, addButton(v, q.id))].filter(Boolean)
}

// ---- asked only sometimes ----

const titled = (q) => q.title || $t('Untitled question')
// When a question is asked, in words; or null.
function saysOnly (v, q) {
  const from = q.only && readQuestions(v.ydoc).find((x) => x.id === q.only.q)
  if (!from || !q.only.has?.length) return null
  return $t('Shown only if “{question}” is {answers}', { question: titled(from), answers: new Intl.ListFormat(locale(), { type: 'disjunction' }).format(q.only.has.map((x) => `“${x}”`)) })
}
async function onlyDialog (v, id) {
  const all = readQuestions(v.ydoc)
  const at = all.findIndex((q) => q.id === id)
  const before = all.slice(0, at).filter((q) => DECIDES.includes(q.type))
  if (!before.length) { toast($t('Add a multiple choice, checkbox or dropdown question before this one first.')); return }
  const now = all[at].only || {}
  const which = selectField({ label: $t('Question'), name: 'q', value: before.some((q) => q.id === now.q) ? now.q : before.at(-1).id, options: before.map((q) => ({ value: q.id, label: titled(q) })) })
  const list = el('div', { class: 'q-only-options' })
  const draw = () => {
    const q = before.find((x) => x.id === which.querySelector('select').value)
    list.replaceChildren(...(q.options || []).map((o) => el('label', { class: 'check' }, el('input', { type: 'checkbox', value: o, checked: (now.q === q.id && now.has?.includes(o)) || null }), o)))
  }
  which.addEventListener('change', draw)
  draw()
  const picked = () => [...list.querySelectorAll(':checked')].map((n) => n.value)
  const res = await dialog({
    title: all[at].type === 'page' ? $t('Show this page only if…') : $t('Show this question only if…'),
    body: $t('It’s skipped for everyone else, even if it’s required.'),
    fields: [which, el('fieldset', { class: 'q-only-has' }, el('legend', {}, $t('was answered with any of')), list)],
    confirm: $t('Save'),
    validate: () => (picked().length ? null : $t('Choose at least one answer.'))
  })
  if (res?.action === 'confirm') updateQuestion(v.ydoc, id, { only: { q: res.data.q, has: picked() } })
}


function duplicate (v, q) {
  const { id, ...rest } = q
  const copy = addQuestion(v.ydoc, { type: q.type, after: q.id })
  updateQuestion(v.ydoc, copy, rest)
}

// The kinds of question, by what's given back.
const KINDS = [['short', 'long'], ['choice', 'checkboxes', 'dropdown'], ['scale', 'rating', 'grid', 'ranking'], ['number', 'email', 'date', 'time', 'file'], ['page']]
const kindsMenu = (pick) => KINDS.flatMap((ids, i) => [...(i ? [{ sep: true }] : []), ...ids.map((id) => ({ label: TYPES[id].name, onSelect: () => pick(id) }))])

function addButton (v, after) {
  return el('button', {
    type: 'button',
    class: 'btn btn-quiet form-add-button',
    onclick: (e) => openMenu(e.currentTarget, kindsMenu((id) => {
        const qid = addQuestion(v.ydoc, { type: id, after })
        requestAnimationFrame(() => v.cards.get(qid)?.node.querySelector('.q-title-input')?.focus())
    }), { label: $t('Add a question') })
  }, $t('+ Add question'))
}

function renderToolbar (v) {
  setToolbar(toolbarGroups([
    [labeledButton('addQuestion', $t('Add question'), PLUS, (b) => openMenu(b, kindsMenu((id) => { v.tab = 'questions'; addQuestion(v.ydoc, { type: id }) }), { label: $t('Add a question') }))],
    [toolButton('undo', $t('Undo'), '<svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"><path d="M5 4 2 7l3 3"/><path d="M2.5 7H10a3.5 3.5 0 0 1 0 7H7"/></svg>', () => v.undo.undo(), { key: 'Mod-Z' }),
      toolButton('redo', $t('Redo'), '<svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"><path d="m11 4 3 3-3 3"/><path d="M13.5 7H6a3.5 3.5 0 0 0 0 7h3"/></svg>', () => v.undo.redo(), { key: 'Mod-Shift-Z' })]
  ]))
}

// ---- answers ---------------------------------------------------------------------

function answersView (v) {
  const all = v.responses
  const keep = () => el('p', {}, el('button', { type: 'button', class: 'btn', onclick: (e) => toTable(v, e.currentTarget) }, $t('Save to a table')))
  if (all == null) return el('div', { class: 'form-page' }, el('p', { class: 'form-banner' }, $t('Responses can’t be opened on this computer yet. Someone who can already read them needs to be online once.')))
  if (!all.length) return el('div', { class: 'form-page' }, el('div', { class: 'form-card' }, el('p', { class: 'q-title' }, $t('No responses yet')), el('p', { class: 'q-help' }, $t('Share the form with “Can answer”. Responses arrive when the person who submitted and someone who can edit are online at the same time, or through an always-on computer that keeps the form.')), keep()))
  const questions = readQuestions(v.ydoc).filter((q) => q.type !== 'page')
  return el('div', { class: 'form-page' },
    el('div', { class: 'form-card form-head' },
      el('p', { class: 'q-title' }, $t('{n, plural, one {# answer} other {# answers}}', { n: all.length })),
      el('p', { class: 'q-help' }, $t('Latest: {ago}. Use Export to save them as .csv.', { ago: ago(all[all.length - 1].at) })),
      keep()),
    ...questions.map((q) => summaryCard(q, all)),
    el('div', { class: 'form-card' }, el('p', { class: 'q-title' }, $t('Individual responses')), ...all.slice().reverse().map((r) => el('details', { class: 'a-one' },
      el('summary', {}, r.name || $t('Someone'), el('span', { class: 'q-help' }, ` · ${new Date(r.at).toLocaleString(locale())}`)),
      el('dl', {}, ...questions.flatMap((q) => [el('dt', {}, q.title || $t('Untitled question')), el('dd', {}, show(q, r.answers[q.id]))]))))))
}

// A table with a column for each question, filled in now and as answers come.
async function toTable (v, button) {
  button.disabled = true
  try {
    const { docId, made, mine } = await cp.formTable(v.o.docId)
    if (made) toast($t('New responses are also added to this table while commonplace is open here.{hasMine, select, true { It’s in My Drive, visible only to you.} other {}}', { hasMine: Boolean(mine) }))
    openFile(docId)
  } catch (err) { toast(cleanError(err)) } finally { button.disabled = false }
}

const show = (q, value) => (isBlank(value) ? '—' : q.type === 'file' && Array.isArray(value) ? el('span', {}, ...value.map(sentFile)) : answerText(value))
// A file that came with an answer, to open: it's in the Drive from then on.
const sentFile = (f) => el('button', { type: 'button', class: 'link-button', title: formatBytes(Number(f?.size) || 0), onclick: async () => { try { toast($t('Opening…')); openFile(await cp.joinWithInvite(String(f.invite), null)) } catch (err) { toast(cleanError(err)) } } }, String(f?.name || $t('File')))

function summaryCard (q, all) {
  const given = all.map((r) => r.answers[q.id]).filter((a) => !isBlank(a))
  const card = el('div', { class: 'form-card' }, el('p', { class: 'q-title' }, q.title || $t('Untitled question')), el('p', { class: 'q-help' }, $t('{n, plural, one {# answer} other {# answers}}', { n: given.length })))
  const mean = (list) => list.reduce((a, b) => a + b, 0) / list.length
  const round = (n) => (Math.round(n * 10) / 10).toLocaleString(locale())
  const note = (text) => card.append(el('p', { class: 'a-mean' }, text))
  if (q.type === 'grid') {
    const n = (r, o) => given.filter((a) => a?.[r] === o).length
    const most = Math.max(1, ...(q.rows || []).flatMap((r) => (q.options || []).map((o) => n(r, o))))
    card.append(el('div', { class: 'a-grid a-heat' }, el('table', {}, el('thead', {}, el('tr', {}, el('td'), ...(q.options || []).map((o) => el('th', { scope: 'col' }, o)))), el('tbody', {}, ...(q.rows || []).map((r) => el('tr', {}, el('th', { scope: 'row' }, r), ...(q.options || []).map((o) => el('td', { style: `--of:${n(r, o) / most}` }, String(n(r, o))))))))))
  } else if (q.type === 'ranking') {
    const places = (q.options || []).map((o) => [o, given.map((a) => (Array.isArray(a) ? a.indexOf(o) + 1 : 0)).filter(Boolean)]).filter(([, p]) => p.length).map(([o, p]) => [o, mean(p)]).sort((a, b) => a[1] - b[1])
    card.append(el('ol', { class: 'a-places' }, ...places.map(([o, p]) => el('li', {}, el('span', {}, o), el('span', { class: 'q-help' }, $t('Average place: {n}', { n: round(p) }))))))
  } else if (q.type === 'file') card.append(el('ul', { class: 'a-list' }, ...given.slice(-30).reverse().flatMap((a) => (Array.isArray(a) ? a : [])).map((f) => el('li', {}, sentFile(f)))))
  else if (TYPES[q.type]?.options || q.type === 'scale' || q.type === 'rating') {
    const [low, high] = [q.type === 'rating' ? 1 : Number(q.low ?? 1), Number(q.high ?? 5)]
    const choices = TYPES[q.type]?.options ? q.options || [] : Array.from({ length: Math.min(11, high - low + 1) }, (_, i) => low + i)
    const counts = new Map(choices.map((c) => [c, 0]))
    for (const a of given) for (const c of (Array.isArray(a) ? a : [a])) counts.set(c, (counts.get(c) || 0) + 1)
    if (!TYPES[q.type]?.options && given.length) note($t('Average: {n}', { n: round(mean(given.map(Number))) }))
    const max = Math.max(1, ...counts.values())
    card.append(el('div', { class: 'bars' }, ...[...counts].map(([c, n]) => el('div', { class: 'bar-row' },
      el('span', { class: 'bar-label' }, String(c)),
      el('span', { class: 'bar-track' }, el('span', { class: 'bar-fill', style: `width:${(n / max) * 100}%` })),
      el('span', { class: 'bar-count' }, String(n))))))
  } else {
    const numbers = q.type === 'number' ? given.map(Number).filter(Number.isFinite) : []
    if (numbers.length) note($t('Average: {n}. Lowest: {low}. Highest: {high}.', { n: round(mean(numbers)), low: round(Math.min(...numbers)), high: round(Math.max(...numbers)) }))
    card.append(el('ul', { class: 'a-list' }, ...given.slice(-30).reverse().map((a) => el('li', {}, answerText(a)))))
  }
  return card
}
