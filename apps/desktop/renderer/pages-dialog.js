// A dialog of pages: a first one with what's needed nearly every time, and
// others that a line on it opens, with a way back. For a subject that would
// otherwise be one long form (share.js).

import { $t } from '@commonplace/words'
import { el, svg } from './ui.js'
import { icons } from './icons.js'

// Returns { d, main, title(text), page(name, title, ...what's on it),
// show(name, or null for the first), open() }.
export function pagesDialog ({ class: cls = '' } = {}) {
  const heading = el('h2', {})
  const back = el('button', { type: 'button', class: 'btn btn-quiet btn-icon pages-back', 'aria-label': $t('Back'), title: $t('Back'), hidden: true, onclick: () => show(pages.get(at).from) }, svg(icons.prev))
  const main = el('div', { class: 'pages-page' })
  const body = el('div', { class: 'pages-body' }, main)
  const d = el('dialog', { class: `dialog dialog-wide pages ${cls}` }, el('form', { method: 'dialog' },
    el('header', { class: 'pages-head' }, back, heading), body,
    el('div', { class: 'dialog-actions' }, el('button', { class: 'btn', value: 'done' }, $t('Done')))))
  const pages = new Map() // name -> { title, node, from, opener }
  let at = null
  let first = ''

  const draw = () => { heading.textContent = at ? pages.get(at).title : first }
  function show (name = null) {
    if (name === at) return
    const goingBack = at && pages.get(at).from === name
    const opener = goingBack ? pages.get(at).opener : document.activeElement
    if (!goingBack && name) Object.assign(pages.get(name), { from: at, opener })
    ;(at ? pages.get(at).node : main).hidden = true
    at = name
    const node = at ? pages.get(at).node : main
    node.hidden = false
    back.hidden = !at
    body.scrollTop = 0
    draw()
    // (Back where it was opened from, or to the first thing on a new page.)
    const next = goingBack ? (opener?.isConnected && opener !== document.body ? opener : main.querySelector(`[data-line="${CSS.escape(opener?.dataset?.line || '')}"]`)) : back
    next?.focus({ preventScroll: Boolean(at) })
  }
  // Escape goes back a page before it closes. (By its key: a browser lets a
  // page refuse 'cancel' only so often.)
  d.addEventListener('keydown', (e) => { if (e.key === 'Escape' && at && !d.querySelector('.menu')) { e.preventDefault(); show(pages.get(at).from) } })
  d.addEventListener('close', () => d.remove())

  return {
    d,
    main,
    show,
    title (text) { first = text; draw() },
    page (name, title, ...what) { const node = el('div', { class: 'pages-page', hidden: true }, ...what); pages.set(name, { title, node, from: null, opener: null }); body.append(node) },
    open () { document.body.append(d); d.showModal() }
  }
}

// One choice: what it is, what it means, and what changes it.
export const option = (label, hint, ...controls) => el('div', { class: 'option' }, el('div', { class: 'option-label' }, label, hint ? el('span', { class: 'person-note' }, hint) : null), el('div', { class: 'option-control' }, ...controls))
