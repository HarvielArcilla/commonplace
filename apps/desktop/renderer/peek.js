// Peeking at a link: rest on a file mentioned in a document or on a task,
// and it shows what that file is, and opens it here or beside. Anything with
// data-peek (or a chip, data-ref) can be peeked at.

import { $t } from '@commonplace/words'
import { el, ago } from './ui.js'
import { state, openFile } from './state.js'
import { thumbnail } from './thumbs.js'

const REST = 450 // ms on it before it shows
const LEAVE = 220 // ms to get from the link to the card

const linkAt = (e) => e.target.closest?.('[data-peek], .cp-chip-file[data-ref], .cp-chip-page[data-ref]')
const idOf = (n) => n.dataset.peek || n.dataset.ref

let card = null
let timer = 0

export function watchPeeks () {
  document.addEventListener('mouseover', (e) => {
    if (card?.contains(e.target)) { clearTimeout(timer); return }
    const link = linkAt(e)
    if (link && card?.link === link) { clearTimeout(timer); return }
    clearTimeout(timer)
    timer = link && !e.buttons ? setTimeout(() => show(link), card ? 120 : REST) : setTimeout(close, LEAVE)
  })
  for (const on of ['mousedown', 'keydown', 'wheel']) document.addEventListener(on, (e) => { if (!card?.contains(e.target)) { clearTimeout(timer); close() } }, { capture: true, passive: true })
}

function close () { card?.remove(); card = null }

function show (link) {
  close()
  const f = state.files.find((x) => x.docId === idOf(link) && !x.trashedAt)
  if (!f || !link.isConnected || document.querySelector('dialog[open]:not(:has([data-peek]))')) return
  const place = state.folders.find((x) => x.id === f.folderId)?.name
  const go = (how) => () => { close(); openFile(f.docId, null, how) }
  card = el('div', { class: 'peek', role: 'dialog', 'aria-label': f.title || $t('Untitled') },
    el('div', { class: 'tile peek-tile' }, thumbnail(f)),
    el('div', { class: 'peek-says' },
      el('p', { class: 'peek-name' }, f.title || $t('Untitled')),
      el('p', { class: 'peek-note' }, [f.appName, place ? `in ${place}` : ''].filter(Boolean).join(' ')),
      el('p', { class: 'peek-note' }, $t('{hasLastChangedBy, select, true {{lastChangedBy} changed it} other {Changed}} {ago}', { lastChangedBy: f.lastChangedBy ? f.lastChangedBy : '', hasLastChangedBy: Boolean(f.lastChangedBy), ago: ago(f.lastChangeAt || f.addedAt) })),
      el('div', { class: 'peek-go' }, el('button', { type: 'button', class: 'btn', onclick: go('front') }, $t('Open')), el('button', { type: 'button', class: 'btn', onclick: go('beside') }, $t('Open to the side')))))
  card.link = link
  const from = link.getBoundingClientRect()
  ;(link.closest('dialog[open]') || document.body).append(card)
  const { offsetWidth: w, offsetHeight: h } = card
  card.style.left = `${Math.max(8, Math.min(from.left, window.innerWidth - w - 8))}px`
  card.style.top = `${from.bottom + 8 + h > window.innerHeight - 8 ? Math.max(8, from.top - h - 8) : from.bottom + 8}px`
}
