// Always-on computers: Settings → Always-on computers (yours, and this one
// as one), where a file or folder is kept (in Share), and the question
// whether two screens show the same three words.

import { $, el, svg, toast, ago, cleanError, confirmAction, dialog, openMenu, plural } from './ui.js'
import { cp, state, formatBytes } from './state.js'
import { icons, kindIcon } from './icons.js'

const GB = 1024 ** 3
const button = (label, onclick, cls = 'btn') => el('button', { type: 'button', class: cls, onclick }, label)
const link = (label, onclick) => el('button', { type: 'button', class: 'link-button', onclick }, label)
// Does something and says so; what it gave, or undefined if it couldn't.
const act = async (fn, said) => { try { const r = await fn(); if (said) toast(typeof said === 'function' ? said(r) : said); return r ?? true } catch (err) { toast(cleanError(err)); return undefined } }
const settings = (page) => window.dispatchEvent(new CustomEvent('commonplace:settings', { detail: { page } }))
const HOW = { sealed: 'Sealed copy', full: 'Full copy' }

// ---- the page --------------------------------------------------------------------------

export async function renderAlwaysOn () {
  const [mine, here] = await Promise.all([cp.alwaysOn(), cp.here()])
  const others = mine.filter((c) => !c.self)
  $('#always-on').replaceChildren(
    ...ways(mine),
    el('h4', { class: 'settings-sub' }, 'Yours'),
    others.length ? el('div', { class: 'boxes' }, ...others.map(card)) : el('p', { class: 'fineprint-plain' }, 'None yet. Install commonplace on the computer you’ll leave on, turn on “Keep files for others” there, and add it here with the code it shows.'),
    el('div', { class: 'computer-actions' }, button('Add a computer…', addComputer, `btn${others.length || here.on ? '' : ' btn-primary'}`)),
    el('p', { class: 'fineprint-plain' }, 'On a computer with no screen, run ', el('code', {}, 'commonplace --server'), '. It shows the same kind of code.'),
    el('h4', { class: 'settings-sub' }, 'This computer'),
    ...thisOne(here))
}

// The three ways files get about, and which of them are in use.
function ways (mine) {
  const kept = state.files.flatMap((f) => f.kept || [])
  const on = (how) => (how ? kept.some((k) => k.how === how) || (how === 'sealed' && mine.some((c) => c.forNew)) : !mine.length && !kept.length)
  const way = (how, name, says) => el('li', { class: `kept-way${on(how) ? ' on' : ''}` }, el('strong', {}, name), el('span', {}, says))
  return [
    el('p', { class: 'fineprint-plain' }, 'Files go straight from one computer to another, so changes wait until someone who has them is online too. A computer that stays on takes away the wait: an old laptop, a Raspberry Pi, a small server. Start with nothing, and add what you need when you need it.'),
    el('ol', { class: 'kept-ways', 'aria-label': 'How files get about' },
      way(null, 'Directly', 'Nothing to set up. Changes travel while someone who has the file is online.'),
      way('sealed', 'With a sealed copy', 'An always-on computer keeps encrypted copies it can’t read, and passes changes on. Also called a relay.'),
      way('full', 'With a full copy', 'It’s in the folder itself, so it also lets people in and keeps every file ready, whoever’s away. It can read what it keeps. Also called a server.'))
  ]
}

function card (c) {
  const s = c.said
  const facts = [
    s?.problem || (c.online ? null : s ? `Last heard from ${ago(s.at)}` : 'Not reached yet'),
    s?.usedBytes != null ? `${formatBytes(s.usedBytes)} of ${formatBytes(s.quotaBytes)} in sealed copies` : null,
    c.keeps ? `Keeping ${plural(c.keeps, 'shared folder or file', 'shared folders and files')}` : null,
    s?.freeBytes != null ? `${formatBytes(s.freeBytes)} free on its disk` : null,
    c.older ? `It has an older commonplace, ${s.version}: update it there when you can` : null
  ].filter(Boolean)
  return el('div', { class: 'box-card' },
    el('div', { class: 'box-head' },
      el('span', { class: `presence-dot${c.online ? ' on' : ''}`, title: c.online ? 'Online' : 'Offline', 'aria-hidden': 'true' }),
      el('strong', { class: 'box-name' }, c.name),
      el('span', { class: 'person-note' }, c.reads ? 'Sealed or full copies' : 'Sealed copies only'),
      el('button', { type: 'button', class: 'btn btn-quiet btn-icon', 'aria-label': `More for ${c.name}`, onclick: (e) => cardMenu(e.currentTarget, c) }, svg(icons.more))),
    el('p', { class: `fineprint-plain${s?.problem || s?.full ? ' person-warn' : ''}` }, s?.full ? 'It’s nearly full, so it may not take new copies. ' : '', `${facts.join('. ')}.`),
    el('label', { class: 'check' }, el('input', { type: 'checkbox', checked: c.forNew || null, onchange: (e) => act(() => cp.setForNew(c.key, e.target.checked)) }), ' Keep a sealed copy of what I make from now on'))
}

function cardMenu (anchor, c) {
  openMenu(anchor, [
    { label: 'Keep everything I own now', hint: 'A sealed copy of what you already have', onSelect: () => act(() => cp.keepEverythingOn(c.key), (n) => (n ? `${c.name} is keeping ${plural(n, 'more file or folder', 'more files and folders')}` : 'It has them all already')) },
    { label: 'Name and limit…', disabled: !c.online, onSelect: () => edit(c) },
    { label: 'Let someone else use it…', hint: 'Shows a code for one more person', disabled: !c.online, onSelect: () => shareCode(c) },
    { label: 'Who looks after it…', disabled: !c.said?.people, onSelect: () => people(c) },
    { sep: true },
    { label: 'Remove…', danger: true, onSelect: () => remove(c) }
  ], { label: c.name })
}

async function edit (c) {
  const res = await dialog({
    title: c.name,
    fields: [
      el('label', { class: 'field' }, 'Name', el('input', { name: 'name', value: c.name, maxlength: '40', autocomplete: 'off' })),
      el('label', { class: 'field' }, 'Most it keeps in sealed copies, in GB', el('input', { name: 'limit', type: 'number', min: '1', step: '1', value: String(Math.round((c.said?.quotaBytes || 0) / GB)) }))
    ],
    validate: (d) => (!d.name.trim() ? 'Give it a name.' : Number(d.limit) >= 1 ? null : 'It needs at least 1 GB.')
  })
  if (res?.action !== 'confirm') return
  await act(() => cp.askAlwaysOn(c.key, 'set', { name: res.data.name, limitGB: Number(res.data.limit) }), 'Saved')
  renderAlwaysOn()
}

async function shareCode (c) {
  const said = await act(() => cp.askAlwaysOn(c.key, 'code'))
  if (!said) return
  await dialog({
    title: `A code for ${c.name}`,
    body: el('div', {},
      el('p', {}, 'Give it to one person. In their commonplace: Settings → Always-on computers → Add a computer.'),
      codeRow(said.code),
      el('p', { class: 'fineprint-plain' }, 'It works once, for an hour. They can then have it keep their own files, and see how full it is. They can’t see yours.')),
    confirm: 'Done',
    cancel: null
  })
}

async function people (c) {
  const rows = (c.said.people || []).map((p) => el('li', { class: 'person' },
    el('span', { class: 'person-name' }, p.me ? `${p.name} (you)` : p.name, el('span', { class: 'person-note' }, `Since ${new Date(p.at).toLocaleDateString()}`)),
    p.me ? null : button('Remove', async (e) => { const b = e.currentTarget; if (await act(() => cp.askAlwaysOn(c.key, 'forget', { id: p.id }), `${p.name} can’t use it any more`) !== undefined) b.closest('li').remove() }, 'btn btn-quiet btn-danger')))
  await dialog({ title: `Who looks after ${c.name}`, body: 'Each can have it keep their own files, change its limit, and let others in.', fields: [el('ul', { class: 'people' }, ...rows)], confirm: 'Done', cancel: null })
  renderAlwaysOn()
}

async function remove (c) {
  if (!await confirmAction({ title: `Stop using ${c.name}?`, body: `Your files stay with everyone who has them, and go back to travelling directly.${c.online ? ' What it kept of yours is deleted.' : ' It isn’t online, so what it kept stays there, sealed or not, until it’s back or wiped.'}`, confirm: 'Stop using it' })) return
  await act(() => cp.removeAlwaysOn(c.key), `${c.name} isn’t keeping anything of yours`)
  renderAlwaysOn()
}

// ---- adding one --------------------------------------------------------------------------

const readable = (text) => String(text || '').toUpperCase().replace(/[^0-9A-Z]/g, '')

function codeInput () {
  const input = el('input', { name: 'code', class: 'code-input', placeholder: 'XXXX-XXXX-XXXX', 'aria-label': 'Code', autocomplete: 'off', spellcheck: 'false', maxlength: '20' })
  input.addEventListener('input', () => {
    if (input.selectionStart !== input.value.length) return // (not under someone's cursor)
    input.value = (readable(input.value).slice(0, 12).match(/.{1,4}/g) || []).join('-')
  })
  return input
}
const codeProblem = (d) => (readable(d.code).length === 12 ? null : 'The code is three groups of four letters and numbers.')

async function addComputer () {
  const res = await dialog({
    title: 'Add an always-on computer',
    body: 'Type the code it shows. It’s under Settings → Always-on computers there, or in the window where you ran commonplace --server.',
    fields: [codeInput()],
    confirm: 'Find it',
    validate: codeProblem
  })
  if (res?.action !== 'confirm') return
  const waiting = waitingDialog('Looking for it…', () => cp.cancelPairing())
  try {
    const key = await cp.pairAlwaysOn(res.data.code)
    waiting.close()
    renderAlwaysOn()
    await chooseWhat(key)
  } catch (err) {
    waiting.close()
    if (!/Cancelled/.test(err.message)) toast(cleanError(err))
  }
}

function waitingDialog (text, cancel) {
  let over = false
  const d = el('dialog', { class: 'dialog' }, el('form', { method: 'dialog' },
    el('p', { class: 'waiting', role: 'status' }, text),
    el('div', { class: 'dialog-actions' }, el('button', { class: 'btn btn-quiet' }, 'Cancel'))))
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
  const rows = mine.map((f) => el('li', { class: 'person' }, svg(f.kind === 'folder' ? icons.folder : kindIcon(f.kind)), el('span', { class: 'person-name' }, f.title || 'Untitled'), howSelect(f, c)))
  await dialog({
    title: `${c.name} is ready`,
    wide: true,
    body: el('div', {},
      el('p', {}, 'What you make from now on gets a sealed copy there. For what you’ve already shared, choose here, or any time from Share.'),
      c.reads ? el('p', { class: 'fineprint-plain' }, 'Sealed: it can’t read it. Full: it can, and it lets people in while you’re away.') : null),
    fields: rows.length ? [el('ul', { class: 'people' }, ...rows)] : [],
    confirm: 'Done',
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
  const s = el('select', { class: 'tool-select', 'aria-label': `What ${c.name} keeps` },
    ...[['', 'Not kept'], ['sealed', HOW.sealed], ['full', HOW.full]].map(([value, label]) => el('option', { value, selected: (now?.how || '') === value || null, disabled: (value === 'full' && !c.reads) || null }, value === 'full' && !c.reads ? `${label} (off there)` : label)))
  s.addEventListener('change', async () => {
    const was = now?.how || ''
    if (s.value === 'full' && !await confirmAction({ title: `Let ${c.name} read this?`, body: `A full copy makes ${c.name} one of the people in “${f.title || 'Untitled'}”: it can read ${f.kind === 'folder' ? 'everything in it' : 'it'}, and lets people in and hands out keys while you’re away. Whoever runs that computer could read it too. A sealed copy can’t be read there.`, confirm: 'Keep a full copy', danger: false })) { s.value = was; return }
    if (await act(() => cp.setKept(f.docId, c.key, s.value || null), !s.value ? `${c.name} stopped keeping it` : null) === undefined) s.value = was
  })
  return s
}

const standing = (k) => (k.still ? (k.how === 'full' ? 'Filling its full copy. The sealed one stays until it’s done.' : 'Sealing a copy. The full one stays until it’s done.')
  : k.full ? 'Full: it has no room for more'
    : k.online ? `${HOW[k.how]}, up to date` : `${HOW[k.how]}${k.lastSyncedAt ? `, offline since ${ago(k.lastSyncedAt)}` : ', not reached yet'}`)

// Share's part about it: each computer of mine with its choice, and others'.
export function keptSection (f) {
  const box = el('div', { class: 'kept' })
  const may = ['owner', 'coowner', 'manager', 'editor'].includes(f.role)
  cp.alwaysOn().then((mine) => {
    const others = (f.kept || []).filter((k) => !k.mine)
    const row = (name, k, control) => el('li', { class: 'person' },
      el('span', { class: `presence-dot${k?.online ? ' on' : ''}`, 'aria-hidden': 'true' }),
      el('span', { class: 'person-name' }, name, k ? el('span', { class: 'person-note' }, standing(k)) : null), control)
    const rows = [
      ...mine.map((c) => { const k = f.kept.find((x) => x.key === c.key); return row(c.self ? `${c.name} (this computer)` : c.name, k, may ? howSelect(f, c.self ? { ...c, reads: false } : c) : null) }),
      ...others.map((k) => row(k.name, k, null))
    ]
    box.replaceChildren(
      el('h3', {}, 'Kept online'),
      rows.length ? el('ul', { class: 'people', 'aria-label': 'Always-on computers' }, ...rows) : null,
      mine.length ? '' : el('p', { class: 'fineprint-plain' }, others.length ? 'You can add one of your own too. ' : 'Changes wait until someone who has this is online at the same time. A computer that stays on can keep a copy so nobody waits. ', link('Set one up…', () => { document.querySelector('dialog.share[open]')?.close(); settings('relays') })))
  }).catch(() => {})
  return box
}

// ---- this computer as one -----------------------------------------------------------------------

function thisOne (h) {
  const set = async (patch) => { const r = await act(() => cp.setHere(patch)); if (r !== undefined && 'on' in patch) toast(patch.on ? 'This computer is keeping files' : 'This computer stopped keeping files'); renderAlwaysOn() }
  const check = (label, on, onchange, hint) => el('div', {}, el('label', { class: 'check' }, el('input', { type: 'checkbox', checked: on || null, onchange: (e) => onchange(e.target.checked, e.target) }), ` ${label}`), hint ? el('p', { class: 'fineprint-plain check-hint' }, hint) : null)
  const main = check('Keep files for others on this computer', h.on, async (on, input) => {
    input.disabled = true
    if (!on && !await confirmAction({ title: 'Stop keeping files here?', body: h.people.length ? `${plural(h.people.length, 'other person counts', 'other people count')} on this computer. Their files stay with them, but nobody gets changes from here any more.` : 'Your files stay where they are, and go back to travelling directly.', confirm: 'Stop' })) { renderAlwaysOn(); return }
    set({ on })
  })
  if (!h.on) return [main, el('p', { class: 'fineprint-plain' }, 'For a computer you leave on. It keeps sealed copies, which it can’t read, for you and anyone you let use it.')]
  const limit = el('input', { type: 'number', class: 'limit-number', min: String(h.limits.min), max: String(h.limits.max), step: '1', value: String(h.limitGB), 'aria-label': 'Most it keeps in sealed copies, in GB', onchange: (e) => set({ limitGB: Number(e.target.value) }) })
  return [
    main,
    el('div', { class: 'here' },
      h.code
        ? el('div', {}, el('p', { class: 'fineprint-plain' }, h.code.met ? 'Someone has typed this code. Check the words they see.' : 'Type this in commonplace on the other computer: Settings → Always-on computers → Add a computer.'), codeRow(h.code.code), el('p', { class: 'fineprint-plain' }, `It works once, until ${new Date(h.code.expiresAt).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}. `, link('Stop showing it', () => act(() => cp.hereCode(false)))))
        : button('Show a code…', () => act(() => cp.hereCode(true))),
      el('p', { class: 'fineprint-plain' }, `Keeping ${formatBytes(h.usedBytes)} in sealed copies${h.freeBytes != null ? `, with ${formatBytes(h.freeBytes)} free on this disk` : ''}.${h.full ? ' It’s nearly full.' : ''}`),
      h.people.length ? el('ul', { class: 'people', 'aria-label': 'Who else uses it' }, ...h.people.map((p) => el('li', { class: 'person' }, el('span', { class: 'person-name' }, p.name, el('span', { class: 'person-note' }, `Since ${new Date(p.at).toLocaleDateString()}`)), button('Remove', () => act(() => cp.hereForget(p.id), `${p.name} can’t use it any more`).then(renderAlwaysOn), 'btn btn-quiet btn-danger')))) : null,
      el('label', { class: 'limit-label' }, 'Keep at most', el('span', { class: 'limit-amount' }, limit, ' GB')),
      check('Allow full copies too', h.reads, (reads) => set({ reads }), 'People who use it can choose, folder by folder, to have it keep a copy it can read, so it also lets others in while they’re away. Whoever runs this computer could read those.'),
      check('Start with this computer', h.atLogin, (atLogin) => set({ atLogin }), 'In the background, so files are kept after a restart. Closing the window leaves commonplace in the tray.'))
  ]
}

function codeRow (code) {
  return el('div', { class: 'code-row' }, el('code', { class: 'big-code' }, code), button('Copy', async () => { await cp.copyText(code); toast('Copied. On its own it gives nothing away: you’ll both check three words.') }))
}

cp.onHere(() => { if ($('#profile-dialog')?.open && !$('#profile-relays').hidden) renderAlwaysOn() })

// ---- do the words match? --------------------------------------------------------------------------

const asked = new Map() // id -> its dialog

const ASKS = {
  // One I'm adding.
  pair: (q) => ({ title: `Is this ${q.name}?`, body: `It should be showing the same three words right now.${q.reads ? '' : ' It keeps sealed copies only.'}`, yes: 'Yes, they match' }),
  // Someone adding this one.
  here: (q) => ({ title: `${q.name} wants to use this computer`, body: 'Their screen should be showing the same three words. If this isn’t someone you know, say no.', yes: 'Yes, they match' }),
  // My other computer, about to get my Drive.
  move: (q) => ({ title: `Send your Drive to ${q.name || 'this computer'}?`, body: `Your other computer should be showing the same three words. It gets who you are and every file${q.leaving ? ', and this computer signs out' : ''}, so only say yes if they match.`, yes: 'They match, send it' })
}

async function ask (q) {
  if (asked.has(q.id) || !ASKS[q.about]) return
  const { title, body, yes } = ASKS[q.about](q)
  const d = el('dialog', { class: 'dialog words-dialog' }, el('form', { method: 'dialog' },
    el('h2', {}, title), el('p', {}, body),
    wordsRow(q.words),
    el('div', { class: 'dialog-actions' }, el('button', { class: 'btn btn-quiet', value: 'no' }, 'No, they’re different'), el('span', { class: 'spacer' }), el('button', { class: 'btn btn-primary', value: 'yes' }, yes))))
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
