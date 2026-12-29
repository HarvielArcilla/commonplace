// Messages: conversations with one person, a few, or everyone in a shared
// folder, in one list (drive/parts/messages.js).

import { $t, listed } from '@commonplace/words'
import { el, svg, ago, toast, cleanError, confirmAction, dialog, openMenu, promptText, selectField } from './ui.js'
import { state, cp, openFile } from './state.js'
import { icons, kindIcon } from './icons.js'
import { composer, drawMessages, hue, keepingPlace } from './message-list.js'
import { pickList } from './pick-list.js'
import { openStory } from './story.js'

let v = null // what's on screen: { page, id, side, pane, list, compose, drawn }
let talks = []
let onCount = () => {}

export const unreadMessages = () => talks.reduce((n, t) => n + t.unread, 0)

export function initMessages ({ counted }) {
  onCount = counted
  cp.onChat((id) => { count(); if (v?.id === id && v.page.isConnected) refresh() })
  cp.onMessagesOpen((id) => showTalk(id))
  count()
}

let counting = null
function count () {
  counting ??= setTimeout(async () => {
    counting = null
    const before = unreadMessages()
    try { talks = await cp.talk('list') } catch { return }
    if (v?.page.isConnected) drawSide()
    if (unreadMessages() !== before) onCount()
  }, 150)
}

export function showTalk (id) {
  if (v) v.id = id; else wanted = id
  window.dispatchEvent(new CustomEvent('commonplace:view', { detail: { view: 'messages' } }))
  if (v?.page.isConnected) openTalk(id)
}
let wanted = null

// ---- the page ----------------------------------------------------------------------------

export function drawMessagesPage (list) {
  list.className = 'ledger ledger-page'
  if (v?.page.isConnected && list.firstChild === v.page) return
  const side = el('div', { class: 'talks-side' })
  const pane = el('section', { class: 'talks-pane', 'aria-label': $t('Conversation') })
  takesPhotos(pane)
  v = { page: el('div', { class: 'talks' }, side, pane), side, pane, id: wanted || v?.id || null }
  wanted = null
  list.replaceChildren(v.page)
  load()
}

async function load () {
  try { talks = await cp.talk('list') } catch (err) { toast(cleanError(err)) }
  drawSide()
  if (v.id && !talks.some((t) => t.id === v.id) && !v.id.startsWith('p:')) v.id = null
  v.id ? openTalk(v.id) : drawNone()
}

const initial = (t) => (t.kind === 'folder' ? svg(icons.sharedFolder) : t.kind === 'group' ? svg(icons.people || icons.person) : (t.title || '?').trim().slice(0, 1).toUpperCase())
const face = (t) => el('span', { class: 'talk-face', style: `--c:hsl(${hue(t.people[0]?.userId || t.id)} 40% 45%)`, 'aria-hidden': 'true' }, initial(t))

function drawSide () {
  const rows = talks.map((t) => el('li', {}, el('button', { type: 'button', class: `talk-item${t.unread ? ' unread' : ''}`, title: t.title, 'aria-current': t.id === v.id ? 'true' : null, onclick: () => openTalk(t.id) },
    face(t),
    el('span', { class: 'talk-item-text' },
      el('span', { class: 'talk-item-top' }, el('b', {}, t.title), t.last ? el('time', {}, ago(t.last.at)) : null),
      el('span', { class: 'talk-item-last' }, t.last ? (t.last.mine ? $t('You: {text}', { text: t.last.text }) : t.kind === 'person' ? t.last.text : `${t.last.name}: ${t.last.text}`) : $t('No messages yet.'))),
    t.unread ? el('span', { class: 'talk-unread', 'aria-label': $t('{n, plural, one {# unread message} other {# unread messages}}', { n: t.unread }) }, String(t.unread)) : null)))
  v.side.replaceChildren(
    el('div', { class: 'talks-head' }, el('button', { type: 'button', class: 'btn', title: $t('New message'), onclick: (e) => begin(e.currentTarget) }, svg(icons.plus), $t('New message')),
      el('button', { type: 'button', class: 'btn btn-quiet btn-icon', 'aria-label': $t('Message settings'), onclick: (e) => settingsMenu(e.currentTarget) }, svg(icons.more))),
    el('ul', { class: 'talk-items', 'aria-label': $t('Conversations') }, ...rows))
}

function drawNone () {
  v.pane.replaceChildren(el('div', { class: 'empty' }, el('h2', {}, talks.length ? $t('Choose a conversation') : $t('Message the people you work with')),
    el('p', {}, $t('Only the people in a conversation can read it. Messages go straight to their computers, and wait until you’re both online or on an always-on computer.')),
    el('button', { type: 'button', class: 'btn btn-primary', onclick: (e) => begin(e.currentTarget) }, $t('New message'))))
}

// ---- beginning one ------------------------------------------------------------------------------

async function begin (anchor) {
  const people = await cp.talk('people')
  openMenu(anchor, [
    ...people.slice(0, 12).map((p) => ({ label: p.name, onSelect: () => openTalk(`p:${p.userId}`) })),
    people.length > 12 ? { label: $t('Someone else…'), onSelect: () => pickList(anchor, { items: people.map((p) => ({ id: p.userId, name: p.name })), placeholder: $t('Find a person…'), onPick: (id) => openTalk(`p:${id}`) }) } : null,
    people.length ? { sep: true } : null,
    { label: $t('New group…'), disabled: people.length < 2, onSelect: newGroup },
    { label: $t('Invite with a link…'), hint: $t('For someone you don’t share anything with yet'), onSelect: byLink }
  ].filter(Boolean), { label: $t('New message') })
}

async function choosePeople (title, people, { name = false } = {}) {
  const boxes = people.map((p) => el('label', { class: 'check' }, el('input', { type: 'checkbox', value: p.userId }), ` ${p.name}`))
  const chosen = () => boxes.map((b) => b.firstChild).filter((i) => i.checked).map((i) => i.value)
  const res = await dialog({
    title,
    fields: [name ? el('label', { class: 'field' }, $t('Group name'), el('input', { name: 'title', maxlength: '80', autocomplete: 'off', placeholder: $t('Optional') })) : null, el('div', { class: 'talk-people' }, ...boxes)].filter(Boolean),
    confirm: name ? $t('Create group') : $t('Add'),
    validate: () => (chosen().length ? null : $t('Choose at least one person.'))
  })
  return res?.action === 'confirm' ? { title: res.data.title || '', people: chosen() } : null
}

async function newGroup () {
  const res = await choosePeople($t('New group'), await cp.talk('people'), { name: true })
  if (res) await act(async () => openTalk(await cp.talk('group', res.title, res.people)))
}

async function byLink () {
  await act(async () => {
    const id = await cp.talk('group', '', [])
    openTalk(id)
    await showLink(id)
  })
}

async function showLink (id) {
  const link = await cp.talk('link', id)
  await cp.copyText(link)
  toast($t('Invite link copied. It works for 7 days. Send it to the person you want to talk to.'))
}

const act = async (fn) => { try { return await fn() } catch (err) { toast(cleanError(err)) } }

function settingsMenu (anchor) {
  cp.talk('receipts').then((on) => openMenu(anchor, [
    { label: $t('Show others when I’ve read their messages'), checked: on, onSelect: () => cp.talk('setReceipts', !on) },
    { label: $t('How messages are delivered'), onSelect: () => openStory('miss') }
  ], { label: $t('Message settings') }))
}

// ---- one conversation -----------------------------------------------------------------------------

async function openTalk (id) {
  v.id = id
  const t = await act(() => cp.talk('read', id))
  if (!t || v.id !== id) { if (!t) { v.id = null; drawNone() } return }
  v.list = el('ol', { class: 'chat-list talk-list', 'aria-label': $t('Messages'), 'aria-live': 'polite' })
  v.compose = composer({
    placeholder: $t('Message {name}', { name: t.title }),
    disabled: !t.canWrite,
    send: async (text, replaces, to) => { await cp.talk('send', id, text, { replaces, to }); refresh(true) },
    sendPhoto: t.kind === 'folder' ? null : async (file, text, to) => { await cp.talk('photo', id, file.name, await file.arrayBuffer(), text, to); refresh(true) },
    attach: t.kind === 'folder' ? null : (anchor) => openMenu(anchor, [
      { label: $t('Photos from this computer…'), icon: icons.picture, onSelect: choosePhotos },
      { label: $t('A file from your Drive…'), icon: icons.drive || icons.folder, onSelect: () => sendFile(anchor, id, t.title) }
    ], { label: $t('Send a file') })
  })
  v.head = el('header', { class: 'talk-head' })
  v.pane.replaceChildren(v.head, v.list, v.compose.node)
  draw(t, true)
  drawSide()
  v.compose.focus()
}

async function refresh (toEnd = false) {
  const { id } = v
  const t = await cp.talk('read', id).catch(() => null)
  if (t && v.id === id && v.list?.isConnected) draw(t, toEnd)
}

function draw (t, toEnd) {
  const here = t.people.filter((p) => p.online)
  v.head.replaceChildren(face(t),
    el('div', { class: 'talk-head-text' }, el('h2', {}, t.title),
      el('p', {}, t.arriving ? $t('Waiting until you’re both online') : t.kind === 'person' ? (here.length ? $t('Online') : $t('Offline')) : t.people.length ? listed(t.people.map((p) => p.name)) : $t('No one has joined yet'))),
    el('button', { type: 'button', class: 'btn btn-quiet btn-icon', 'aria-label': $t('Conversation options'), onclick: (e) => talkMenu(e.currentTarget, t) }, svg(icons.more)))
  keepingPlace(v.list, () => drawMessages(v.list, t.messages, {
    names: t.kind !== 'person',
    onEdit: (m) => v.compose.edit(m),
    ...(t.canWrite ? { onReply: (m) => keepingPlace(v.list, () => v.compose.reply(m)), onMark: (m, mark) => act(async () => { await cp.talk('react', t.id, m.id, mark); refresh() }) } : {}),
    onDelete: (m) => act(async () => { await cp.talk('send', t.id, '', { replaces: m.id }); refresh() }),
    pictureOf: (m) => cp.talk('picture', t.id, m.id),
    onOpen: (m) => act(async () => { toast($t('Opening…')); openFile(await cp.talk('open', t.id, m.id)) }),
    stands: (m) => stands(m, t),
    notes: t.left.map((n) => ({ at: n.at, text: $t('{name} left', { name: n.name }) })),
    empty: t.kind === 'person' ? $t('Only you and {name} can read this conversation.', { name: t.title }) : $t('No messages yet.')
  }), toEnd)
  if (t.unread && document.hasFocus()) cp.talk('seen', t.id).catch(() => {})
}
window.addEventListener('focus', () => { if (v?.id && v.page.isConnected) cp.talk('seen', v.id).catch(() => {}) })

// How my last message stands. Nothing's said that nobody has said.
function stands (m, t) {
  if (!m.state) return null
  const says = {
    read: () => $t('Read'),
    delivered: () => $t('Delivered'),
    held: () => $t('Held by {by} until {who} {n, plural, one {is} other {are}} online', { by: m.by, who: m.who, n: t.people.length }),
    waiting: () => (t.kind === 'person' ? $t('Waiting until you’re both online') : $t('Waiting for {who}', { who: m.who }))
  }[m.state]()
  return el('span', { class: `talk-stands ${m.state}` }, says, m.state === 'waiting' && !t.people.some((p) => p.online) ? [' ', el('button', { type: 'button', class: 'link-button', onclick: () => openStory('always') }, $t('Don’t want to wait?'))] : null)
}

function talkMenu (anchor, t) {
  const other = t.people[0]
  openMenu(anchor, [
    ...(t.kind === 'folder' ? [{ label: $t('Open the folder'), onSelect: () => window.dispatchEvent(new CustomEvent('commonplace:folder', { detail: { id: t.id } })) }] : []),
    ...(t.owns ? [
      { label: $t('Rename…'), onSelect: async () => { const title = await promptText({ title: $t('Rename group'), label: $t('Group name'), value: t.title }); if (title) await act(async () => { await cp.talk('rename', t.id, title); count(); refresh() }) } },
      { label: $t('Add people…'), onSelect: () => addPeople(t) },
      { label: $t('Copy invite link'), onSelect: () => act(() => showLink(t.id)) },
      ...t.people.map((p) => ({ label: $t('Remove {name}', { name: p.name }), onSelect: () => act(async () => { if (await confirmAction({ title: $t('Remove {name}?', { name: p.name }), body: $t('They keep the messages they already have and get no new ones.'), confirm: $t('Remove') })) { await cp.talk('remove', t.id, p.userId); refresh() } }) }))
    ] : []),
    ...(t.kind === 'folder' ? [] : [{ label: $t('Hide until there’s a new message'), onSelect: () => act(async () => { await cp.talk('hide', t.id); close() }) }]),
    ...(t.kind === 'group' ? [{ label: $t('Leave group'), danger: true, onSelect: () => act(async () => { if (await confirmAction({ title: $t('Leave “{title}”?', { title: t.title }), body: $t('Its messages are removed from your computers, and you get no new ones.'), confirm: $t('Leave') })) { await cp.talk('leave', t.id); close() } }) }] : []),
    ...(t.kind === 'person' ? [{ label: $t('Block {name}…', { name: t.title }), danger: true, onSelect: () => act(async () => {
      if (!await confirmAction({ title: $t('Block {name}?', { name: t.title }), body: $t('They can’t message you, their files stop syncing on this computer, and this computer stops exchanging anything with them. They aren’t told. You can unblock them in Settings → Storage.'), confirm: $t('Block') })) return
      await cp.blockPerson(other.userId, t.title)
      close()
    }) }] : [])
  ], { label: $t('Conversation options') })
}

function close () { v.id = null; count(); drawNone() }

async function addPeople (t) {
  const there = new Set(t.people.map((p) => p.userId))
  const people = (await cp.talk('people')).filter((p) => !there.has(p.userId))
  if (!people.length) { toast($t('Everyone you share something with is already here. Invite others with a link.')); return }
  const res = await choosePeople($t('Add people'), people)
  if (res) await act(async () => { await cp.talk('add', t.id, res.people); refresh() })
}

function choosePhotos () {
  const { compose } = v
  const input = el('input', { type: 'file', accept: 'image/*', multiple: '' })
  input.addEventListener('change', () => compose.addPhotos(input.files))
  input.click()
}

// Photos dropped anywhere on the conversation.
function takesPhotos (pane) {
  const has = (e) => [...e.dataTransfer.items].some((i) => i.kind === 'file' && i.type.startsWith('image/'))
  pane.addEventListener('dragover', (e) => { if (v.compose && has(e)) { e.preventDefault(); e.stopPropagation(); pane.classList.add('dropping') } })
  pane.addEventListener('dragleave', (e) => { if (!pane.contains(e.relatedTarget)) pane.classList.remove('dropping') })
  pane.addEventListener('drop', (e) => { pane.classList.remove('dropping'); if (v.compose?.addPhotos(e.dataTransfer.files)) { e.preventDefault(); e.stopPropagation() } })
}

// ---- sending a file -----------------------------------------------------------------------------------

function sendFile (anchor, id, name) {
  const files = state.files.filter((f) => !f.trashedAt && f.kind !== 'folder' && ['owner', 'coowner', 'manager'].includes(f.role) && f.kind !== 'mail' && f.kind !== 'task')
  pickList(anchor, {
    items: files.map((f) => ({ id: f.docId, name: f.title || $t('Untitled'), icon: svg(kindIcon(f.kind, f.thumb?.kind)) })),
    placeholder: $t('Find a file in your Drive…'),
    onPick: async (docId) => {
      const f = files.find((x) => x.docId === docId)
      const res = await dialog({ title: $t('Send “{title}”?', { title: f.title || $t('Untitled') }), body: $t('This shares the file with {name}. It stays in your Drive, and you can stop sharing it at any time.', { name }), fields: [selectField({ label: $t('They can'), name: 'role', value: 'viewer', options: [{ value: 'viewer', label: $t('View') }, { value: 'commenter', label: $t('Comment') }, { value: 'editor', label: $t('Edit') }] })], confirm: $t('Send') })
      if (res?.action === 'confirm') await act(async () => { await cp.talk('send', id, '', { file: { docId, role: res.data.role } }); refresh(true) })
    }
  })
}
