// Letting an AI work in files here (Settings → AI tools, and a file's or a
// folder's menu): which AIs, what each may use, and what it's done, with a
// way back (../src/ai/access.js keeps the rules).

import { $, el, svg, dialog, toast, promptText, confirmAction, ago, plural, cleanError } from './ui.js'
import { icons, kindIcon } from './icons.js'
import { state, cp, openFile } from './state.js'
import { pickList } from './pick-list.js'

const LEVELS = [['read', 'Can read'], ['suggest', 'Can read and suggest'], ['change', 'Can read and change']]
const run = async (work) => { try { return await work() } catch (err) { toast(cleanError(err)); return null } }
const levelPick = (label, level, onchange, none = false) => el('select', { class: 'ai-level', 'aria-label': label, onchange: (e) => onchange(e.target.value || null) }, ...[...(none ? [['', 'Nothing']] : []), ...LEVELS].map(([id, name]) => el('option', { value: id, selected: id === (level || '') || null }, name)))

// ---- the page in Settings -------------------------------------------------------------

export async function renderAi () {
  const box = $('#ai-tools')
  const clients = await cp.ai('list')
  if (!clients.length) {
    box.replaceChildren(el('p', { class: 'fineprint-plain' }, 'None yet. Works with Claude, Claude Code, Cursor, and anything else that speaks MCP.'),
      el('button', { type: 'button', class: 'btn btn-primary', onclick: () => letIn() }, 'Let an AI in…'))
    return
  }
  const was = new Set([...box.querySelectorAll('details[open]')].map((d) => d.dataset.id))
  box.replaceChildren(...clients.map((c) => section(c, was.has(c.id))), el('button', { type: 'button', class: 'btn', onclick: () => letIn() }, 'Let another in…'))
}

function section (c, open) {
  const give = (what, level) => run(() => cp.ai('give', c.id, what, level))
  const what = (g) => (g.all ? { all: true } : g.folderId ? { folderId: g.folderId } : { docId: g.docId })
  return el('section', { class: 'ai-one' },
    el('header', {}, el('h3', {}, c.name), el('span', { class: 'ai-state' }, c.paused ? 'Paused' : c.connected ? 'Connected now' : c.usedAt ? `Last used ${ago(c.usedAt)}` : 'Not used yet'), el('span', { class: 'spacer' }),
      el('button', { type: 'button', class: 'btn btn-quiet btn-small', onclick: () => run(() => cp.ai('pause', c.id, !c.paused)) }, c.paused ? 'Let it go on' : 'Pause'),
      el('button', { type: 'button', class: 'btn btn-quiet btn-small', onclick: async () => { const s = await run(() => cp.ai('rekey', c.id)); if (s) showSetup(c.name, s) } }, 'Set up again'),
      el('button', { type: 'button', class: 'btn btn-quiet btn-small btn-danger', onclick: async () => { if (await confirmAction({ title: `Remove ${c.name}?`, body: 'It can’t use anything here from now on. What it’s already read, it’s read.', confirm: 'Remove' })) run(() => cp.ai('remove', c.id)) } }, 'Remove')),
    c.grants.length
      ? el('ul', { class: 'ai-grants' }, ...c.grants.map((g) => el('li', {}, svg(g.all ? icons.drive : g.folder ? icons.folder : kindIcon(state.files.find((f) => f.docId === g.docId)?.kind)), el('span', { class: 'ai-name' }, g.name), levelPick(`What it may do with ${g.name}`, g.level, (l) => give(what(g), l)),
        el('button', { type: 'button', class: 'btn btn-quiet btn-icon', 'aria-label': `Take ${g.name} back`, title: 'Take it back', onclick: () => give(what(g), null) }, '×'))))
      : el('p', { class: 'fineprint-plain' }, 'It can’t see anything yet.'),
    el('button', { type: 'button', class: 'btn btn-small', onclick: (e) => choose(e.currentTarget, c) }, 'Choose files and folders…'),
    c.log.length
      ? el('details', { class: 'ai-log', 'data-id': c.id, open: open || null }, el('summary', {}, 'What it’s done'), el('ul', {}, ...c.log.map((l) => el('li', {},
        el('div', {}, l.there ? el('button', { type: 'button', class: 'link-button', onclick: () => openFile(l.docId) }, l.title) : el('span', {}, l.title), el('span', { class: 'ai-says' }, ` ${l.says}${l.n > 1 ? `, and ${plural(l.n - 1, 'change')} before it` : ''}, ${ago(l.at)}`)),
        l.undone ? el('span', { class: 'ai-says' }, 'Put back') : l.before && l.there ? el('button', { type: 'button', class: 'btn btn-quiet btn-small', onclick: () => putBack(c, l) }, 'Put back') : null))))
      : null)
}

async function putBack (c, l) {
  if (!await confirmAction({ title: `Put “${l.title}” back?`, body: `It goes back to how it was before ${c.name} changed it, ${ago(l.at)}. If anyone’s changed it since, that goes too; it’s all still in the file’s history.`, confirm: 'Put back', danger: false })) return
  if (await run(async () => { await cp.ai('putBack', l.id); return true })) toast(`“${l.title}” is as it was`)
}

function choose (anchor, c) {
  const has = c.grants.flatMap((g) => (g.all ? ['all'] : g.folderId ? [`d ${g.folderId}`] : [`f ${g.docId}`]))
  const things = [
    ...state.folders.map((f) => ({ id: `d ${f.id}`, name: f.name, note: 'and all that’s in it', icon: svg(icons.folder) })),
    ...state.files.filter((f) => !f.trashedAt && !['folder', 'task', 'mail'].includes(f.kind) && f.title).sort((a, b) => (b.lastChangeAt || 0) - (a.lastChangeAt || 0)).map((f) => ({ id: `f ${f.docId}`, name: f.title, icon: svg(kindIcon(f.kind, f.thumb?.kind)) }))
  ]
  const all = { id: 'all', name: 'Everything in your Drive', icon: svg(icons.drive) }
  pickList(anchor, {
    items: (q) => [...(q ? [] : [all]), ...things.filter((x) => !q || x.name.toLowerCase().includes(q))],
    chosen: has,
    many: true,
    placeholder: 'Find a file or folder…',
    onPick: (id, on) => run(() => cp.ai('give', c.id, id === 'all' ? { all: true } : id[0] === 'd' ? { folderId: id.slice(2) } : { docId: id.slice(2) }, on ? 'read' : null))
  })
}

// ---- letting one in -----------------------------------------------------------------------

async function letIn () {
  const pick = (value, label, hint) => el('label', { class: 'choice' }, el('input', { type: 'radio', name: 'which', value, checked: value === 'claude' || null }), el('span', {}, el('span', {}, label), el('span', { class: 'hint' }, hint)))
  const res = await dialog({
    title: 'Let an AI in',
    body: 'It starts with nothing. You choose which files and folders it can read, which it can change, and which documents it can only suggest changes to, for you to accept or reject. What it reads goes to whoever makes that AI, so think of the people who share those files with you.',
    fields: [el('fieldset', { class: 'choices', 'aria-label': 'Which one' }, pick('claude', 'Claude', 'The app on this computer'), pick('code', 'Claude Code', 'In a terminal'), pick('cursor', 'Cursor', 'The editor'), pick('other', 'Another', 'Anything that takes MCP servers'))],
    confirm: 'Next'
  })
  if (res?.action !== 'confirm') return
  const which = res.data.which
  const name = which === 'other' ? await promptText({ title: 'What’s it called?', label: 'Name', placeholder: 'ChatGPT', confirm: 'Next' }) : { claude: 'Claude', code: 'Claude Code', cursor: 'Cursor' }[which]
  if (!name) return
  const s = await run(() => cp.ai('add', name))
  if (s) await showSetup(name, s, which)
}

// Its settings: put in place for apps we know, or to copy. The key in them
// is shown only now.
async function showSetup (name, s, which = { Claude: 'claude', Cursor: 'cursor', 'Claude Code': 'code' }[name] || 'other') {
  const known = s.apps.find((a) => a.id === which && a.here)
  const copy = (text, says) => el('div', { class: 'ai-copy' }, el('pre', {}, text), el('button', { type: 'button', class: 'btn btn-small', onclick: async () => { await cp.copyText(text); toast(says) } }, 'Copy'))
  const res = await dialog({
    title: `Set up ${name}`,
    wide: true,
    body: known
      ? el('div', {}, el('p', {}, `commonplace can add itself to ${name}’s settings on this computer. Then restart ${name}.`), el('details', {}, el('summary', {}, 'Or do it yourself'), copy(s.json, 'Copied')))
      : which === 'code' ? el('div', {}, el('p', {}, 'Run this once in a terminal:'), copy(s.claudeCode, 'Copied. Paste it in a terminal.'))
        : el('div', {}, el('p', {}, `Add this to ${name}’s MCP settings, then restart it. It’s only shown now: whoever has it can use what you give ${name}.`), copy(s.json, 'Copied')),
    confirm: known ? `Add it to ${name}` : 'Done',
    cancel: known ? 'Not now' : null
  })
  if (known && res?.action === 'confirm') { if (await run(async () => { await cp.ai('install', which); return true })) toast(`Added. Restart ${name} to finish.`) }
}

// ---- from a file's or folder's menu --------------------------------------------------------------

export const aiEntry = (what, name) => ({ label: 'AI access…', icon: icons.spark, onSelect: () => accessDialog(what, name) })

async function accessDialog (what, name) {
  const clients = await cp.ai('list')
  if (!clients.length) { window.dispatchEvent(new CustomEvent('commonplace:settings', { detail: { page: 'ai' } })); return }
  const has = (c) => c.grants.find((g) => (what.folderId ? g.folderId === what.folderId : g.docId === what.docId))?.level || null
  await dialog({
    title: `AI access to “${name}”`,
    body: what.folderId ? 'For everything in the folder, now and later.' : 'For this file. It may have it through a folder too: see Settings, under AI tools.',
    fields: [el('ul', { class: 'ai-grants' }, ...clients.map((c) => el('li', {}, el('span', { class: 'ai-name' }, c.name), levelPick(`What ${c.name} may do`, has(c), (l) => run(() => cp.ai('give', c.id, what, l)), true))))],
    confirm: 'Done',
    cancel: null
  })
}

export function initAi () {
  cp.onAiChanged(() => { if ($('#profile-dialog').open) renderAi().catch(() => {}) })
  // Once for each file it starts on, however much it does there.
  cp.onAiDid(({ name, docId, title, id, before, says }) => {
    const file = title || 'a file'
    if (before) toast(`${name} changed ${file}`, { label: 'Put it back', run: () => putBack({ name }, { id, docId, title, at: Date.now() }) }, { timeout: 8000 })
    else toast(`${name} ${says[0].toLowerCase()}${says.slice(1)} in ${file}`, { label: 'Open', run: () => openFile(docId) }, { timeout: 8000 })
  })
}
