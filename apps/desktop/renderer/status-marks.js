// A file's status at a glance: a few small marks instead of sentences, with
// the sentences in the tooltip, and anything that needs doing (a warning, a
// download waiting, conflicts to review) opening them, with their actions,
// as a menu. Used by the Drive's rows and cards, and in a file's top bar.
//   people here now: their initials in their colours
//   a warning, or something to do: a small ! (amber for a warning)
//   open comments: a speech bubble and how many
// Otherwise nothing.

import { $t } from '@commonplace/words'
import { el, svg, listNames, openMenu } from './ui.js'
import { icons } from './icons.js'
import { state, statusNotes } from './state.js'

export function statusCell (f, { cls = 'row-status', notes = statusNotes(f), comments = true, people: withPeople = true } = {}) {
  const title = notes.map((n) => n.text).join('\n')
  const parts = []
  const needs = notes.filter((n) => n.cls === 'warn' || n.action)
  if (needs.length) {
    parts.push(el('button', {
      type: 'button',
      class: `status-mark status-warn${needs.some((n) => n.cls === 'warn') ? '' : ' status-do'}`,
      'aria-label': needs.map((n) => n.text).join('. '),
      title,
      onclick: (e) => { e.stopPropagation(); statusMenu(e.currentTarget, notes) }
    }, '!'))
  }
  if (notes.some((n) => n.away)) parts.push(el('span', { class: 'status-mark status-away', role: 'img', 'aria-label': notes.find((n) => n.away).text }, svg(icons.relay)))
  const here = withPeople ? (f.sync?.here || []).filter((p) => p.userId !== state.me?.userId) : []
  if (here.length) parts.push(people(here))
  const count = comments ? f.review?.comments || 0 : 0
  if (count) parts.push(el('span', { class: 'status-mark status-comments', 'aria-label': $t('{n, plural, one {# open comment} other {# open comments}}', { n: count }) }, svg(icons.comment), String(count)))
  return el('div', { class: cls, title }, ...parts)
}

function people (list) {
  return el('span', { class: 'status-people', 'aria-label': $t('{listNames} {listCount, plural, one {is} other {are}} here', { listNames: listNames(list), listCount: list.length }) },
    ...list.slice(0, 3).map((p) => el('span', { class: 'status-person', style: `--c: ${p.color || 'var(--mark)'}` }, (p.name || '?').trim().charAt(0).toUpperCase())),
    list.length > 3 ? el('span', { class: 'status-more' }, `+${list.length - 3}`) : null)
}

function statusMenu (anchor, notes) {
  openMenu(anchor, notes.map((n) => n.action
    ? { label: n.action.label, hint: n.text, onSelect: () => n.action.run() }
    : { heading: n.text }), { label: $t('About this file') })
}

// In a file's top bar: the same, or when all is well a small dot (green
// while it's syncing with someone) whose tooltip says how it's syncing.
export function barStatus (f, notes) {
  const cell = statusCell(f, { cls: 'bar-status', notes, comments: false, people: false })
  if (!cell.children.length) {
    const live = notes.some((n) => n.cls === 'live')
    cell.append(el('span', { class: `status-mark status-sync${live ? ' live' : ''}`, role: 'img', 'aria-label': notes.map((n) => n.text).join('. ') }))
  }
  return cell
}
