// The comments panel, for every kind of file: threads, replies, @mentions
// and resolving. In documents threads are anchored to text and the panel
// also lists suggested changes, in the order they appear. Other apps anchor
// a thread to what was selected (a cell, a card, a slide...), through the
// view's `comments` object:
//
//   current()      { anchor, label } for what's selected now, or null
//   label(anchor)  how to name it, or null if it no longer exists
//   reveal(anchor) show and select it
//   mark(threads)  optional: draw markers on what has open threads

import { $t, locale } from '@commonplace/words'
import { addThread, reply, editMessage, deleteMessage, setResolved, readThreads, mentionsIn, filesIn, toolsIn } from '@commonplace/core/threads'
import { recordSuggestions, suggestionAuthor } from '@commonplace/docs/comments'
import { commentAnchors, textAnchor, suggestionList } from '@commonplace/docs/editor'
import { el, ago, toast } from './ui.js'
import { cp, state, can, openFile } from './state.js'
import { atMenu } from './at-menu.js'
import { openPanel, closePanel, openPanelName } from './panel.js'
import { PEOPLE } from '@commonplace/core/container'

let view = null // { o, body, drafts: Map, composing: { quote, anchor? } | null, active, showResolved }

const textMode = (o) => o.view?.comments === true
const fileOf = (o) => state.files.find((x) => x.docId === o?.docId)
// People who can be @-mentioned: everyone with access but me.
const people = (o) => (fileOf(o)?.members || []).filter((m) => m.userId !== state.me.userId && m.name)

const thisFile = () => state.files.find((x) => x.docId === state.open?.docId)
// A Word file on this computer keeps its comments and suggested changes as
// Word's own, where people are only names ('name:Maya Lin').
export const reviewsText = (o) => !o.local || /\.(docx|docm|dotx|dotm)$/i.test(o.local.rel)
export const reviewable = (o) => Boolean(o?.view?.comments) && (!o.local || (o.view.comments === true && reviewsText(o)))
const onDisk = () => Boolean(state.open?.local)
const myId = () => (onDisk() ? `name:${state.me.name}` : state.me.userId)
const named = (userId) => (String(userId || '').startsWith('name:') ? userId.slice(5) : null)
const canEdit = () => onDisk() || can(thisFile(), 'edit')
// Commenters can comment and reply, but not change the text (so their
// threads in documents are anchored without a mark, and they don't accept
// or reject suggestions).
const canComment = () => onDisk() || can(thisFile(), 'comment')

// People who can't edit (viewers, commenters) aren't in the file's people
// map; their names come from the members list.
const memberName = (userId) => fileOf(state.open)?.members?.find((m) => m.userId === userId)?.name
const nameOf = (ydoc, userId) => (userId === myId() ? $t('You') : named(userId) || ydoc.getMap(PEOPLE).get(userId)?.name || memberName(userId) || $t('Someone'))
const NAMED = ['#2f5fa7', '#c2602a', '#8a5bb8', '#b98a12', '#c34a72', '#3a8a5a']
const colorOf = (ydoc, userId) => (userId === myId() ? state.me.color : named(userId) ? NAMED[[...named(userId)].reduce((n, c) => n + c.charCodeAt(0), 0) % NAMED.length] : ydoc.getMap(PEOPLE).get(userId)?.color || fileOf(state.open)?.members?.find((m) => m.userId === userId)?.color || '#777777')

// ---- wiring per open document ----------------------------------------------------

// Called once per opened document: keeps highlights and the header count
// current, and re-renders the panel when threads or suggestions change.
export function attachReview (o) {
  o.askable = [] // the AI tools that can be asked something here
  const tools = () => cp.ai('askable', o.docId).then((list) => { o.askable = list }).catch(() => {})
  if (!o.local) { tools(); const off = cp.onAiChanged(() => (state.open === o ? tools() : off())) }
  const refresh = () => {
    if (state.open !== o) return
    applyHighlights(o)
    updateCount(o)
    if (view?.o === o) scheduleRender()
  }
  const redrawAnchors = () => { if (!o.editor.isDestroyed) o.editor.commands.refreshCommentAnchors() }
  const comments = o.ydoc.getMap('comments')
  const suggestions = o.ydoc.getMap('suggestions')
  comments.observeDeep(refresh)
  comments.observeDeep(redrawAnchors)
  suggestions.observe(refresh)
  o.editor.on('update', refresh)
  o.cleanup.push(() => { comments.unobserveDeep(refresh); comments.unobserveDeep(redrawAnchors); suggestions.unobserve(refresh); o.editor.off('update', refresh) })
  // (Once the document's view is there to say what can be counted.)
  queueMicrotask(refresh)
}

// Other apps: count, markers and the panel follow the threads.
export function attachThreads (o) {
  const refresh = () => {
    if (state.open !== o) return
    const threads = readThreads(o.ydoc)
    updateCount(o, threads)
    try { o.view.comments.mark?.(threads.filter((t) => !t.resolved), view?.o === o ? view.active : null) } catch {}
    if (view?.o === o) scheduleRender()
  }
  const comments = o.ydoc.getMap('comments')
  comments.observeDeep(refresh)
  o.cleanup.push(() => comments.unobserveDeep(refresh))
  o.refreshComments = refresh
  refresh()
}

export function recordMySuggestions (o, ids) {
  recordSuggestions(o.ydoc, ids, myId())
}

// The comments and suggestions in a document, for a Word file, with people
// as the names they go by.
export function reviewFor (o) {
  const by = (id) => (named(id) ? id : `name:${id === state.me.userId ? state.me.name : o.ydoc.getMap(PEOPLE).get(id)?.name || memberName(id) || $t('Someone')}`)
  return {
    threads: readThreads(o.ydoc).filter((t) => !t.anchor).map((t) => ({ ...t, userId: by(t.userId), messages: t.messages.map((m) => ({ ...m, userId: by(m.userId) })) })),
    suggestions: Object.fromEntries([...o.ydoc.getMap('suggestions')].map(([id, x]) => [id, { userId: by(x.userId), at: x.at }]))
  }
}

function updateCount (o, threads = readThreads(o.ydoc)) {
  const open = threads.filter((t) => !t.resolved).length + (textMode(o) ? suggestionList(o.editor).length : 0)
  const badge = document.querySelector('#comment-count')
  badge.hidden = !open
  badge.textContent = String(open)
}

// Resolved comments keep their anchor but lose their highlight; the
// selected one is drawn stronger.
function applyHighlights (o) {
  if (!textMode(o)) { o.refreshComments?.(); return }
  let style = document.querySelector('#comment-style')
  if (!style) { style = el('style', { id: 'comment-style' }); document.head.append(style) }
  const rules = readThreads(o.ydoc).filter((t) => t.resolved).map((t) => `.cp-comment[data-comment="${CSS.escape(t.id)}"]{background:none;border-bottom-color:transparent}`)
  if (view?.active) rules.push(`.cp-comment[data-comment="${CSS.escape(view.active)}"]{background:var(--comment-strong)}`)
  style.textContent = rules.join('\n')
}

// ---- panel -------------------------------------------------------------------

export function toggleComments () {
  if (openPanelName() === 'comments') { closePanel(); return }
  openComments()
}

export function openComments ({ composing = null } = {}) {
  const o = state.open
  if (!o) return
  if (openPanelName() !== 'comments') {
    const body = openPanel('comments', { title: $t('Comments'), onClose: () => { view = null; if (state.open === o) applyHighlights(o) } })
    view = { o, body, drafts: new Map(), composing: null, active: null, showResolved: false }
  }
  if (composing) view.composing = composing
  render()
}

// Opens the panel on one thread (from the activity list, say).
export function showThread (id) {
  openComments()
  if (!view) return
  const t = readThreads(view.o.ydoc).find((x) => x.id === id)
  if (!t) return
  if (t.resolved) view.showResolved = true
  render()
  select(view, id, textMode(view.o) ? commentAnchors(view.o.editor).get(id) : null, t)
  view.body.querySelector(`.review-card[data-id="${CSS.escape(id)}"]`)?.scrollIntoView({ block: 'nearest' })
}

// Starts a comment on the selected text.
export function newComment () {
  const o = state.open
  if (!o) return
  if (!canComment()) { toast($t('Only people who can edit or comment on this file can add comments.')); return }
  if (!textMode(o)) {
    const cur = o.view.comments.current?.() || { anchor: { kind: 'file' }, label: $t('This file') }
    openComments({ composing: { quote: cur.label, anchor: cur.anchor } })
    queueMicrotask(() => view?.body.querySelector('.composer textarea')?.focus())
    return
  }
  const { from, to, empty } = o.editor.state.selection
  if (empty) { toast($t('Select the text to comment on.')); return }
  // Without edit access the text can't carry a mark, so the thread carries its anchor.
  const anchor = canEdit() ? null : textAnchor(o.editor, from, to)
  openComments({ composing: { quote: o.editor.state.doc.textBetween(from, to, ' ').slice(0, 300), from, to, anchor } })
  queueMicrotask(() => view?.body.querySelector('.composer textarea')?.focus())
}

let renderTimer = null
function scheduleRender () {
  clearTimeout(renderTimer)
  renderTimer = setTimeout(render, 120)
}

function render () {
  const v = view
  if (!v || state.open !== v.o) return
  // Keep whatever is being typed in the panel.
  for (const box of v.body.querySelectorAll('textarea[data-draft]')) v.drafts.set(box.dataset.draft, box.value)
  const focused = document.activeElement?.dataset?.draft
  const { o } = v
  const writable = canComment()
  const editable = canEdit()
  if (!textMode(o)) return renderThreads(v, writable, focused)
  const anchors = commentAnchors(o.editor)
  const threads = readThreads(o.ydoc)
  const items = []
  for (const t of threads.filter((x) => !x.resolved)) items.push({ kind: 'thread', pos: anchors.get(t.id)?.from ?? Infinity, t })
  for (const s of suggestionList(o.editor)) items.push({ kind: 'suggestion', pos: s.from, s })
  items.sort((a, b) => a.pos - b.pos)

  const out = []
  if (v.composing) out.push(composer(v))
  else if (writable && !editable) out.push(el('button', { type: 'button', class: 'btn comment-start', onclick: () => newComment() }, $t('Comment on selection')))
  if (!items.length && !v.composing) {
    out.push(el('p', { class: 'panel-note' }, editable
      ? $t('Select text and choose Comment to start a discussion. Switch to Suggesting to propose edits others can accept.')
      : writable ? $t('Select text and choose Comment to start a discussion.') : $t('No comments or suggestions yet.')))
  }
  const count = items.filter((x) => x.kind === 'suggestion').length
  if (editable && count > 1) {
    const all = (accept) => () => { o.editor.chain().settleSuggestions(accept).run(); render() }
    out.push(el('div', { class: 'suggestion-all' }, el('span', {}, $t('{count} suggestions', { count })), el('button', { type: 'button', class: 'btn btn-quiet btn-small', onclick: all(true) }, $t('Accept all')), el('button', { type: 'button', class: 'btn btn-quiet btn-small', onclick: all(false) }, $t('Reject all'))))
  }
  for (const item of items) out.push(item.kind === 'thread' ? threadCard(v, item.t, anchors.get(item.t.id), writable) : suggestionCard(v, item.s, editable))

  const resolved = threads.filter((x) => x.resolved)
  if (resolved.length) {
    out.push(el('button', { type: 'button', class: 'panel-toggle', 'aria-expanded': String(v.showResolved), onclick: () => { v.showResolved = !v.showResolved; render() } },
      $t('{hasShowResolved, select, true {Hide} other {Show}} {resolvedCount} resolved', { hasShowResolved: Boolean(v.showResolved), resolvedCount: resolved.length })))
    if (v.showResolved) for (const t of resolved) out.push(threadCard(v, t, anchors.get(t.id), writable))
  }
  v.body.replaceChildren(...out)
  for (const box of v.body.querySelectorAll('textarea[data-draft]')) { box.value = v.drafts.get(box.dataset.draft) || ''; mentionable(box) }
  if (focused) v.body.querySelector(`textarea[data-draft="${CSS.escape(focused)}"]`)?.focus()
}

// Threads in any app other than documents, newest activity last.
function renderThreads (v, writable, focused) {
  const { o } = v
  const threads = readThreads(o.ydoc)
  const out = []
  if (v.composing) out.push(composer(v))
  else if (writable) {
    const cur = o.view.comments.current?.()
    out.push(el('button', { type: 'button', class: 'btn comment-start', onclick: () => newComment() }, !cur ? $t('Comment on this file') : cur.anchor.kind === 'time' ? $t('Comment on this moment') : $t('Comment on {label}', { label: cur.label })))
  }
  const open = threads.filter((t) => !t.resolved)
  if (!open.length && !v.composing) {
    out.push(el('p', { class: 'panel-note' }, writable
      ? $t('Select something to comment on it, or comment on the entire file. Type @ to mention a person or a file.')
      : $t('No comments yet.')))
  }
  for (const t of open) out.push(threadCard(v, t, null, writable))
  const resolved = threads.filter((x) => x.resolved)
  if (resolved.length) {
    out.push(el('button', { type: 'button', class: 'panel-toggle', 'aria-expanded': String(v.showResolved), onclick: () => { v.showResolved = !v.showResolved; render() } },
      $t('{hasShowResolved, select, true {Hide} other {Show}} {resolvedCount} resolved', { hasShowResolved: Boolean(v.showResolved), resolvedCount: resolved.length })))
    if (v.showResolved) for (const t of resolved) out.push(threadCard(v, t, null, writable))
  }
  v.body.replaceChildren(...out)
  for (const box of v.body.querySelectorAll('textarea[data-draft]')) { box.value = v.drafts.get(box.dataset.draft) || ''; mentionable(box) }
  if (focused) v.body.querySelector(`textarea[data-draft="${CSS.escape(focused)}"]`)?.focus()
}

// What a thread is about, in words; null when that thing is gone.
function anchorLabel (o, t) {
  if (!t.anchor || t.anchor.kind === 'file') return $t('This file')
  try { return o.view.comments.label(t.anchor, t) } catch { return null }
}

// ---- @mentions ------------------------------------------------------------------

// Typing @ in a comment box offers the people with access, and my files.
const mentionable = (box) => !onDisk() && atMenu(box, { people: () => (view ? [...people(view.o), ...(view.o.askable || [])] : []), onFile: (f) => { picked.set(f.title, f.docId) } })
const picked = new Map() // name -> file, of those put in a comment here

// Who and what a comment names, as it's saved.
const namesIn = (o, text, before = []) => ({ mentions: mentionsIn(text, people(o)), files: filesIn(text, [...before.filter((f) => !picked.has(f.name)), ...[...picked].map(([name, id]) => ({ id, name }))]), asks: toolsIn(text, o.askable || []).map((t) => t.name) })

// AI tools it names, that may comment here, are asked (../src/ai/access.js).
// Connected or not, they get to it when they next look.
function askTools (o, threadId, text) {
  const tools = toolsIn(text, o.askable || [])
  if (!tools.length) return
  cp.ai('asked', o.docId, threadId, tools.map((t) => t.id)).then(() => {
    const away = tools.find((t) => !t.connected)
    if (away) toast($t('{name} isn’t connected right now. It gets this the next time it checks for mentions.', { name: away.name }))
  }).catch(() => {})
}

// A message's text with the people and files it mentions picked out.
function messageText (o, m) {
  if (!m.text) return el('p', { class: 'message-text message-quiet' }, $t('Highlighted')) // (a highlight without a note)
  const files = new Map((m.files || []).map((f) => [`@${f.name}`, f.id]))
  const names = [...(m.asks || []).map((n) => `@${n}`), ...(m.mentions || []).map((id) => (id === state.me.userId ? state.me.name : people(o).find((p) => p.userId === id)?.name)).filter(Boolean).map((n) => `@${n}`), ...files.keys()].sort((a, b) => b.length - a.length)
  if (!names.length) return el('p', { class: 'message-text' }, m.text)
  const pattern = new RegExp(`(${names.map((n) => n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})`, 'g')
  const named = (part) => (files.has(part)
    ? el('button', { type: 'button', class: 'mention mention-file', 'data-peek': files.get(part), onclick: () => (state.files.some((f) => f.docId === files.get(part)) ? openFile(files.get(part)) : toast($t('{part} isn’t in your Drive.', { part: part.slice(1) }))) }, part.slice(1))
    : el('span', { class: `mention${part === `@${state.me.name}` ? ' mention-me' : ''}` }, part))
  return el('p', { class: 'message-text' }, ...m.text.split(pattern).map((part, i) => (i % 2 ? named(part) : part)))
}

function composer (v) {
  const box = el('textarea', { rows: '3', 'data-draft': 'new', placeholder: onDisk() ? $t('Add a comment') : $t('Add a comment. Type @ to mention a person or a file.'), 'aria-label': $t('New comment') })
  const submit = () => {
    const text = box.value.trim()
    if (!text) return
    const { o } = v
    const { from, to, quote, anchor } = v.composing
    const id = addThread(o.ydoc, { quote, anchor, userId: myId(), text, ...namesIn(o, text) })
    askTools(o, id, text)
    if (textMode(o) && !anchor) o.editor.chain().setTextSelection({ from, to }).addComment(id).run()
    v.composing = null
    v.drafts.delete('new')
    v.active = id
    render()
  }
  box.addEventListener('keydown', (e) => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); submit() } else if (e.key === 'Escape') { v.composing = null; render() } })
  return el('div', { class: 'review-card composer' },
    el('p', { class: 'review-quote' }, v.composing.anchor && v.composing.anchor.kind !== 'text' ? v.composing.quote : `“${v.composing.quote}”`),
    box,
    el('div', { class: 'review-actions' },
      el('button', { type: 'button', class: 'btn btn-primary', onclick: submit }, $t('Comment')),
      el('button', { type: 'button', class: 'btn btn-quiet', onclick: () => { v.composing = null; v.drafts.delete('new'); render() } }, $t('Cancel'))))
}

function select (v, id, anchor, thread = null) {
  v.active = id
  applyHighlights(v.o)
  if (!textMode(v.o)) { if (thread?.anchor && thread.anchor.kind !== 'file') { try { v.o.view.comments.reveal(thread.anchor) } catch {} } } else if (anchor) {
    v.o.editor.chain().setTextSelection({ from: anchor.from, to: anchor.to }).scrollIntoView().run()
  }
  for (const c of v.body.querySelectorAll('.review-card')) c.classList.toggle('active', c.dataset.id === id)
}

function threadCard (v, t, anchor, writable) {
  const { o } = v
  const messages = t.messages.map((m, i) => {
    const mine = m.userId === myId()
    const person = nameOf(o.ydoc, m.userId)
    return el('div', { class: 'message' },
      el('p', { class: 'message-head' },
        el('span', { class: 'message-dot', style: `--c:${m.guest ? 'var(--ink-soft)' : m.ai ? 'var(--ai)' : colorOf(o.ydoc, m.userId)}`, 'aria-hidden': 'true' }),
        el('strong', {}, m.guest ? $t('{name}, through a browser link', { name: m.guest }) : m.ai ? (mine ? m.ai : $t('{name}, for {person}', { name: m.ai, person })) : person),
        el('span', { class: 'message-time', title: m.at ? new Date(m.at).toLocaleString(locale()) : null }, m.at ? ago(m.at) : '', m.editedAt ? ' ' + $t('(edited)') : '')),
      messageText(o, m),
      mine && writable ? el('div', { class: 'message-tools' },
        m.guest ? null : el('button', { type: 'button', class: 'link-button', onclick: (e) => { e.stopPropagation(); editInPlace(v, t, m) } }, $t('Edit')),
        el('button', { type: 'button', class: 'link-button', onclick: (e) => { e.stopPropagation(); deleteMessage(o.ydoc, t.id, m.id, { userId: myId() }); if (textMode(o) && i === 0 && t.messages.length === 1) o.editor.commands.removeComment(t.id) } }, $t('Delete'))) : null)
  })
  const replyBox = writable && !t.resolved ? el('textarea', { rows: '1', 'data-draft': `reply:${t.id}`, placeholder: $t('Reply'), 'aria-label': $t('Reply') }) : null
  const label = textMode(o) && t.anchor?.kind !== 'file' ? null : anchorLabel(o, t)
  const sendReply = () => {
    const text = replyBox.value.trim()
    if (!text) return
    reply(o.ydoc, t.id, { userId: myId(), text, ...namesIn(o, text) })
    askTools(o, t.id, text)
    v.drafts.delete(`reply:${t.id}`)
    replyBox.value = ''
  }
  replyBox?.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); sendReply() } })
  return el('div', {
    class: `review-card thread${t.resolved ? ' resolved' : ''}${v.active === t.id ? ' active' : ''}`,
    'data-id': t.id,
    onclick: (e) => { if (!e.target.closest('button, textarea')) select(v, t.id, anchor, t) }
  },
  textMode(o) && t.anchor?.kind !== 'file'
    ? el('p', { class: 'review-quote' }, anchor ? `“${anchor.text.slice(0, 160)}”` : el('em', {}, $t('The text “{quote}” was deleted', { quote: t.quote.slice(0, 80) })))
    : el('p', { class: 'review-quote' }, label || el('em', {}, $t('{quote} was deleted', { quote: t.quote || $t('Original context') }))),
  ...messages,
  t.via && writable ? el('p', { class: 'review-note' }, $t('People who open the browser link see this thread and your replies.')) : null,
  t.resolved ? el('p', { class: 'review-note' }, t.resolvedBy ? $t('Resolved by {nameOf} {ago}', { nameOf: nameOf(o.ydoc, t.resolvedBy), ago: ago(t.resolvedAt) }) : $t('Resolved')) : null,
  replyBox,
  writable ? el('div', { class: 'review-actions' },
    t.resolved
      ? el('button', { type: 'button', class: 'btn btn-quiet', onclick: () => setResolved(o.ydoc, t.id, false, { userId: myId() }) }, $t('Reopen'))
      : el('button', { type: 'button', class: 'btn btn-quiet', onclick: () => { setResolved(o.ydoc, t.id, true, { userId: myId() }); if (v.active === t.id) v.active = null } }, $t('Resolve'))) : null)
}

function editInPlace (v, t, m) {
  const card = v.body.querySelector(`.review-card[data-id="${CSS.escape(t.id)}"]`)
  const msg = [...card.querySelectorAll('.message')][t.messages.findIndex((x) => x.id === m.id)]
  const box = el('textarea', { rows: '3', 'data-draft': `edit:${m.id}`, 'aria-label': $t('Edit comment') })
  box.value = m.text
  const save = () => { editMessage(v.o.ydoc, t.id, m.id, { userId: myId(), text: box.value, ...namesIn(v.o, box.value, m.files) }); v.drafts.delete(`edit:${m.id}`) }
  box.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); save() } else if (e.key === 'Escape') render() })
  msg.querySelector('.message-text').replaceWith(box)
  msg.querySelector('.message-tools')?.remove()
  mentionable(box)
  box.focus()
}

function suggestionCard (v, s, writable) {
  const { o } = v
  const who = suggestionAuthor(o.ydoc, s.id)
  const parts = []
  if (s.inserted) parts.push(el('p', { class: 'suggest-line' }, el('span', { class: 'suggest-kind' }, $t('Add')), el('ins', {}, s.inserted.slice(0, 200))))
  if (s.deleted) parts.push(el('p', { class: 'suggest-line' }, el('span', { class: 'suggest-kind' }, $t('Delete')), el('del', {}, s.deleted.slice(0, 200))))
  if (!s.inserted && !s.deleted) parts.push(el('p', { class: 'suggest-line' }, el('span', { class: 'suggest-kind' }, s.kinds.includes('modification') ? $t('Formatting change') : $t('Change'))))
  const run = (cmd) => (e) => { e.stopPropagation(); o.editor.chain().focus()[cmd](s.id).run() }
  return el('div', {
    class: `review-card suggestion${v.active === s.id ? ' active' : ''}`,
    'data-id': s.id,
    onclick: (e) => { if (!e.target.closest('button')) { v.active = s.id; o.editor.chain().setTextSelection(s.from).scrollIntoView().run(); render() } }
  },
  el('p', { class: 'message-head' },
    el('span', { class: 'message-dot', style: `--c:${colorOf(o.ydoc, who?.userId)}`, 'aria-hidden': 'true' }),
    el('strong', {}, who ? (who.by ? $t('{by}, for {isUserId, select, true {you} other {{nameOf}}}', { by: who.by, nameOf: !(who.userId === myId()) ? nameOf(o.ydoc, who.userId) : '', isUserId: who.userId === myId() }) : nameOf(o.ydoc, who.userId)) : $t('Someone')),
    el('span', { class: 'message-time' }, who?.at ? $t('suggested {ago}', { ago: ago(who.at) }) : $t('suggested'))),
  ...parts,
  writable ? el('div', { class: 'review-actions' },
    el('button', { type: 'button', class: 'btn btn-primary', onclick: run('acceptSuggestion') }, $t('Accept')),
    el('button', { type: 'button', class: 'btn btn-quiet', onclick: run('rejectSuggestion') }, $t('Reject'))) : null)
}
