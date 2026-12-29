// Always-on computers: Settings → Relays and servers (yours, and this one as
// one), where a file or folder is kept (in Share), and the question
// whether two screens show the same three words.

import { $parts, $t, locale } from '@commonplace/words'
import { $, el, svg, toast, ago, cleanError, confirmAction, dialog, openMenu } from './ui.js'
import { cp, state, formatBytes } from './state.js'
import { icons, kindIcon } from './icons.js'
import { openStory } from './story.js'

const GB = 1024 ** 3
const button = (label, onclick, cls = 'btn') => el('button', { type: 'button', class: cls, onclick }, label)
const link = (label, onclick) => el('button', { type: 'button', class: 'link-button', onclick }, label)
// Does something and says so; what it gave, or undefined if it couldn't.
const act = async (fn, said) => { try { const r = await fn(); if (said) toast(typeof said === 'function' ? said(r) : said); return r ?? true } catch (err) { toast(cleanError(err)); return undefined } }
const settings = (page) => window.dispatchEvent(new CustomEvent('commonplace:settings', { detail: { page } }))
const HOW = { home: $t('Home server'), sealed: $t('Relay'), full: $t('Server') }
const howIcon = (how) => el('span', { class: 'kept-icon', 'aria-hidden': 'true' }, svg(how === 'sealed' ? icons.relay : icons.server))

// ---- the page --------------------------------------------------------------------------

export async function renderAlwaysOn () {
  const [mine, here] = await Promise.all([cp.alwaysOn(), cp.here()])
  const others = mine.filter((c) => !c.self)
  $('#always-on').replaceChildren(
    ...ways(mine),
    el('h4', { class: 'settings-sub' }, $t('Yours')),
    others.length ? el('div', { class: 'boxes' }, ...others.map(card)) : el('p', { class: 'fineprint-plain' }, $t('No always-on computers. Install commonplace on the computer you’ll leave on, turn on “Keep files for others” there, then add it here with the code it shows.')),
    el('div', { class: 'computer-actions' }, button($t('Add a computer…'), addComputer, others.length || here.on ? 'btn' : 'btn btn-primary')),
    el('p', { class: 'fineprint-plain' }, ...$parts('On a computer without a screen, run {command}. It shows the same kind of code.', { command: el('code', {}, 'commonplace --server') })),
    el('h4', { class: 'settings-sub' }, $t('This computer')),
    ...thisOne(here))
}

// The three ways files get about, and which of them are in use.
function ways (mine) {
  const kept = state.files.flatMap((f) => f.kept || [])
  const on = (how) => (how ? kept.some((k) => k.how === how) || (how === 'sealed' && mine.some((c) => c.forNew)) : !mine.length && !kept.length)
  const way = (how, name, says) => el('li', { class: `kept-way${on(how) ? ' on' : ''}` }, el('strong', {}, how ? howIcon(how) : null, name), el('span', {}, says))
  return [
    el('p', { class: 'fineprint-plain' }, $t('These always-on computers keep files for you without being signed in as you, such as a rented server, a Raspberry Pi or a friend’s computer. For a computer of your own, a home server is simpler.'), ' ', link($t('Set up a home server'), () => settings('computers')), ' · ', link($t('See how it works'), () => openStory('relay'))),
    el('ol', { class: 'kept-ways', 'aria-label': $t('How files sync') },
      way(null, $t('Directly'), $t('No setup needed. Changes sync while someone who has the file is online.')),
      way('sealed', $t('Through a relay'), $t('An always-on computer keeps sealed copies and passes them on. It can’t look inside.')),
      way('full', $t('Through a server'), $t('An always-on computer that can open the files it keeps, so it can let people in while you’re away. Use one you trust.')))
  ]
}

function card (c) {
  const s = c.said
  const facts = [
    s?.problem || (c.online ? null : s ? $t('Last heard from {ago}', { ago: ago(s.at) }) : $t('Not reached yet')),
    s?.usedBytes != null ? $t('{formatBytes} of {formatBytes2} used by sealed copies', { formatBytes: formatBytes(s.usedBytes), formatBytes2: formatBytes(s.quotaBytes) }) : null,
    c.keeps ? $t('Keeping {keeps, plural, one {# shared folder or file} other {# shared folders and files}}', { keeps: c.keeps }) : null,
    s?.freeBytes != null ? $t('{formatBytes} free on its disk', { formatBytes: formatBytes(s.freeBytes) }) : null,
    c.older ? $t('It runs an older version of commonplace, {version}. Update it when you can.', { version: s.version }) : null
  ].filter(Boolean)
  return el('div', { class: 'box-card' },
    el('div', { class: 'box-head' },
      el('span', { class: `presence-dot${c.online ? ' on' : ''}`, title: c.online ? $t('Online') : $t('Offline'), 'aria-hidden': 'true' }),
      el('strong', { class: 'box-name' }, c.name),
      el('span', { class: 'person-note' }, c.reads ? $t('Relay or server') : $t('Relay only')),
      el('button', { type: 'button', class: 'btn btn-quiet btn-icon', 'aria-label': $t('More for {name}', { name: c.name }), onclick: (e) => cardMenu(e.currentTarget, c) }, svg(icons.more))),
    el('p', { class: `fineprint-plain${s?.problem || s?.full ? ' person-warn' : ''}` }, s?.full ? $t('It’s nearly full, so it may not accept new copies.') + ' ' : '', `${facts.join('. ')}.`),
    el('label', { class: 'check' }, el('input', { type: 'checkbox', checked: c.forNew || null, onchange: (e) => act(() => cp.setForNew(c.key, e.target.checked)) }), ' ' + $t('Use as a relay for files I create from now on')))
}

function cardMenu (anchor, c) {
  openMenu(anchor, [
    { label: $t('Add my existing files'), hint: $t('Keeps sealed copies of what you already own'), onSelect: () => act(() => cp.keepEverythingOn(c.key), (n) => (n ? $t('{name} is keeping {n, plural, one {# more file or folder} other {# more files and folders}}', { name: c.name, n }) : $t('It already has all of them'))) },
    { label: $t('Name and limit…'), disabled: !c.online, onSelect: () => edit(c) },
    { label: $t('Share access…'), hint: $t('Shows a code for one more person'), disabled: !c.online, onSelect: () => shareCode(c) },
    { label: $t('Administrators…'), disabled: !c.said?.people, onSelect: () => people(c) },
    { sep: true },
    { label: $t('Remove…'), danger: true, onSelect: () => remove(c) }
  ], { label: c.name })
}

async function edit (c) {
  const res = await dialog({
    title: c.name,
    fields: [
      el('label', { class: 'field' }, $t('Name'), el('input', { name: 'name', value: c.name, maxlength: '40', autocomplete: 'off' })),
      el('label', { class: 'field' }, $t('Storage limit for sealed copies, in GB'), el('input', { name: 'limit', type: 'number', min: '1', step: '1', value: String(Math.round((c.said?.quotaBytes || 0) / GB)) }))
    ],
    validate: (d) => (!d.name.trim() ? $t('Enter a name.') : Number(d.limit) >= 1 ? null : $t('Enter at least 1 GB.'))
  })
  if (res?.action !== 'confirm') return
  await act(() => cp.askAlwaysOn(c.key, 'set', { name: res.data.name, limitGB: Number(res.data.limit) }), $t('Saved'))
  renderAlwaysOn()
}

async function shareCode (c) {
  const said = await act(() => cp.askAlwaysOn(c.key, 'code'))
  if (!said) return
  await dialog({
    title: $t('Code for {name}', { name: c.name }),
    body: el('div', {},
      el('p', {}, $t('Give this code to one person. In their commonplace: Settings → Relays and servers → Add a computer.')),
      codeRow(said.code),
      el('p', { class: 'fineprint-plain' }, $t('It works once and expires in an hour. They can then have it keep their own files and see how full it is. They can’t see your files.'))),
    confirm: $t('Done'),
    cancel: null
  })
}

async function people (c) {
  const rows = (c.said.people || []).map((p) => el('li', { class: 'person' },
    el('span', { class: 'person-name' }, p.me ? $t('{name} (you)', { name: p.name }) : p.name, el('span', { class: 'person-note' }, $t('Since {value}', { value: new Date(p.at).toLocaleDateString(locale()) }))),
    p.me ? null : button($t('Remove'), async (e) => { const b = e.currentTarget; if (await act(() => cp.askAlwaysOn(c.key, 'forget', { id: p.id }), $t('{name} can no longer use it', { name: p.name })) !== undefined) b.closest('li').remove() }, 'btn btn-quiet btn-danger')))
  await dialog({ title: $t('Administrators of {name}', { name: c.name }), body: $t('Administrators can have it keep their own files, change its limit and give others access.'), fields: [el('ul', { class: 'people' }, ...rows)], confirm: $t('Done'), cancel: null })
  renderAlwaysOn()
}

async function remove (c) {
  if (!await confirmAction({ title: $t('Stop using {name}?', { name: c.name }), body: $t('Your files stay with everyone who has them, and sync directly again.{hasOnline, select, true { The copies it kept for you are deleted.} other { It isn’t online, so its copies stay there until it’s back online or erased.}}', { hasOnline: Boolean(c.online) }), confirm: $t('Stop using') })) return
  await act(() => cp.removeAlwaysOn(c.key), $t('{name} isn’t keeping any of your files', { name: c.name }))
  renderAlwaysOn()
}

// ---- adding one --------------------------------------------------------------------------

const readable = (text) => String(text || '').toUpperCase().replace(/[^0-9A-Z]/g, '')

function codeInput () {
  const input = el('input', { name: 'code', class: 'code-input', placeholder: 'XXXX-XXXX-XXXX', 'aria-label': $t('Code'), autocomplete: 'off', spellcheck: 'false', maxlength: '20' })
  input.addEventListener('input', () => {
    if (input.selectionStart !== input.value.length) return // (not under someone's cursor)
    input.value = (readable(input.value).slice(0, 12).match(/.{1,4}/g) || []).join('-')
  })
  return input
}
const codeProblem = (d) => (readable(d.code).length === 12 ? null : $t('The code has three groups of four letters and numbers.'))

async function addComputer () {
  const res = await dialog({
    title: $t('Add an always-on computer'),
    body: $t('Enter the code it shows. You’ll find it there under Settings → Relays and servers, or in the window where you ran commonplace --server.'),
    fields: [codeInput()],
    confirm: $t('Find'),
    validate: codeProblem
  })
  if (res?.action !== 'confirm') return
  const waiting = waitingDialog($t('Searching…'), () => cp.cancelPairing())
  try {
    const key = await cp.pairAlwaysOn(res.data.code)
    waiting.close()
    renderAlwaysOn()
    await chooseWhat(key)
  } catch (err) {
    waiting.close()
    if (!/Canceled/.test(err.message)) toast(cleanError(err))
  }
}

function waitingDialog (text, cancel) {
  let over = false
  const d = el('dialog', { class: 'dialog' }, el('form', { method: 'dialog' },
    el('p', { class: 'waiting', role: 'status' }, text),
    el('div', { class: 'dialog-actions' }, el('button', { class: 'btn btn-quiet' }, $t('Cancel')))))
  d.addEventListener('close', () => { d.remove(); if (!over) cancel() })
  document.body.append(d)
  d.showModal()
  return { close: () => { over = true; if (d.open) d.close() } }
}

// Just added: what should it keep?
async function chooseWhat (key) {
  const c = (await cp.alwaysOn()).find((x) => x.key === key)
  if (!c) return
  const mine = sharedOnes()
  const rows = mine.map((f) => el('li', { class: 'person' }, svg(f.kind === 'folder' ? icons.folder : kindIcon(f.kind)), el('span', { class: 'person-name' }, f.title || $t('Untitled')), howSelect(f, c)))
  await dialog({
    title: $t('{name} is ready', { name: c.name }),
    wide: true,
    body: el('div', {},
      el('p', {}, $t('It’s a relay for files you create from now on. For files you’ve already shared, choose here or later from Share.')),
      c.reads ? el('p', { class: 'fineprint-plain' }, $t('A relay passes files on, sealed. A server can open them, and lets people in while you’re away.')) : null),
    fields: rows.length ? [el('ul', { class: 'people' }, ...rows)] : [],
    confirm: $t('Done'),
    cancel: null
  })
  renderAlwaysOn()
}

// What I own that's shared: folders (one inside another goes with it), and
// files shared on their own.
const within = (f) => f.kind === 'folder' && state.folders.find((x) => x.id === state.folders.find((y) => y.id === f.docId)?.parentId)?.shared
const sharedOnes = () => state.files.filter((f) => !f.trashedAt && !f.inSpace && !within(f) && f.access?.owns && (f.kind === 'folder' || f.members.length > 1)).sort((a, b) => (b.kind === 'folder') - (a.kind === 'folder') || (a.title || '').localeCompare(b.title || ''))

// ---- where something is kept (in Share) ------------------------------------------------------

// A choice for one of my computers: not kept, sealed, full.
function howSelect (f, c) {
  const now = (f.kept || []).find((k) => k.key === c.key && !k.from)
  const s = el('select', { class: 'tool-select', 'aria-label': $t('Files kept by {name}', { name: c.name }) },
    ...[['', $t('Not kept')], ['sealed', HOW.sealed], ['full', HOW.full]].map(([value, label]) => el('option', { value, selected: (now?.how || '') === value || null, disabled: (value === 'full' && !c.reads) || null }, value === 'full' && !c.reads ? $t('{label} (turned off there)', { label }) : label)))
  s.addEventListener('change', async () => {
    const was = now?.how || ''
    if (s.value === 'full' && !await confirmAction(f.kind === 'org'
      ? { title: $t('Allow {name} to run {name2}?', { name: c.name, name2: f.title }), body: $t('It becomes an admin. It has every folder of {name}, can read them, and carries out the decisions of the people who are admins. Whoever runs that computer could read them too.', { name: f.title }), confirm: $t('Make admin'), danger: false }
      : { title: $t('Allow {name} to read this?', { name: c.name }), body: $t('As a server for “{title}”, {name} can open {isFolder, select, true {everything in it} other {it}} and let people in while you’re away. Whoever runs that computer could read it too. A relay can’t open anything.', { name: c.name, title: f.title || $t('Untitled'), isFolder: f.kind === 'folder' }), confirm: $t('Use as a server'), danger: false })) { s.value = was; return }
    // (Something may have reached it that hasn't reached this computer.)
    if (!s.value && !now?.online && !await confirmAction({ title: $t('{name} is offline', { name: c.name }), body: $t('It may have changes or files that haven’t reached this computer yet. If you stop now, those could be lost. If you can, turn it on first.'), confirm: $t('Stop anyway') })) { s.value = was; return }
    if (await act(() => cp.setKept(f.docId, c.key, s.value || null), !s.value ? $t('{name} no longer keeps it', { name: c.name }) : null) === undefined) s.value = was
  })
  return s
}

const standing = (k) => (k.still ? (k.how === 'full' ? $t('Becoming a server. It stays a relay until it has everything.') : $t('Becoming a relay. It stays a server until the sealed copy is complete.'))
  : k.full ? $t('Storage full')
    : k.sending ? $t('{HOW}, still receiving the file', { HOW: HOW[k.how] })
    : k.online ? $t('{HOW}, up to date', { HOW: HOW[k.how] }) : $t('{HOW}{hasLastSyncedAt, select, true {, offline since {ago}} other {, not reached yet}}', { HOW: HOW[k.how], ago: k.lastSyncedAt ? ago(k.lastSyncedAt) : '', hasLastSyncedAt: Boolean(k.lastSyncedAt) }))

// Each computer of mine with its choice, and others' that keep it. (Kept
// because of its organization: that's chosen there.)
function keptRows (f, mine, may) {
  const row = (name, k, control) => el('li', { class: 'person' },
    el('span', { class: `presence-dot${k?.online ? ' on' : ''}`, 'aria-hidden': 'true' }),
    el('span', { class: 'person-name' }, name, k ? el('span', { class: 'person-note' }, howIcon(k.how), k.org ? $t('{standing}, for {organization}', { standing: standing(k), organization: k.org }) : standing(k)) : null), control)
  return [
    ...mine.map((c) => { const k = f.kept.find((x) => x.key === c.key); return row(c.self ? $t('{name} (this computer)', { name: c.name }) : c.name, k, may && !k?.org ? howSelect(f, c.self ? { ...c, reads: false } : c) : null) }),
    ...f.kept.filter((k) => !mine.some((c) => c.key === k.key)).map((k) => row(k.name, k, null))
  ]
}
const keptList = (rows) => (rows.length ? el('ul', { class: 'people', 'aria-label': $t('Always-on computers') }, ...rows) : null)

// Share's part about it.
export function keptSection (f) {
  const box = el('div', { class: 'kept' })
  const may = ['owner', 'coowner', 'manager', 'editor'].includes(f.role)
  cp.alwaysOn().then((mine) => {
    const others = f.kept.some((k) => !k.mine)
    box.replaceChildren(...[
      el('p', { class: 'share-says' }, $t('A change waits until you’re both online. An always-on computer holds it in between.') + ' ', link($t('See how it works'), () => { document.querySelector('dialog.share[open]')?.close(); openStory('miss') })),
      keptList(keptRows(f, mine, may)),
      mine.length ? null : el('p', { class: 'fineprint-plain' }, others ? $t('You can also add your own.') + ' ' : null, link($t('Set up…'), () => { document.querySelector('dialog.share[open]')?.close(); settings('relays') }))
    ].filter(Boolean))
  }).catch(() => {})
  return box
}

// An organization's part about it (its Members page).
export async function orgKept (org) {
  const mine = org.admin ? await cp.alwaysOn() : []
  if (!mine.length && !org.kept.length && !org.admin) return []
  return [
    el('h4', { class: 'settings-sub' }, $t('Always available')),
    el('p', { class: 'fineprint-plain' }, $t('An always-on computer keeps every folder of {name} and holds messages between members, so nobody has to be online at the same time. Messages stay sealed: nobody else can read them. A server can also add people and give them folders while admins are offline.', { name: org.name })),
    keptList(keptRows({ docId: org.id, title: org.name, kind: 'org', kept: org.kept }, mine, org.admin)),
    mine.length || !org.admin ? null : el('div', { class: 'computer-actions' }, button($t('Set up an always-on computer'), () => settings('relays')))
  ].filter(Boolean)
}

// ---- this computer as one -----------------------------------------------------------------------

function thisOne (h) {
  const set = async (patch) => { const r = await act(() => cp.setHere(patch)); if (r !== undefined && 'on' in patch) toast(patch.on ? $t('This computer now keeps files') : $t('This computer no longer keeps files')); renderAlwaysOn() }
  const check = (label, on, onchange, hint) => el('div', {}, el('label', { class: 'check' }, el('input', { type: 'checkbox', checked: on || null, onchange: (e) => onchange(e.target.checked, e.target) }), ` ${label}`), hint ? el('p', { class: 'fineprint-plain check-hint' }, hint) : null)
  const main = check($t('Keep files for others on this computer'), h.on, async (on, input) => {
    input.disabled = true
    if (!on && !await confirmAction({ title: $t('Stop keeping files here?'), body: h.people.length ? $t('{n, plural, one {# other person depends} other {# other people depend}} on this computer. Their files stay with them, but changes will no longer come from here.', { n: h.people.length }) : $t('Your files stay where they are, and sync directly again.'), confirm: $t('Stop') })) { renderAlwaysOn(); return }
    set({ on })
  })
  if (!h.on) return [main, el('p', { class: 'fineprint-plain' }, $t('For a computer you leave on. It’s a relay for you and anyone you allow: it keeps sealed copies and passes them on.'))]
  const limit = el('input', { type: 'number', class: 'limit-number', min: String(h.limits.min), max: String(h.limits.max), step: '1', value: String(h.limitGB), 'aria-label': $t('Storage limit for sealed copies, in GB'), onchange: (e) => set({ limitGB: Number(e.target.value) }) })
  return [
    main,
    el('div', { class: 'always-here' },
      h.code
        ? el('div', {}, el('p', { class: 'fineprint-plain' }, h.code.met ? $t('Someone has entered this code. Compare the words on their screen.') : $t('Enter this in commonplace on the other computer: Settings → Relays and servers → Add a computer.')), codeRow(h.code.code), el('p', { class: 'fineprint-plain' }, $t('It works once and expires at {value}.', { value: new Date(h.code.expiresAt).toLocaleTimeString(locale(), { hour: 'numeric', minute: '2-digit' }) }) + ' ', link($t('Hide code'), () => act(() => cp.hereCode(false)))))
        : button($t('Show a code…'), () => act(() => cp.hereCode(true))),
      el('p', { class: 'fineprint-plain' }, $t('Keeping {formatBytes} in sealed copies{isFreeBytes, select, true {, with {formatBytes2} free on this disk} other {}}.{hasFull, select, true { It’s nearly full.} other {}}', { formatBytes: formatBytes(h.usedBytes), formatBytes2: h.freeBytes != null ? formatBytes(h.freeBytes) : '', isFreeBytes: h.freeBytes != null, hasFull: Boolean(h.full) })),
      h.people.length ? el('ul', { class: 'people', 'aria-label': $t('People with access') }, ...h.people.map((p) => el('li', { class: 'person' }, el('span', { class: 'person-name' }, p.name, el('span', { class: 'person-note' }, $t('Since {value}', { value: new Date(p.at).toLocaleDateString(locale()) }))), button($t('Remove'), () => act(() => cp.hereForget(p.id), $t('{name} can no longer use it', { name: p.name })).then(renderAlwaysOn), 'btn btn-quiet btn-danger')))) : null,
      el('label', { class: 'limit-label' }, $t('Storage limit'), el('span', { class: 'limit-amount' }, limit, ' ' + $t('GB'))),
      check($t('Can also be a server'), h.reads, (reads) => set({ reads }), $t('People who use it can choose folders it can open, so that it lets others in while they’re away. Whoever runs this computer could read those folders.')),
      check($t('Start with this computer'), h.atLogin, (atLogin) => set({ atLogin }), $t('Runs in the background, so files are kept after a restart. When you close the window, commonplace stays in the tray.')))
  ]
}

function codeRow (code) {
  return el('div', { class: 'code-row' }, el('code', { class: 'big-code' }, code), button($t('Copy'), async () => { await cp.copyText(code); toast($t('Copied. The code reveals nothing by itself. You’ll both compare three words.')) }))
}

cp.onHere(() => { if ($('#profile-dialog')?.open && !$('#profile-relays').hidden) renderAlwaysOn() })

// ---- do the words match? --------------------------------------------------------------------------

const asked = new Map() // id -> its dialog

const ASKS = {
  // One I'm adding.
  pair: (q) => ({ title: $t('Is this {name}?', { name: q.name }), body: $t('It should show the same three words now.{hasReads, select, true {} other { It’s a relay only.}}', { hasReads: Boolean(q.reads) }), yes: $t('Yes, they match') }),
  // Someone adding this one.
  here: (q) => ({ title: $t('{name} wants to use this computer', { name: q.name }), body: $t('Their screen should show the same three words. If you don’t recognize this person, choose No.'), yes: $t('Yes, they match') }),
  // My other computer, about to get my Drive.
  move: (q) => ({ title: $t('Send your Drive to {name}?', { name: q.name || $t('this computer') }), body: $t('Your other computer should show the same three words. It receives your identity and every file{hasLeaving, select, true {, and this computer signs out} other {}}, so continue only if they match.', { hasLeaving: Boolean(q.leaving) }), yes: $t('They match. Send') })
}

async function ask (q) {
  if (asked.has(q.id) || !ASKS[q.about]) return
  const { title, body, yes } = ASKS[q.about](q)
  const d = el('dialog', { class: 'dialog words-dialog' }, el('form', { method: 'dialog' },
    el('h2', {}, title), el('p', {}, body),
    wordsRow(q.words),
    el('div', { class: 'dialog-actions' }, el('button', { class: 'btn btn-quiet', value: 'no' }, $t('They don’t match')), el('span', { class: 'spacer' }), el('button', { class: 'btn btn-primary', value: 'yes' }, yes))))
  asked.set(q.id, d)
  d.addEventListener('close', () => { d.remove(); if (asked.delete(q.id)) cp.answerWords(q.id, d.returnValue === 'yes') })
  document.body.append(d)
  d.showModal()
  d.querySelector('h2').tabIndex = -1
  d.querySelector('h2').focus() // (Enter mustn't answer for someone who hasn't looked)
}

export const wordsRow = (words) => el('p', { class: 'three-words' }, ...words.map((w) => el('span', {}, w)))
export { codeInput, codeProblem, codeRow }

export function initWords () {
  cp.onAskWords(ask)
  cp.onWordsOver((id) => { const d = asked.get(id); asked.delete(id); d?.close() })
  cp.wordsWaiting().then((all) => all.forEach(ask))
}
