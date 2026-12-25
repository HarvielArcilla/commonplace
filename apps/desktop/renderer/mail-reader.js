// Reading mail, for commonMail mailboxes and for mail archives (.eml, .mbox)
// opened as files: conversations down the left, the one you picked on the
// right. HTML mail is shown in a sandboxed frame where nothing
// runs and nothing loads from the web (the window's own rules forbid it too).

import { $t, locale } from '@commonplace/words'
import { threads, who as rawWho } from '@commonplace/mail/model'
import { contacts, knownEmail, addToContacts } from './people.js'
import { el, toast, cleanError } from './ui.js'
import { cp } from './state.js'

const day = (ts) => {
  if (!ts) return ''
  const d = new Date(ts)
  const now = new Date()
  if (d.toDateString() === now.toDateString()) return d.toLocaleTimeString(locale(), { hour: 'numeric', minute: '2-digit' })
  return d.toLocaleDateString(locale(), d.getFullYear() === now.getFullYear() ? { month: 'short', day: 'numeric' } : { year: 'numeric', month: 'short', day: 'numeric' })
}
const full = (ts) => (ts ? new Date(ts).toLocaleString(locale(), { weekday: 'short', year: 'numeric', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : '')
const addr = (a) => (a.name && a.address ? `${a.name} <${a.address}>` : a.name || a.address)
const size = (n) => (n < 1024 ? `${n} B` : n < 1024 ** 2 ? `${Math.round(n / 1024)} KB` : `${(n / 1024 ** 2).toFixed(1)} MB`)

// createReader({ docId, empty, saveAttachment, team })
//   -> { root, show(messages), redraw(), pick(id) }
// team: what a shared mailbox adds (mail-view.js): { gather(threads): the ones
// to list; picked(t): one was opened; mark(t), bar(t), below(t), card(m): parts to put in, or null }.

// Who someone is: as your contacts have them, or as the mail says.
const who = (a) => knownEmail(a?.address)?.name || rawWho(a)

export function createReader ({ docId, empty = $t('No mail yet.'), saveAttachment = null, team = null }) {
  const r = { all: [], docId, team, list: [], threads: [], picked: null, query: '', save: saveAttachment || ((m, index) => cp.mailAttachment(docId, m.id, index)) }
  r.search = el('input', { type: 'search', class: 'mail-search', placeholder: $t('Search mail'), 'aria-label': $t('Search mail'), oninput: (e) => { r.query = e.target.value.trim().toLowerCase(); drawList(r) } })
  r.items = el('ul', { class: 'mail-list', role: 'listbox', 'aria-label': $t('Conversations') })
  r.pane = el('article', { class: 'mail-read', 'aria-live': 'polite' })
  r.root = el('div', { class: 'mail-app' }, el('div', { class: 'mail-side' }, r.search, r.items), r.pane)
  r.empty = empty
  // (Your contacts, read now and then: names for senders, and who's new.)
  contacts().then(() => { if (r.threads.length) { drawList(r); if (r.picked) pick(r, r.picked) } })
  r.show = (messages) => {
    const sig = messages.length + ':' + (messages[0]?.id || '') + ':' + messages.reduce((n, m) => n + (m.date || 0), 0)
    if (sig === r.sig) return
    r.sig = sig
    r.list = messages
    r.all = threads(messages)
    r.redraw()
  }
  // The list again, and what's around the conversation that's open; its
  // messages only if there are different ones (someone may be reading).
  r.redraw = () => {
    r.threads = team ? team.gather(r.all) : r.all
    const t = r.threads.find((x) => x.id === r.picked) || null
    if (!t || r.shown !== sigOf(t)) { pick(r, t?.id || r.threads[0]?.id || null, { stay: Boolean(t) }); return }
    drawList(r)
    dress(r, t)
  }
  r.pick = (id) => pick(r, id)
  return r
}

const matches = (t, q) => !q || t.messages.some((m) =>
  (m.subject || '').toLowerCase().includes(q) ||
  [...m.from, ...m.to, ...m.cc].some((a) => `${a.name} ${a.address}`.toLowerCase().includes(q)) ||
  (m.text || '').toLowerCase().includes(q))

function drawList (r) {
  const shown = r.threads.filter((t) => matches(t, r.query))
  r.items.replaceChildren(...(shown.length
    ? shown.slice(0, 1000).map((t) => {
      const people = [...new Set(t.messages.map((m) => who(m.from[0])))]
      return el('li', {
        role: 'option',
        class: `mail-item${t.unread ? ' unread' : ''}`,
        'aria-selected': t.id === r.picked ? 'true' : 'false',
        tabindex: '0',
        onclick: () => pick(r, t.id),
        onkeydown: (e) => {
          if (e.key === 'Enter') pick(r, t.id)
          if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); (e.key === 'ArrowDown' ? e.currentTarget.nextElementSibling : e.currentTarget.previousElementSibling)?.focus() }
        }
      },
      el('span', { class: 'mail-who' }, people.slice(0, 3).join(', ') + (people.length > 3 ? '…' : '')),
      el('span', { class: 'mail-when' }, day(t.last.date)),
      el('span', { class: 'mail-subject' }, t.subject || $t('(no subject)'), t.messages.length > 1 ? el('span', { class: 'mail-count' }, ` ${t.messages.length}`) : null, r.team?.mark(t) || null),
      el('span', { class: 'mail-snippet' }, t.last.snippet || ''))
    })
    : [el('li', { class: 'mail-none' }, r.query ? $t('No matching messages.') : r.empty)]))
}

const sigOf = (t) => t.messages.map((m) => m.id + (m.said || '')).join()

function pick (r, id, { stay = false } = {}) {
  r.picked = id
  for (const li of r.items.children) if (li.classList.contains('mail-item')) li.setAttribute('aria-selected', 'false')
  const t = r.threads.find((x) => x.id === id)
  drawList(r)
  r.shown = t && sigOf(t)
  if (t && document.hasFocus()) r.team?.picked(t)
  if (!t) { r.pane.replaceChildren(el('p', { class: 'mail-none' }, r.list.length ? $t('Select a conversation to read it.') : r.empty)); return }
  r.pane.replaceChildren(
    el('h1', { class: 'mail-title' }, t.subject || $t('(no subject)')),
    r.bar = el('div', { class: 'mail-bar' }),
    ...t.messages.map((m, i) => message(r, m, i === t.messages.length - 1)),
    r.below = el('div', { class: 'mail-below' }))
  dress(r, t)
  if (!stay) r.pane.scrollTop = 0
}

// What a shared mailbox puts round a conversation. (Not while somebody is
// typing in it: it catches up when they stop.)
function dress (r, t) {
  if (!r.team) return
  if (!r.bar.contains(document.activeElement)) r.bar.replaceChildren(...[r.team.bar(t)].filter(Boolean))
  if (!r.below.querySelector('textarea:focus, input:focus')) r.below.replaceChildren(...[r.team.below(t)].flat().filter(Boolean))
}

// (An invitation shows as one, not as a file.)
const shows = (m, a) => !(m.ics && /calendar|\bics\b/i.test(`${a.type} ${a.name}`))

function message (r, m, open) {
  const body = el('div', { class: 'mail-body' })
  const box = el('details', { class: 'mail-message', open: open || null },
    el('summary', {},
      el('span', { class: 'mail-from' }, m.sentBy ? $t('{sentBy}, as {address}', { sentBy: m.sentBy, address: m.from[0]?.address || '' }) : who(m.from[0])),
      el('span', { class: 'mail-when' }, full(m.date)),
      el('span', { class: 'mail-snippet' }, m.snippet || '')),
    el('dl', { class: 'mail-head' },
      el('dt', {}, $t('From')), el('dd', {}, m.from.map(addr).join(', '), ...(m.sentFrom ? [] : m.from).filter((a) => a.address && !knownEmail(a.address)).slice(0, 1).map((a) =>
        el('button', { type: 'button', class: 'btn btn-quiet btn-small mail-add-contact', title: $t('Add {name} to your contacts', { name: a.name || a.address }), onclick: async (e) => { const b = e.currentTarget; const res = await addToContacts({ name: a.name, address: a.address }); if (res) b.remove() } }, $t('Add to contacts')))),
      m.to.length ? el('dt', {}, $t('To')) : null, m.to.length ? el('dd', {}, m.to.map(addr).join(', ')) : null,
      m.cc.length ? el('dt', {}, $t('Cc')) : null, m.cc.length ? el('dd', {}, m.cc.map(addr).join(', ')) : null),
    r.team?.card(m) || null,
    body,
    m.attachments?.some((a) => shows(m, a))
      ? el('ul', { class: 'mail-files', 'aria-label': $t('Attachments') }, ...m.attachments.map((a, i) => !shows(m, a) ? null : el('li', {},
        el('button', { type: 'button', class: 'btn btn-quiet', title: $t('Save this attachment'), onclick: () => saveAttachment(r, m, i) }, a.name, el('span', { class: 'mail-size' }, ` ${size(a.size)}`)))))
      : null,
    m.cut ? el('p', { class: 'mail-note' }, $t('This message is long, so only the beginning is stored here.')) : null,
    /<img\b[^>]*\ssrc\s*=\s*["']?(https?:)?\/\//i.test(m.html || '') ? el('p', { class: 'mail-note' }, $t('Remote images are blocked, because they can tell the sender that you opened this message.')) : null)
  const fill = () => { if (!body.childElementCount) body.append(m.html ? frame(m.html) : el('div', { class: 'mail-text' }, m.text || '')) }
  if (open) fill()
  box.addEventListener('toggle', () => { if (box.open) fill() })
  return box
}

// The message's own HTML, where it can't run or fetch anything.
function frame (html) {
  const f = el('iframe', {
    class: 'mail-html',
    title: $t('Message'),
    sandbox: 'allow-popups allow-popups-to-escape-sandbox allow-same-origin',
    referrerpolicy: 'no-referrer'
  })
  f.srcdoc = `<!doctype html><html><head><meta charset="utf-8"><base target="_blank"><style>body{margin:0;font:15px/1.5 system-ui,sans-serif;color:#23211e;overflow-wrap:anywhere}img{max-width:100%;height:auto}img[src^="http"],img[src^="//"]{display:none}table{max-width:100%}</style></head><body>${html}</body></html>`
  // As tall as what's in it (allow-same-origin lets us measure; no scripts run inside).
  const fit = () => { try { f.style.height = '0'; f.style.height = `${Math.min(20000, f.contentDocument.documentElement.scrollHeight + 4)}px` } catch {} }
  f.addEventListener('load', () => { fit(); setTimeout(fit, 300) })
  return f
}

async function saveAttachment (r, m, index) {
  try {
    const name = await r.save(m, index)
    if (name) toast($t('{name} saved.', { name }))
  } catch (err) { toast(cleanError(err)) }
}
