// Messages as they're drawn, in Messages (messages-view.js) and in a shared
// folder's chat (chat-view.js), and the box to write one in.

import { $t, locale } from '@commonplace/words'
import { el, svg, openMenu, toast, cleanError } from './ui.js'
import { icons, kindIcon } from './icons.js'

const TOGETHER_MS = 5 * 60e3 // messages this close look like one

// A steady color per person, from their id.
export const hue = (userId) => parseInt(String(userId).slice(0, 6), 16) % 360

const time = (at) => new Date(at).toLocaleTimeString(locale(), { hour: 'numeric', minute: '2-digit' })
const dayOf = (at) => new Date(at).toDateString()
const dayLabel = (at) => (dayOf(at) === dayOf(Date.now()) ? $t('Today') : dayOf(at) === dayOf(Date.now() - 864e5) ? $t('Yesterday') : new Date(at).toLocaleDateString(locale(), { weekday: 'long', month: 'long', day: 'numeric' }))

// Links in what someone wrote, and nothing else of it, are more than text.
function withLinks (text) {
  return text.split(/(https?:\/\/[^\s<>"']+[^\s<>"'.,;:!?)\]])/).map((part, i) => (i % 2 ? el('a', { href: part, target: '_blank', rel: 'noreferrer' }, part) : part))
}

// Draws them into a list. names: say who (more than one other person can
// write). onEdit(m), onDelete(m), onOpen(m) (a file sent). stands: what to
// say under my last message (a node), or null.
export function drawMessages (list, messages, { names = true, onEdit, onDelete, onOpen, stands = null, empty = $t('No messages yet.'), notes = [] }) {
  const lastMine = messages.findLast((m) => m.mine)
  const items = []
  let before = null
  const all = [...messages, ...notes.map((n) => ({ ...n, note: true }))].sort((a, b) => a.at - b.at)
  for (const m of all) {
    if (!before || dayOf(before.at) !== dayOf(m.at)) { items.push(el('li', { class: 'talk-day' }, dayLabel(m.at))); before = null }
    if (m.note) { items.push(el('li', { class: 'talk-day' }, m.text)); before = null; continue }
    const same = before && before.userId === m.userId && m.at - before.at < TOGETHER_MS
    before = m
    const more = m.mine ? el('button', { type: 'button', class: 'talk-more', 'aria-label': $t('Message options'), onclick: (e) => openMenu(e.currentTarget, [
      m.file ? null : { label: $t('Edit'), onSelect: () => onEdit(m) },
      { label: $t('Delete for everyone'), hint: $t('They may have read it already'), danger: true, onSelect: () => onDelete(m) }
    ].filter(Boolean)) }, svg(icons.more)) : null
    items.push(el('li', { class: `talk-message${m.mine ? ' mine' : ''}${same ? ' same' : ''}`, 'data-id': m.id },
      names && !m.mine && !same ? el('span', { class: 'talk-who', style: `--c:hsl(${hue(m.userId)} 45% 45%)` }, m.name || $t('Someone')) : null,
      el('div', { class: 'talk-row' }, more,
        el('div', { class: 'talk-bubble', title: new Date(m.at).toLocaleString(locale()) },
          m.file ? el('button', { type: 'button', class: 'talk-file', onclick: () => onOpen(m) }, svg(kindIcon(m.file.type)), el('span', {}, m.file.title || $t('Untitled'))) : null,
          m.text ? el('p', {}, ...withLinks(m.text)) : null)),
      same && !m.editedAt ? null : el('span', { class: 'talk-time' }, time(m.at), m.editedAt ? ` ${$t('(edited)')}` : ''),
      m === lastMine && stands ? stands(m) : null))
  }
  list.replaceChildren(...(items.length ? items : [el('li', { class: 'talk-empty' }, empty)]))
}

// Keeps a list where it was, or at its end if it was there.
export function keepingPlace (list, draw, toEnd = false) {
  const atEnd = toEnd || list.scrollHeight - list.scrollTop - list.clientHeight < 60
  draw()
  if (atEnd) list.scrollTop = list.scrollHeight
}

// Where a message is written: Enter sends, Shift+Enter begins a line.
// send(text, replaces) sends it, or throws. Returns { node, edit(m), focus() }.
export function composer ({ placeholder, disabled = false, send, attach = null }) {
  const input = el('textarea', { rows: '1', placeholder, 'aria-label': $t('Message'), maxlength: '4000', disabled: disabled || null })
  let editing = null
  const fit = () => { input.style.height = 'auto'; input.style.height = `${Math.min(160, input.scrollHeight + 2)}px` }
  const stop = () => { editing = null; input.value = ''; input.placeholder = placeholder; fit() }
  const go = async () => {
    const text = input.value.trim()
    if (!text) return
    const [was, replaces] = [input.value, editing]
    stop()
    try { await send(text, replaces) } catch (err) { input.value = was; editing = replaces; fit(); toast(cleanError(err)) }
  }
  input.addEventListener('input', fit)
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); go() }
    if (e.key === 'Escape' && editing) { e.stopPropagation(); stop() }
  })
  return {
    node: el('form', { class: 'chat-compose', onsubmit: (e) => { e.preventDefault(); go() } },
      attach ? el('button', { type: 'button', class: 'btn btn-quiet btn-icon', title: $t('Send a file'), 'aria-label': $t('Send a file'), disabled: disabled || null, onclick: (e) => attach(e.currentTarget) }, svg(icons.link)) : null,
      input,
      el('button', { type: 'submit', class: 'btn btn-primary', disabled: disabled || null }, $t('Send'))),
    edit (m) { editing = m.id; input.value = m.text; input.placeholder = $t('Edit your message'); fit(); input.focus() },
    focus () { input.focus() }
  }
}
