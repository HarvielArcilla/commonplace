// Sharing (who has access, with which role) and moving your Drive to
// another computer.

import { $t } from '@commonplace/words'
import { $, el, svg, toast, dialog, confirmAction, cleanError, openMenu } from './ui.js'
import { icons } from './icons.js'
import { state, cp, when, manages, ROLE_LABEL } from './state.js'
import { pickContact } from './people.js'
import { waysFor, sameSet, summary, keepWay, lastWay, rememberWay } from './share-ways.js'
import { option, pagesDialog } from './pages-dialog.js'
import { swapDialog, namesake } from './swap-view.js'
import { openOrg } from './orgs-view.js'
import { keptSection, codeInput, codeProblem, codeRow, wordsRow } from './always-on-view.js'
import { justLinked } from './home-view.js'
import { webLinkPages } from './web-link-view.js'
import { linkable } from './reading-view.js'
import { linksList, checkMark, checkPerson, accessHistory, loadChecked } from './access-view.js'

// The roles someone can be given in a file: forms are answered, and queues
// asked, not viewed.
// Only its owners let people share. A link never makes a co-owner.
const rolesFor = (kind, owner = false, member = false) => [...(owner && member ? ['coowner'] : []), ...(owner ? ['manager'] : []), ...(['form', 'requests'].includes(kind) ? ['respondent', 'editor'] : ['editor', 'commenter', 'viewer'])]
const roleOptions = (kind, selected, owner) => rolesFor(kind, owner, true).map((r) => el('option', { value: r, selected: r === selected || null }, ROLE_LABEL[r]))

function currentFile (docId) {
  return state.files.find((f) => f.docId === docId)
}

// ---- share dialog ---------------------------------------------------------

// What's done nearly every time is on the first page: who has it, and a link
// to invite someone with. Everything else is a line saying how it stands,
// which opens a page of its own (pages-dialog.js). So something new here is
// one more line, and never one more thing to read past.
export function shareDialog (docId) {
  const f = currentFile(docId)
  if (!f) return
  const p = pagesDialog({ class: 'share' })
  const { d } = p
  const manage = manages(f)
  const asking = el('div', {})
  const live = el('div', { class: 'share-live' })
  const address = el('p', { class: 'fineprint-plain share-address' })
  const lines = el('div', { class: 'share-lines' })
  const invites = el('div', {})
  const kept = el('div', {})
  const safety = el('div', {})
  // (Who has a file in a shared folder is who's in the folder.)
  const folder = f.inSpace ? state.folders.find((x) => x.id === f.folderId)?.name || $t('Shared folder') : null
  if (folder) {
    p.main.append(el('p', { class: 'share-says' }, $t('Everyone in the shared folder “{name}” has this file. To share it with more people, share the folder, or move the file out and share it separately.', { name: folder })),
      el('div', { class: 'way-actions' }, el('button', { type: 'button', class: 'btn btn-primary', onclick: () => { d.close(); shareDialog(f.folderId) } }, $t('Share the folder…'))), lines)
  } else {
    const invite = manage ? inviteControls(docId, f.kind, f.access.owns, p) : null
    p.main.append(asking, invite || el('p', { class: 'share-says' }, $t('Only {name} and people who can share can invite people or change access.', { name: f.owner?.name || $t('the owner') })), address, live, lines)
  }
  p.page('invites', $t('Invite links'), invites)
  p.page('kept', $t('Always available'), kept)
  // (Forms and queues are answered, not viewed, so there's no copying to stop.)
  const copies = !['form', 'requests'].includes(f.kind)
  p.page('safety', copies ? $t('Copying and history') : $t('Access history'), safety)
  const web = manage && linkable(f) ? webLinkPages(f, p, () => render()) : null

  const render = () => {
    const f = currentFile(docId)
    if (!f) { d.close(); return }
    p.title($t('Share “{title}”', { title: f.title || $t('Untitled') }))
    if (!folder) {
      asking.replaceChildren(...(manage && f.requests?.length ? [el('h3', {}, $t('Requests to join')), requestList(docId, f, f.access.owns)] : []))
      live.replaceChildren(...shareLists(docId, f))
      cp.getNetwork().then((n) => address.replaceChildren(...sayAddress(d, f, n.relaysOnly)))
      kept.replaceChildren(keptSection(f))
      safety.replaceChildren(...sharingSafety(docId, f))
    }
    drawLines(f)
  }
  // The other ways, a line each, once it's known how they stand.
  async function drawLines (f) {
    const [links, how] = await Promise.all([manage && !folder ? cp.links(docId).catch(() => []) : [], web?.refresh()])
    const on = links.filter((l) => !l.problem).length
    const keeps = (f.kept || []).map((k) => k.name)
    if (links.length) invites.replaceChildren(linksList(docId, links, render), el('div', { class: 'way-actions' }, el('button', { type: 'button', class: 'btn btn-quiet', onclick: () => resetLinks(docId) }, $t('Turn off all invite links…'))))
    const line = (page, label, says) => el('button', { type: 'button', class: 'share-line', 'data-line': page, onclick: () => p.show(page) }, el('span', {}, label), el('span', { class: 'share-stands' }, says), svg(icons.next))
    const had = d.contains(document.activeElement) && document.activeElement.dataset.line
    lines.replaceChildren(...[
      links.length ? line('invites', $t('Invite links'), $t('{on, plural, =0 {none on} other {# on}}', { on })) : null,
      web ? line('web', f.kind === 'form' ? $t('Answer in a browser') : $t('View in a browser'), how) : null,
      folder ? null : line('kept', $t('Always available'), keeps.length ? keeps.join(', ') : $t('While someone who has it is online')),
      f.access.managed && !folder ? line('safety', copies ? $t('Copying and history') : $t('Access history'), !copies ? '' : f.takeAllowed ? $t('Copying allowed') : $t('Copying not allowed')) : null
    ].filter(Boolean))
    if (had) lines.querySelector(`[data-line="${had}"]`)?.focus()
  }
  render()
  loadChecked().then(render)
  const off = [
    cp.onDriveChanged(() => setTimeout(() => { if (d.open && !d.querySelector('.share-live :is(select, input):focus, .kept select:focus')) render() }, 0)),
    cp.onWebLinks('changed', () => { if (d.open) drawLines(currentFile(docId) || f) })
  ]
  window.addEventListener('commonplace:share-changed', render)
  d.addEventListener('close', () => { for (const fn of off) fn(); window.removeEventListener('commonplace:share-changed', render) })
  p.open()
}

// Sharing something shows its people each other's network addresses, unless
// it goes through an always-on computer: said here, before there's a link to send.
function sayAddress (d, f, relaysOnly) {
  const go = (words, run) => el('button', { type: 'button', class: 'link-button', onclick: run }, words)
  if (!relaysOnly) return [$t('You’ll be able to see each other’s IP addresses.') + ' ', go($t('Hide my address…'), () => { d.close(); window.dispatchEvent(new CustomEvent('commonplace:settings', { detail: { page: 'network' } })) })]
  if (f.kept?.length) return [$t('This syncs through an always-on computer, so the people you share it with won’t see your IP address.')]
  return [$t('You connect only through always-on computers, and none of them keeps this file. People can receive it only on your local network.')]
}

function shareLists (docId, f) {
  const isOwner = f.access.owns
  const manage = manages(f)
  const out = []
  const list = el('ul', { class: 'people', 'aria-label': $t('People with access') })
  // (An always-on computer that's in it is under Kept online.)
  const boxes = new Set((f.kept || []).map((k) => k.server))
  const members = f.members.length ? f.members.filter((m) => !boxes.has(m.userId)) : (f.owner ? [{ userId: f.owner.userId, name: f.owner.name, role: 'owner' }] : [])
  for (const m of members) {
    const isMe = m.userId === state.me.userId
    const controls = el('div', { class: 'person-controls' })
    // Managers change everyone below them, owners and co-owners everyone.
    // Who has it through an organization is changed there.
    if (manage && !m.org && m.role !== 'owner' && (isOwner || !['manager', 'coowner'].includes(m.role))) {
      const select = el('select', { class: 'tool-select', 'aria-label': $t('Role for {name}', { name: m.name }), onchange: (e) => setRole(docId, m, e.target) },
        ...roleOptions(f.kind, m.role, isOwner))
      // The role is the one thing changed often; the rest is in a menu.
      const more = el('button', {
        type: 'button',
        class: 'btn btn-quiet btn-icon',
        'aria-label': $t('More for {name}', { name: m.name }),
        onclick: (e) => openMenu(e.currentTarget, [
          m.via ? null : { label: m.until ? $t('Change end date…') : $t('Set end date…'), onSelect: () => accessDialog(docId, m) },
          isOwner ? { label: $t('Transfer ownership…'), onSelect: () => transfer(docId, m) } : null,
          checkItem(docId, m),
          { label: $t('Replace with their new identity…'), onSelect: () => swapDialog(m, changed) },
          { sep: true },
          { label: $t('Remove…'), danger: true, onSelect: () => removePerson(docId, m) }
        ].filter(Boolean), { label: m.name })
      }, svg(icons.more))
      controls.append(select, more)
    } else {
      controls.append(el('span', { class: 'person-role' }, ROLE_LABEL[m.role] || m.role))
      if (!isMe) controls.append(el('button', { type: 'button', class: 'btn btn-quiet btn-icon', 'aria-label': $t('More for {name}', { name: m.name }), onclick: (e) => openMenu(e.currentTarget, [checkItem(docId, m)], { label: m.name }) }, svg(icons.more)))
    }
    list.append(el('li', { class: 'person' },
      el('span', { class: `presence-dot${m.online ? ' on' : ''}`, title: m.online ? $t('Online') : $t('Offline'), 'aria-hidden': 'true' }),
      el('span', { class: 'person-name' }, el('span', {}, isMe ? $t('{name} (you)', { name: m.name }) : m.name, isMe ? null : checkMark(m)),
        m.org && f.org && !isMe ? el('span', { class: 'person-note' }, $t('Through {name}', { name: f.org.name })) : null,
        m.pending ? el('span', { class: 'person-note' }, $t('Joining with a link')) : m.via ? el('span', { class: 'person-note' }, m.via.name ? $t('Through the shared folder “{name}”', { name: m.via.name }) : $t('Through a shared folder')) : null,
        manage && !isMe && m.role !== 'owner' ? samePerson(f, m) : null,
        m.until ? el('span', { class: 'person-note' }, $t('Until {when}{isHide, select, true {, then their copy is deleted} other {, then read-only}}', { when: when(m.until), isHide: m.after === 'hide' })) : null),
      controls))
  }
  out.push(el('h3', {}, $t('People with access')), list)
  if (f.org && manage) out.push(el('p', { class: 'fineprint-plain' }, $t('This folder belongs to {name}.', { name: f.org.name }) + ' ', state.orgs.find((o) => o.id === f.org.id)?.admin ? el('button', { type: 'button', class: 'link-button', onclick: (e) => { e.target.closest('dialog').close(); openOrg(f.org.id, 'folders') } }, $t('Change its members’ access')) : $t('Its admins manage its members’ access.')))
  if (f.role === 'owner' && f.guests?.length) out.push(el('h3', {}, $t('Guests, only while you’re online')), guestList(f.guests, f.kind))
  return out
}

// Whether viewers may copy, and the record of who had access.
function sharingSafety (docId, f) {
  const manage = manages(f)
  return [
    manage && !['form', 'requests'].includes(f.kind) ? option($t('Prevent copying'), $t('People who can only view or comment can’t copy, print or export. commonplace enforces this in the app. It can’t prevent photos of the screen.'), el('input', { type: 'checkbox', checked: f.takeAllowed ? null : '', 'aria-label': $t('Prevent copying'), onchange: (e) => act(() => cp.setTakeAllowed(docId, !e.target.checked)) })) : null,
    option($t('Access history'), $t('A signed record of who was given access, by whom and when.'), el('button', { type: 'button', class: 'btn', onclick: () => accessHistory(docId) }, $t('View…'))),
    manage ? el('p', { class: 'fineprint-plain' }, $t('When you remove someone or their access ends, they stop receiving changes and everyone else moves to a new key. commonplace can delete their copy if you choose, but not copies saved in other ways.')) : null
  ].filter(Boolean)
}

const changed = () => loadChecked().then(() => window.dispatchEvent(new Event('commonplace:share-changed')))
const checkItem = (docId, m) => ({ label: $t('Verify identity…'), onSelect: () => checkPerson(m, changed) })

// Two people here with one name: perhaps one person, who lost their
// identity and came back. Said once, beside the one that looks new: whoever
// is asking to join, or of two already in, the one who's here now.
function samePerson (f, p) {
  const other = namesake(f, p)
  const asks = (x) => Boolean(f.requests?.some((r) => r.userId === x.userId))
  if (!other || asks(other)) return null
  if (!asks(p) && (p.online === other.online ? p.userId > other.userId : !p.online)) return null
  return el('span', { class: 'person-note' }, $t('Another person here has the same name.') + ' ', el('button', { type: 'button', class: 'link-button', onclick: () => swapDialog(other, changed, p) }, $t('Is this their new identity?')))
}

// ---- invite links ------------------------------------------------------------

const EXPIRY = [['3600000', $t('1 hour')], ['86400000', $t('1 day')], ['604800000', $t('7 days')], ['2592000000', $t('30 days')], ['', $t('No limit')]]

// Choose a way to share, then copy the link. What the way stands for is on a
// page of its own, where changing anything makes it a way of your own.
function inviteControls (docId, kind, owner, pages) {
  let ways = waysFor(kind, owner)
  const select = (label, options) => el('select', { class: 'tool-select', 'aria-label': label }, ...options.map(([value, text]) => el('option', { value }, text)))
  const role = select($t('Access level'), rolesFor(kind, owner).map((r) => [r, ROLE_LABEL[r]]))
  const expiry = select($t('Link expires after'), EXPIRY)
  // Guests are let in by the owner's computers, so only the owner makes guest links.
  const access = select($t('Access lasts'), ACCESS.filter(([value]) => owner || value !== 'online'))
  const until = el('input', { type: 'datetime-local', class: 'tool-select', 'aria-label': $t('Access ends'), value: localInput(Date.now() + 7 * 864e5) })
  const after = select($t('When access ends'), AFTER)
  const once = el('input', { type: 'checkbox' })
  const ask = el('input', { type: 'checkbox' })
  const lock = el('input', { type: 'checkbox' })
  const password = el('input', { class: 'relay-input plain-input', placeholder: $t('At least 8 characters'), 'aria-label': $t('Link password'), autocomplete: 'off', spellcheck: 'false' })
  const note = el('input', { class: 'relay-input plain-input', placeholder: $t('A name to help you identify the link'), 'aria-label': $t('Link name'), maxlength: '80' })

  const options = () => ({ role: role.value, expiresIn: expiry.value, once: once.checked, ask: ask.checked, access: access.value, until: access.value === 'until' ? new Date(until.value).getTime() : null, after: after.value, note: note.value.trim(), password: lock.checked ? password.value : null })
  // The choices as a way keeps them: an end date is so many days from now.
  const set = () => ({ role: role.value, expiresIn: expiry.value, once: once.checked, ask: ask.checked, access: access.value, days: access.value === 'until' ? Math.max(1, Math.round((new Date(until.value).getTime() - Date.now()) / 864e5)) : null, after: after.value, lock: lock.checked })
  const fill = (x) => {
    role.value = x.role; expiry.value = x.expiresIn; once.checked = x.once; ask.checked = x.ask; access.value = x.access; after.value = x.after; lock.checked = x.lock
    if (x.days) until.value = localInput(Date.now() + x.days * 864e5)
  }

  const way = el('button', { type: 'button', class: 'tool-select way-pick', 'aria-haspopup': 'menu', onclick: () => openMenu(way, [
    ...ways.map((w) => ({ label: w.name, hint: w.says || summary(w.set), checked: w === now(), onSelect: () => choose(w) })),
    { sep: true },
    { label: $t('Customize…'), onSelect: () => pages.show('link') }
  ], { label: $t('Sharing options') }) })
  const says = el('p', { class: 'share-says', role: 'status' })
  const told = el('span', {})
  const accessRow = option($t('Access lasts'), $t('Access ends automatically on every computer.'), access, until, after)
  const noteRow = option($t('Link name'), $t('Only visible to you.'), note)
  const keep = el('button', { type: 'button', class: 'btn btn-quiet', onclick: keepThis }, $t('Save as preset…'))
  pages.page('link', $t('Link options'),
    option($t('Access level'), null, role),
    kind === 'folder' ? null : accessRow,
    option($t('Link expires after'), $t('People who already used it keep access.'), expiry),
    option($t('Single use'), $t('The link stops working after the first person joins.'), once),
    option($t('I approve each person'), $t('No one gets access until you approve them. You need to be online.'), ask),
    option($t('Password'), $t('The link doesn’t work without the password. Send it separately.'), lock, password),
    noteRow,
    el('div', { class: 'way-actions' }, el('button', { type: 'button', class: 'btn btn-primary', onclick: () => ready(copyLink)() }, $t('Copy link')), ['form', 'requests'].includes(kind) ? null : keep))

  const now = () => ways.find((w) => sameSet(w.set, set()))
  const draw = () => {
    const v = set()
    const on = now()
    until.hidden = v.access !== 'until'
    after.hidden = v.access === 'always'
    password.hidden = !v.lock
    noteRow.hidden = v.access === 'online' // (guests are listed by themselves)
    once.disabled = ask.disabled = v.access === 'online' // a guest link is for one person, let in by your computer
    keep.hidden = Boolean(on)
    way.replaceChildren(el('span', {}, on?.name || $t('Custom')), svg(icons.chevron))
    told.textContent = `${on?.says || `${roleSays(v.role)} ${accessSays(v)}`.trim()} ${linkSays(v)} ${kind === 'folder' ? `${$t('Everyone in this folder has access to every file in it.')} ` : ''}`
  }
  const choose = (w) => {
    fill(w.set)
    draw()
    rememberWay(kind, w.id)
    way.focus()
    if (w.set.lock) { pages.show('link'); password.focus() }
  }
  for (const c of [role, expiry, access, until, after, once, ask, lock]) c.addEventListener('change', () => { draw(); if (c === lock && lock.checked) password.focus() })
  async function keepThis () {
    const res = await dialog({ title: $t('Save as preset'), body: $t('Presets appear whenever you share. Manage them in Settings → Sharing.'), fields: [el('label', { class: 'field' }, $t('Name'), el('input', { name: 'name', maxlength: '30', placeholder: $t('Clients'), required: true }))], confirm: $t('Save'), validate: (d) => (d.name.trim() ? null : $t('Enter a name.')) })
    if (res?.action !== 'confirm') return
    const id = keepWay(res.data.name.trim(), set())
    ways = waysFor(kind, owner)
    rememberWay(kind, id)
    draw()
  }

  const start = ways.find((w) => w.id === lastWay(kind)) || ways[0]
  fill(start.set)
  draw()
  // (A password can't be typed while its field is out of sight.)
  const ready = (fn) => () => { const o = options(); if (notYet(o)) { pages.show('link'); (o.access === 'until' && !(o.until > Date.now()) ? until : password).focus(); toast(notYet(o)); return } fn(docId, o) }
  says.append(told, el('button', { type: 'button', class: 'link-button', onclick: () => pages.show('link') }, $t('Change…')))
  return el('div', { class: 'invite-box' },
    el('div', { class: 'invite-row' }, way,
      el('button', { type: 'button', class: 'btn btn-primary', onclick: ready(copyLink) }, $t('Copy link')),
      el('button', { type: 'button', class: 'btn', title: $t('Choose a contact and create an email with the link'), onclick: ready(mailLink) }, $t('Email…'))),
    says)
}

const roleSays = (r) => ({ manager: $t('Can edit, and can invite other people.'), editor: $t('Can edit.'), commenter: $t('Can view and comment.'), viewer: $t('Can view only.'), respondent: $t('Can fill in the form.') })[r] || ''
const accessSays = (v) => (v.access === 'online'
  ? $t('Only while you’re online: {isHide, select, true {their copy is deleted} other {their copy is read-only}} while you’re offline.', { isHide: v.after === 'hide' }) + ' '
  : v.access === 'until' ? $t('For {days, plural, one {# day} other {# days}}, then {isHide, select, true {their copy is deleted} other {they keep a read-only copy}}.', { days: v.days, isHide: v.after === 'hide' }) + ' ' : '')
const linkSays = (v) => {
  const how = EXPIRY.find(([value]) => value === v.expiresIn)
  const who = v.access === 'online' || v.once ? $t('one person') : v.ask ? $t('people you approve') : $t('anyone who has it')
  return $t('The link works for {who}{hasLock, select, true { with the password} other {}}{hasHow, select, true {, for {how}} other {, until you turn it off}}.', { who, hasLock: Boolean(v.lock), how: (how?.[0]) ? how[1] : '', hasHow: Boolean(how?.[0]) })
}

const ACCESS = [['always', $t('Until I remove them')], ['until', $t('Until a date')], ['online', $t('Only while I’m online')]]
const AFTER = [['keep', $t('Then they keep a read-only copy')], ['hide', $t('Then their copy is deleted')]]
// A time as a datetime-local value, in this computer's time zone.
const localInput = (ms) => { const d = new Date(ms); d.setMinutes(d.getMinutes() - d.getTimezoneOffset(), 0, 0); return d.toISOString().slice(0, 16) }

// What stops a link being made yet, or null.
const notYet = (o) => (o.access === 'until' && !(o.until > Date.now()) ? $t('Choose an end time in the future.') : o.password != null && o.password.length < 8 ? $t('Enter a link password of at least 8 characters, or clear the Password checkbox.') : null)

async function copyLink (docId, options) {
  const { role, expiresIn, once, ask, access, until, after, note } = options
  const password = options.password || ''
  try {
    await cp.copyInvite(docId, role, { expiresIn: Number(expiresIn) || null, once, ask, access, until, after, note, password })
    window.dispatchEvent(new Event('commonplace:share-changed'))
    const what = access === 'online' ? $t('Guest link copied. It works for one person, while you’re online.') : role === 'viewer' ? $t('View-only invite link copied.') : role === 'commenter' ? $t('Comment-only invite link copied.') : role === 'respondent' ? $t('Link copied.') : $t('Invite link copied.')
    toast(password ? $t('{what} Send the password separately.', { what }) : ask && access !== 'online' ? $t('{what} You’ll approve each person.', { what }) : what)
  } catch (err) { toast(cleanError(err)) }
}

// The invite, in an email to someone from your contacts: written in your
// own mail app, sent by you (commonplace sends no mail).
async function mailLink (docId, options) {
  const f = state.files.find((x) => x.docId === docId)
  const to = await pickContact({ title: $t('Email the invite to…'), body: $t('Opens a draft in your mail app. Nothing is sent until you send it.'), confirm: $t('Create email') })
  if (!to) return
  try {
    const invite = await cp.copyInvite(docId, options.role, { expiresIn: Number(options.expiresIn) || null, once: options.once, ask: options.ask, access: options.access, until: options.until, after: options.after, note: options.note || to.name || to.email, password: options.password || '' })
    if (!invite) throw new Error($t('The invite couldn’t be created.'))
    const title = f?.title || $t('a file')
    const hello = to.name ? $t('Hi {split},', { split: to.name.split(/\s+/)[0] }) : $t('Hi,')
    const body = `${hello}\n\n${$t('I’d like to share “{title}” with you in commonplace. Choose “Join with an invite” and paste this link:\n\n{invite}\n\n{hasLock, select, true {The link requires a password, which I’ll send separately.\n\n} other {}}commonplace is free and doesn’t require an account: {site}', { title, invite, hasLock: Boolean(options.password), site: 'https://github.com/HarvielArcilla/commonplace' })}\n\n${state.me?.name || ''}`.trim()
    cp.openLink(`mailto:${encodeURIComponent(to.email)}?subject=${encodeURIComponent($t('{title}, shared with you', { title }))}&body=${encodeURIComponent(body)}`)
    toast($t('Email to {name} opened. The invite link is also on your clipboard.', { name: to.name || to.email }))
  } catch (err) { toast(cleanError(err)) }
}

// People using guest links on this file.
function guestList (guests, kind) {
  return el('ul', { class: 'people', 'aria-label': $t('Guests') }, ...guests.map((g) => el('li', { class: 'person' },
    el('span', { class: `presence-dot${g.online ? ' on' : ''}`, 'aria-hidden': 'true' }),
    el('span', { class: 'person-name' }, g.guest?.name || $t('Unused guest link'),
      el('span', { class: 'person-note' }, $t('{ROLELABEL} · {isHide, select, true {copy deleted while you’re offline} other {read-only while you’re away}}', { ROLELABEL: ROLE_LABEL[g.role] || g.role, isHide: g.after === 'hide' }))),
    el('div', { class: 'person-controls' },
      el('button', { type: 'button', class: 'btn btn-quiet btn-danger', onclick: () => endGuest(g) }, g.guest ? $t('End access') : $t('Cancel link'))))))
}

async function endGuest (g) {
  const name = g.guest?.name
  if (name && !await confirmAction({ title: $t('End {name}’s access?', { name }), body: g.after === 'hide' ? $t('commonplace deletes {name}’s copy.', { name }) : $t('{name} keeps a read-only copy of the current version.', { name }), confirm: $t('End access') })) return
  if (await act(() => cp.endGuest(g.mirrorId))) toast(name ? $t('{name}’s access ended', { name }) : $t('Link canceled'))
}

// When a member's access ends, and what happens to their copy then.
async function accessDialog (docId, m) {
  const ends = el('select', { name: 'ends' }, el('option', { value: 'never', selected: !m.until || null }, $t('Never (until I remove them)')), el('option', { value: 'at', selected: Boolean(m.until) || null }, $t('At a date and time')))
  const at = el('input', { type: 'datetime-local', name: 'at', value: localInput(m.until || Date.now() + 7 * 864e5) })
  const after = el('select', { name: 'after' }, ...AFTER.map(([value, label]) => el('option', { value, selected: value === (m.after || 'keep') || null }, label)))
  const show = () => { at.hidden = after.hidden = ends.value !== 'at' }
  ends.addEventListener('change', show)
  show()
  const res = await dialog({
    title: $t('{name}’s access', { name: m.name }),
    fields: [
      el('label', { class: 'field' }, $t('Ends'), ends), at, el('label', { class: 'field' }, $t('Then'), after),
      el('p', { class: 'fineprint-plain' }, $t('All computers stop syncing with them at that time, and everyone else moves to a new key the next time you’re online.'))
    ],
    confirm: $t('Save'),
    validate: (d) => (d.ends === 'at' && !(new Date(d.at).getTime() > Date.now()) ? $t('Choose a time in the future, or remove them instead.') : null)
  })
  if (res?.action !== 'confirm') return
  const d = res.data
  if (await act(() => cp.setMemberAccess(docId, m.userId, d.ends === 'at' ? { until: new Date(d.at).getTime(), after: d.after } : { until: null }))) toast($t('Saved'))
}

function requestList (docId, f, owner) {
  const { requests, kind } = f
  return el('ul', { class: 'people', 'aria-label': $t('Requests to join') }, ...requests.map((r) => {
    const role = el('select', { class: 'tool-select', 'aria-label': $t('Role for {name}', { name: r.name }) }, ...roleOptions(kind, r.role, owner))
    return el('li', { class: 'person' },
      el('span', { class: 'presence-dot on', 'aria-hidden': 'true' }),
      el('span', { class: 'person-name' }, r.name, el('span', { class: 'person-note' }, $t('Requests to join')), samePerson(f, r)),
      el('div', { class: 'person-controls' }, role,
        el('button', { type: 'button', class: 'btn btn-primary', onclick: () => act(async () => { await cp.approveRequest(docId, r.userId, role.value); toast($t('{name} can now open the file', { name: r.name })) }) }, $t('Approve')),
        el('button', { type: 'button', class: 'btn btn-quiet btn-danger', onclick: () => act(() => cp.declineRequest(docId, r.userId)) }, $t('Decline'))))
  }))
}

async function act (fn) {
  try { await fn(); return true } catch (err) { toast(cleanError(err)); return false }
}

async function removePerson (docId, m) {
  const after = el('select', { name: 'after' }, ...AFTER.map(([value, label]) => el('option', { value, selected: value === 'keep' || null }, label.replace(/^Then t/, 'T'))))
  const res = await dialog({
    title: $t('Remove {name}?', { name: m.name }),
    body: $t('{name} stops receiving changes and can no longer edit. Everyone else moves to a new key automatically, and existing invite links stop working.', { name: m.name }),
    fields: [el('label', { class: 'field' }, $t('Their copy'), after)],
    confirm: $t('Remove'),
    danger: true
  })
  if (res?.action === 'confirm' && await act(() => cp.removeMember(docId, m.userId, { after: res.data.after }))) toast($t('{name} was removed', { name: m.name }))
}

// A co-owner is the one thing worth asking about: they can't be held to less.
async function setRole (docId, m, select) {
  const role = select.value
  if (role === 'coowner' && !await confirmAction({ title: $t('Make {name} a co-owner?', { name: m.name }), body: $t('{name} will have the same control as you, including becoming the owner and removing you. A co-owner can manage the file if you lose your computer and your recovery key, so choose someone you trust.', { name: m.name }), confirm: $t('Make co-owner'), danger: false })) { select.value = m.role; return }
  if (!await act(() => cp.setMemberRole(docId, m.userId, role))) select.value = m.role
}

async function transfer (docId, m) {
  const ok = await confirmAction({
    title: $t('Transfer ownership to {name}?', { name: m.name }),
    body: $t('{name} will be able to invite people, change roles and remove people, including you. You’ll become an editor. Only {name} can undo this.', { name: m.name }),
    confirm: $t('Transfer ownership')
  })
  if (ok) { await act(() => cp.transferOwnership(docId, m.userId)); toast($t('{name} is now the owner', { name: m.name })) }
}

async function resetLinks (docId) {
  const ok = await confirmAction({
    title: $t('Turn off all invite links?'),
    body: $t('All of your invite links stop working. People who already have access keep it. You can create a new link afterward.'),
    confirm: $t('Turn off links')
  })
  if (ok) { await act(() => cp.resetInvites(docId)); toast($t('All invite links turned off')) }
}

export async function setSyncMode (docId, mode) {
  await cp.setSyncMode(docId, mode)
  toast(mode === 'open' ? $t('This file now syncs only while it’s open') : $t('This file now syncs whenever commonplace is running'))
}

// ---- moving the Drive -----------------------------------------------------

// keep: link another computer (both keep the Drive and stay in sync).
// Otherwise move to it: this computer signs out once it has everything.
export async function moveOutDialog ({ keep = false } = {}) {
  const status = el('p', { class: 'move-status', role: 'status' }, $t('Creating a code…'))
  const codeBox = el('div', {})
  const d = el('dialog', { class: 'dialog dialog-wide' }, el('form', { method: 'dialog' },
    el('h2', {}, keep ? $t('Link another computer') : $t('Transfer your Drive to another computer')),
    el('p', {}, keep
      ? $t('The other computer receives your identity, folders and all files. After that, both stay in sync. Both computers must be online now.')
      : $t('Your identity, folders and all files move to the other computer. After it confirms that it has everything, this computer signs out and deletes its copies. Both computers must be online.')),
    el('ol', { class: 'move-steps' },
      el('li', {}, $t('On the other computer, install commonplace and open it.')),
      el('li', {}, $t('Choose “Transfer from another computer” and enter this code.')),
      el('li', {}, $t('Check that both computers show the same three words.'))),
    codeBox,
    el('p', { class: 'fineprint-plain' }, $t('The code works once and expires in 15 minutes. Nothing is sent until you confirm that the words match.')),
    status,
    el('div', { class: 'dialog-actions' }, el('button', { type: 'button', class: 'btn btn-quiet', 'data-role': 'close', onclick: () => d.close() }, $t('Cancel')))))
  document.body.append(d)
  let finished = false
  const done = (text) => { finished = true; status.textContent = text; const b = d.querySelector('[data-role="close"]'); b.textContent = $t('Done'); b.className = 'btn btn-primary' }
  const off = cp.onMoveStatus((s) => {
    if (s.phase === 'met') status.textContent = $t('Computer found. Compare the words.')
    else if (s.phase === 'gone') status.textContent = $t('Waiting for the other computer…')
    else if (s.phase === 'sending') status.textContent = $t('Sending your Drive…')
    else if (s.phase === 'confirmed') status.textContent = keep ? $t('The other computer has everything.') : $t('The other computer has everything. Signing out here…')
    else if (s.phase === 'linked') done($t('Done. Both computers now share your Drive.'))
    else if (s.phase === 'signed-out') done($t('Done. This computer is signed out.'))
    else if (s.phase === 'error') status.textContent = s.message
  })
  d.addEventListener('close', () => { off(); if (!finished) cp.cancelMove(); d.remove() })
  d.showModal()
  codeBox.replaceChildren(codeRow(await cp.startMove({ keep })))
  status.textContent = $t('Waiting for the other computer…')
}

export async function moveInDialog () {
  const res = await dialog({
    title: $t('Transfer your Drive'),
    body: $t('On your other computer, open Settings → Your computers, choose “Link another computer” or “Move to another computer”, and enter the code shown there. This computer must not contain any files yet.'),
    fields: [codeInput()],
    confirm: $t('Transfer'),
    validate: codeProblem
  })
  if (res?.action !== 'confirm') return
  const status = el('div', { role: 'status' }, el('p', {}, $t('Looking for your other computer…')))
  const d = el('dialog', { class: 'dialog' }, el('form', {}, el('h2', {}, $t('Transferring your Drive')), status))
  d.addEventListener('cancel', (e) => e.preventDefault())
  const say = (text) => status.replaceChildren(el('p', {}, text))
  const off = cp.onMoveStatus((s) => {
    if (s.phase === 'met') status.replaceChildren(el('p', {}, $t('{name} should show these words. If they match, confirm there.', { name: s.name || $t('Your other computer') })), wordsRow(s.words))
    else if (s.phase === 'receiving') say($t('Received {count, plural, one {# file} other {# files}}…', { count: s.count }))
    else if (s.phase === 'done') say($t('Transfer complete. Opening your Drive…'))
  })
  document.body.append(d)
  d.showModal()
  justLinked()
  try {
    const result = await cp.receiveMove(res.data.code)
    toast($t('{n, plural, one {# file} other {# files}} transferred', { n: result.count }))
  } catch (err) {
    toast(cleanError(err))
  } finally { off(); d.close(); d.remove() }
}

export { $ }

// ---- making a folder a shared one ----------------------------------------------------

// before(): what to do first, once it's agreed. Returns whether it was.
export async function shareFolder (f, { before = null } = {}) {
  const ok = await confirmAction({
    title: $t('Share “{name}”?', { name: f.name }),
    body: $t('This becomes a shared folder, including its subfolders. Everyone you invite gets all the files you own in it. Files owned by other people stay visible only to you.'),
    confirm: $t('Share folder'),
    danger: false
  })
  if (!ok) return false
  try {
    await before?.()
    const id = await cp.shareFolder(f.id)
    if (state.folderId === f.id) state.folderId = id
    await refreshLists()
    setTimeout(() => shareDialog(id), 50)
  } catch (err) { toast(cleanError(err)) }
  return true
}

// What's in the Drive now, without waiting to be told.
export async function refreshLists () {
  state.files = await cp.listFiles()
  state.folders = await cp.listFolders()
  window.dispatchEvent(new CustomEvent('commonplace:files'))
}
