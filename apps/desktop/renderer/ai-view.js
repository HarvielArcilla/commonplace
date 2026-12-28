// Letting an AI work in files here (Settings → AI tools, and a file's or a
// folder's menu): which AIs, what each may use, and what it's done, with a
// way back (../src/ai/access.js keeps the rules).

import { $t } from '@commonplace/words'
import { $, el, svg, dialog, toast, promptText, confirmAction, openMenu, grouped, ago, cleanError } from './ui.js'
import { icons, kindIcon } from './icons.js'
import { state, cp, openFile } from './state.js'
import { pickList } from './pick-list.js'

const LEVELS = [['read', $t('Can read')], ['suggest', $t('Can read and suggest')], ['change', $t('Can read and edit')]]
const run = async (work) => { try { return await work() } catch (err) { toast(cleanError(err)); return null } }
const levelPick = (label, level, onchange, none = false) => el('select', { class: 'ai-level', 'aria-label': label, onchange: (e) => onchange(e.target.value || null) }, ...[...(none ? [['', $t('No access')]] : []), ...LEVELS].map(([id, name]) => el('option', { value: id, selected: id === (level || '') || null }, name)))

// ---- the page in Settings -------------------------------------------------------------

export async function renderAi () {
  const box = $('#ai-tools')
  const clients = await cp.ai('list')
  if (!clients.length) {
    box.replaceChildren(el('p', { class: 'fineprint-plain' }, $t('No AI tools connected. Works with Claude, Claude Code, Cursor and any other tool that supports MCP.')),
      el('button', { type: 'button', class: 'btn btn-primary', onclick: () => letIn() }, $t('Connect an AI tool…')))
    return
  }
  const was = new Set([...box.querySelectorAll('details[open]')].map((d) => d.dataset.id))
  box.replaceChildren(...clients.map((c) => section(c, was.has(c.id))), el('button', { type: 'button', class: 'btn', onclick: () => letIn() }, $t('Connect another…')))
}

function section (c, open) {
  const give = (what, level) => run(() => cp.ai('give', c.id, what, level))
  const what = (g) => (g.all ? { all: true } : g.folderId ? { folderId: g.folderId } : { docId: g.docId })
  return el('section', { class: 'ai-one' },
    el('header', {}, el('h3', {}, c.name), el('span', { class: 'ai-state' }, c.paused ? $t('Paused') : c.connected ? $t('Connected') : c.usedAt ? $t('Last used {ago}', { ago: ago(c.usedAt) }) : $t('Not used yet')), el('span', { class: 'spacer' }),
      c.paused ? el('button', { type: 'button', class: 'btn btn-quiet btn-small', onclick: () => run(() => cp.ai('pause', c.id, false)) }, $t('Resume')) : null,
      el('button', { type: 'button', class: 'btn btn-quiet btn-icon', 'aria-label': $t('More for {name}', { name: c.name }), onclick: (e) => openMenu(e.currentTarget, grouped([
        c.paused ? null : { label: $t('Pause'), onSelect: () => run(() => cp.ai('pause', c.id, true)) },
        { label: $t('Set up again'), onSelect: async () => { const s = await run(() => cp.ai('rekey', c.id)); if (s) showSetup(c.name, s) } }
      ], [
        { label: $t('Remove…'), danger: true, onSelect: async () => { if (await confirmAction({ title: $t('Remove {name}?', { name: c.name }), body: $t('It can no longer access anything here. This doesn’t affect what it has already read.'), confirm: $t('Remove') })) run(() => cp.ai('remove', c.id)) } }
      ]), { align: 'end', label: c.name }) }, svg(icons.more))),
    c.grants.length
      ? el('ul', { class: 'ai-grants' }, ...c.grants.map((g) => el('li', {}, svg(g.all ? icons.drive : g.folder ? icons.folder : kindIcon(state.files.find((f) => f.docId === g.docId)?.kind)), el('span', { class: 'ai-name' }, g.name), levelPick($t('Access for {name}', { name: g.name }), g.level, (l) => give(what(g), l)),
        el('button', { type: 'button', class: 'btn btn-quiet btn-icon', 'aria-label': $t('Undo {name}', { name: g.name }), title: $t('Undo'), onclick: () => give(what(g), null) }, '×'))))
      : el('p', { class: 'fineprint-plain' }, $t('No access to any files yet.')),
    el('button', { type: 'button', class: 'btn btn-small', onclick: (e) => choose(e.currentTarget, c) }, $t('Choose files and folders…')),
    c.log.length
      ? el('details', { class: 'ai-log', 'data-id': c.id, open: open || null }, el('summary', {}, $t('Activity')), el('ul', {}, ...c.log.map((l) => el('li', {},
        el('div', {}, l.there ? el('button', { type: 'button', class: 'link-button', onclick: () => openFile(l.docId) }, l.title) : el('span', {}, l.title), el('span', { class: 'ai-says' }, ' ', $t('{says}{more, select, true {, and {n, plural, one {# change} other {# changes}} earlier} other {}}, {ago}', { says: l.says, more: l.n > 1, n: l.n - 1, ago: ago(l.at) }))),
        l.undone ? el('span', { class: 'ai-says' }, $t('Restore')) : l.before && l.there ? el('button', { type: 'button', class: 'btn btn-quiet btn-small', onclick: () => putBack(c, l) }, $t('Restore')) : null))))
      : null)
}

async function putBack (c, l) {
  if (!await confirmAction({ title: $t('Restore “{title}”?', { title: l.title }), body: $t('This restores the version from before {name} changed it, {ago}. Later changes are undone too, but remain in the file’s history.', { name: c.name, ago: ago(l.at) }), confirm: $t('Restore'), danger: false })) return
  if (await run(async () => { await cp.ai('putBack', l.id); return true })) toast($t('“{title}” restored', { title: l.title }))
}

function choose (anchor, c) {
  const has = c.grants.flatMap((g) => (g.all ? ['all'] : g.folderId ? [`d ${g.folderId}`] : [`f ${g.docId}`]))
  const things = [
    ...state.folders.map((f) => ({ id: `d ${f.id}`, name: f.name, note: $t('and everything in it'), icon: svg(icons.folder) })),
    ...state.files.filter((f) => !f.trashedAt && !['folder', 'task', 'mail'].includes(f.kind) && f.title).sort((a, b) => (b.lastChangeAt || 0) - (a.lastChangeAt || 0)).map((f) => ({ id: `f ${f.docId}`, name: f.title, icon: svg(kindIcon(f.kind, f.thumb?.kind)) }))
  ]
  const all = { id: 'all', name: $t('Everything in your Drive'), icon: svg(icons.drive) }
  pickList(anchor, {
    items: (q) => [...(q ? [] : [all]), ...things.filter((x) => !q || x.name.toLowerCase().includes(q))],
    chosen: has,
    many: true,
    placeholder: $t('Find a file or folder…'),
    onPick: (id, on) => run(() => cp.ai('give', c.id, id === 'all' ? { all: true } : id[0] === 'd' ? { folderId: id.slice(2) } : { docId: id.slice(2) }, on ? 'read' : null))
  })
}

// ---- letting one in -----------------------------------------------------------------------

async function letIn () {
  const pick = (value, label, hint) => el('label', { class: 'choice' }, el('input', { type: 'radio', name: 'which', value, checked: value === 'claude' || null }), el('span', {}, el('span', {}, label), el('span', { class: 'hint' }, hint)))
  const res = await dialog({
    title: $t('Connect an AI tool'),
    body: $t('It starts with no access. You choose which files and folders it can read, which it can edit, and which it can only suggest changes to. What it reads is sent to the company that provides the AI, so consider the people who share those files with you.'),
    fields: [el('fieldset', { class: 'choices', 'aria-label': $t('Tool') }, pick('claude', $t('Claude'), $t('The desktop app on this computer')), pick('code', 'Claude Code', $t('In a terminal')), pick('cursor', 'Cursor', $t('Code editor')), pick('other', $t('Other'), $t('Any app that supports MCP servers')))],
    confirm: $t('Next')
  })
  if (res?.action !== 'confirm') return
  const which = res.data.which
  const name = which === 'other' ? await promptText({ title: $t('Name this tool'), label: $t('Name'), placeholder: 'ChatGPT', confirm: $t('Next') }) : { claude: $t('Claude'), code: 'Claude Code', cursor: 'Cursor' }[which]
  if (!name) return
  const s = await run(() => cp.ai('add', name))
  if (s) await showSetup(name, s, which)
}

// Its settings: put in place for apps we know, or to copy. The key in them
// is shown only now.
async function showSetup (name, s, which = { Claude: 'claude', Cursor: 'cursor', 'Claude Code': 'code' }[name] || 'other') {
  const known = s.apps.find((a) => a.id === which && a.here)
  const copy = (text, says) => el('div', { class: 'ai-copy' }, el('pre', {}, text), el('button', { type: 'button', class: 'btn btn-small', onclick: async () => { await cp.copyText(text); toast(says) } }, $t('Copy')))
  const res = await dialog({
    title: $t('Set up {name}', { name }),
    wide: true,
    body: known
      ? el('div', {}, el('p', {}, $t('commonplace can add itself to {name}’s settings on this computer. You’ll need to restart {name} afterward.', { name })), el('details', {}, el('summary', {}, $t('Manual setup')), copy(s.json, $t('Copied'))))
      : which === 'code' ? el('div', {}, el('p', {}, $t('Run this command once in a terminal:')), copy(s.claudeCode, $t('Copied. Paste it into a terminal.')))
        : el('div', {}, el('p', {}, $t('Add this to {name}’s MCP settings, then restart it. It’s shown only once. Anyone who has it can use the access you give {name}.', { name })), copy(s.json, $t('Copied'))),
    confirm: known ? $t('Add it to {name}', { name }) : $t('Done'),
    cancel: known ? $t('Not now') : null
  })
  if (known && res?.action === 'confirm') { if (await run(async () => { await cp.ai('install', which); return true })) toast($t('Added. Restart {name} to finish.', { name })) }
}

// ---- from a file's or folder's menu --------------------------------------------------------------

export const aiEntry = (what, name) => ({ label: $t('AI access…'), icon: icons.spark, onSelect: () => accessDialog(what, name) })

async function accessDialog (what, name) {
  const clients = await cp.ai('list')
  if (!clients.length) { window.dispatchEvent(new CustomEvent('commonplace:settings', { detail: { page: 'ai' } })); return }
  const has = (c) => c.grants.find((g) => (what.folderId ? g.folderId === what.folderId : g.docId === what.docId))?.level || null
  await dialog({
    title: $t('AI access to “{name}”', { name }),
    body: what.folderId ? $t('Applies to everything in the folder, now and in the future.') : $t('Applies to this file. The tool may also have access through a folder. See Settings → AI tools.'),
    fields: [el('ul', { class: 'ai-grants' }, ...clients.map((c) => el('li', {}, el('span', { class: 'ai-name' }, c.name), levelPick($t('Access for {name}', { name: c.name }), has(c), (l) => run(() => cp.ai('give', c.id, what, l)), true))))],
    confirm: $t('Done'),
    cancel: null
  })
}

export function initAi () {
  cp.onAiChanged(() => { if ($('#profile-dialog').open) renderAi().catch(() => {}) })
  // Once for each file it starts on, however much it does there.
  cp.onAiDid(({ name, docId, title, id, before, says }) => {
    const file = title || $t('a file')
    if (before) toast($t('{name} changed {file}', { name, file }), { label: $t('Restore'), run: () => putBack({ name }, { id, docId, title, at: Date.now() }) }, { timeout: 8000 })
    else toast($t('{name}, in {file}: {says}', { name, says, file }), { label: $t('Open'), run: () => openFile(docId) }, { timeout: 8000 })
  })
}
