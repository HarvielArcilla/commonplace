// Putting mail away in commonMail: archive, delete, junk, a folder, or later;
// which folders are shown; and rules and automatic replies.

import { $t, locale } from '@commonplace/words'
import { readAccount, setAccount } from '@commonplace/mail/model'
import { dropRule, FIELDS, file, filedNow, folderIn, foldersOf, followed, inFolder, PLACES, placing, readRules, setRule, unfile } from '@commonplace/mail/filing'
import { setWork } from '@commonplace/mail/drafts'
import { cleanError, dialog, el, openMenu, selectField, svg, toast } from './ui.js'
import { option, pagesDialog } from './pages-dialog.js'
import { members } from './task-common.js'
import { icons } from './icons.js'
import { cp, state } from './state.js'

export const placesOf = (v) => placing(v.ydoc)
const me = () => ({ by: state.me.userId, byName: state.me.name })
const nameOf = (place, account) => PLACES[place] || foldersOf(account).find((f) => f.path === folderIn(place))?.name || folderIn(place) || ''

// Puts a conversation somewhere, with a way back.
export function putAway (v, t, to) {
  const before = new Map([...filedNow(v.ydoc)].map(([id, f]) => [id, f]))
  const at = placesOf(v)
  const was = new Map(t.messages.map((m) => [m.id, at(m)]))
  file(v.ydoc, t.messages, to, me())
  toast(to === 'trash' ? $t('Moved to Trash') : to === 'inbox' ? $t('Moved to the inbox') : $t('Moved to {place}', { place: nameOf(to, readAccount(v.ydoc)) }), {
    label: $t('Undo'),
    onClick: () => { for (const m of t.messages) { if (before.has(m.id)) file(v.ydoc, [m], before.get(m.id).to, me()); else if (filedNow(v.ydoc).has(m.id)) unfile(v.ydoc, m.id); else if (!m.sentFrom && was.get(m.id) !== 'away') file(v.ydoc, [m], was.get(m.id), me()) } }
  })
}

// ---- later ----------------------------------------------------------------------------

const at = (days, hour) => { const d = new Date(); d.setDate(d.getDate() + days); d.setHours(hour, 0, 0, 0); return d }
const says = (d) => d.toLocaleString(locale(), { weekday: 'short', hour: 'numeric', minute: '2-digit' })
export const sayLater = (ts) => new Date(ts).toLocaleString(locale(), { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })

function laterMenu (v, t, anchor) {
  const put = (ts) => setWork(v.ydoc, t.messages, { later: ts })
  const now = new Date()
  const monday = (8 - now.getDay()) % 7 || 7
  const ways = [now.getHours() < 16 ? [$t('This evening'), at(0, 18)] : null, [$t('Tomorrow'), at(1, 8)], [$t('Next week'), at(monday, 8)]].filter(Boolean)
  openMenu(anchor, [
    ...ways.map(([label, d]) => ({ label, hint: says(d), onSelect: () => put(d.getTime()) })),
    {
      label: $t('Choose a time…'),
      onSelect: async () => {
        const d = at(1, 9)
        const local = new Date(d.getTime() - d.getTimezoneOffset() * 60e3).toISOString().slice(0, 16)
        const res = await dialog({ title: $t('Show this conversation again'), confirm: $t('Snooze'), fields: [el('label', { class: 'field' }, $t('Date and time'), el('input', { type: 'datetime-local', name: 'at', value: local }))], validate: (x) => (new Date(x.at) > new Date() ? null : $t('Choose a time in the future.')) })
        if (res?.action === 'confirm') put(new Date(res.data.at).getTime())
      }
    }
  ], { label: $t('Snooze') })
}

function moveMenu (v, t, anchor) {
  const account = readAccount(v.ydoc)
  const here = t.places
  const folders = foldersOf(account).filter((f) => !f.use && f.path !== (account.folder || 'INBOX'))
  openMenu(anchor, [
    ...['inbox', 'archive', 'junk'].filter((p) => !here.has(p)).map((p) => ({ label: PLACES[p], onSelect: () => putAway(v, t, p) })),
    folders.length ? { sep: true } : null,
    ...folders.slice(0, 40).map((f) => ({ label: f.name, title: f.path, onSelect: () => putAway(v, t, inFolder(f.path)) }))
  ].filter(Boolean), { label: $t('Move to'), align: 'end' })
}

// What's at the end of the row under a conversation's title.
export function filingTools (v, t) {
  if (!v.writable) return []
  const tool = (label, icon, onclick, more = {}) => el('button', { type: 'button', class: 'tool', title: label, 'aria-label': label, onclick, ...more }, svg(icon))
  return [
    t.work.later
      ? el('button', { type: 'button', class: 'btn btn-small', title: $t('Return to the inbox now'), onclick: () => setWork(v.ydoc, t.messages, { later: null }) }, $t('Until {when}', { when: sayLater(t.work.later) }))
      : tool($t('Snooze'), icons.clock, (e) => laterMenu(v, t, e.currentTarget), { 'aria-haspopup': 'menu' }),
    t.places.has('inbox') ? tool($t('Archive'), icons.archive, () => putAway(v, t, 'archive')) : tool($t('Move to the inbox'), icons.inbox, () => putAway(v, t, 'inbox')),
    t.places.has('trash') ? null : tool($t('Delete'), icons.trash, () => putAway(v, t, 'trash')),
    tool($t('Move to…'), icons.folder, (e) => moveMenu(v, t, e.currentTarget), { 'aria-haspopup': 'menu' })
  ].filter(Boolean)
}

// In the list: E archives, Delete puts it in the Trash.
export function filingKey (v, t, e) {
  if (!v.writable || e.ctrlKey || e.metaKey || e.altKey) return
  const to = e.key === 'e' ? 'archive' : e.key === 'Delete' || e.key === 'Backspace' ? 'trash' : null
  if (to) { e.preventDefault(); putAway(v, t, to) }
}

// ---- which folders are here --------------------------------------------------------------

export async function chooseFolders (v) {
  const account = readAccount(v.ydoc)
  const now = new Set(followed(account))
  const all = foldersOf(account).filter((f) => !['sent', 'drafts'].includes(f.use) && f.path !== (account.folder || 'INBOX'))
  if (!all.length) { toast($t('This account has no other folders.')); return }
  const boxes = all.map((f) => ({ f, box: el('input', { type: 'checkbox', checked: now.has(f.path) || null }) }))
  const res = await dialog({
    title: $t('Folders to show'),
    body: $t('Mail in these folders is fetched too, and everyone with this mailbox can read it.'),
    fields: [el('div', { class: 'mail-folders' }, ...boxes.map(({ f, box }) => el('label', { class: 'check' }, box, f.path)))]
  })
  if (res?.action === 'confirm') setAccount(v.ydoc, { follow: boxes.filter((x) => x.box.checked).map((x) => x.f.path) })
}

// ---- rules ---------------------------------------------------------------------------------

const whatItDoes = (v, r) => [
  r.who ? $t('Assign to {whoName}', { whoName: r.whoName || $t('someone') }) : null,
  r.to ? $t('Move to {place}', { place: nameOf(r.to, readAccount(v.ydoc)) }) : null,
  r.seen ? $t('Mark as read') : null,
  r.done ? $t('Mark as done') : null
].filter(Boolean).join(', ')

export function rules (v) {
  const p = pagesDialog()
  p.title($t('Rules for new mail'))
  const draw = () => {
    const list = readRules(v.ydoc)
    p.main.replaceChildren(
      el('p', {}, $t('Rules act on new mail as it arrives, on a computer that has the account.')),
      ...list.map((r) => option(r.name || r.ifs.map((c) => `${FIELDS[c.field]}: ${c.has}`).join(', '), whatItDoes(v, r),
        el('button', { type: 'button', class: 'btn btn-quiet', onclick: async () => { p.d.close(); await editRule(v, r); rules(v) } }, $t('Edit…')),
        el('button', { type: 'button', class: 'btn btn-quiet', onclick: () => { dropRule(v.ydoc, r.id); draw() } }, $t('Delete')))),
      el('p', {}, el('button', { type: 'button', class: 'btn', onclick: async () => { p.d.close(); await editRule(v); rules(v) } }, $t('New rule…'))))
  }
  draw()
  p.open()
}

async function editRule (v, r = null) {
  const people = members(v)
  const account = readAccount(v.ydoc)
  const folders = foldersOf(account).filter((f) => !f.use && f.path !== (account.folder || 'INBOX'))
  const of = (field) => r?.ifs.find((c) => c.field === field)?.has || ''
  const res = await dialog({
    title: r ? $t('Edit rule') : $t('New rule'),
    body: $t('A message has to contain everything you fill in here. Capitalization doesn’t matter.'),
    fields: [
      el('label', { class: 'field' }, $t('Name'), el('input', { name: 'name', value: r?.name || '', maxlength: '100', placeholder: $t('Invoices') })),
      ...Object.entries(FIELDS).map(([id, label]) => el('label', { class: 'field' }, label, el('input', { name: `if-${id}`, value: of(id), maxlength: '200', autocomplete: 'off' }))),
      selectField({ label: $t('Assign to'), name: 'who', value: r?.who || '', options: [{ value: '', label: $t('No one') }, ...people.map((x) => ({ value: x.userId, label: x.name }))] }),
      selectField({ label: $t('Move to'), name: 'to', value: r?.to || '', options: [{ value: '', label: $t('Leave in the inbox') }, ...['archive', 'junk', 'trash'].map((x) => ({ value: x, label: PLACES[x] })), ...folders.map((f) => ({ value: inFolder(f.path), label: f.path }))] }),
      el('label', { class: 'check' }, el('input', { type: 'checkbox', name: 'seen', checked: r?.seen || null }), $t('Mark as read')),
      el('label', { class: 'check' }, el('input', { type: 'checkbox', name: 'done', checked: r?.done || null }), $t('Mark as done'))
    ],
    validate: (d) => (!Object.keys(FIELDS).some((f) => d[`if-${f}`].trim()) ? $t('Fill in at least one thing to look for.') : !d.who && !d.to && !d.seen && !d.done ? $t('Choose what the rule does.') : null)
  })
  if (res?.action !== 'confirm') return
  const d = res.data
  setRule(v.ydoc, { name: d.name.trim(), ifs: Object.keys(FIELDS).filter((f) => d[`if-${f}`].trim()).map((field) => ({ field, has: d[`if-${field}`].trim() })), who: d.who || null, whoName: people.find((x) => x.userId === d.who)?.name || null, to: d.to || null, seen: d.seen, done: d.done, at: r?.at || Date.now() }, r?.id)
}

// ---- while you're away -------------------------------------------------------------------------

export async function away (v) {
  const a = v.status.away || {}
  const res = await dialog({
    title: $t('Automatic reply'),
    body: $t('Sent from this computer while commonplace is open, at most once every four days to each person who writes to this address. Mailing lists and automatic messages aren’t answered.'),
    fields: [
      el('label', { class: 'check' }, el('input', { type: 'checkbox', name: 'on', checked: a.on || null }), $t('Reply automatically')),
      el('div', { class: 'field-row' }, el('label', { class: 'field' }, $t('First day'), el('input', { type: 'date', name: 'from', value: a.from || '' })), el('label', { class: 'field' }, $t('Last day'), el('input', { type: 'date', name: 'to', value: a.to || '' }))),
      el('label', { class: 'field' }, $t('Subject'), el('input', { name: 'subject', value: a.subject || '', placeholder: $t('The original subject'), maxlength: '300' })),
      el('label', { class: 'field' }, $t('Message'), el('textarea', { name: 'words', rows: '6', maxlength: '5000' }, a.words || ''))
    ],
    validate: (d) => (d.on && !d.words.trim() ? $t('Write the message to send.') : d.from && d.to && d.to < d.from ? $t('The last day is before the first.') : null)
  })
  if (res?.action !== 'confirm') return
  try { await cp.mailAway(v.o.docId, res.data); v.status = await cp.mailStatus(v.o.docId); toast(res.data.on ? $t('Automatic reply is on') : $t('Automatic reply is off')) } catch (err) { toast(cleanError(err)) }
}
