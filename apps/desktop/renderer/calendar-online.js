// commonCalendar and the calendars elsewhere: keeping one in step with an
// account or a link, one that tells others only when you're busy, and
// finding a time that suits everybody.

import { $t, locale } from '@commonplace/words'
import { readOnline } from '@commonplace/calendar/model'
import { ago, cleanError, confirmAction, dialog, el, openMenu, selectField, toast } from './ui.js'
import { signInWith } from './web-account.js'
import { cp, state } from './state.js'

const calendars = () => state.files.filter((f) => f.kind === 'calendar' && !f.trashedAt).map((f) => ({ id: f.docId, title: f.title || $t('Calendar'), mine: f.role === 'owner' })).sort((a, b) => a.title.localeCompare(b.title))

// What this computer knows of it: { status, stop }.
export function watchOnline (o, redraw) {
  const w = { status: null, stop: () => clearInterval(timer) }
  const look = async () => {
    const now = await cp.calendarStatus(o.docId).catch(() => null)
    if (JSON.stringify(now) === JSON.stringify(w.status)) return
    w.status = now
    redraw()
  }
  w.look = look
  const timer = setInterval(look, 5000)
  if (!o.local) look()
  return w
}

// In the margin: what it's kept in step with, or the way to.
export function onlineSection (v) {
  if (v.o.local) return null
  const o = readOnline(v.ydoc)
  const s = v.online?.status
  const quiet = (label, onclick, more = {}) => el('button', { type: 'button', class: 'btn btn-quiet', onclick, ...more }, label)
  if (!o) {
    if (!v.writable) return null
    return el('section', { class: 'nav-group mail-account' }, el('p', { class: 'margin-heading' }, $t('Online')),
      el('div', { class: 'mail-actions' }, quiet($t('Connect…'), (e) => ways(v, e.currentTarget), { 'aria-haspopup': 'menu' })))
  }
  const here = s?.online || s?.busy
  const leave = async () => {
    if (!await confirmAction({ title: $t('Disconnect this calendar?'), body: o.kind === 'busy' ? $t('It stops showing when you’re busy. The times it shows now stay.') : $t('Changes are no longer kept in step. The events stay here, and in the online calendar.'), confirm: $t('Disconnect') })) return
    await cp.calendarLeave(v.o.docId); v.online.look()
  }
  return el('section', { class: 'nav-group mail-account' },
    el('p', { class: 'margin-heading' }, $t('Online')),
    el('p', { class: 'mail-user', title: o.name || null }, o.kind === 'busy' ? $t('Shows only when {name} is busy', { name: s?.busy ? state.me.name : o.byName || $t('someone') }) : o.name),
    el('p', { class: 'mail-note' }, o.kind === 'busy' ? $t('Kept current by {byName}', { byName: o.byName || $t('another computer') }) : s?.syncing ? $t('Checking…') : s?.online?.at ? $t('Checked {ago}', { ago: ago(s.online.at) }) : $t('Kept in step by {byName}', { byName: o.byName || $t('another computer') }), o.readOnly && o.kind !== 'busy' ? ' ' + $t('Read only.') : ''),
    o.error ? el('p', { class: 'mail-error', role: 'alert' }, o.error) : null,
    here ? el('div', { class: 'mail-actions' },
      s.online ? quiet($t('Check now'), async () => { const r = await cp.calendarSync(v.o.docId); if (r.error) toast(r.error); v.online.look() }) : quiet($t('Choose calendars…'), () => busyDialog(v)),
      quiet($t('Disconnect here'), leave)) : null)
}

const ways = (v, anchor) => openMenu(anchor, [
  { label: $t('Calendar account…'), hint: $t('iCloud, Fastmail, Nextcloud and others, both ways'), onSelect: () => account(v) },
  { label: $t('Google Calendar…'), hint: $t('Both ways, with Google’s sign-in'), onSelect: () => google(v) },
  { label: $t('Calendar link…'), hint: $t('Any .ics address, including Outlook’s. Read only'), onSelect: () => link(v) },
  { sep: true },
  { label: $t('Show only when I’m busy…'), hint: $t('A calendar to share that has no details'), onSelect: () => busyDialog(v) }
], { label: $t('Connect') })

const done = (v, res) => { v.online.look(); toast(res.error || $t('Connected. {n, plural, one {# event} other {# events}}.', { n: res.pulled })) }

async function link (v) {
  const res = await dialog({
    title: $t('Subscribe to a calendar'),
    body: $t('Paste its iCal (.ics) address. In Google Calendar it’s under Settings › Integrate calendar. In Outlook, publish the calendar under Settings › Shared calendars and copy the ICS link.'),
    fields: [el('label', { class: 'field' }, $t('Address'), el('input', { name: 'url', type: 'url', autocomplete: 'off', spellcheck: 'false', placeholder: 'https://' })), el('p', { class: 'fineprint-plain' }, $t('Anyone who has such an address can read the calendar, so it stays on this computer. It’s checked every half hour.'))],
    confirm: $t('Subscribe'),
    validate: (d) => (d.url.trim() ? null : $t('Paste an address first.')),
    doing: (d) => cp.calendarFollow(v.o.docId, { url: d.url, link: true })
  })
  if (res?.action === 'confirm') done(v, res.did)
}

async function account (v) {
  const res = await dialog({
    title: $t('Connect a calendar account'),
    body: $t('The password is stored in this computer’s keychain and never shared. iCloud, Fastmail and Yahoo require an app password.'),
    fields: [
      el('label', { class: 'field' }, $t('Email address or user name'), el('input', { name: 'user', autocomplete: 'off', spellcheck: 'false' })),
      el('label', { class: 'field' }, $t('Password'), el('input', { name: 'password', type: 'password', autocomplete: 'off' })),
      el('label', { class: 'field' }, $t('Server address (CalDAV)'), el('input', { name: 'server', type: 'url', autocomplete: 'off', spellcheck: 'false', placeholder: $t('Filled in for iCloud, Fastmail and Yahoo') }))
    ],
    confirm: $t('Find calendars'),
    validate: (d) => (!d.user.trim() || !d.password ? $t('Enter the address and password.') : null),
    doing: (d) => cp.calendarFind(d)
  })
  if (res?.action === 'confirm') await choose(v, res.did)
}

async function google (v) {
  const list = await signInWith('google', await cp.signInWays(), { go: () => cp.calendarFind({ provider: 'google' }) })
  if (list) await choose(v, list)
}

async function choose (v, list) {
  if (!list.length) { toast($t('This account has no calendars.')); return }
  const res = await dialog({
    title: $t('Choose a calendar'),
    body: $t('Events here and in it are kept the same, both ways. One that can only be read needs a calendar without events of its own.'),
    fields: [selectField({ label: $t('Calendar'), name: 'url', value: list[0].url, options: list.map((c) => ({ value: c.url, label: c.readOnly ? $t('{name} (read only)', { name: c.name }) : c.name })) })],
    confirm: $t('Connect'),
    doing: (d) => cp.calendarFollow(v.o.docId, { url: d.url })
  })
  if (res?.action === 'confirm') done(v, res.did)
}

async function busyDialog (v) {
  const others = calendars().filter((c) => c.id !== v.o.docId)
  if (!others.length) { toast($t('Create another calendar first. This one shows when you’re busy in it.')); return }
  const now = new Set(v.online.status?.busy || others.filter((c) => c.mine).map((c) => c.id))
  const res = await dialog({
    title: $t('Show when I’m busy'),
    body: $t('This calendar shows the next 90 days as busy or free, from the calendars you choose, without titles or details. Share it with the people who need to find a time with you.'),
    fields: [el('div', { class: 'mail-folders' }, ...others.map((c) => el('label', { class: 'check' }, el('input', { type: 'checkbox', value: c.id, class: 'busy-from', checked: now.has(c.id) || null }), c.title)))],
    confirm: $t('Save'),
    validate: () => { const own = !v.online.status?.busy && v.ydoc.getMap('events').size; return own ? $t('This calendar has events of its own. Use a new calendar for this.') : document.querySelector('.busy-from:checked') ? (v.picks = [...document.querySelectorAll('.busy-from:checked')].map((b) => b.value), null) : $t('Choose at least one calendar.') }
  })
  if (res?.action !== 'confirm') return
  try { await cp.calendarBusy(v.o.docId, v.picks); v.online.look() } catch (err) { toast(cleanError(err)) }
}

// Times when nobody is busy, to pick one. -> [from, to] or null.
export async function findTime (_anchor, minutes) {
  const all = calendars()
  let picked = null
  const results = el('div', { class: 'free-times', 'aria-live': 'polite' })
  const boxes = all.map((c) => el('label', { class: 'check' }, el('input', { type: 'checkbox', value: c.id, checked: true, onchange: () => draw() }), c.title))
  const early = el('input', { type: 'number', min: '0', max: '23', value: '9', onchange: () => draw() })
  const late = el('input', { type: 'number', min: '1', max: '24', value: '17', onchange: () => draw() })
  const weekends = el('input', { type: 'checkbox', onchange: () => draw() })
  const time = (t) => new Date(t).toLocaleTimeString(locale(), { hour: 'numeric', minute: '2-digit' })
  async function draw () {
    const ids = boxes.map((b) => b.querySelector('input')).filter((b) => b.checked).map((b) => b.value)
    const free = await cp.calendarFree(ids, { minutes, first: early.value, last: late.value, weekends: weekends.checked })
    const days = Map.groupBy(free, ([a]) => new Date(a).toLocaleDateString(locale(), { weekday: 'long', month: 'long', day: 'numeric' }))
    results.replaceChildren(...(free.length
      ? [...days].slice(0, 5).map(([day, times]) => el('div', {}, el('p', {}, day), el('div', {}, ...times.map((t) => el('button', { type: 'button', class: 'btn btn-small', onclick: (e) => { picked = t; e.currentTarget.closest('dialog').close() } }, time(t[0]))))))
      : [el('p', { class: 'mail-note' }, $t('There’s no time in the next three weeks when everyone is free.'))]))
  }
  draw()
  await dialog({
    title: $t('Find a time'),
    wide: true,
    confirm: null,
    body: el('p', {}, $t('Times when no one is busy in the calendars you choose. People can share when they’re busy with a calendar that has no details, and a room can have a calendar of its own.')),
    fields: [
      el('div', { class: 'mail-folders' }, ...boxes),
      el('div', { class: 'field-row' }, el('label', { class: 'field' }, $t('From (hour)'), early), el('label', { class: 'field' }, $t('Until (hour)'), late)),
      el('label', { class: 'check' }, weekends, $t('Include weekends')),
      results
    ]
  })
  return picked
}
