// A form, filled in by someone without commonplace. What they answer is
// sealed for whoever made it before it leaves the page (open.js).

import { el } from './dom.js'
import { words } from './words.js'

const MOST_LETTERS = 10000

// head: { title, description, questions, confirmation, accepting }.
// before: what had been answered already (the form changed, or the
// connection was lost). Returns { node, answers, back(sendBack) }.
export function drawForm (head, sendBack, before = null) {
  const answers = { ...before }
  const cards = new Map()
  const says = el('p', { class: 'form-says', role: 'status' })
  const go = el('button', { type: 'submit' }, words.submit)
  let sent = null // the id it went with, so that sending it again isn't answering twice

  const node = el('div', { class: 'form' })
  const form = el('form', { novalidate: true, onsubmit: submit },
    el('h1', {}, head.title),
    head.description ? el('p', { class: 'form-about' }, head.description) : null,
    ...head.questions.map(card),
    head.accepting ? el('div', { class: 'form-go' }, go, says) : el('p', { class: 'form-closed' }, words.closed),
    el('p', { class: 'form-fine' }, words.formFine))
  if (!head.accepting) for (const n of form.querySelectorAll('input, textarea, select')) n.disabled = true
  node.append(form)

  function card (q) {
    const set = (v) => { answers[q.id] = v; cards.get(q.id).classList.remove('missing') }
    const id = `q-${q.id}`
    const group = ['choice', 'checkboxes', 'scale'].includes(q.type)
    const about = [q.title, q.required ? el('span', { class: 'req', 'aria-label': ` ${words.required}` }, ' *') : null].filter(Boolean)
    const c = group
      ? el('fieldset', { class: 'q' }, el('legend', {}, ...about), q.help ? el('p', { class: 'q-help' }, q.help) : null, input(q, id, set))
      : el('div', { class: 'q' }, el('label', { for: id }, ...about), q.help ? el('p', { class: 'q-help' }, q.help) : null, input(q, id, set))
    cards.set(q.id, c)
    return c
  }

  function input (q, id, set) {
    const was = answers[q.id]
    if (q.type === 'long') { const t = el('textarea', { id, rows: 4, maxlength: MOST_LETTERS, oninput: (e) => set(e.target.value) }); t.value = was || ''; return t }
    if (q.type === 'date') return el('input', { id, type: 'date', value: was, oninput: (e) => set(e.target.value) })
    if (q.type === 'dropdown') return el('select', { id, onchange: (e) => set(e.target.value || null) }, el('option', { value: '' }, words.choose), ...q.options.map((o) => el('option', { value: o, selected: o === was }, o)))
    if (q.type === 'choice' || q.type === 'checkboxes') {
      const many = q.type === 'checkboxes'
      return el('div', { class: 'q-options' }, ...q.options.map((o) => el('label', {}, el('input', {
        type: many ? 'checkbox' : 'radio',
        name: id,
        checked: many ? was?.includes(o) : was === o,
        onchange: (e) => set(many ? q.options.filter((x) => (x === o ? e.target.checked : answers[q.id]?.includes(x))) : o)
      }), ' ', o)))
    }
    if (q.type === 'scale') return el('div', { class: 'q-scale' }, q.lowLabel ? el('span', {}, q.lowLabel) : null, ...Array.from({ length: q.high - q.low + 1 }, (_, i) => q.low + i).map((n) => el('label', {}, String(n), el('input', { type: 'radio', name: id, checked: was === n, onchange: () => set(n) }))), q.highLabel ? el('span', {}, q.highLabel) : null)
    return el('input', { id, type: 'text', maxlength: MOST_LETTERS, value: was, oninput: (e) => set(e.target.value) })
  }

  const blank = (v) => v == null || (typeof v === 'string' && !v.trim()) || (Array.isArray(v) && !v.length)

  async function submit (e) {
    e.preventDefault()
    const missing = head.questions.filter((q) => q.required && blank(answers[q.id]))
    for (const [id, c] of cards) c.classList.toggle('missing', missing.some((q) => q.id === id))
    if (missing.length) {
      says.textContent = words.missing(missing.length)
      const first = cards.get(missing[0].id)
      first.scrollIntoView({ block: 'center' })
      first.querySelector('input, textarea, select').focus({ preventScroll: true })
      return
    }
    go.disabled = true
    says.textContent = words.sending
    sent ||= crypto.randomUUID()
    try {
      const { held } = await sendBack({ k: 'answer', answers: Object.fromEntries(head.questions.filter((q) => !blank(answers[q.id])).map((q) => [q.id, answers[q.id]])) }, sent)
      done(held)
    } catch (why) {
      go.disabled = false
      says.textContent = why === 'lost' ? words.sendAgain : why === 'closed' ? words.closed : why === 'slow' ? words.slow : words.notSent
    }
  }

  function done (held) {
    for (const k of Object.keys(answers)) delete answers[k]
    node.replaceChildren(el('div', { class: 'form-done' },
      el('h1', {}, head.title),
      el('p', {}, head.confirmation),
      held ? el('p', { class: 'form-fine' }, words.held(head.by)) : null,
      el('button', { type: 'button', class: 'plain', onclick: () => node.replaceChildren(...drawForm(head, sendBack).node.childNodes) }, words.another)))
    window.scrollTo(0, 0)
  }

  // (A new connection: what's sent goes through that.)
  return { node, answers, back (fn) { sendBack = fn } }
}
