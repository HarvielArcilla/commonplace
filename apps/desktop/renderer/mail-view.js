// commonMail window: a mailbox the team reads and answers together. One
// computer (or a few) connects the account, fetches the mail and sends what's
// written; everyone with the mailbox reads it and can write. The password stays on the computer that connected.

import { $t } from '@commonplace/words'
import { markSeen, readAccount, readMessages, ACCOUNT, MESSAGES } from '@commonplace/mail/model'
import { FILED, RULES, followed, foldersOf, inFolder } from '@commonplace/mail/filing'
import { answer, DRAFTS, FAILED, FILES, forward, newDraft, NOTES, readDraft, readDrafts, readWork, UNSURE, WAITING, wordsFor, WORK, workOn } from '@commonplace/mail/drafts'
import { $, el, toast, cleanError, ago, openMenu } from './ui.js'
import { cp, state } from './state.js'
import { icons } from './icons.js'
import { labeledButton, setToolbar, toolbarGroups } from './toolbar.js'
import { createReader } from './mail-reader.js'
import { compose } from './mail-compose.js'
import { connect, forget, settings, setupCard } from './mail-connect.js'
import { away, chooseFolders, filingKey, placesOf, rules } from './mail-filing.js'
import { inviteCard, teamNotes, workBar, workMark } from './mail-team.js'

export function mountMail (o, { connect: startConnect = false } = {}) {
  const { ydoc } = o
  const v = { o, ydoc, writable: true, status: { here: false, syncing: false, sends: false }, room: 'open', noting: new Map(), writing: null }
  v.reader = createReader({
    docId: o.docId,
    empty: $t('No mail yet.'),
    team: {
      gather: (all) => { v.all = withWork(v, all); return v.all.filter(roomOf(v.room).has) },
      picked: (t) => { if (v.writable) markSeen(v.ydoc, t.messages) },
      mark: workMark,
      key: (t, e) => filingKey(v, t, e),
      bar: (t) => workBar(v, t),
      below: (t) => below(v, t),
      card: (m) => inviteCard(v, m)
    }
  })
  v.root = el('div', { class: 'mail-holder' })
  v.margin = el('nav', { class: 'mail-nav', 'aria-label': $t('Mailbox') })
  v.redraw = () => render(v)
  $('#desk').replaceChildren(v.root)
  renderToolbar(v)

  const draw = () => { cancelAnimationFrame(v.soon); v.soon = requestAnimationFrame(() => render(v)) }
  const roots = [ACCOUNT, MESSAGES, DRAFTS, FILES, WORK, NOTES, FILED, RULES].map((name) => ydoc.getMap(name))
  for (const r of roots) r.observe(draw)
  const refresh = async () => {
    const was = JSON.stringify(v.status)
    try { v.status = await cp.mailStatus(o.docId) } catch {}
    if (JSON.stringify(v.status) !== was || (v.wake && v.wake < Date.now())) render(v); else o.refreshMargin?.()
  }
  v.timer = setInterval(refresh, 4000)
  render(v)
  refresh()
  // (Made to connect one: straight to signing in.)
  if (startConnect && !readAccount(ydoc)) setTimeout(() => connect(v, { fresh: true }), 50)

  return {
    focus: () => v.reader.search.focus(),
    margin: { get element () { return drawMargin(v) } },
    setEditable (writable) { if (writable !== v.writable) { v.writable = writable; render(v) } },
    notes () {
      const n = ydoc.getMap(MESSAGES).size
      return n ? [{ text: $t('{n, plural, one {# message} other {# messages}}', { n }) }] : []
    },
    exportFormats: {},
    noHistory: true, // (it's a copy of what the mail server has)
    comments: false,
    destroy () {
      clearInterval(v.timer)
      cancelAnimationFrame(v.soon)
      for (const r of roots) r.unobserve(draw)
      v.writing?.box.destroy()
    }
  }
}

// ---- which conversations --------------------------------------------------------

const from = (t) => t.messages.some((m) => !m.sentFrom)
const gone = (t) => [...t.places].every((p) => p === 'trash' || p === 'junk')
const waits = (t) => from(t) && t.places.has('inbox') && !t.work.done && !t.work.later
const ROOMS = {
  open: { name: $t('Inbox'), has: waits },
  mine: { name: $t('Assigned to me'), has: (t) => t.work.who === state.me.userId && !t.work.done && !t.work.later && !gone(t) },
  nobody: { name: $t('Unassigned'), has: (t) => waits(t) && !t.work.who && !t.answered },
  later: { name: $t('Snoozed'), has: (t) => Boolean(t.work.later) },
  done: { name: $t('Done'), has: (t) => t.work.done },
  sent: { name: $t('Sent'), has: (t) => t.messages.some((m) => m.sentFrom) && !gone(t) },
  archive: { name: $t('Archive'), has: (t) => t.places.has('archive') },
  junk: { name: $t('Junk'), has: (t) => t.places.has('junk') },
  trash: { name: $t('Trash'), has: (t) => t.places.has('trash') },
  all: { name: $t('All mail'), has: (t) => !gone(t) }
}
// (One of the account's own folders is a room too: 'in:<path>'.)
const roomOf = (room) => ROOMS[room] || { name: room.slice(3), has: (t) => t.places.has(room) }
function withWork (v, all) {
  const work = readWork(v.ydoc)
  const at = placesOf(v)
  const out = all.map((t) => ({ ...t, work: workOn(work, t.messages), places: new Set(t.messages.map(at)), answered: Boolean(t.last.sentFrom) }))
  v.wake = Math.min(...out.map((t) => t.work.later || Infinity)) // when the next is back
  return out
}

function render (v) {
  const a = readAccount(v.ydoc)
  if (!a) {
    v.root.replaceChildren(setupCard(v))
  } else {
    const list = readDrafts(v.ydoc)
    // (What's being written may have been sent, or thrown away by somebody.)
    if (v.writing && !list.some((d) => d.id === v.writing.id)) stopWriting(v)
    const shown = v.writing?.alone ? v.page : v.reader.root
    if (v.root.firstChild !== shown) v.root.replaceChildren(shown)
    v.reader.empty = v.status.syncing || !a.syncedAt ? $t('Fetching mail…') : v.room === 'open' ? $t('No messages waiting.') : $t('No messages here.')
    const messages = readMessages(v.ydoc)
    v.reader.show(messages)
    v.reader.redraw()
    v.writing?.box.redraw()
  }
  v.o.refreshMargin?.()
}

// ---- writing ----------------------------------------------------------------------

const me = () => ({ by: state.me.userId, byName: state.me.name })

// Opens a draft: with the conversation it's in, or on a page of its own.
function write (v, id) {
  stopWriting(v)
  const d = readDraft(v.ydoc, id)
  if (!d) return
  const t = d.answers && v.all?.find((x) => x.messages.some((m) => m.id === d.answers.id))
  const box = compose({ v, id, done: (how) => { stopWriting(v); if (how === 'sent' && !t) v.room = 'sent'; render(v) } })
  v.writing = { id, box, alone: !t, on: t?.id || null }
  if (t) {
    if (!roomOf(v.room).has(t)) v.room = 'all'
    render(v)
    if (v.reader.picked !== t.id) v.reader.pick(t.id)
  } else {
    v.page = el('div', { class: 'mail-page' }, el('h1', { class: 'mail-title' }, d.subject?.startsWith('Fwd:') ? $t('Forward') : $t('New message')), box.element)
    render(v)
  }
  box.element.scrollIntoView({ block: 'nearest' })
  box.focus()
}
function stopWriting (v) { v.writing?.box.destroy(); v.writing = null }
const start = (v, fields) => write(v, newDraft(v.ydoc, { ...me(), ...fields }))

// Under a conversation: answering it, what's being written, and what the
// team says about it.
function below (v, t) {
  if (v.writing?.on === t.id) return [v.writing.box.element, teamNotes(v, t)]
  const last = [...t.messages].reverse().find((m) => !m.sentFrom) || t.last
  const mine = readAccount(v.ydoc)?.user || ''
  const many = [...last.to, ...last.cc].filter((x) => x.address !== mine).length > 0
  const ids = new Set(t.messages.map((m) => m.id))
  const begun = readDrafts(v.ydoc).filter((d) => ids.has(d.answers?.id))
  return [
    ...begun.map((d) => el('button', { type: 'button', class: 'mail-begun', onclick: () => write(v, d.id) }, el('b', {}, d.state === WAITING ? $t('Waiting to send') : [FAILED, UNSURE].includes(d.state) ? $t('Not sent') : $t('Draft')), ' ' + $t('by {byName}:', { byName: d.byName || $t('Someone') }) + ' ', (wordsFor(v.ydoc, d.id)?.toString() || d.subject || '').slice(0, 120))),
    v.writable
      ? el('div', { class: 'mail-send' },
        el('button', { type: 'button', class: 'btn', onclick: () => start(v, answer(last, { mine })) }, $t('Reply')),
        many ? el('button', { type: 'button', class: 'btn btn-quiet', onclick: () => start(v, answer(last, { mine, all: true })) }, $t('Reply to all')) : null,
        el('button', { type: 'button', class: 'btn btn-quiet', onclick: () => start(v, forward(last)) }, $t('Forward')))
      : null,
    teamNotes(v, t)
  ]
}

function renderToolbar (v) {
  setToolbar(toolbarGroups([[labeledButton('newMail', $t('New message'), icons.compose, () => (readAccount(v.ydoc) ? start(v, {}) : connect(v)))]]))
}

// The margin: the account, how fresh it is, and what you can do here.
function drawMargin (v) {
  const a = readAccount(v.o.ydoc)
  const s = v.status
  if (!a) { v.margin.replaceChildren(el('p', { class: 'nav-empty' }, $t('Not connected yet.'))); return v.margin }
  const all = v.all || []
  const count = (room) => all.filter(roomOf(room).has).length
  const drafts = readDrafts(v.ydoc)
  const unread = all.filter((t) => ROOMS.open.has(t) && t.unread).length
  const fresh = s.syncing ? $t('Checking for new mail…') : a.syncedAt ? $t('Checked {ago}', { ago: ago(a.syncedAt) }) : $t('Not fetched yet')
  const go = (room) => { v.room = room; if (v.writing?.alone) stopWriting(v); v.reader.pane.scrollTop = 0; render(v) }
  const row = (room, says, name) => el('li', {}, el('button', { type: 'button', class: 'nav-row', 'aria-pressed': String(v.room === room && !v.writing?.alone), onclick: () => go(room) },
    el('span', { class: 'nav-row-label' }, name || ROOMS[room].name), el('span', { class: 'nav-row-count' }, says || '')))
  const some = (room) => count(room) > 0 || v.room === room
  const folders = foldersOf(a).filter((f) => !f.use && followed(a).includes(f.path))
  const number = (room) => { const n = count(room); return n ? String(n) : '' }
  v.margin.replaceChildren(...[
    el('section', { class: 'nav-group' },
      el('p', { class: 'margin-heading' }, $t('Mailbox')),
      el('ul', {}, row('open', unread ? `${unread} unread` : ''), row('mine', number('mine')), row('nobody', number('nobody')), some('later') ? row('later', number('later')) : null, row('done'), row('sent'), ...['archive', 'junk', 'trash'].map((room) => (some(room) ? row(room) : null)), row('all'))),
    folders.length ? el('section', { class: 'nav-group' }, el('p', { class: 'margin-heading' }, $t('Folders')), el('ul', {}, ...folders.map((f) => row(inFolder(f.path), number(inFolder(f.path)), f.name)))) : null,
    drafts.length
      ? el('section', { class: 'nav-group' }, el('p', { class: 'margin-heading' }, $t('Draft')),
        el('ul', {}, ...drafts.slice(0, 30).map((d) => el('li', {}, el('button', { type: 'button', class: 'nav-row', title: $t('By {byName}', { byName: d.byName || $t('someone') }), 'aria-pressed': String(v.writing?.id === d.id), onclick: () => write(v, d.id) },
          el('span', { class: 'nav-row-label' }, d.subject || d.to || $t('New message')), el('span', { class: 'nav-row-count' }, { [WAITING]: 'waiting', [FAILED]: $t('not sent'), [UNSURE]: $t('status unknown') }[d.state] || ''))))))
      : null,
    el('section', { class: 'nav-group mail-account' },
      el('p', { class: 'margin-heading' }, $t('Account')),
      el('p', { class: 'mail-user', title: a.user }, a.user),
      el('p', { class: 'mail-note' }, s.here ? $t('{checked} on this computer', { checked: fresh }) : a.keeper ? $t('{checked} by {keeper}', { checked: fresh, keeper: a.keeper }) : fresh),
      a.error ? el('p', { class: 'mail-error', role: 'alert' }, a.error) : null,
      s.here && !s.sends ? el('p', { class: 'mail-note' }, $t('Receiving only. The outgoing server isn’t set up here.')) : null,
      s.here
        ? el('div', { class: 'mail-actions' },
          el('button', { type: 'button', class: 'btn btn-quiet', disabled: s.syncing || null, onclick: () => fetchMail(v) }, $t('Check now')),
          el('button', { type: 'button', class: 'btn btn-quiet', disabled: s.syncing || null, onclick: () => fetchMail(v, { older: true }) }, $t('Fetch older mail')),
          s.away?.on ? el('button', { type: 'button', class: 'btn btn-quiet', onclick: () => away(v) }, $t('Automatic reply is on')) : null,
          el('button', { type: 'button', class: 'btn btn-quiet', 'aria-haspopup': 'menu', onclick: (e) => accountMenu(v, e.currentTarget) }, $t('Account…')))
        : v.writable ? el('div', { class: 'mail-actions' }, el('button', { type: 'button', class: 'btn btn-quiet', onclick: () => connect(v) }, $t('Also connect on this computer'))) : null)
  ].filter(Boolean))
  return v.margin
}

async function fetchMail (v, { older = false } = {}) {
  v.status = { ...v.status, syncing: true }
  render(v)
  try {
    const res = await cp.mailSync(v.o.docId, { older })
    if (res.error) toast(res.error)
    else if (older) toast(res.added ? $t('Fetched {added, plural, one {# older message} other {# older messages}}.', { added: res.added }) : $t('There are no older messages.'))
  } catch (err) { toast(cleanError(err)) }
  v.status = await cp.mailStatus(v.o.docId)
  render(v)
}

const accountMenu = (v, anchor) => openMenu(anchor, [
  { label: $t('Folders to show…'), onSelect: () => chooseFolders(v) },
  { label: $t('Rules…'), onSelect: () => rules(v) },
  { label: $t('Automatic reply…'), onSelect: () => away(v), disabled: !v.status.sends },
  { sep: true },
  { label: $t('Account settings…'), onSelect: () => settings(v) },
  { label: $t('Disconnect here…'), onSelect: () => forget(v), danger: true }
], { label: $t('Account') })
