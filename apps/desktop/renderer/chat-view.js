// A shared folder's chat: a panel beside the files (drive/parts/chat.js).
// Everyone in the folder can write, viewers too.

import { $t, locale } from '@commonplace/words'
import { $, el, ago, toast, cleanError } from './ui.js'
import { state, cp } from './state.js'

let open = null // { spaceId, list, input, editing }

// A steady color per person, from their id.
const hue = (userId) => parseInt(String(userId).slice(0, 6), 16) % 360

export function chatButton (folder) {
  return el('button', {
    type: 'button',
    class: 'btn btn-quiet crumb-chat',
    'aria-pressed': String(open?.spaceId === folder.id),
    onclick: () => (open?.spaceId === folder.id ? closeChat() : openChat(folder))
  }, $t('Chat'))
}

export const chatOpenFor = () => open?.spaceId || null

export function closeChat () {
  open = null
  const panel = $('#chat-panel')
  panel.hidden = true
  panel.replaceChildren()
  $('#drive-view').classList.remove('with-chat')
  document.querySelector('.crumb-chat')?.setAttribute('aria-pressed', 'false')
}

export async function openChat (folder) {
  const panel = $('#chat-panel')
  const info = await cp.chatInfo(folder.id)
  if (!info) return
  const list = el('ol', { class: 'chat-list', 'aria-label': $t('Messages'), 'aria-live': 'polite' })
  const input = el('textarea', { rows: '2', placeholder: info.exists || info.canStart ? $t('Message {name}', { name: folder.name }) : $t('No one has started this chat yet'), 'aria-label': $t('Message'), disabled: !info.exists && !info.canStart ? '' : null })
  open = { spaceId: folder.id, list, input, editing: null }
  const send = async () => {
    const text = input.value.trim()
    if (!text && !open.editing) return
    const replaces = open.editing
    try {
      await cp.sendChat(folder.id, text, replaces)
      input.value = ''
      open.editing = null
      input.placeholder = $t('Message {name}', { name: folder.name })
      refresh(true)
    } catch (err) { toast(cleanError(err)) }
  }
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); send() }
    if (e.key === 'Escape' && open.editing) { open.editing = null; input.value = ''; input.placeholder = $t('Message {name}', { name: folder.name }) }
  })
  panel.replaceChildren(
    el('div', { class: 'panel-head' },
      el('h2', {}, $t('Chat')),
      el('button', { type: 'button', class: 'btn btn-quiet btn-icon', 'aria-label': $t('Close chat'), onclick: closeChat }, '×')),
    el('p', { class: 'panel-note' }, $t('Everyone in {name} can read and write here.', { name: folder.name })),
    list,
    el('form', { class: 'chat-compose', onsubmit: (e) => { e.preventDefault(); send() } },
      input,
      el('button', { type: 'submit', class: 'btn btn-primary' }, $t('Send'))))
  panel.hidden = false
  $('#drive-view').classList.add('with-chat')
  document.querySelector('.crumb-chat')?.setAttribute('aria-pressed', 'true')
  await refresh(true)
  input.focus()
}

async function refresh (toEnd = false) {
  if (!open) return
  const { list, spaceId } = open
  const atEnd = toEnd || list.scrollHeight - list.scrollTop - list.clientHeight < 40
  const messages = await cp.readChat(spaceId)
  if (!open || open.spaceId !== spaceId) return
  let lastDay = null
  let lastBy = null
  const items = []
  for (const m of messages) {
    const day = new Date(m.at).toDateString()
    if (day !== lastDay) {
      items.push(el('li', { class: 'panel-day' }, day === new Date().toDateString() ? $t('Today') : new Date(m.at).toLocaleDateString(locale(), { weekday: 'long', month: 'long', day: 'numeric' })))
      lastDay = day
      lastBy = null
    }
    const same = lastBy && lastBy.userId === m.userId && m.at - lastBy.at < 5 * 60e3
    lastBy = m
    items.push(el('li', { class: `chat-message${same ? ' chat-more' : ''}`, 'data-id': m.id },
      same ? null : el('p', { class: 'message-head' },
        el('span', { class: 'message-dot', style: `--c:hsl(${hue(m.userId)} 45% 45%)`, 'aria-hidden': 'true' }),
        el('strong', {}, m.mine ? (state.me?.name || $t('You')) : m.name || $t('Someone')),
        el('span', { class: 'message-time', title: new Date(m.at).toLocaleString(locale()) }, ago(m.at))),
      el('p', { class: 'message-text' }, m.text, m.editedAt ? el('span', { class: 'message-time' }, ' ' + $t('(edited)')) : null),
      m.mine ? el('div', { class: 'message-tools' },
        el('button', { type: 'button', class: 'link-button', onclick: () => { open.editing = m.id; open.input.value = m.text; open.input.placeholder = $t('Edit your message'); open.input.focus() } }, $t('Edit')),
        el('button', { type: 'button', class: 'link-button', onclick: () => cp.sendChat(spaceId, '', m.id).then(() => refresh()).catch((err) => toast(cleanError(err))) }, $t('Delete'))) : null))
  }
  if (!items.length) items.push(el('li', { class: 'panel-note' }, $t('No messages yet.')))
  list.replaceChildren(...items)
  if (atEnd) list.scrollTop = list.scrollHeight
}

cp.onChat?.((spaceId) => { if (open?.spaceId === spaceId) refresh() })
