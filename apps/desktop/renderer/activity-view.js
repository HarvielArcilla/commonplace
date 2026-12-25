// Activity: mentions, replies, comments on my files and files shared folders
// brought me, newest first. It lives on this computer only.

import { $parts, $t, within } from '@commonplace/words'
import { $, el, ago } from './ui.js'
import { cp } from './state.js'

const who = (i) => el('strong', {}, i.byName || $t('Someone'))
const what = (i) => el('em', {}, i.title)
const WHAT = {
  mention: (i) => $parts('{who} mentioned you in {what}', { who: who(i), what: what(i) }),
  reply: (i) => $parts('{who} replied in {what}', { who: who(i), what: what(i) }),
  comment: (i) => $parts('{who} commented on {what}', { who: who(i), what: what(i) }),
  request: (i) => $parts('{who} sent a request in {what}', { who: who(i), what: what(i) }),
  requestReply: (i) => $parts('{who} replied to a request in {what}', { who: who(i), what: what(i) }),
  requestState: (i) => $parts('Your request in {what}: {state}', { what: what(i), state: within(i.about) }),
  askApprove: (i) => $parts('{who} asks you to approve {what}', { who: who(i), what: what(i) }),
  askRead: (i) => $parts('{who} asks you to read {what}', { who: who(i), what: what(i) }),
  approved: (i) => $parts('{who} approved {what}', { who: who(i), what: what(i) }),
  notYet: (i) => $parts('{who} requested changes to {what}', { who: who(i), what: what(i) }),
  automation: (i) => [$t('One of your automations'), ...(i.docId ? [': ', what(i)] : [])],
  overruled: (i) => $parts('{who} changed {about} after you did, without having seen your change. Their change is the one in effect. Change it again if it should be yours.', { who: who(i), about: i.about }),
  shared: (i) => i.count
    ? $parts('{who} added {n, plural, one {# file} other {# files}} to {what}', { who: who(i), what: what(i), n: i.count })
    : i.folderName ? $parts('{who} shared {what} in “{folderName}”', { who: who(i), what: what(i), folderName: i.folderName }) : $parts('{who} shared {what}', { who: who(i), what: what(i) })
}

export function showActivityCount (n) {
  const badge = $('#activity-count')
  if (!badge) return
  badge.hidden = !n
  badge.textContent = n > 99 ? '99+' : String(n)
}

// openThread(docId, threadId | null) opens the file (and the thread).
export async function openActivity ({ openThread }) {
  const items = await cp.listActivity()
  const list = el('ul', { class: 'activity-list', 'aria-label': $t('Activity') })
  const d = el('dialog', { class: 'dialog dialog-wide activity' },
    el('form', { method: 'dialog' },
      el('h2', {}, $t('Activity')),
      items.length ? list : el('p', { class: 'panel-note' }, $t('No activity yet. Mentions, replies, comments on your files and files shared with you appear here.')),
      el('div', { class: 'dialog-actions' },
        items.some((i) => !i.read) ? el('button', { type: 'button', class: 'btn btn-quiet', onclick: async () => { await cp.markActivityRead(); d.close() } }, $t('Mark all as read')) : null,
        el('span', { class: 'spacer' }),
        el('button', { class: 'btn btn-primary', value: 'done' }, $t('Done')))))
  for (const i of items) {
    list.append(el('li', {},
      el('button', {
        type: 'button',
        class: `activity-item${i.read ? '' : ' unread'}`,
        onclick: async () => { d.close(); await cp.markActivityRead([i.id]); if (i.docId) openThread(i.docId, i.threadId || null); else window.dispatchEvent(new CustomEvent('commonplace:settings', { detail: { page: 'automations' } })) }
      },
      el('span', { class: 'activity-dot', 'aria-hidden': 'true' }),
      el('span', { class: 'activity-main' },
        el('span', { class: 'activity-what' }, ...WHAT[i.kind](i)),
        i.text ? el('span', { class: 'activity-text' }, i.text) : null),
      el('span', { class: 'activity-time' }, ago(i.at)))))
  }
  document.body.append(d)
  d.addEventListener('close', () => d.remove())
  d.showModal()
}
