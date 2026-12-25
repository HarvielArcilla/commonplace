// Access, beyond the Share dialog's list of people (share.js): the links
// you've made, checking someone is who they say, what's happened to who has
// a file, everyone who has anything of yours, and Settings → Security.

import { $t, listed, locale, within } from '@commonplace/words'
import { $, el, toast, dialog, confirmAction, cleanError, selectField, openMenu, svg } from './ui.js'
import { icons } from './icons.js'
import { swapDialog } from './swap-view.js'
import { state, cp, when, manages, ROLE_LABEL } from './state.js'

const day = (ms) => new Date(ms).toLocaleDateString(locale(), { dateStyle: 'medium' })

// ---- links ---------------------------------------------------------------------

const ENDED = { expired: $t('Expired'), revoked: $t('Stopped'), used: $t('Used') }

// The links you've made to a file, each stopped or copied again on its own.
export function linksSection (docId, changed) {
  const box = el('div', { class: 'share-links' })
  cp.links(docId).then((links) => {
    if (!links.length) return
    box.replaceChildren(el('h3', {}, $t('Your invite links')), el('ul', { class: 'people', 'aria-label': $t('Your invite links') }, ...links.map((l) => {
      const does = [ROLE_LABEL[l.role] || l.role, l.locked ? $t('has a password') : null, l.once ? $t('one person') : null, l.ask ? $t('you approve each person') : null].filter(Boolean).join(', ')
      const how = l.problem ? `${ENDED[l.problem] || $t('Not available')}` : l.expiresAt ? $t('Valid until {when}', { when: when(l.expiresAt) }) : $t('No expiration')
      return el('li', { class: `person${l.problem ? ' link-ended' : ''}` },
        el('span', { class: `presence-dot${l.problem ? '' : ' on'}`, 'aria-hidden': 'true' }),
        el('span', { class: 'person-name' }, l.note || $t('Link from {day}', { day: day(l.at) }),
          el('span', { class: 'person-note' }, `${does}; ${how}`),
          l.people.length ? el('span', { class: 'person-note' }, $t('Used by {people}{isPeopleCount, select, true { and {peopleCount} more} other {}}', { people: l.people.slice(0, 4).join(', '), peopleCount: l.people.length > 4 ? l.people.length - 4 : '', isPeopleCount: l.people.length > 4 })) : null),
        l.problem ? null : el('div', { class: 'person-controls' },
          el('button', { type: 'button', class: 'btn btn-quiet', onclick: async () => { if (await cp.copyLink(l.id)) toast(l.locked ? $t('Copied. They’ll need the password you gave it.') : $t('Copied')) } }, $t('Copy')),
          el('button', { type: 'button', class: 'btn btn-quiet btn-danger', onclick: () => stopLink(docId, l, changed) }, $t('Turn off…'))))
    })))
  }).catch(() => {})
  return box
}

async function stopLink (docId, l, changed) {
  const ok = await confirmAction({
    title: l.note ? $t('Turn off the link “{note}”?', { note: l.note }) : $t('Turn off this link?'),
    body: $t('No one new can join with it.{hasPeopleCount, select, true { {peopleCount, plural, one {{people} keeps} other {The {peopleCount} people who used it keep}} access until you remove them.} other {}} Your other links keep working. Anyone who uses one gets the file the next time you’re online.', { peopleCount: l.people.length ? l.people.length : '', people: l.people.length ? l.people[0] : '', hasPeopleCount: Boolean(l.people.length) }),
    confirm: $t('Turn off')
  })
  if (!ok) return
  try { await cp.stopLink(docId, l.id); toast($t('Link turned off')) } catch (err) { toast(cleanError(err)) }
  changed()
}

// ---- is it really them ------------------------------------------------------------

export let checked = {} // userId -> { name, at }
export const loadChecked = async () => { try { checked = await cp.checkedPeople() } catch {} }

// A mark beside someone's name: checked, or using the name of someone who
// was, which they aren't.
export function checkMark (m) {
  if (checked[m.userId]) return el('span', { class: 'checked-mark', title: $t('You verified this is {name} on {day}', { name: checked[m.userId].name, day: day(checked[m.userId].at) }), 'aria-label': $t('Verified') }, '✓')
  const same = (a, b) => a.trim().toLowerCase() === b.trim().toLowerCase()
  if (m.userId !== state.me.userId && Object.values(checked).some((c) => same(c.name, m.name))) return el('span', { class: 'person-note person-warn' }, $t('Not the {name} you verified: someone else is using that name, or this is their new identity', { name: m.name }))
  return null
}

export async function checkPerson (m, changed) {
  let number
  try { number = await cp.checkNumber(m.userId) } catch (err) { toast(cleanError(err)); return }
  const was = checked[m.userId]
  const res = await dialog({
    title: $t('Verify that this is {name}', { name: m.name }),
    body: el('div', { class: 'check-person' },
      el('p', {}, $t('Anyone can use the name {name}. Call or meet them, ask them to open this same window for you, and compare the numbers. If the numbers match, it’s them.', { name: m.name })),
      el('p', { class: 'check-number', 'aria-label': $t('Number to compare') }, ...number.split(' ').map((n) => el('span', {}, n)))),
    confirm: was ? $t('Still matches') : $t('They match'),
    extraActions: [{ label: was ? $t('Remove verification') : $t('They don’t match'), value: 'no' }]
  })
  if (res?.action === 'confirm') { await cp.setChecked(m.userId, m.name); toast($t('{name} verified', { name: m.name })) } else if (res?.action === 'no') {
    if (was) await cp.setChecked(m.userId, null)
    else await dialog({ title: $t('This may not be them'), body: $t('Whoever this is isn’t using the identity {name} has now. Remove them, and send {name} a new link another way.', { name: m.name }), confirm: 'OK', cancel: null })
  } else return
  await loadChecked()
  changed()
}

// ---- what's happened ---------------------------------------------------------------

const role = (r) => within(ROLE_LABEL[r] || r || '')
const WHAT = {
  made: (e) => $t('{by} created it', { by: e.by }),
  added: (e) => $t('{who} was added by {by}: {role}{hasLink, select, true {{isString, select, true {, with the link “{link}”} other {, with a link}}} other {}}{hasUntil, select, true {, until {when}} other {}}', { who: e.who, by: e.by, role: role(e.role), link: e.link && typeof e.link === 'string' ? e.link : '', isString: e.link && typeof e.link === 'string', hasLink: Boolean(e.link), when: e.until ? when(e.until) : '', hasUntil: Boolean(e.until) }),
  role: (e) => $t('{by} changed {who} to: {role}', { by: e.by, who: e.who, role: role(e.role) }),
  removed: (e) => $t('{by} removed {who}', { by: e.by, who: e.who }),
  access: (e) => (e.until ? $t('{by} set {who}’s access to end {when}', { by: e.by, who: e.who, when: when(e.until) }) : $t('{by} removed the end date from {who}’s access', { by: e.by, who: e.who })),
  owner: (e) => $t('{by} transferred ownership to {who}', { by: e.by, who: e.who }),
  'stopped-link': (e) => $t('{by} stopped {isString, select, true {the link “{link}”} other {a link}}', { by: e.by, link: typeof e.link === 'string' ? e.link : '', isString: typeof e.link === 'string' }),
  'new-key': (e) => $t('{by} turned off all links', { by: e.by }),
  'take-off': (e) => $t('{by} turned off copying and exporting for viewers', { by: e.by }),
  'take-on': (e) => $t('{by} turned copying and exporting back on for viewers', { by: e.by })
}

// One change in words, or null for one that isn't worth a line.
export const logLine = (e) => WHAT[e.what]?.(e) || null

export async function accessHistory (docId) {
  let log
  try { log = await cp.accessLog(docId) } catch (err) { toast(cleanError(err)); return }
  const rows = log.filter((e) => WHAT[e.what]).map((e) => ({ at: e.at, text: WHAT[e.what](e) }))
  const res = await dialog({
    title: $t('Access history'),
    wide: true,
    body: el('div', {},
      el('p', { class: 'fineprint-plain' }, $t('Every change is signed by the person who made it. Everyone with the file has the same record, and no one can alter it. Guests aren’t listed, because they never receive the file itself.')),
      el('ol', { class: 'access-log' }, ...rows.map((r) => el('li', {}, el('time', { datetime: new Date(r.at).toISOString(), title: new Date(r.at).toLocaleString(locale()) }, when(r.at)), el('span', {}, r.text))))),
    confirm: $t('Done'),
    cancel: null,
    extraActions: [{ label: $t('Save as .csv…'), value: 'save' }]
  })
  if (res?.action === 'save') saveLog(docId, rows)
}

// rows: [{ at, text, place }] (places: with a column for where).
export async function saveLog (docId, rows, places = false) {
  // (A cell that starts like a formula stays text.)
  const cell = (t) => { const s = String(t); return `"${(/^[=+\-@\t]/.test(s) ? `'${s}` : s).replace(/"/g, '""')}"` }
  try { const saved = await cp.saveAccessLog(docId, [places ? 'When,What,Where' : 'When,What', ...rows.map((r) => [new Date(r.at).toISOString(), r.text, ...(places ? [r.place] : [])].map(cell).join(','))].join('\r\n')); if (saved) toast($t('Saved {saved}', { saved })) } catch (err) { toast(cleanError(err)) }
}

// ---- everyone who has anything of yours -------------------------------------------------

// { userId -> { name, online, places: [{ docId, title, role, folder }] } }, from
// the files and shared folders you can share. A file in a shared folder is
// the folder's to give, so only the folder is counted.
function everyone () {
  const out = new Map()
  for (const f of state.files) {
    if (!manages(f) || f.inSpace || f.trashedAt) continue
    for (const m of f.members) {
      if (m.userId === state.me.userId || m.role === 'owner' || m.pending || m.via) continue
      if (!out.has(m.userId)) out.set(m.userId, { userId: m.userId, name: m.name, online: false, places: [] })
      const p = out.get(m.userId)
      p.online ||= m.online
      // (A manager can't take out another one.)
      p.places.push({ docId: f.docId, title: f.title || $t('Untitled'), role: m.role, folder: f.kind === 'folder', mayRemove: !m.org && (f.access.owns || !['manager', 'coowner'].includes(m.role)) })
    }
  }
  return [...out.values()].sort((a, b) => a.name.localeCompare(b.name))
}

function renderPeople () {
  const people = everyone()
  $('#security-people').replaceChildren(...(people.length
    ? people.map((p) => el('li', { class: 'person' },
      el('span', { class: `presence-dot${p.online ? ' on' : ''}`, 'aria-hidden': 'true' }),
      el('details', { class: 'person-name' }, el('summary', {}, p.name, checkMark(p), el('span', { class: 'person-note' }, places(p))),
        el('ul', { class: 'person-places' }, ...p.places.map((x) => el('li', {}, x.title, ' ', el('span', { class: 'person-note' }, ROLE_LABEL[x.role] || x.role))))),
      el('div', { class: 'person-controls' }, 
        el('button', { type: 'button', class: 'btn btn-quiet btn-icon', 'aria-label': $t('More for {name}', { name: p.name }), onclick: (e) => openMenu(e.currentTarget, [
          { label: $t('Verify identity…'), onSelect: () => checkPerson(p, renderPeople) },
          { label: $t('Replace with their new identity…'), onSelect: () => swapDialog(p, refresh) },
          { sep: true },
          { label: $t('Remove from everything…'), danger: true, onSelect: () => removeEverywhere(p) }
        ], { label: p.name }) }, svg(icons.more)))))
    : [el('li', { class: 'fineprint-plain' }, $t('You haven’t shared anything with other people yet.'))]))
}
const places = (p) => { const folders = p.places.filter((x) => x.folder).length; const files = p.places.length - folders; return listed([files && $t('{n, plural, one {# file} other {# files}}', { n: files }), folders && $t('{n, plural, one {# shared folder} other {# shared folders}}', { n: folders })].filter(Boolean)) }

async function removeEverywhere (p) {
  const mine = p.places.filter((x) => x.mayRemove)
  const res = await dialog({
    title: $t('Remove {name} from everything?', { name: p.name }),
    body: $t('{name} loses {places}, and everything in those folders. Each gets a new key, and all of its invite links stop working.{isMineCount, select, true { {placesCount, plural, one {# place} other {# places}} can’t be changed here, because they manage sharing too or have access through an organization.} other {}}', { name: p.name, places: places({ places: mine }), placesCount: mine.length < p.places.length ? p.places.length - mine.length : '', isMineCount: mine.length < p.places.length }),
    fields: [selectField({ label: $t('Their copies'), name: 'after', value: 'hide', options: [{ value: 'hide', label: $t('Remove') }, { value: 'keep', label: $t('Keep as read-only') }] })],
    confirm: $t('Remove from all'),
    danger: true
  })
  if (res?.action !== 'confirm') return
  const failed = []
  for (const x of mine) try { await cp.removeMember(x.docId, p.userId, { after: res.data.after }) } catch { failed.push(x.title) }
  toast(failed.length ? $t('Couldn’t remove them from {failed}{isFailedCount, select, true { and {failedCount} more} other {}}', { failed: failed.slice(0, 3).join(', '), failedCount: failed.length > 3 ? failed.length - 3 : '', isFailedCount: failed.length > 3 }) : $t('{name} was removed from {mineCount, plural, one {# place} other {# places}}', { name: p.name, mineCount: mine.length }))
  refresh()
}
async function refresh () { state.files = await cp.listFiles(); await loadChecked(); renderPeople() }

// ---- Settings → Security ------------------------------------------------------------------

export async function renderSecurity () {
  await loadChecked()
  renderPeople()
  const s = await cp.lockState()
  const box = $('#security-lock')
  const again = () => renderSecurity()
  if (!s.on) {
    box.replaceChildren(
      el('p', { class: 'fineprint-plain' }, $t('What commonplace stores here is encrypted, {hasKeychain, select, true {with a key in this computer’s keychain. Anyone signed in to your account on this computer can open commonplace.} other {but this computer has no keychain, so the key is stored in a file next to it.}} With a passphrase, no one can open it without that passphrase, even with physical access to the disk.', { hasKeychain: Boolean(s.keychain) })),
      el('p', { class: 'fineprint-plain' }, $t('Folders kept as files on this computer aren’t covered. They’re ordinary files that any app can open. If that matters, stop keeping those folders as files, and turn on your computer’s disk encryption.')),
      el('div', { class: 'computer-actions' }, el('button', { type: 'button', class: 'btn', onclick: () => setPassphrase(s).then(again) }, $t('Set a passphrase…'))))
    return
  }
  box.replaceChildren(
    el('p', { class: 'fineprint-plain' }, $t('commonplace asks for your passphrase when it starts and after it locks. Files keep syncing while it’s locked.')),
    selectField({ label: $t('Lock automatically'), name: 'idle', value: String(s.idleMinutes), options: s.choices.map((n) => ({ value: String(n), label: n ? $t('After {n, plural, one {# minute} other {# minutes}} of inactivity, or when the computer sleeps', { n }) : $t('Only when I lock it or restart it') })) }),
    el('div', { class: 'computer-actions' },
      el('button', { type: 'button', class: 'btn', onclick: () => cp.lockNow() }, $t('Lock now')),
      el('button', { type: 'button', class: 'btn btn-quiet', onclick: () => setPassphrase(s).then(again) }, $t('Change…')),
      el('button', { type: 'button', class: 'btn btn-quiet', onclick: () => takeOff().then(again) }, $t('Remove…'))))
  box.querySelector('select').addEventListener('change', (e) => cp.setLockIdle(Number(e.target.value)))
}

const secret = (label, name, hint = 'new-password') => el('label', { class: 'field' }, label, el('input', { type: 'password', name, autocomplete: hint }))

async function setPassphrase (s) {
  const res = await dialog({
    title: s.on ? $t('Change your passphrase') : $t('Set a passphrase'),
    body: $t('Several words you’ll remember are stronger than one complex word. No one can reset it for you.'),
    fields: [
      s.on ? secret($t('Current passphrase'), 'now', 'current-password') : null,
      secret($t('New passphrase'), 'next'), secret($t('Confirm passphrase'), 'again'),
      s.on ? null : el('label', { class: 'check' }, el('input', { type: 'checkbox', name: 'sure' }), s.backedUp ? $t('If I forget it, I’ll need my backup and its recovery key') : $t('I have no backup. If I forget it, everything on this computer is lost.'))
    ].filter(Boolean),
    confirm: s.on ? $t('Change') : $t('Set passphrase'),
    validate: (d) => (d.next.length < s.min ? $t('Use at least {min} characters.', { min: s.min }) : d.next !== d.again ? $t('The passphrases don’t match.') : !s.on && !d.sure ? (s.backedUp ? $t('Select the checkbox to continue.') : $t('Select the checkbox to continue, or make a backup first in Recovery.')) : null)
  })
  if (res?.action !== 'confirm') return
  try { await cp.setPassphrase({ now: res.data.now, next: res.data.next }); toast(s.on ? $t('Passphrase changed') : $t('commonplace asks for it from now on')) } catch (err) { toast(cleanError(err)) }
}

async function takeOff () {
  const res = await dialog({ title: $t('Remove the passphrase?'), body: $t('Anyone signed in to your account on this computer will be able to open commonplace.'), fields: [secret($t('Your passphrase'), 'now', 'current-password')], confirm: $t('Remove') })
  if (res?.action !== 'confirm') return
  try { await cp.setPassphrase({ now: res.data.now, next: '' }); toast($t('Passphrase removed')) } catch (err) { toast(cleanError(err)) }
}

// ---- only looking ------------------------------------------------------------------------

// While a file whose owner turned copying off is open: nothing leaves it by
// copying, dragging or printing. (Exports are refused in the background
// process.)
export function holdToLooking () {
  const held = () => { const f = state.open && state.files.find((x) => x.docId === state.open.docId); return f && f.mayTake === false && $('#desk') }
  for (const on of ['copy', 'cut', 'dragstart']) {
    window.addEventListener(on, (e) => {
      const desk = held()
      if (!desk || (e.target.closest?.('input, textarea') && !desk.contains(e.target))) return
      e.preventDefault()
      e.stopImmediatePropagation()
      if (on !== 'dragstart') toast($t('The owner has turned off copying for people who can only view or comment.'))
    }, true)
  }
  window.addEventListener('beforeprint', () => document.body.classList.toggle('no-taking', Boolean(held())))
}
