// Sharing (who has access, with which role) and moving your Drive to
// another computer.

import { $, el, svg, ago, toast, dialog, confirmAction, cleanError, listNames, openMenu } from './ui.js'
import { icons } from './icons.js'
import { state, cp, when, editorRole, manages, ROLE_LABEL } from './state.js'
import { pickContact } from './people.js'
import { waysFor, sameSet, keepWay, lastWay, rememberWay } from './share-ways.js'
import { swapDialog, namesake } from './swap-view.js'
import { openOrg } from './orgs-view.js'
import { linksSection, checkMark, checkPerson, accessHistory, loadChecked } from './access-view.js'

// The roles someone can be given in a file: forms are answered, and queues
// asked, not viewed.
// Only its owners let people share. A link never makes a co-owner.
const rolesFor = (kind, owner = false, member = false) => [...(owner && member ? ['coowner'] : []), ...(owner ? ['manager'] : []), ...(['form', 'requests'].includes(kind) ? ['respondent', 'editor'] : ['editor', 'commenter', 'viewer'])]
const roleOptions = (kind, selected, owner) => rolesFor(kind, owner, true).map((r) => el('option', { value: r, selected: r === selected || null }, ROLE_LABEL[r]))

function currentFile (docId) {
  return state.files.find((f) => f.docId === docId)
}

// ---- share dialog ---------------------------------------------------------

// The invite controls are built once; the lists below them re-render as
// people come and go (skipped while one of their menus is in use).
export function shareDialog (docId) {
  const f = currentFile(docId)
  if (!f) return
  // Who has a file in a shared folder is who's in the folder.
  if (f.inSpace) return spaceNote(f)
  const live = el('div', { class: 'share-live' })
  const address = el('p', { class: 'fineprint-plain share-address' })
  const more = el('details', { class: 'share-more' }, el('summary', {}, 'Links, history and safety'), el('div', {}))
  const title = el('h2', {})
  const d = el('dialog', { class: 'dialog dialog-wide share' }, el('form', { method: 'dialog' },
    title,
    f.kind === 'folder' ? el('p', { class: 'share-folder-note' }, 'Everyone in this folder has every file in it.') : null,
    el('div', { class: 'share-body' },
      manages(f) ? inviteControls(docId, f.kind, f.access.owns) : el('p', {}, `Only ${f.owner?.name || 'the owner'} and people who can share can invite people or change access.`),
      address, live, more),
    el('div', { class: 'dialog-actions' }, el('button', { class: 'btn btn-primary', value: 'done' }, 'Done'))))
  const render = () => {
    const f = currentFile(docId)
    if (!f) { d.close(); return }
    title.textContent = `Share “${f.title || 'Untitled'}”`
    live.replaceChildren(...shareLists(docId, f))
    cp.getNetwork().then((n) => address.replaceChildren(...sayAddress(d, f, n.relaysOnly)))
    more.lastChild.replaceChildren(...shareMore(docId, f))
  }
  render()
  loadChecked().then(render)
  document.body.append(d)
  const off = cp.onDriveChanged(() => setTimeout(() => { if (d.open && !d.querySelector('.share-live :is(select, input):focus, .share-more :is(select, input):focus')) render() }, 0))
  window.addEventListener('commonplace:share-changed', render)
  d.addEventListener('close', () => { off(); window.removeEventListener('commonplace:share-changed', render); d.remove() })
  d.showModal()
}

// Sharing something shows its people each other's network addresses, unless
// it goes through a relay: said here, before there's a link to send.
function sayAddress (d, f, relaysOnly) {
  const go = (words, run) => el('button', { type: 'button', class: 'link-button', onclick: run }, words)
  const relay = () => { const more = d.querySelector('.share-more'); more.open = true; more.querySelector('.relay-input[aria-label="Relay address"]')?.focus() }
  if (!relaysOnly) return ['You connect to each other directly, so you’ll each be able to see the other’s IP address, which says roughly where you are. ', go('Hide mine…', () => { d.close(); window.dispatchEvent(new CustomEvent('commonplace:settings', { detail: { page: 'network' } })) })]
  if (f.sync.relays?.length) return ['This goes through a relay, so the people you share it with won’t see your IP address.']
  return ['You only connect through relays, and this has none, so nobody gets it unless they’re on your own network. ', go('Add a relay…', relay)]
}

async function spaceNote (f) {
  const name = state.folders.find((x) => x.id === f.folderId)?.name || 'Shared folder'
  const res = await dialog({
    title: `Share “${f.title || 'Untitled'}”`,
    body: el('p', {}, `Everyone in the shared folder “${name}” has this file. To share it with more people, share the folder, or move the file out and share it on its own.`),
    extraActions: [{ label: 'Share the folder…', value: 'folder' }],
    confirm: 'Done'
  })
  if (res?.action === 'folder') shareDialog(f.folderId)
}

function shareLists (docId, f) {
  const isOwner = f.access.owns
  const manage = manages(f)
  const out = []
  if (manage && f.requests?.length) out.push(el('h3', {}, 'Asking to join'), requestList(docId, f, isOwner))
  const list = el('ul', { class: 'people', 'aria-label': 'People with access' })
  const members = f.members.length ? f.members : (f.owner ? [{ userId: f.owner.userId, name: f.owner.name, role: 'owner' }] : [])
  for (const m of members) {
    const isMe = m.userId === state.me.userId
    const controls = el('div', { class: 'person-controls' })
    // Managers change everyone below them, owners and co-owners everyone.
    // Who has it through an organization is changed there.
    if (manage && !m.org && m.role !== 'owner' && (isOwner || !['manager', 'coowner'].includes(m.role))) {
      const select = el('select', { class: 'tool-select', 'aria-label': `Role for ${m.name}`, onchange: (e) => setRole(docId, m, e.target) },
        ...roleOptions(f.kind, m.role, isOwner))
      // The role is the one thing changed often; the rest is in a menu.
      const more = el('button', {
        type: 'button',
        class: 'btn btn-quiet btn-icon',
        'aria-label': `More for ${m.name}`,
        onclick: (e) => openMenu(e.currentTarget, [
          m.via ? null : { label: m.until ? 'Change when access ends…' : 'Set when access ends…', onSelect: () => accessDialog(docId, m) },
          isOwner ? { label: 'Make owner…', onSelect: () => transfer(docId, m) } : null,
          checkItem(docId, m),
          { label: 'They have a new identity…', onSelect: () => swapDialog(m, changed) },
          { sep: true },
          { label: 'Remove…', danger: true, onSelect: () => removePerson(docId, m) }
        ].filter(Boolean), { label: m.name })
      }, svg(icons.more))
      controls.append(select, more)
    } else {
      controls.append(el('span', { class: 'person-role' }, ROLE_LABEL[m.role] || m.role))
      if (!isMe) controls.append(el('button', { type: 'button', class: 'btn btn-quiet btn-icon', 'aria-label': `More for ${m.name}`, onclick: (e) => openMenu(e.currentTarget, [checkItem(docId, m)], { label: m.name }) }, svg(icons.more)))
    }
    list.append(el('li', { class: 'person' },
      el('span', { class: `presence-dot${m.online ? ' on' : ''}`, title: m.online ? 'Online' : 'Offline', 'aria-hidden': 'true' }),
      el('span', { class: 'person-name' }, el('span', {}, isMe ? `${m.name} (you)` : m.name, isMe ? null : checkMark(m)),
        m.org && f.org && !isMe ? el('span', { class: 'person-note' }, `Through ${f.org.name}`) : null,
        m.pending ? el('span', { class: 'person-note' }, 'Joining with a link') : m.via ? el('span', { class: 'person-note' }, m.via.name ? `Through the shared folder “${m.via.name}”` : 'Through a shared folder') : null,
        manage && !isMe && m.role !== 'owner' ? samePerson(f, m) : null,
        m.until ? el('span', { class: 'person-note' }, `Until ${when(m.until)}${m.after === 'hide' ? ', then their copy is removed' : ', then read-only'}`) : null),
      controls))
  }
  out.push(el('h3', {}, 'People with access'), list)
  if (f.org && manage) out.push(el('p', { class: 'fineprint-plain' }, `This folder belongs to ${f.org.name}. `, state.orgs.find((o) => o.id === f.org.id)?.admin ? el('button', { type: 'button', class: 'link-button', onclick: (e) => { e.target.closest('dialog').close(); openOrg(f.org.id, 'folders') } }, 'Change what its people get') : 'Its admins decide what its people get.'))
  if (f.role === 'owner' && f.guests?.length) out.push(el('h3', {}, 'Guests, only while you’re online'), guestList(f.guests, f.kind))
  return out
}

// What's wanted now and then: the links made so far, the relay, whether
// viewers may copy, and the record of who had access.
function shareMore (docId, f) {
  const manage = manages(f)
  const out = []
  if (manage) out.push(linksSection(docId, () => window.dispatchEvent(new Event('commonplace:share-changed'))))
  out.push(...relaySection(docId, f))
  if (f.access.managed) {
    const others = manage && !['form', 'requests'].includes(f.kind)
    out.push(el('div', { class: 'share-footer' },
      others ? el('label', { class: 'check', title: 'commonplace holds them to it. It can’t stop someone taking a picture of their screen.' }, el('input', { type: 'checkbox', checked: f.takeAllowed ? null : '', onchange: (e) => act(() => cp.setTakeAllowed(docId, !e.target.checked)) }), 'People who can only view or comment can’t copy, print or export') : null,
      el('button', { type: 'button', class: 'btn btn-quiet', onclick: () => accessHistory(docId) }, 'Who’s had access…'),
      manage ? el('button', { type: 'button', class: 'btn btn-quiet', onclick: () => resetLinks(docId) }, 'Stop all invite links…') : null,
      manage ? el('span', { class: 'fineprint-plain' }, 'Removing someone, or their access ending, stops sending them changes and moves everyone else to a new key. commonplace can remove their copy if you choose, but can’t stop someone who saved it another way.') : null))
  }
  return out
}

const changed = () => loadChecked().then(() => window.dispatchEvent(new Event('commonplace:share-changed')))
const checkItem = (docId, m) => ({ label: 'Check it’s really them…', onSelect: () => checkPerson(m, changed) })

// Two people here with one name: perhaps one person, who lost their
// identity and came back. Said once, beside the one that looks new: whoever
// is asking to join, or of two already in, the one who's here now.
function samePerson (f, p) {
  const other = namesake(f, p)
  const asks = (x) => Boolean(f.requests?.some((r) => r.userId === x.userId))
  if (!other || asks(other)) return null
  if (!asks(p) && (p.online === other.online ? p.userId > other.userId : !p.online)) return null
  return el('span', { class: 'person-note' }, 'Same name as someone else here. ', el('button', { type: 'button', class: 'link-button', onclick: () => swapDialog(other, changed, p) }, 'Is it their new identity?'))
}

// ---- always-on relays ---------------------------------------------------------

export function relayStatus (h) {
  return h.online ? 'Connected' : h.lastSyncedAt ? `Last reached ${ago(h.lastSyncedAt)}` : 'Not reached yet'
}

function relaySection (docId, f) {
  const writable = editorRole(f.role)
  const relays = f.sync.relays || []
  if (!writable && !relays.length) return []
  const list = el('ul', { class: 'people', 'aria-label': 'Always-on relays' }, ...relays.map((h) => el('li', { class: 'person' },
    el('span', { class: `presence-dot${h.online ? ' on' : ''}`, 'aria-hidden': 'true' }),
    el('span', { class: 'person-name' }, el('code', { class: 'relay-key', title: h.address }, `${h.address.slice(0, 18)}…`), el('span', { class: 'person-note' }, relayStatus(h))),
    writable ? el('button', { type: 'button', class: 'btn btn-quiet btn-danger', onclick: () => act(() => cp.removeRelay(docId, h.key)) }, 'Remove') : null)))
  const input = el('input', { class: 'relay-input', placeholder: 'Paste a relay address (cpr1.…)', 'aria-label': 'Relay address', spellcheck: 'false' })
  const add = async () => {
    try { await cp.addRelay(docId, input.value); input.value = ''; toast('Relay added. It keeps an encrypted copy from now on.') } catch (err) { toast(cleanError(err)) }
  }
  input.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); add() } })
  return [
    el('h3', {}, 'Always-on relay'),
    el('p', { class: 'fineprint-plain' }, 'A computer that stays on and keeps an encrypted copy it can\u2019t read, so this file syncs even when nobody else who has it is online. Anyone can run one; see the README.'),
    relays.length ? list : null,
    writable ? el('div', { class: 'invite-row' }, input, el('button', { type: 'button', class: 'btn', onclick: add }, 'Add relay')) : null
  ].filter(Boolean)
}

// ---- invite links ------------------------------------------------------------

const EXPIRY = [['3600000', '1 hour'], ['86400000', '1 day'], ['604800000', '7 days'], ['2592000000', '30 days'], ['', 'As long as I like']]

// Choose a way to share, then copy the link. What the way stands for is
// under More options, where changing anything makes it a way of your own.
function inviteControls (docId, kind, owner) {
  let ways = waysFor(kind, owner)
  const select = (label, options) => el('select', { class: 'tool-select', 'aria-label': label }, ...options.map(([value, text]) => el('option', { value }, text)))
  const role = select('What they can do', rolesFor(kind, owner).map((r) => [r, ROLE_LABEL[r]]))
  const expiry = select('How long the link works', EXPIRY)
  // Guests are let in by the owner's computers, so only the owner makes guest links.
  const access = select('How long they keep access', ACCESS.filter(([value]) => owner || value !== 'online'))
  const until = el('input', { type: 'datetime-local', class: 'tool-select', 'aria-label': 'Access ends', value: localInput(Date.now() + 7 * 864e5) })
  const after = select('When access ends', AFTER)
  const once = el('input', { type: 'checkbox' })
  const ask = el('input', { type: 'checkbox' })
  const lock = el('input', { type: 'checkbox' })
  const password = el('input', { class: 'relay-input plain-input', placeholder: 'At least 8 characters', 'aria-label': 'The link’s password', autocomplete: 'off', spellcheck: 'false' })
  const note = el('input', { class: 'relay-input plain-input', placeholder: 'A name, so you can tell your links apart', 'aria-label': 'Who the link is for', maxlength: '80' })

  const options = () => ({ role: role.value, expiresIn: expiry.value, once: once.checked, ask: ask.checked, access: access.value, until: access.value === 'until' ? new Date(until.value).getTime() : null, after: after.value, note: note.value.trim(), password: lock.checked ? password.value : null })
  // The choices as a way keeps them: an end date is so many days from now.
  const set = () => ({ role: role.value, expiresIn: expiry.value, once: once.checked, ask: ask.checked, access: access.value, days: access.value === 'until' ? Math.max(1, Math.round((new Date(until.value).getTime() - Date.now()) / 864e5)) : null, after: after.value, lock: lock.checked })
  const fill = (x) => {
    role.value = x.role; expiry.value = x.expiresIn; once.checked = x.once; ask.checked = x.ask; access.value = x.access; after.value = x.after; lock.checked = x.lock
    if (x.days) until.value = localInput(Date.now() + x.days * 864e5)
  }

  const cards = el('div', { class: 'ways', role: 'radiogroup', 'aria-label': 'How to share it' })
  const says = el('p', { class: 'way-says', role: 'status' })
  const row = (label, hint, ...controls) => el('div', { class: 'option' }, el('div', { class: 'option-label' }, label, hint ? el('span', { class: 'person-note' }, hint) : null), el('div', { class: 'option-control' }, ...controls))
  const accessRow = row('They keep access', 'A date ends it by itself, on every computer.', access, until, after)
  const noteRow = row('Who it’s for', 'Only you see this.', note)
  const keep = el('button', { type: 'button', class: 'btn btn-quiet', onclick: keepThis }, 'Keep these choices…')
  const more = el('details', { class: 'way-options' }, el('summary', {}, 'More options'),
    row('They can', null, role),
    row('The link works for', 'People who used it stay in after that.', expiry),
    kind === 'folder' ? null : accessRow,
    row('One person only', 'The first person you let in uses it up.', once),
    row('I approve each person', 'Nobody gets anything until you say yes. You need to be online.', ask),
    row('Password', 'The link is useless without it. Send it another way.', lock, password),
    noteRow,
    ['form', 'requests'].includes(kind) ? null : el('div', { class: 'computer-actions' }, keep))

  const draw = () => {
    const v = set()
    const on = ways.find((w) => sameSet(w.set, v))
    until.hidden = v.access !== 'until'
    after.hidden = v.access === 'always'
    password.hidden = !v.lock
    noteRow.hidden = v.access === 'online' // (guests are listed by themselves)
    once.disabled = ask.disabled = v.access === 'online' // a guest link is for one person, let in by your computer
    keep.hidden = Boolean(on)
    cards.replaceChildren(...ways.map((w) => el('button', { type: 'button', class: 'way', role: 'radio', 'aria-checked': String(w === on), tabindex: w === on || (!on && w === ways[0]) ? '0' : '-1', 'data-way': w.id, onclick: () => choose(w) }, w.name)))
    says.textContent = on?.says ? `${on.says} ${linkSays(v)}` : `${roleSays(v.role)} ${accessSays(v)}${linkSays(v)}`
    return on
  }
  const choose = (w, focus = true) => {
    fill(w.set)
    draw()
    rememberWay(kind, w.id)
    if (focus) cards.querySelector('[aria-checked="true"]')?.focus()
    if (w.set.lock) { more.open = true; password.focus() }
  }
  cards.addEventListener('keydown', (e) => {
    const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key]
    if (!step) return
    e.preventDefault()
    const at = ways.findIndex((w) => w.id === e.target.dataset.way)
    choose(ways[(at + step + ways.length) % ways.length])
  })
  for (const c of [role, expiry, access, until, after, once, ask, lock]) c.addEventListener('change', () => { draw(); if (c === lock && lock.checked) password.focus() })
  async function keepThis () {
    const res = await dialog({ title: 'Keep these choices', body: 'They’re offered beside the others whenever you share. Settings → Sharing lists yours.', fields: [el('label', { class: 'field' }, 'Name', el('input', { name: 'name', maxlength: '30', placeholder: 'Clients', required: true }))], confirm: 'Keep', validate: (d) => (d.name.trim() ? null : 'Give it a name.') })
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
  const ready = (fn) => () => { const o = options(); if (notYet(o)) { more.open = true; toast(notYet(o)); return } fn(docId, o) }
  return el('div', { class: 'invite-box' }, cards, says,
    el('div', { class: 'way-actions' },
      el('button', { type: 'button', class: 'btn btn-primary invite-copy', onclick: ready(copyLink) }, 'Copy link'),
      el('button', { type: 'button', class: 'btn invite-mail', title: 'Pick someone from your contacts, and write them an email with the link', onclick: ready(mailLink) }, 'Email it…')),
    more)
}

const roleSays = (r) => ({ manager: 'They can change it, and let other people in.', editor: 'They can change it.', commenter: 'They can read it and comment.', viewer: 'They can read it, and nothing else.', respondent: 'They can fill it in.' })[r] || ''
const accessSays = (v) => (v.access === 'online'
  ? `Only while you’re online: ${v.after === 'hide' ? 'their copy is removed' : 'their copy is read-only'} while you’re away. `
  : v.access === 'until' ? `For ${v.days} day${v.days === 1 ? '' : 's'}, and then ${v.after === 'hide' ? 'their copy is removed' : 'they keep a read-only copy'}. ` : '')
const linkSays = (v) => {
  const how = EXPIRY.find(([value]) => value === v.expiresIn)
  const who = v.access === 'online' || v.once ? 'one person' : v.ask ? 'whoever you approve' : 'anyone who has it'
  return `The link works for ${who}${v.lock ? ' and the password' : ''}${how?.[0] ? `, for ${how[1]}` : ', until you stop it'}.`
}

const ACCESS = [['always', 'Until I remove them'], ['until', 'Until a date'], ['online', 'Only while I’m online']]
const AFTER = [['keep', 'Then they keep a read-only copy'], ['hide', 'Then their copy is removed']]
// A time as a datetime-local value, in this computer's time zone.
const localInput = (ms) => { const d = new Date(ms); d.setMinutes(d.getMinutes() - d.getTimezoneOffset(), 0, 0); return d.toISOString().slice(0, 16) }

// What stops a link being made yet, or null.
const notYet = (o) => (o.access === 'until' && !(o.until > Date.now()) ? 'Choose when their access ends, later than now.' : o.password != null && o.password.length < 8 ? 'Give the link a password of at least 8 characters, or untick Password.' : null)

async function copyLink (docId, options) {
  const { role, expiresIn, once, ask, access, until, after, note } = options
  const password = options.password || ''
  try {
    await cp.copyInvite(docId, role, { expiresIn: Number(expiresIn) || null, once, ask, access, until, after, note, password })
    window.dispatchEvent(new Event('commonplace:share-changed'))
    const what = access === 'online' ? 'Guest link copied. It works for one person, while you’re online.' : role === 'viewer' ? 'View-only invite link copied.' : role === 'commenter' ? 'Invite link to comment copied.' : role === 'respondent' ? 'Link copied.' : 'Invite link copied.'
    toast(password ? `${what} Send the password another way.` : ask && access !== 'online' ? `${what} You\u2019ll approve each person.` : what)
  } catch (err) { toast(cleanError(err)) }
}

// The invite, in an email to someone from your contacts: written in your
// own mail app, sent by you (commonplace sends no mail).
async function mailLink (docId, options) {
  const f = state.files.find((x) => x.docId === docId)
  const to = await pickContact({ title: 'Email the invite to…', body: 'Your mail app opens with the invite written out. Nothing is sent until you send it.', confirm: 'Write the email' })
  if (!to) return
  try {
    const invite = await cp.copyInvite(docId, options.role, { expiresIn: Number(options.expiresIn) || null, once: options.once, ask: options.ask, access: options.access, until: options.until, after: options.after, note: options.note || to.name || to.email, password: options.password || '' })
    if (!invite) throw new Error('That invite couldn’t be made.')
    const title = f?.title || 'a file'
    const hello = to.name ? `Hi ${to.name.split(/\s+/)[0]},` : 'Hi,'
    const body = `${hello}\n\nI’d like to share “${title}” with you in commonplace. In commonplace, choose Join with invite and paste this:\n\n${invite}\n\n${options.password ? 'It asks for a password, which I’ll send you another way.\n\n' : ''}commonplace is free, with no account to make: https://github.com/HarvielArcilla/commonplace\n\n${state.me?.name || ''}`.trim()
    cp.openLink(`mailto:${encodeURIComponent(to.email)}?subject=${encodeURIComponent(`${title}, shared with you`)}&body=${encodeURIComponent(body)}`)
    toast(`Opened an email to ${to.name || to.email}. The invite is copied too.`)
  } catch (err) { toast(cleanError(err)) }
}

// People using guest links on this file.
function guestList (guests, kind) {
  return el('ul', { class: 'people', 'aria-label': 'Guests' }, ...guests.map((g) => el('li', { class: 'person' },
    el('span', { class: `presence-dot${g.online ? ' on' : ''}`, 'aria-hidden': 'true' }),
    el('span', { class: 'person-name' }, g.guest?.name || 'A guest link nobody has used yet',
      el('span', { class: 'person-note' }, `${ROLE_LABEL[g.role] || g.role} · ${g.after === 'hide' ? 'copy removed while you’re away' : 'read-only while you’re away'}`)),
    el('div', { class: 'person-controls' },
      el('button', { type: 'button', class: 'btn btn-quiet btn-danger', onclick: () => endGuest(g) }, g.guest ? 'End access' : 'Cancel link')))))
}

async function endGuest (g) {
  const name = g.guest?.name
  if (name && !await confirmAction({ title: `End ${name}’s access?`, body: g.after === 'hide' ? `${name}’s copy is removed by commonplace.` : `${name} keeps a read-only copy as it is now.`, confirm: 'End access' })) return
  if (await act(() => cp.endGuest(g.mirrorId))) toast(name ? `${name}’s access ended` : 'Link cancelled')
}

// When a member's access ends, and what happens to their copy then.
async function accessDialog (docId, m) {
  const ends = el('select', { name: 'ends' }, el('option', { value: 'never', selected: !m.until || null }, 'Never (until I remove them)'), el('option', { value: 'at', selected: Boolean(m.until) || null }, 'At a date and time'))
  const at = el('input', { type: 'datetime-local', name: 'at', value: localInput(m.until || Date.now() + 7 * 864e5) })
  const after = el('select', { name: 'after' }, ...AFTER.map(([value, label]) => el('option', { value, selected: value === (m.after || 'keep') || null }, label)))
  const show = () => { at.hidden = after.hidden = ends.value !== 'at' }
  ends.addEventListener('change', show)
  show()
  const res = await dialog({
    title: `${m.name}’s access`,
    fields: [
      el('label', { class: 'field' }, 'Ends', ends), at, el('label', { class: 'field' }, 'Then', after),
      el('p', { class: 'fineprint-plain' }, 'Every computer stops syncing with them at that moment, and the next time you’re online everyone else moves to a new key.')
    ],
    confirm: 'Save',
    validate: (d) => (d.ends === 'at' && !(new Date(d.at).getTime() > Date.now()) ? 'Choose a time later than now, or remove them instead.' : null)
  })
  if (res?.action !== 'confirm') return
  const d = res.data
  if (await act(() => cp.setMemberAccess(docId, m.userId, d.ends === 'at' ? { until: new Date(d.at).getTime(), after: d.after } : { until: null }))) toast('Saved')
}

function requestList (docId, f, owner) {
  const { requests, kind } = f
  return el('ul', { class: 'people', 'aria-label': 'People asking to join' }, ...requests.map((r) => {
    const role = el('select', { class: 'tool-select', 'aria-label': `Role for ${r.name}` }, ...roleOptions(kind, r.role, owner))
    return el('li', { class: 'person' },
      el('span', { class: 'presence-dot on', 'aria-hidden': 'true' }),
      el('span', { class: 'person-name' }, r.name, el('span', { class: 'person-note' }, 'Asking to join'), samePerson(f, r)),
      el('div', { class: 'person-controls' }, role,
        el('button', { type: 'button', class: 'btn btn-primary', onclick: () => act(async () => { await cp.approveRequest(docId, r.userId, role.value); toast(`${r.name} can now open the file`) }) }, 'Let in'),
        el('button', { type: 'button', class: 'btn btn-quiet btn-danger', onclick: () => act(() => cp.declineRequest(docId, r.userId)) }, 'Decline')))
  }))
}

async function act (fn) {
  try { await fn(); return true } catch (err) { toast(cleanError(err)); return false }
}

async function removePerson (docId, m) {
  const after = el('select', { name: 'after' }, ...AFTER.map(([value, label]) => el('option', { value, selected: value === 'keep' || null }, label.replace(/^Then t/, 'T'))))
  const res = await dialog({
    title: `Remove ${m.name}?`,
    body: `${m.name} stops receiving changes and can no longer edit. Everyone else moves to a new key automatically, and existing invite links stop working.`,
    fields: [el('label', { class: 'field' }, 'Their copy', after)],
    confirm: 'Remove',
    danger: true
  })
  if (res?.action === 'confirm' && await act(() => cp.removeMember(docId, m.userId, { after: res.data.after }))) toast(`${m.name} was removed`)
}

// A co-owner is the one thing worth asking about: they can't be held to less.
async function setRole (docId, m, select) {
  const role = select.value
  if (role === 'coowner' && !await confirmAction({ title: `Make ${m.name} a co-owner?`, body: `${m.name} will be able to do everything you can, including making themselves the owner and removing you. It keeps the file going if you ever lose your computer and your recovery key. Choose someone you’d trust with it.`, confirm: 'Make co-owner', danger: false })) { select.value = m.role; return }
  if (!await act(() => cp.setMemberRole(docId, m.userId, role))) select.value = m.role
}

async function transfer (docId, m) {
  const ok = await confirmAction({
    title: `Make ${m.name} the owner?`,
    body: `${m.name} will be able to invite people, change roles and remove people, including you. You’ll stay on as an editor. This can only be undone by ${m.name}.`,
    confirm: 'Make owner'
  })
  if (ok) { await act(() => cp.transferOwnership(docId, m.userId)); toast(`${m.name} now owns this file`) }
}

async function resetLinks (docId) {
  const ok = await confirmAction({
    title: 'Stop all invite links?',
    body: 'Every invite link you’ve shared stops working. People already in the list keep their access. You can copy a new link afterwards.',
    confirm: 'Stop links'
  })
  if (ok) { await act(() => cp.resetInvites(docId)); toast('Old invite links no longer work') }
}

export async function setSyncMode (docId, mode) {
  await cp.setSyncMode(docId, mode)
  toast(mode === 'open' ? 'This file now syncs only while it’s open' : 'This file now syncs whenever commonplace is running')
}

// ---- moving the Drive -----------------------------------------------------

// keep: link another computer (both keep the Drive and stay in sync).
// Otherwise move to it: this computer signs out once it has everything.
export async function moveOutDialog ({ keep = false } = {}) {
  const status = el('p', { class: 'move-status', role: 'status' }, 'Getting a code…')
  const codeBox = el('code', { class: 'move-code' }, '…')
  const copy = el('button', { type: 'button', class: 'btn', disabled: true }, 'Copy code')
  const d = el('dialog', { class: 'dialog dialog-wide' }, el('form', { method: 'dialog' },
    el('h2', {}, keep ? 'Link another computer' : 'Move your Drive to another computer'),
    el('p', {}, keep
      ? 'The other computer gets your identity, folders and every file, and from then on both stay in sync, including files you add or remove. Both computers need to be online now.'
      : 'Your identity, folders and every file move to the other computer. When it confirms it has everything, this computer signs out and deletes its copies. Both computers need to be online.'),
    el('ol', { class: 'move-steps' },
      el('li', {}, 'On the other computer, install commonplace and open it.'),
      el('li', {}, 'Choose “Bring my Drive here” and paste this code.')),
    el('div', { class: 'move-code-row' }, codeBox, copy),
    el('p', { class: 'fineprint-plain' }, 'Anyone with this code can take your Drive while this window is open. Only paste it on your own computer. It expires in 15 minutes.'),
    status,
    el('div', { class: 'dialog-actions' }, el('button', { type: 'button', class: 'btn btn-quiet', 'data-role': 'close', onclick: () => d.close() }, 'Cancel'))))
  document.body.append(d)
  let finished = false
  const done = (text) => { finished = true; status.textContent = text; const b = d.querySelector('[data-role="close"]'); b.textContent = 'Done'; b.className = 'btn btn-primary' }
  const off = cp.onMoveStatus((s) => {
    if (s.phase === 'connected') status.textContent = 'Connected to the other computer.'
    else if (s.phase === 'sending') status.textContent = 'Sending your Drive…'
    else if (s.phase === 'confirmed') status.textContent = keep ? 'The other computer has everything.' : 'The other computer has everything. Signing out here…'
    else if (s.phase === 'linked') done('Done. Both computers now share your Drive.')
    else if (s.phase === 'signed-out') done('Done. This computer is signed out.')
    else if (s.phase === 'error') status.textContent = s.message
  })
  d.addEventListener('close', () => { off(); if (!finished) cp.cancelMove(); d.remove() })
  d.showModal()
  const code = await cp.startMove({ keep })
  codeBox.textContent = code
  copy.disabled = false
  copy.onclick = async () => { await cp.copyText(code); toast('Code copied') }
  status.textContent = 'Waiting for the other computer…'
}

export async function moveInDialog () {
  const input = el('textarea', { name: 'code', rows: '2', placeholder: 'cpmove1.…', spellcheck: 'false' })
  const status = el('p', { class: 'move-status', role: 'status' })
  const off = cp.onMoveStatus((s) => {
    if (s.phase === 'connected') status.textContent = 'Connected. Receiving your Drive…'
    else if (s.phase === 'receiving') status.textContent = `Received ${s.count} file${s.count === 1 ? '' : 's'}…`
    else if (s.phase === 'done') status.textContent = 'All here. Opening your Drive…'
  })
  const res = await dialog({
    title: 'Bring my Drive here',
    body: 'On your other computer, open your name at the bottom left, choose “Link another computer” or “Move to another computer”, and paste the code it shows here. This computer must not have any files of its own yet.',
    fields: [el('label', { class: 'field' }, 'Code', input), status],
    confirm: 'Bring it here',
    validate: (data) => (/cpmove1\.[A-Za-z0-9_-]{32}/.test(data.code) ? null : 'Paste the code from your other computer.')
  })
  if (res?.action !== 'confirm') { off(); return }
  toast('Connecting to your other computer…')
  try {
    const result = await cp.receiveMove(res.data.code)
    toast(`Moved ${result.count} file${result.count === 1 ? '' : 's'} here`)
  } catch (err) {
    toast(cleanError(err))
  } finally { off() }
}

export function accessSummary (f) {
  if (!f.members.length) return ''
  const others = f.members.filter((m) => m.userId !== state.me.userId && !m.pending)
  return others.length ? `Shared with ${listNames(others)}` : 'Only you'
}

export { $ }

// ---- making a folder a shared one ----------------------------------------------------

// before(): what to do first, once it's agreed. Returns whether it was.
export async function shareFolder (f, { before = null } = {}) {
  const ok = await confirmAction({
    title: `Share “${f.name}”?`,
    body: 'It becomes a shared folder, with its subfolders. Everyone you invite gets every file you own inside it. Files other people own stay in it for you only.',
    confirm: 'Make it shared',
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
