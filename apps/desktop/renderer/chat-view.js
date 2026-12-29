// A shared folder's chat: a panel beside the files (drive/parts/chat.js).
// Everyone in the folder can write, viewers too.

import { $t } from '@commonplace/words'
import { $, el, toast, cleanError } from './ui.js'
import { cp } from './state.js'
import { composer, drawMessages, keepingPlace } from './message-list.js'

let open = null // { spaceId, list, compose }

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
  const list = el('ol', { class: 'chat-list talk-list', 'aria-label': $t('Messages'), 'aria-live': 'polite' })
  const can = info.exists || info.canStart
  const compose = composer({
    placeholder: can ? $t('Message {name}', { name: folder.name }) : $t('No one has started this chat yet'),
    disabled: !can,
    send: async (text, replaces, to) => { await cp.sendChat(folder.id, text, replaces, to); refresh(true) }
  })
  open = { spaceId: folder.id, list, compose }
  panel.replaceChildren(
    el('div', { class: 'panel-head' },
      el('h2', {}, $t('Chat')),
      el('button', { type: 'button', class: 'btn btn-quiet btn-icon', 'aria-label': $t('Close chat'), onclick: closeChat }, '×')),
    el('p', { class: 'panel-note' }, $t('Everyone in {name} can read and write here.', { name: folder.name })),
    list, compose.node)
  panel.hidden = false
  $('#drive-view').classList.add('with-chat')
  document.querySelector('.crumb-chat')?.setAttribute('aria-pressed', 'true')
  await refresh(true)
  compose.focus()
}

async function refresh (toEnd = false) {
  if (!open) return
  const { list, spaceId, compose } = open
  const messages = (await cp.talk('read', spaceId))?.messages || []
  if (!open || open.spaceId !== spaceId) return
  keepingPlace(list, () => drawMessages(list, messages, {
    onEdit: (m) => compose.edit(m),
    onReply: (m) => keepingPlace(list, () => compose.reply(m)),
    onMark: (m, mark) => cp.talk('react', spaceId, m.id, mark).then(() => refresh()).catch((err) => toast(cleanError(err))),
    onDelete: (m) => cp.sendChat(spaceId, '', m.id).then(() => refresh()).catch((err) => toast(cleanError(err)))
  }), toEnd)
  if (document.hasFocus()) cp.talk('seen', spaceId).catch(() => {})
}

cp.onChat?.((spaceId) => { if (open?.spaceId === spaceId) refresh() })
