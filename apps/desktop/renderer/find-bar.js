// The bar that finds and replaces, for every kind of file that has one.
// The file's own view does the finding.

import { $t } from '@commonplace/words'
import { $, el } from './ui.js'

// search(query, { matchCase }), next(back): move to another match;
// replace(by), replaceAll(by); closed(). editable() says whether replacing
// makes sense. say({ at, of }) shows where it is.
export function findBar ({ search, next, replace, replaceAll, closed, editable, options = [] }) {
  const query = el('input', { class: 'find-input', type: 'search', placeholder: $t('Find'), 'aria-label': $t('Find'), spellcheck: 'false' })
  const by = el('input', { class: 'find-input', placeholder: $t('Replace with'), 'aria-label': $t('Replace with'), spellcheck: 'false' })
  const matchCase = el('input', { type: 'checkbox', 'aria-label': $t('Match case') })
  const count = el('span', { class: 'find-count', 'aria-live': 'polite' })
  const go = () => search(query.value, { matchCase: matchCase.checked })
  const close = () => { node.remove(); closed() }
  const small = (label, title, sign, onclick) => el('button', { type: 'button', class: 'btn btn-quiet btn-icon', 'aria-label': label, title, onclick }, sign)
  const replaceRow = el('div', { class: 'find-row find-replace' }, by,
    el('button', { type: 'button', class: 'btn btn-quiet', onclick: () => editable() && replace(by.value) }, $t('Replace')),
    el('button', { type: 'button', class: 'btn btn-quiet', onclick: () => editable() && replaceAll(by.value) }, $t('Replace all')))
  const node = el('div', { class: 'find-bar', role: 'search' },
    el('div', { class: 'find-row' }, query, count,
      small($t('Previous match'), $t('Previous (Shift+Enter)'), '↑', () => next(true)),
      small($t('Next match'), $t('Next (Enter)'), '↓', () => next(false)),
      el('label', { class: 'find-case', title: $t('Match case') }, matchCase, $t('Aa')),
      small($t('Close find'), null, '×', close)),
    replaceRow,
    options.length ? el('div', { class: 'find-row find-options' }, ...options) : null)
  query.addEventListener('input', go)
  matchCase.addEventListener('change', go)
  query.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); next(e.shiftKey) } else if (e.key === 'Escape') { e.preventDefault(); close() } })
  by.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); if (editable()) replace(by.value) } else if (e.key === 'Escape') { e.preventDefault(); close() } })
  return {
    open ({ replacing = false, text = null, suggest = '' } = {}) {
      if (!node.isConnected) $('#desk').parentElement.append(node)
      replaceRow.hidden = !(replacing && editable())
      const want = text ?? (query.value || suggest)
      if (want !== query.value) { query.value = want; go() }
      query.focus()
      query.select()
    },
    get isOpen () { return node.isConnected },
    again: go,
    say: ({ at = -1, of }) => { count.textContent = !query.value ? '' : of ? $t('{current} of {matchesCount}', { current: at + 1, matchesCount: of }) : $t('No matches') },
    remove: () => node.remove()
  }
}
