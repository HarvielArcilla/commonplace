// Finding words in a book: every place they are, by chapter, as it's read
// through.

import { el, svg } from '../ui.js'
import { icons } from '../icons.js'

export function bookFind (book, { onClose = () => {} } = {}) {
  const input = el('input', { type: 'search', placeholder: 'Find in this book', 'aria-label': 'Find in this book', spellcheck: 'false', maxlength: '200' })
  const says = el('p', { class: 'find-says', 'aria-live': 'polite' })
  const list = el('ol', { class: 'find-list' })
  let timer = 0
  let shown = 0
  let first = null

  const go = () => {
    clearTimeout(timer)
    const phrase = input.value.trim()
    list.replaceChildren()
    says.textContent = ''
    shown = 0
    first = null
    if (phrase.length < 2) { book.stopFinding(); return }
    let chapter = null
    book.find(phrase, (all, done) => {
      for (const hit of all.slice(shown)) {
        if (hit.chapter !== chapter) { chapter = hit.chapter; list.append(el('li', { class: 'find-chapter' }, chapter || 'Before the first chapter')) }
        const row = el('button', { type: 'button', onclick: () => book.reveal(hit.cfi, 'cp-found') }, hit.before, el('mark', {}, hit.text), hit.after)
        first ||= row
        list.append(el('li', {}, row))
      }
      shown = all.length
      says.textContent = done ? (shown ? `${shown >= 500 ? 'The first 500 places' : `${shown} place${shown === 1 ? '' : 's'}`}` : 'It isn’t in this book.') : `Looking… ${shown || ''}`
    })
  }
  input.addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(go, 250) })
  const root = el('aside', { class: 'book-panel book-find', role: 'dialog', 'aria-label': 'Find in this book' },
    el('div', { class: 'set-head' }, input, el('button', { type: 'button', class: 'tool', 'aria-label': 'Close', onclick: () => close() }, svg(icons.close))),
    says, list)
  root.addEventListener('keydown', (e) => {
    e.stopPropagation()
    if (e.key === 'Escape') { e.preventDefault(); close() }
    if (e.key === 'Enter' && e.target === input) { if (first) first.click(); else go() }
  })
  function close () { clearTimeout(timer); book.stopFinding(); root.remove(); onClose() }
  return { root, close, look (phrase) { if (phrase) { input.value = phrase; go() } input.focus(); input.select() } }
}
