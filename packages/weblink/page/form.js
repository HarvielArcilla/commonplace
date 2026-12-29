// A form, filled in by someone without commonplace. What they answer is
// sealed for whoever made it before it leaves the page (open.js). The form
// itself is the app's own (@commonplace/forms/fill).

import { fillIn } from '@commonplace/forms/fill'
import { el } from './dom.js'
import { words } from './words.js'

// head: { title, description, questions, confirmation, accepting }.
// before: what had been answered already (the form changed, or the
// connection was lost). Returns { node, answers, back(sendBack) }.
export function drawForm (head, sendBack, before = null) {
  const answers = { ...before }
  const says = el('p', { class: 'form-says', role: 'status' })
  const go = el('button', { type: 'button', onclick: submit }, words.submit)
  let sent = null // the id it went with, so that sending it again isn't answering twice

  const filling = fillIn({
    el,
    words: { ...words.form, required: words.required, choose: words.choose },
    questions: head.questions,
    answers,
    disabled: !head.accepting,
    files: false,
    head: el('div', { class: 'form-top' }, el('h1', {}, head.title), head.description ? el('p', { class: 'form-about' }, head.description) : null),
    foot: () => el('div', {}, head.accepting ? el('div', { class: 'form-go' }, go, says) : el('p', { class: 'form-closed' }, words.closed), el('p', { class: 'form-fine' }, words.formFine))
  })
  const node = el('div', { class: 'form' }, filling.node)

  async function submit () {
    if (!filling.check()) return
    go.disabled = true
    says.textContent = words.sending
    sent ||= crypto.randomUUID()
    try {
      const { held } = await sendBack({ k: 'answer', answers: filling.answered() }, sent)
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
