// Comments made through this link, beside the file.

import { $, el } from './dom.js'
import { language, words } from './words.js'

const MOST_LETTERS = 4000

export function startTalk (send) {
  const box = $('talk')
  const threads = el('div', { class: 'threads' })
  const wrong = el('p', { class: 'talk-says', role: 'status' })
  const writer = (label, thread = null) => {
    const text = el('textarea', { rows: thread ? 1 : 3, maxlength: MOST_LETTERS, placeholder: label, 'aria-label': label })
    const go = el('button', { type: 'submit' }, words.send)
    return el('form', {
      onsubmit: async (e) => {
        e.preventDefault()
        if (!text.value.trim()) return
        go.disabled = true
        wrong.textContent = ''
        try { await send({ k: 'comment', text: text.value.trim(), thread }); text.value = '' } catch (why) { wrong.textContent = why === 'slow' ? words.slow : words.notSent } finally { go.disabled = false }
      }
    }, text, go)
  }
  const drafts = new Map() // thread -> its box, kept while others arrive
  box.replaceChildren(el('div', { class: 'talk-head' }, el('h2', {}, words.comments), el('button', { type: 'button', class: 'plain', 'aria-label': words.close, onclick: () => toggle(false) }, '×')), el('p', { class: 'talk-about' }, words.commentsWho), threads, writer(words.addComment), wrong)
  const toggle = (on) => { box.hidden = !on; $('talk-open').setAttribute('aria-expanded', String(on)); if (on) box.querySelector('textarea').focus() }
  $('talk-open').onclick = () => toggle(box.hidden)
  const when = (ms) => new Date(ms).toLocaleString(language, { dateStyle: 'medium', timeStyle: 'short' })
  return {
    draw (list) {
      const all = Array.isArray(list) ? list : []
      $('talk-open').textContent = all.length ? `${words.comments} (${all.length})` : words.comments
      threads.replaceChildren(...all.map((t) => {
        if (!drafts.has(t.id)) drafts.set(t.id, writer(words.reply, t.id))
        return el('section', { class: 'thread' }, ...t.messages.map((m) => el('div', {}, el('p', { class: 'said-by' }, el('b', {}, m.name), ' ', el('time', {}, when(m.at))), el('p', { class: 'said' }, m.text))), t.resolved ? el('p', { class: 'said-by' }, words.resolved) : drafts.get(t.id))
      }))
    }
  }
}
