// The side panel beside a document (version history, comments). One panel
// shows at a time; opening another replaces it.

import { arrive } from './arrive.js'
import { $t, within } from '@commonplace/words'
import { $, el, svg } from './ui.js'
import { icons } from './icons.js'

let current = null // { name, onClose }

export function openPanel (name, { title, onClose = () => {} }) {
  closePanel()
  const body = el('div', { class: 'panel-body' })
  const panel = $('#side-panel')
  panel.replaceChildren(
    el('div', { class: 'panel-head' },
      el('h2', {}, title),
      el('button', { type: 'button', class: 'btn btn-quiet btn-icon', 'aria-label': $t('Close {title}', { title: within(title) }), onclick: () => closePanel() },
        svg(icons.close))),
    body)
  panel.setAttribute('aria-label', title)
  panel.hidden = false
  current = { name, onClose }
  arrive(panel, 16)
  for (const b of document.querySelectorAll('[data-panel]')) b.setAttribute('aria-pressed', String(b.dataset.panel === name))
  return body
}

export function closePanel () {
  if (!current) return
  const { onClose } = current
  current = null
  $('#side-panel').hidden = true
  $('#side-panel').replaceChildren()
  for (const b of document.querySelectorAll('[data-panel]')) b.setAttribute('aria-pressed', 'false')
  onClose()
}

export const openPanelName = () => current?.name || null
