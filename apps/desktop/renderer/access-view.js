// Access, beyond the Share dialog's list of people (share.js): the links
// you've made, checking someone is who they say, what's happened to who has
// a file, everyone who has anything of yours, and Settings → Security.

import { $, el, toast, dialog, confirmAction, cleanError, plural, selectField, openMenu, svg } from './ui.js'
import { icons } from './icons.js'
import { swapDialog } from './swap-view.js'
import { state, cp, when, manages, ROLE_LABEL } from './state.js'

const day = (ms) => new Date(ms).toLocaleDateString(undefined, { dateStyle: 'medium' })

// ---- links ---------------------------------------------------------------------

const ENDED = { expired: 'Expired', revoked: 'Stopped', used: 'Used' }

// The links you've made to a file, each stopped or copied again on its own.
export function linksSection (docId, changed) {
  const box = el('div', { class: 'share-links' })
  cp.links(docId).then((links) => {
    if (!links.length) return
    box.replaceChildren(el('h3', {}, 'Links you’ve made'), el('ul', { class: 'people', 'aria-label': 'Links you’ve made' }, ...links.map((l) => {
      const does = [ROLE_LABEL[l.role] || l.role, l.locked ? 'has a password' : null, l.once ? 'one person' : null, l.ask ? 'you approve each person' : null].filter(Boolean).join(', ')
      const how = l.problem ? `${ENDED[l.problem] || 'Not working'}` : l.expiresAt ? `works until ${when(l.expiresAt)}` : 'never expires'
      return el('li', { class: `person${l.problem ? ' link-ended' : ''}` },
        el('span', { class: `presence-dot${l.problem ? '' : ' on'}`, 'aria-hidden': 'true' }),
        el('span', { class: 'person-name' }, l.note || `Link from ${day(l.at)}`,
          el('span', { class: 'person-note' }, `${does}; ${how}`),
          l.people.length ? el('span', { class: 'person-note' }, `Used by ${l.people.slice(0, 4).join(', ')}${l.people.length > 4 ? ` and ${l.people.length - 4} more` : ''}`) : null),
        l.problem ? null : el('div', { class: 'person-controls' },
          el('button', { type: 'button', class: 'btn btn-quiet', onclick: async () => { if (await cp.copyLink(l.id)) toast(l.locked ? 'Copied. They’ll need the password you gave it.' : 'Copied') } }, 'Copy'),
          el('button', { type: 'button', class: 'btn btn-quiet btn-danger', onclick: () => stopLink(docId, l, changed) }, 'Stop…')))
    })))
  }).catch(() => {})
  return box
}

async function stopLink (docId, l, changed) {
  const ok = await confirmAction({
    title: l.note ? `Stop the link “${l.note}”?` : 'Stop this link?',
    body: `Nobody new can come in with it.${l.people.length ? ` ${l.people.length === 1 ? `${l.people[0]} keeps` : `The ${l.people.length} people who used it keep`} access until you remove them.` : ''} Your other links go on working; people who use one now get the file once you’re online.`,
    confirm: 'Stop it'
  })
  if (!ok) return
  try { await cp.stopLink(docId, l.id); toast('That link no longer works') } catch (err) { toast(cleanError(err)) }
  changed()
}

// ---- is it really them ------------------------------------------------------------

export let checked = {} // userId -> { name, at }
export const loadChecked = async () => { try { checked = await cp.checkedPeople() } catch {} }

// A mark beside someone's name: checked, or using the name of someone who
// was, which they aren't.
export function checkMark (m) {
  if (checked[m.userId]) return el('span', { class: 'checked-mark', title: `You checked it’s ${checked[m.userId].name} on ${day(checked[m.userId].at)}`, 'aria-label': 'Checked' }, '✓')
  const same = (a, b) => a.trim().toLowerCase() === b.trim().toLowerCase()
  if (m.userId !== state.me.userId && Object.values(checked).some((c) => same(c.name, m.name))) return el('span', { class: 'person-note person-warn' }, `Not the ${m.name} you checked: someone else using that name, or their new identity`)
  return null
}

export async function checkPerson (m, changed) {
  let number
  try { number = await cp.checkNumber(m.userId) } catch (err) { toast(cleanError(err)); return }
  const was = checked[m.userId]
  const res = await dialog({
    title: `Is this really ${m.name}?`,
    body: el('div', { class: 'check-person' },
      el('p', {}, `Anyone can call themselves ${m.name}. Call or meet them, have them open this same window for you, and compare the numbers. If they’re the same, it’s them.`),
      el('p', { class: 'check-number', 'aria-label': 'The number to compare' }, ...number.split(' ').map((n) => el('span', {}, n)))),
    confirm: was ? 'Still the same' : 'They match',
    extraActions: [{ label: was ? 'Take the check off' : 'They don’t match', value: 'no' }]
  })
  if (res?.action === 'confirm') { await cp.setChecked(m.userId, m.name); toast(`${m.name} is checked`) } else if (res?.action === 'no') {
    if (was) await cp.setChecked(m.userId, null)
    else await dialog({ title: 'Then don’t trust it’s them', body: `Whoever this is, they aren’t using the identity ${m.name} has now. Remove them, and send ${m.name} a new link another way.`, confirm: 'OK', cancel: null })
  } else return
  await loadChecked()
  changed()
}

// ---- what's happened ---------------------------------------------------------------

const role = (r) => (ROLE_LABEL[r] || r || '').toLowerCase()
const WHAT = {
  made: (e) => `${e.by} made it`,
  added: (e) => `${e.who} was let in by ${e.by}: ${role(e.role)}${e.link ? (typeof e.link === 'string' ? `, with the link “${e.link}”` : ', with a link') : ''}${e.until ? `, until ${when(e.until)}` : ''}`,
  role: (e) => `${e.by} changed ${e.who} to: ${role(e.role)}`,
  removed: (e) => `${e.by} removed ${e.who}`,
  access: (e) => (e.until ? `${e.by} set ${e.who}’s access to end ${when(e.until)}` : `${e.by} took the end off ${e.who}’s access`),
  owner: (e) => `${e.by} made ${e.who} the owner`,
  'stopped-link': (e) => `${e.by} stopped ${typeof e.link === 'string' ? `the link “${e.link}”` : 'a link'}`,
  'new-key': (e) => `${e.by} stopped every link`,
  'take-off': (e) => `${e.by} turned off copying and exporting for viewers`,
  'take-on': (e) => `${e.by} turned copying and exporting back on for viewers`
}

// One change in words, or null for one that isn't worth a line.
export const logLine = (e) => WHAT[e.what]?.(e) || null

export async function accessHistory (docId) {
  let log
  try { log = await cp.accessLog(docId) } catch (err) { toast(cleanError(err)); return }
  const rows = log.filter((e) => WHAT[e.what]).map((e) => ({ at: e.at, text: WHAT[e.what](e) }))
  const res = await dialog({
    title: 'Who’s had access',
    wide: true,
    body: el('div', {},
      el('p', { class: 'fineprint-plain' }, 'Every change, signed by whoever made it. Everyone with the file has the same record, and nobody can alter it. Guests aren’t in it: they never get the file itself.'),
      el('ol', { class: 'access-log' }, ...rows.map((r) => el('li', {}, el('time', { datetime: new Date(r.at).toISOString(), title: new Date(r.at).toLocaleString() }, when(r.at)), el('span', {}, r.text))))),
    confirm: 'Done',
    cancel: null,
    extraActions: [{ label: 'Save as .csv…', value: 'save' }]
  })
  if (res?.action === 'save') saveLog(docId, rows)
}

// rows: [{ at, text, place }] (places: with a column for where).
export async function saveLog (docId, rows, places = false) {
  // (A cell that starts like a formula stays text.)
  const cell = (t) => { const s = String(t); return `"${(/^[=+\-@\t]/.test(s) ? `'${s}` : s).replace(/"/g, '""')}"` }
  try { const saved = await cp.saveAccessLog(docId, [places ? 'When,What,Where' : 'When,What', ...rows.map((r) => [new Date(r.at).toISOString(), r.text, ...(places ? [r.place] : [])].map(cell).join(','))].join('\r\n')); if (saved) toast(`Saved ${saved}`) } catch (err) { toast(cleanError(err)) }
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
      p.places.push({ docId: f.docId, title: f.title || 'Untitled', role: m.role, folder: f.kind === 'folder', mayRemove: !m.org && (f.access.owns || !['manager', 'coowner'].includes(m.role)) })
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
        el('button', { type: 'button', class: 'btn btn-quiet btn-icon', 'aria-label': `More for ${p.name}`, onclick: (e) => openMenu(e.currentTarget, [
          { label: 'Check it’s really them…', onSelect: () => checkPerson(p, renderPeople) },
          { label: 'They have a new identity…', onSelect: () => swapDialog(p, refresh) },
          { sep: true },
          { label: 'Remove from everything…', danger: true, onSelect: () => removeEverywhere(p) }
        ], { label: p.name }) }, svg(icons.more)))))
    : [el('li', { class: 'fineprint-plain' }, 'Nobody else has anything you can share.')]))
}
const places = (p) => [[p.places.filter((x) => !x.folder).length, 'file'], [p.places.filter((x) => x.folder).length, 'shared folder']].filter(([n]) => n).map(([n, w]) => plural(n, w)).join(' and ')

async function removeEverywhere (p) {
  const mine = p.places.filter((x) => x.mayRemove)
  const res = await dialog({
    title: `Remove ${p.name} from everything?`,
    body: `${p.name} loses ${places({ places: mine })}, and everything in those folders. Each moves to a new key, and every invite link to it stops working.${mine.length < p.places.length ? ` ${plural(p.places.length - mine.length, 'place')} can’t be changed here: they share it too, or have it through an organization.` : ''}`,
    fields: [selectField({ label: 'Their copies', name: 'after', value: 'hide', options: [{ value: 'hide', label: 'Are removed by commonplace' }, { value: 'keep', label: 'Stay, read-only' }] })],
    confirm: 'Remove from all',
    danger: true
  })
  if (res?.action !== 'confirm') return
  const failed = []
  for (const x of mine) try { await cp.removeMember(x.docId, p.userId, { after: res.data.after }) } catch { failed.push(x.title) }
  toast(failed.length ? `Couldn’t remove them from ${failed.slice(0, 3).join(', ')}${failed.length > 3 ? ` and ${failed.length - 3} more` : ''}` : `${p.name} was removed from ${plural(mine.length, 'place')}`)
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
      el('p', { class: 'fineprint-plain' }, `What commonplace keeps here is encrypted, ${s.keychain ? 'with a key in this computer’s keychain: anyone signed in to your account on it can open commonplace.' : 'but this computer has no keychain, so the key is in a file beside it.'} With a passphrase, nobody can without it, not even with the disk in their hands.`),
      el('p', { class: 'fineprint-plain' }, 'Folders kept as files on this computer aren’t covered: they’re ordinary files, for any app to open. Stop keeping a folder as files if that matters for what’s in it, and use your computer’s own disk encryption as well.'),
      el('div', { class: 'computer-actions' }, el('button', { type: 'button', class: 'btn', onclick: () => setPassphrase(s).then(again) }, 'Set a passphrase…')))
    return
  }
  box.replaceChildren(
    el('p', { class: 'fineprint-plain' }, 'commonplace asks for your passphrase when it starts, and when it’s been locked. Files go on syncing while it’s locked.'),
    selectField({ label: 'Lock by itself', name: 'idle', value: String(s.idleMinutes), options: s.choices.map((n) => ({ value: String(n), label: n ? `After ${plural(n, 'minute')} without use, or when the computer sleeps` : 'Only when I lock it, or start it' })) }),
    el('div', { class: 'computer-actions' },
      el('button', { type: 'button', class: 'btn', onclick: () => cp.lockNow() }, 'Lock now'),
      el('button', { type: 'button', class: 'btn btn-quiet', onclick: () => setPassphrase(s).then(again) }, 'Change it…'),
      el('button', { type: 'button', class: 'btn btn-quiet', onclick: () => takeOff().then(again) }, 'Take it off…')))
  box.querySelector('select').addEventListener('change', (e) => cp.setLockIdle(Number(e.target.value)))
}

const secret = (label, name, hint = 'new-password') => el('label', { class: 'field' }, label, el('input', { type: 'password', name, autocomplete: hint }))

async function setPassphrase (s) {
  const res = await dialog({
    title: s.on ? 'Change your passphrase' : 'Set a passphrase',
    body: 'A few words you’ll remember are better than one clever one. Nobody can reset it for you.',
    fields: [
      s.on ? secret('Your passphrase now', 'now', 'current-password') : null,
      secret('New passphrase', 'next'), secret('Again', 'again'),
      s.on ? null : el('label', { class: 'check' }, el('input', { type: 'checkbox', name: 'sure' }), s.backedUp ? 'If I forget it, I’ll need my backup and its recovery key' : 'I have no backup: if I forget it, everything on this computer is lost')
    ].filter(Boolean),
    confirm: s.on ? 'Change it' : 'Set it',
    validate: (d) => (d.next.length < s.min ? `Use at least ${s.min} characters.` : d.next !== d.again ? 'The two aren’t the same.' : !s.on && !d.sure ? (s.backedUp ? 'Tick the box to go on.' : 'Tick the box to go on, or make a backup first in Recovery.') : null)
  })
  if (res?.action !== 'confirm') return
  try { await cp.setPassphrase({ now: res.data.now, next: res.data.next }); toast(s.on ? 'Passphrase changed' : 'commonplace asks for it from now on') } catch (err) { toast(cleanError(err)) }
}

async function takeOff () {
  const res = await dialog({ title: 'Take the passphrase off?', body: 'Anyone signed in to your account on this computer can open commonplace again.', fields: [secret('Your passphrase', 'now', 'current-password')], confirm: 'Take it off' })
  if (res?.action !== 'confirm') return
  try { await cp.setPassphrase({ now: res.data.now, next: '' }); toast('Passphrase taken off') } catch (err) { toast(cleanError(err)) }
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
      if (on !== 'dragstart') toast('Its owner has turned off copying for people who can only view or comment.')
    }, true)
  }
  window.addEventListener('beforeprint', () => document.body.classList.toggle('no-taking', Boolean(held())))
}
