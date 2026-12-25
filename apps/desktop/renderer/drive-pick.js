// Several files selected in the Drive: with their boxes, Ctrl or ⌘ and a
// click, Shift for all between, or Ctrl+A. While any are, a click selects
// rather than opens, and what can be done with them is in a bar below.

import { $t } from '@commonplace/words'
import { $, el } from './ui.js'
import { undrawn } from './long-list.js'

const picked = new Map() // key -> { kind: 'file' | 'folder', id }
const keyOf = (item) => `${item.kind} ${item.id}`
const nodes = () => [...$('#file-list').querySelectorAll('.row, .tile')].filter((n) => n.pick)
let last = null // the key a range starts from
let place = null
let actions = () => []
const bar = el('div', { class: 'pick-bar', role: 'toolbar', 'aria-label': $t('Selected items'), hidden: true })

export const pickedItems = () => [...picked.values()]
export const isPicked = (item) => picked.has(keyOf(item))

// h.actions(items): the buttons, [{ label, title, danger, disabled, onSelect(button) }].
export function initPick (h) {
  actions = h.actions
  const list = $('#file-list')
  list.after(bar)
  list.addEventListener('click', (e) => {
    const node = e.target.closest('.row, .tile')
    if (!node?.pick) return
    const box = e.target.closest('.pick-box')
    const mod = e.metaKey || e.ctrlKey
    if (!box && !mod && !e.shiftKey && (!picked.size || e.target.closest('button, a'))) return
    e.preventDefault()
    e.stopPropagation()
    if (e.shiftKey && last) { window.getSelection()?.removeAllRanges(); between(node) } else toggle(node.pick)
  }, true)
}

// A row or card that can be selected.
export function pickable (node, item) {
  node.pick = item
  node.append(el('button', { type: 'button', class: 'pick-box', role: 'checkbox', tabindex: '-1', 'aria-label': $t('Select') }))
  mark(node)
}

function mark (node) {
  const on = isPicked(node.pick)
  node.classList.toggle('picked', on)
  node.querySelector(':scope > .pick-box').setAttribute('aria-checked', String(on))
}

function toggle (item) {
  const key = keyOf(item)
  if (picked.has(key)) picked.delete(key); else picked.set(key, item)
  last = key
  show()
}

function between (node) {
  const all = nodes()
  const from = all.findIndex((n) => keyOf(n.pick) === last)
  const to = all.indexOf(node)
  for (const n of all.slice(Math.min(from < 0 ? to : from, to), Math.max(from, to) + 1)) picked.set(keyOf(n.pick), n.pick)
  show()
}

export function pickAll () {
  for (const item of [...nodes().map((n) => n.pick), ...undrawn((f) => ({ kind: 'file', id: f.docId }))]) picked.set(keyOf(item), item)
  show()
}

export function clearPicked () {
  if (!picked.size) return false
  picked.clear()
  last = null
  show()
  return true
}

// After the list is drawn: elsewhere, the selection ends; here, what's no
// longer there leaves it. there(item): whether it still is.
export function drawnPicks (now, there) {
  if (now !== place) { place = now; picked.clear(); last = null }
  for (const [key, item] of picked) if (!there(item)) picked.delete(key)
  show()
}

function show () {
  const items = pickedItems()
  $('#file-list').classList.toggle('picking', items.length > 0)
  for (const n of nodes()) mark(n)
  bar.hidden = !items.length
  if (!items.length) return
  bar.replaceChildren(
    el('span', { class: 'pick-count', role: 'status' }, $t('{n} selected', { n: items.length })),
    ...actions(items).filter(Boolean).map((a) => el('button', { type: 'button', class: `btn btn-quiet${a.danger ? ' btn-danger' : ''}`, title: a.title || null, disabled: a.disabled || null, onclick: (e) => a.onSelect(e.currentTarget) }, a.label)),
    el('button', { type: 'button', class: 'btn btn-quiet btn-icon', title: $t('Clear selection'), 'aria-label': $t('Clear selection'), onclick: clearPicked }, '×'))
}
