// Messages as they're drawn, in Messages (messages-view.js) and in a shared
// folder's chat (chat-view.js), and the box to write one in.

import { $t, locale } from '@commonplace/words'
import { el, svg, openMenu, toast, cleanError } from './ui.js'
import { icons, kindIcon } from './icons.js'

const REACTIONS = ['👍', '❤️', '😂', '🎉', '😮', '😢', '👀', '✅']

const PHOTO = /^image\/(jpeg|png|webp|gif|avif|bmp|heic|heif)$/
const MOST_PHOTOS = 10 // at once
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

// Photos sent, by message: each is asked for when it first comes into view.
const pictures = new Map()
const seen = new IntersectionObserver((entries) => {
  for (const { isIntersecting, target } of entries) if (isIntersecting) { seen.unobserve(target); target.fetchIt() }
}, { rootMargin: '300px' })

function photo (m, pictureOf) {
  const { w, h } = m.file.picture
  const img = el('img', { style: `width:${Math.round(w * Math.min(1, 320 / h))}px;aspect-ratio:${w}/${h}`, alt: m.file.title || $t('Photo'), src: pictures.get(m.id) || null })
  if (!pictures.has(m.id)) {
    img.fetchIt = async () => { const src = await pictureOf(m).catch(() => null); if (src) { pictures.set(m.id, src); img.src = src } }
    seen.observe(img)
  }
  return img
}

// Draws them into a list. names: say who (more than one other person can
// write). onEdit(m), onDelete(m), onOpen(m) (a file sent), pictureOf(m) (a
// photo's data URL), onReply(m), onMark(m, mark). stands: what to
// say under my last message (a node), or null.
export function drawMessages (list, messages, { names = true, onEdit, onDelete, onOpen, onReply, onMark, pictureOf, stands = null, empty = $t('No messages yet.'), notes = [] }) {
  const lastMine = messages.findLast((m) => m.mine)
  const items = []
  let before = null
  const all = [...messages, ...notes.map((n) => ({ ...n, note: true }))].sort((a, b) => a.at - b.at)
  for (const m of all) {
    if (!before || dayOf(before.at) !== dayOf(m.at)) { items.push(el('li', { class: 'talk-day' }, dayLabel(m.at))); before = null }
    if (m.note) { items.push(el('li', { class: 'talk-day' }, m.text)); before = null; continue }
    const same = before && before.userId === m.userId && m.at - before.at < TOGETHER_MS
    before = m
    const more = onReply || m.mine ? el('button', { type: 'button', class: 'talk-more', 'aria-label': $t('Message options'), onclick: (e) => openMenu(e.currentTarget, [
      onMark ? { custom: reactionRow(m, onMark) } : null,
      onReply ? { label: $t('Reply'), onSelect: () => onReply(m) } : null,
      m.mine && !m.file ? { label: $t('Edit'), onSelect: () => onEdit(m) } : null,
      m.mine ? { label: $t('Delete for everyone'), hint: $t('They may have read it already'), danger: true, onSelect: () => onDelete(m) } : null
    ].filter(Boolean)) }, svg(icons.more)) : null
    items.push(el('li', { class: `talk-message${m.mine ? ' mine' : ''}${same ? ' same' : ''}`, 'data-id': m.id },
      names && !m.mine && !same ? el('span', { class: 'talk-who', style: `--c:hsl(${hue(m.userId)} 45% 45%)` }, m.name || $t('Someone')) : null,
      el('div', { class: 'talk-row' }, m.mine ? more : null,
        el('div', { class: `talk-bubble${m.file?.picture ? ' with-photo' : ''}`, title: new Date(m.at).toLocaleString(locale()) },
          m.to ? el('button', { type: 'button', class: 'talk-quote', disabled: m.to.gone || null, onclick: () => showMessage(list, m.to.id) }, ...(m.to.gone ? [$t('The message was deleted, or hasn’t arrived here yet')] : [el('b', {}, m.to.name || $t('You')), el('span', {}, m.to.text || $t('Photo'))])) : null,
          m.file?.picture ? el('button', { type: 'button', class: 'talk-photo', title: $t('Open {name}', { name: m.file.title }), onclick: () => onOpen(m) }, photo(m, pictureOf)) : m.file ? el('button', { type: 'button', class: 'talk-file', onclick: () => onOpen(m) }, svg(kindIcon(m.file.type)), el('span', {}, m.file.title || $t('Untitled'))) : null,
          m.text ? el('p', {}, ...withLinks(m.text)) : null), m.mine ? null : more),
      m.marks?.length ? el('div', { class: 'talk-marks' }, ...m.marks.map((r) => el('button', { type: 'button', 'aria-pressed': String(r.mine), title: new Intl.ListFormat(locale()).format(r.names), disabled: !onMark || null, onclick: () => onMark(m, r.mark) }, r.mark, r.n > 1 ? el('span', {}, String(r.n)) : null))) : null,
      same && !m.editedAt ? null : el('span', { class: 'talk-time' }, time(m.at), m.editedAt ? ` ${$t('(edited)')}` : ''),
      m === lastMine && stands ? stands(m) : null))
  }
  list.replaceChildren(...(items.length ? items : [el('li', { class: 'talk-empty' }, empty)]))
}

// The reactions there are, in a row.
const reactionRow = (m, onMark) => el('div', { class: 'talk-react', role: 'group', 'aria-label': $t('React') }, ...REACTIONS.map((mark) => el('button', { type: 'button', 'aria-label': mark, 'aria-pressed': String(Boolean(m.marks?.some((r) => r.mark === mark && r.mine))), onclick: (e) => { e.currentTarget.closest('.menu')?.hidePopover?.(); onMark(m, mark) } }, mark)))

// Goes to a message, and shows which it is.
function showMessage (list, id) {
  const item = list.querySelector(`[data-id="${CSS.escape(id)}"]`)
  if (!item) return
  item.scrollIntoView({ block: 'center', behavior: 'smooth' })
  item.classList.remove('found')
  requestAnimationFrame(() => item.classList.add('found'))
}

// Keeps a list where it was, or at its end if it was there.
export function keepingPlace (list, draw, toEnd = false) {
  const atEnd = toEnd || list.scrollHeight - list.scrollTop - list.clientHeight < 60
  draw()
  if (!atEnd) return
  const end = () => { list.scrollTop = list.scrollHeight }
  end()
  // (Pictures that aren't drawn yet make it longer.)
  for (const img of list.querySelectorAll('img')) if (!img.complete) img.addEventListener('load', end, { once: true })
}

// Where a message is written: Enter sends, Shift+Enter begins a line.
// send(text, replaces, to) sends it (to: the message it answers), or throws. With sendPhoto(file, text),
// photos can be pasted, dropped or added (addPhotos), and wait above the box
// until it's sent. Returns { node, edit(m), reply(m), focus(), addPhotos(files) }.
export function composer ({ placeholder, disabled = false, send, attach = null, sendPhoto = null }) {
  const input = el('textarea', { rows: '1', placeholder, 'aria-label': $t('Message'), maxlength: '4000', disabled: disabled || null })
  let editing = null
  let answering = null
  const quote = el('div', { class: 'compose-quote', hidden: '' })
  const answer = (m) => {
    answering = m
    quote.hidden = !m
    if (m) quote.replaceChildren(el('span', {}, el('b', {}, m.mine ? $t('You') : m.name || $t('Someone')), ' ', m.text || m.file?.title || $t('Photo')), el('button', { type: 'button', class: 'btn btn-quiet btn-icon', 'aria-label': $t('Don’t reply to it'), title: $t('Don’t reply to it'), onclick: () => { answer(null); input.focus() } }, svg(icons.close)))
  }
  const fit = () => { input.style.height = 'auto'; input.style.height = `${Math.min(160, input.scrollHeight + 2)}px` }
  const stop = () => { editing = null; input.value = ''; input.placeholder = placeholder; fit() }
  const tray = el('ul', { class: 'compose-photos', 'aria-label': $t('Photos to send'), hidden: '' })
  let photos = [] // { file, url }
  const drawTray = () => {
    tray.hidden = !photos.length
    tray.replaceChildren(...photos.map((p) => el('li', {}, el('img', { src: p.url, alt: p.file.name }), el('button', { type: 'button', 'aria-label': $t('Remove {name}', { name: p.file.name }), onclick: () => { URL.revokeObjectURL(p.url); photos = photos.filter((x) => x !== p); drawTray(); input.focus() } }, svg(icons.close)))))
  }
  const addPhotos = (files) => {
    const some = sendPhoto && !disabled ? [...files].filter((f) => PHOTO.test(f.type)) : []
    photos = [...photos, ...some.map((file) => ({ file, url: URL.createObjectURL(file) }))].slice(0, MOST_PHOTOS)
    drawTray()
    if (some.length) input.focus()
    return some.length
  }
  // (One message each; what's written goes with the first.)
  const goPhotos = async () => {
    const text = input.value.trim()
    input.value = ''
    fit()
    for (let first = true; photos.length; first = false) {
      const [p] = photos
      try { await sendPhoto(p.file, first ? text : '', first ? answering?.id : null); if (first) answer(null) } catch (err) { if (first) { input.value = text; fit() } toast(cleanError(err)); return }
      URL.revokeObjectURL(p.url)
      photos = photos.filter((x) => x !== p)
      drawTray()
    }
  }
  const go = async () => {
    if (photos.length && !editing) return goPhotos()
    const text = input.value.trim()
    if (!text) return
    const [was, replaces, to] = [input.value, editing, answering]
    stop()
    answer(null)
    try { await send(text, replaces, to?.id || null) } catch (err) { input.value = was; editing = replaces; answer(to); fit(); toast(cleanError(err)) }
  }
  input.addEventListener('input', fit)
  input.addEventListener('paste', (e) => { if (addPhotos(e.clipboardData.files)) e.preventDefault() })
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); go() }
    if (e.key === 'Escape' && (editing || answering)) { e.stopPropagation(); if (editing) stop(); answer(null) }
  })
  return {
    node: el('form', { class: 'chat-compose', onsubmit: (e) => { e.preventDefault(); go() } },
      tray, quote,
      attach ? el('button', { type: 'button', class: 'btn btn-quiet btn-icon', title: $t('Send a file'), 'aria-label': $t('Send a file'), disabled: disabled || null, onclick: (e) => attach(e.currentTarget) }, svg(icons.plus)) : null,
      input,
      el('button', { type: 'submit', class: 'btn btn-primary', disabled: disabled || null }, $t('Send'))),
    reply (m) { if (editing) stop(); answer(m); input.focus() },
    edit (m) { answer(null); editing = m.id; input.value = m.text; input.placeholder = $t('Edit your message'); fit(); input.focus() },
    focus () { input.focus() },
    addPhotos
  }
}
