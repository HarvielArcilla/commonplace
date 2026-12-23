// The panel beside a board for the task that's open: everything a task can
// hold. What it doesn't have yet stays out of the way, behind "Add".

import { readLists, readCard, addCard, updateCard, deleteCard } from '@commonplace/tasks/model'
import {
  issueKey, setIssueFields, epics, epicProgress, isFinished, PRIORITIES, LINK_TYPES, readSprints, moveToSprint,
  addLink, linksOf, removeLink, findByKey
} from '@commonplace/tasks/issues'
import { cleanLabels, labelsOf, allLabels, addSteps, setStep, deleteStep, stepsOf, partsOf, canBePartOf, addRef, removeRef, refsOf, cleanRepeat, repeatName, UNITS } from '@commonplace/tasks/parts'
import { cardsDoc } from '@commonplace/tasks/where'
import { readFields, fieldKey, cleanValue } from '@commonplace/tasks/fields'
import { linesOf } from '@commonplace/tasks/quick'
import { el, svg, ago, openMenu, dialog, toast, promptText, cleanError, plural } from './ui.js'
import { icons, kindIcon } from './icons.js'
import { state, cp, openFile, can } from './state.js'
import { contacts, knownPerson } from './people.js'
import { PRIORITY_MARK, typesOf, typeOf, typeMark, memberNames, members, allCardsOf, moveChecked, planned } from './task-common.js'

const option = (value, label, on = false) => el('option', { value, selected: on || null }, label)
const field = (label, control, cls = '') => el('label', { class: `field ${cls}`.trim() }, label, control)

export function drawPanel (v, force = false) {
  if (v.alone || force) v.known = {}
  const c = v.open && readCard(v.ydoc, v.open)
  v.panel.hidden = !c
  if (!c) { v.panel.replaceChildren(); v.panelFor = null; return }
  if (v.panelFor !== c.id || force) { v.panelFor = c.id; v.started = new Set(); build(v, c) }
  fill(v, c)
}

function build (v, c) {
  const ro = !v.writable || null
  const patch = (p) => updateCard(v.ydoc, c.id, p)
  const set = (p) => setIssueFields(v.ydoc, c.id, p)
  const part = (name) => el('div', { class: `panel-part panel-${name}` })
  v.panel.replaceChildren(
    el('div', { class: 'panel-head' },
      el('h2', { class: 'panel-key' }, 'Task'),
      v.writable ? el('button', { type: 'button', class: 'btn btn-quiet btn-icon', title: 'More', 'aria-label': 'More for this task', onclick: (e) => moreMenu(v, e.currentTarget, c.id) }, svg(icons.more)) : null,
      el('button', { type: 'button', class: 'btn btn-quiet btn-icon', title: 'Close', 'aria-label': 'Close', onclick: () => v.openCard(null) }, '×')),
    el('div', { class: 'card-fields' },
      el('textarea', { class: 'panel-title', rows: '2', placeholder: 'Task', 'aria-label': 'Task', readOnly: ro, oninput: (e) => patch({ title: e.target.value.replace(/\n/g, ' ') }) }),
      part('was'), part('asked'),
      el('div', { class: 'panel-pair' },
        field('List', el('select', { class: 'panel-list', disabled: ro, onchange: (e) => { if (!moveChecked(v, c.id, e.target.value, null)) drawPanel(v, true) } })),
        el('label', { class: 'check panel-ticked' }, el('input', { type: 'checkbox', class: 'panel-done', disabled: ro, onchange: (e) => patch({ done: e.target.checked }) }), 'Done')),
      el('div', { class: 'panel-pair' },
        field('Assigned to', el('select', { class: 'panel-who', disabled: ro, onchange: (e) => assign(v, e.target.value || null, patch) })),
        field('Priority', el('select', { class: 'panel-priority', disabled: ro, onchange: (e) => set({ priority: e.target.value || null }) }, option('', 'None'), ...PRIORITIES.map((p) => option(p, `${PRIORITY_MARK[p][0]} ${PRIORITY_MARK[p][1]}`))))),
      el('div', { class: 'panel-pair' },
        field('Starts', el('input', { type: 'date', class: 'panel-start', readOnly: ro, onchange: (e) => patch({ start: e.target.value || null }) }), 'panel-starts'),
        field('Due', el('input', { type: 'date', class: 'panel-due', readOnly: ro, onchange: (e) => patch({ due: e.target.value || null }) }))),
      el('div', { class: 'issue-fields' },
        field('Type', el('select', { class: 'panel-type', disabled: ro, onchange: (e) => set({ type: e.target.value }) })),
        field('Points', el('input', { type: 'number', min: '0', step: '0.5', class: 'panel-points', readOnly: ro, onchange: (e) => set({ estimate: e.target.value }) }), 'for-work'),
        field('Sprint', el('select', { class: 'panel-sprint', disabled: ro, onchange: (e) => moveToSprint(v.ydoc, c.id, e.target.value || null) }), 'for-work'),
        field('Epic', el('select', { class: 'panel-epic', disabled: ro, onchange: (e) => set({ epic: e.target.value || null }) }), 'for-work')),
      part('own'),
      part('labels'),
      field('Notes', el('textarea', { class: 'panel-notes', rows: '5', readOnly: ro, placeholder: 'Details…', oninput: (e) => patch({ notes: e.target.value }) })),
      part('steps'), part('parts'), part('links'), part('refs'), part('talk'),
      v.writable ? part('add') : null,
      el('p', { class: 'fineprint-plain' }, `Added ${new Date(c.created || Date.now()).toLocaleDateString()}`)))
}

function fill (v, c) {
  const at = (sel) => v.panel.querySelector(sel)
  const set = (sel, value) => { const n = at(sel); if (n && document.activeElement !== n) n.value = value ?? '' }
  // (A part someone's typing in is left alone until they're done.)
  const part = (name, ...nodes) => { const box = at(`.panel-${name}`); if (box && !(box.contains(document.activeElement) && document.activeElement.matches('input:not([type=checkbox]), select'))) { box.replaceChildren(...nodes.filter(Boolean)); box.hidden = !nodes.some(Boolean) } }
  const cards = allCardsOf(v)
  set('.panel-title', c.title)
  set('.panel-notes', c.notes)
  set('.panel-start', c.start)
  set('.panel-due', c.due)
  set('.panel-points', c.estimate)
  set('.panel-priority', c.priority)
  at('.panel-done').checked = Boolean(c.done)
  at('.panel-list').replaceChildren(...readLists(v.ydoc).map((l) => option(l.id, l.name || 'Untitled list', l.id === c.list)))
  const key = issueKey(v.ydoc, c)
  at('.panel-key').replaceChildren(...(key ? [typeMark(v.ydoc, c), ` ${typeOf(v.ydoc, c).name} ${key}`] : [typeOf(v.ydoc, c).name]))
  at('.issue-fields').hidden = !planned(v)
  if (v.alone) for (const n of ['.panel-list', '.panel-who']) at(n).closest('label').hidden = true
  at('.panel-starts').hidden = c.type === 'milestone'
  for (const n of v.panel.querySelectorAll('.for-work')) n.hidden = c.type === 'epic' || c.type === 'milestone'
  at('.panel-type').replaceChildren(...typesOf(v.ydoc).map((t) => option(t.id, t.name, t.id === (c.type || 'task'))))
  at('.panel-sprint').replaceChildren(option('', 'Backlog'), ...readSprints(v.ydoc).filter((s) => s.state !== 'closed' || s.id === c.sprint).map((s) => option(s.id, s.state === 'active' ? `${s.name} (now)` : s.name, s.id === c.sprint)))
  at('.panel-epic').replaceChildren(option('', 'None'), ...epics(v.ydoc).filter((e) => e.id !== c.id).map((e) => option(e.id, e.title || 'Untitled epic', e.id === c.epic)))
  fillPeople(v, c)

  part('was', c.was?.length ? el('p', { class: 'fineprint-plain' }, `Was ${c.was.join(', then ')}`) : null)
  part('asked', c.asked ? el('p', { class: 'fineprint-plain' }, `Asked for by ${c.asked.name}. `, state.files.some((f) => f.docId === c.asked.queue) ? el('button', { type: 'button', class: 'link-button', onclick: () => openFile(c.asked.queue, { request: c.asked.request }) }, 'See the request') : null) : null)
  part('own', ...readFields(v.ydoc).map((f) => ownField(v, c, f)))
  part('labels', ...labels(v, c, cards))
  part('steps', ...steps(v, c))
  part('parts', ...parts(v, c, cards))
  part('links', ...links(v, c))
  part('refs', ...refs(v, c))
  part('add', addMenu(v, c))
  if (isFile(v)) drawTalk(v, c)
}

// Its tasks are files (a project's, or one on its own), not a list's.
const isFile = (v) => cardsDoc(v.ydoc) !== v.ydoc

// ---- its parts --------------------------------------------------------------------

const heading = (text, count = null) => el('p', { class: 'panel-heading' }, text, count ? el('span', { class: 'list-count' }, count) : null)
const off = (label, run) => el('button', { type: 'button', class: 'btn btn-quiet btn-icon row-off', 'aria-label': label, title: label, onclick: run }, '×')
// A line to add to a list with; Enter adds and keeps going.
const adder = (placeholder, add, extra = {}) => el('input', { class: 'panel-adder', placeholder, 'aria-label': placeholder, ...extra, onkeydown: (e) => { if (e.key !== 'Enter' || e.isComposing) return; e.preventDefault(); const n = e.target; const t = n.value.trim(); n.value = ''; if (t) add(t) } })
// After adding, the part is drawn again around the line, which keeps focus.
function again (v, name) { document.activeElement?.blur(); drawPanel(v); v.panel.querySelector(`.panel-${name} .panel-adder`)?.focus() }

function ownField (v, c, f) {
  const now = c[fieldKey(f.id)]
  const save = (value) => { const clean = cleanValue(f, value); if (value && clean == null) toast(f.type === 'link' ? 'That isn’t a web address.' : 'That doesn’t fit this field.'); updateCard(v.ydoc, c.id, { [fieldKey(f.id)]: clean }) }
  const ro = !v.writable || null
  if (f.type === 'check') return el('label', { class: 'check' }, el('input', { type: 'checkbox', checked: now || null, disabled: ro, onchange: (e) => save(e.target.checked) }), f.name)
  if (f.type === 'choice') return field(f.name, el('select', { disabled: ro, onchange: (e) => save(e.target.value) }, option('', '–'), ...f.options.map((o) => option(o, o, o === now))))
  return field(f.name, el('input', { type: { number: 'number', date: 'date' }[f.type] || 'text', step: f.type === 'number' ? 'any' : null, value: now ?? '', readOnly: ro, onchange: (e) => { save(e.target.value); e.target.blur() } }))
}

function labels (v, c, cards) {
  const mine = labelsOf(c)
  if (!mine.length && !v.started.has('labels')) return []
  const put = (list) => updateCard(v.ydoc, c.id, { labels: cleanLabels(list) })
  return [heading('Labels'), el('div', { class: 'panel-chips' },
    ...mine.map((l) => el('span', { class: 'chip label' }, l, v.writable ? el('button', { type: 'button', 'aria-label': `Remove ${l}`, onclick: () => put(mine.filter((x) => x !== l)) }, '×') : null)),
    v.writable ? adder('Add a label', (t) => { put([...mine, ...t.split(',')]); again(v, 'labels') }, { list: 'known-labels' }) : null,
    el('datalist', { id: 'known-labels' }, ...allLabels(cards).filter((l) => !mine.includes(l.name)).map((l) => el('option', { value: l.name }))))]
}

function steps (v, c) {
  const all = stepsOf(c)
  if (!all.length && !v.started.has('steps')) return []
  return [heading('Checklist', all.length ? `${all.filter((s) => s.done).length} of ${all.length}` : null), el('ul', { class: 'panel-steps' }, ...all.map((s) => el('li', { class: s.done ? 'done' : null },
    el('input', { type: 'checkbox', checked: s.done || null, disabled: !v.writable || null, 'aria-label': s.text, onchange: (e) => setStep(v.ydoc, c.id, s.id, { done: e.target.checked }) }),
    el('input', { class: 'step-text', value: s.text, 'aria-label': 'Step', readOnly: !v.writable || null, onchange: (e) => { const t = e.target.value.trim(); if (t) setStep(v.ydoc, c.id, s.id, { text: t }); else deleteStep(v.ydoc, c.id, s.id) }, onkeydown: (e) => { if (e.key === 'Enter') e.target.blur() } }),
    v.writable ? off(`Remove “${s.text}”`, () => deleteStep(v.ydoc, c.id, s.id)) : null))),
  v.writable ? adder('Add a step', (t) => { addSteps(v.ydoc, c.id, [t]); again(v, 'steps') }, { onpaste: (e) => { const lines = linesOf(e.clipboardData.getData('text/plain')); if (lines.length < 2) return; e.preventDefault(); addSteps(v.ydoc, c.id, lines); again(v, 'steps') } }) : null]
}

const taskLink = (v, c) => el('button', { type: 'button', class: 'link-button', onclick: () => v.openCard(c.id) }, `${issueKey(v.ydoc, c) ? `${issueKey(v.ydoc, c)} ` : ''}${c.title || 'Untitled task'}`)

// Tasks that are parts of this one (or in it, for an epic), and what it's
// part of itself.
function parts (v, c, cards) {
  const epic = c.type === 'epic'
  const inside = epic ? cards.filter((x) => x.epic === c.id) : partsOf(cards, c.id)
  const parent = c.parent && readCard(v.ydoc, c.parent)
  if (!inside.length && !parent && !epic && !v.started.has('parts')) return []
  const p = epic ? epicProgress(v.ydoc, c.id) : null
  const add = (title) => { addCard(v.ydoc, readLists(v.ydoc)[0]?.id, title, { fields: epic ? { epic: c.id } : { parent: c.id, epic: c.epic || null, sprint: c.sprint || null } }); again(v, 'parts') }
  return [
    parent ? el('p', { class: 'fineprint-plain' }, 'Part of ', taskLink(v, parent), v.writable ? off('It isn’t part of that', () => updateCard(v.ydoc, c.id, { parent: null })) : null) : null,
    inside.length || epic || v.started.has('parts') ? heading(epic ? 'Tasks in this epic' : 'Tasks in it', inside.length ? `${p ? p.done : inside.filter((x) => isFinished(v.ydoc, x)).length} of ${inside.length}` : null) : null,
    inside.length ? el('ul', { class: 'panel-steps' }, ...inside.map((x) => el('li', { class: isFinished(v.ydoc, x) ? 'done' : null },
      el('input', { type: 'checkbox', checked: isFinished(v.ydoc, x) || null, disabled: !v.writable || null, 'aria-label': x.title, onchange: (e) => updateCard(v.ydoc, x.id, { done: e.target.checked }) }), taskLink(v, x)))) : null,
    v.writable && (inside.length || epic || v.started.has('parts')) ? adder('Add a task', add) : null]
}

function links (v, c) {
  const all = linksOf(v.ydoc, c.id)
  if (!all.length) return []
  return [heading('Links'), el('ul', { class: 'panel-links' }, ...all.map((l) => {
    const other = readCard(v.ydoc, l.other)
    return el('li', {}, el('span', { class: 'link-label' }, l.label), ' ', taskLink(v, other), isFinished(v.ydoc, other) ? el('span', { class: 'fineprint-plain' }, ' (done)') : null, v.writable ? off('Remove link', () => removeLink(v.ydoc, l.id)) : null)
  }))]
}

function refs (v, c) {
  const all = refsOf(c)
  if (!all.length) return []
  return [heading('Files and pages'), el('ul', { class: 'panel-links' }, ...all.map(({ to }) => {
    const f = state.files.find((x) => x.docId === to)
    const web = /^https?:/i.test(to)
    return el('li', {}, svg(web ? icons.link : kindIcon(f?.kind, f?.thumb?.kind)),
      web ? el('a', { href: to, target: '_blank', rel: 'noreferrer', title: to }, to.replace(/^https?:\/\/(www\.)?/, '').slice(0, 40)) : f ? el('button', { type: 'button', class: 'link-button', onclick: () => openFile(to) }, f.title || 'Untitled') : el('span', { class: 'fineprint-plain' }, 'A file you don’t have'),
      v.writable ? off('Take it off this task', () => removeRef(v.ydoc, c.id, to)) : null)
  }))]
}

function addMenu (v, c) {
  const start = (name) => () => { v.started.add(name); drawPanel(v); v.panel.querySelector(`.panel-${name} .panel-adder`)?.focus() }
  const add = (label, run, mark = '+') => el('button', { type: 'button', class: 'link-button', onclick: run }, `${mark} ${label}`)
  return el('div', { class: 'panel-adds' },
    labelsOf(c).length || v.started.has('labels') ? null : add('Label', start('labels')),
    stepsOf(c).length || v.started.has('steps') ? null : add('Checklist', start('steps')),
    v.alone || c.type === 'epic' || v.started.has('parts') || partsOf(allCardsOf(v), c.id).length ? null : add('Tasks in it', start('parts')),
    add('File…', () => fileRef(v, c.id)),
    add('Web address…', () => webRef(v, c.id)),
    v.alone ? null : add('Link to a task…', () => linkDialog(v, c.id)),
    add(c.repeat ? repeatName(c.repeat) : 'Repeat…', () => repeatDialog(v, c), c.repeat ? '↻' : '+'))
}

function moreMenu (v, anchor, id) {
  const c = readCard(v.ydoc, id)
  if (!c) return
  const key = issueKey(v.ydoc, c)
  openMenu(anchor, [
    { label: v.alone ? 'Move to a project…' : 'Move to…', hint: 'With its comments, checklist and links', icon: icons.project, onSelect: () => moveDialog(v, id) },
    { label: 'Make a copy', disabled: v.alone, onSelect: () => v.openCard(copyCard(v, c)) },
    { label: 'Make it part of another task…', disabled: v.alone || c.type === 'epic' || c.type === 'milestone', onSelect: () => partOfDialog(v, id) },
    key ? { label: `Copy “${key}”`, onSelect: () => navigator.clipboard.writeText(key) } : null,
    { sep: true },
    { label: 'Delete', danger: true, onSelect: () => { if (v.alone) { cp.trashFile(id); v.openCard(null); return } const n = partsOf(allCardsOf(v), id).length; deleteCard(v.ydoc, id); v.openCard(null); toast(n ? `Deleted. The ${plural(n, 'task')} in it stayed.` : 'Task deleted', { label: 'Undo', run: () => v.undo.undo() }) } }
  ].filter(Boolean), { align: 'end', label: 'Task' })
}

function copyCard (v, c) {
  const { id, num, created, finishedAt, done, pos, rank, next, asked, title, list, was, series, talk, ...rest } = c
  const copy = addCard(v.ydoc, list, `${title} (copy)`, { fields: rest })
  for (const s of stepsOf(c)) setStep(v.ydoc, copy, s.id, { done: false })
  return copy
}

// What people have said on a task: in its own file, so it goes where the
// task goes (drive/parts/tasks.js).
async function drawTalk (v, c) {
  const box = v.panel.querySelector('.panel-talk')
  const file = state.files.find((f) => f.docId === v.o.docId)
  if (!box || box.contains(document.activeElement) || (box.dataset.said === `${c.id} ${c.talk || 0}` && box.childElementCount)) return
  const said = await cp.work('taskTalk', c.id).catch(() => null)
  if (!box.isConnected || v.panelFor !== c.id || !said) return
  box.dataset.said = `${c.id} ${c.talk || 0}`
  box.hidden = !said.length && !can(file, 'comment')
  const say = async (t) => { try { await cp.work('sayOnTask', c.id, t); document.activeElement?.blur(); box.dataset.said = ''; await drawTalk(v, { ...c, talk: said.length + 1 }); box.querySelector('.panel-adder')?.focus() } catch (err) { toast(cleanError(err)) } }
  box.replaceChildren(heading('Comments', said.length || null),
    said.length ? el('ol', { class: 'request-messages' }, ...said.map((m) => el('li', {}, el('p', { class: 'request-by' }, `${m.mine ? 'You' : m.name}, ${ago(m.at)}`), el('p', {}, m.text)))) : '',
    can(file, 'comment') ? adder('Write a comment; @ a name tells them', say) : '')
}

// ---- dialogs ------------------------------------------------------------------------

async function moveDialog (v, id) {
  const places = state.files.filter((f) => f.kind === 'project' && !f.trashedAt && f.docId !== v.o.docId && can(f, 'edit')).sort((a, b) => (a.title || '').localeCompare(b.title || ''))
  if (!places.length && v.alone) { toast('There’s no project to move it to yet.'); return }
  const c = v.card(id)
  const res = await dialog({
    title: `Move “${c.title || 'Untitled task'}”`,
    body: 'Everything on it goes too, and the tasks in it. Whoever has the place it goes to has it from then on; whoever only had it here doesn’t.',
    fields: [field('To', el('select', { name: 'to' }, ...places.map((f) => option(f.docId, f.title || 'Untitled project')), v.alone ? null : option('', 'My inbox (just me)')))],
    confirm: 'Move'
  })
  if (!res) return
  try {
    await cp.work('moveTask', id, res.data.to || null, isFile(v) ? {} : { from: v.o.docId })
    v.openCard(null)
    toast(`Moved to ${res.data.to ? places.find((f) => f.docId === res.data.to).title : 'your inbox'}`, { label: 'Open', run: () => openFile(id) })
  } catch (err) { toast(cleanError(err)) }
}

async function fileRef (v, id) {
  const { pickFiles } = await import('./project-view.js')
  const ids = await pickFiles({ title: 'Files and folders for this task', confirm: 'Add', taken: new Set([v.o.docId, ...refsOf(readCard(v.ydoc, id)).map((r) => r.to)]) })
  try { for (const x of ids || []) addRef(v.ydoc, id, x, state.me.userId) } catch (err) { toast(cleanError(err)) }
}

async function webRef (v, id) {
  const url = await promptText({ title: 'Add a web address', label: 'Address', placeholder: 'https://', confirm: 'Add' })
  if (!url) return
  try { addRef(v.ydoc, id, /^[a-z]+:/i.test(url) ? url : `https://${url}`, state.me.userId) } catch (err) { toast(cleanError(err)) }
}

async function repeatDialog (v, c) {
  const unit = el('select', { name: 'unit' }, ...Object.entries(UNITS).map(([k, name]) => option(k, `${name}s`, k === (c.repeat?.unit || 'week'))))
  const res = await dialog({
    title: 'Repeat this task',
    body: 'When it’s finished, the next one is made with its new date and a fresh checklist.',
    fields: [el('div', { class: 'field-row' }, field('Every', el('input', { type: 'number', name: 'every', min: '1', max: '365', value: String(c.repeat?.every || 1) })), el('label', { class: 'field' }, ' ', unit))],
    confirm: 'Repeat',
    extraActions: c.repeat ? [{ label: 'Stop repeating', value: 'off' }] : [],
    validate: (d) => (cleanRepeat(d) ? null : 'Choose a number from 1 to 365.')
  })
  if (res) updateCard(v.ydoc, c.id, { repeat: res.action === 'off' ? null : cleanRepeat(res.data) })
}

function findTarget (v, others, text) {
  const t = String(text || '').trim()
  if (!t) return null
  const byKey = findByKey(v.ydoc, t.split(/\s+/)[0])
  if (byKey && others.some((c) => c.id === byKey.id)) return byKey
  return others.find((c) => (c.title || '').toLowerCase() === t.toLowerCase()) || others.find((c) => (c.title || '').toLowerCase().includes(t.toLowerCase())) || null
}

// A task on this board, found by its key or title.
function pickTask (v, others) {
  const input = el('input', { name: 'to', list: 'link-targets', placeholder: 'A key or title', autocomplete: 'off' })
  return [input, el('datalist', { id: 'link-targets' }, ...others.map((c) => el('option', { value: issueKey(v.ydoc, c) ? `${issueKey(v.ydoc, c)} ${c.title}` : c.title })))]
}

async function linkDialog (v, id) {
  const others = allCardsOf(v).filter((c) => c.id !== id)
  const type = el('select', { name: 'type' }, ...Object.entries(LINK_TYPES).map(([k, [label]]) => option(k, label)))
  const res = await dialog({
    title: 'Link to another task',
    fields: [el('div', { class: 'field-row' }, field('This task', type), el('label', { class: 'field link-target' }, 'Task', ...pickTask(v, others)))],
    confirm: 'Link',
    validate: (d) => (findTarget(v, others, d.to) ? null : 'There’s no task like that here.')
  })
  if (!res) return
  try { addLink(v.ydoc, id, findTarget(v, others, res.data.to).id, res.data.type) } catch (err) { toast(err.message) }
}

async function partOfDialog (v, id) {
  const others = allCardsOf(v).filter((c) => c.type !== 'epic' && c.type !== 'milestone' && canBePartOf(v.ydoc, id, c.id))
  const res = await dialog({ title: 'Part of which task?', fields: [el('label', { class: 'field' }, 'Task', ...pickTask(v, others))], confirm: 'Put it there', validate: (d) => (findTarget(v, others, d.to) ? null : 'There’s no task like that here.') })
  if (res) updateCard(v.ydoc, id, { parent: findTarget(v, others, res.data.to).id })
}

// ---- who it's for ----------------------------------------------------------------------

function fillPeople (v, c) {
  const who = v.panel.querySelector('.panel-who')
  const put = (list) => {
    const names = memberNames(v)
    // Your contacts who are on commonplace, and not on this board yet.
    const seen = new Set([state.me.userId, ...Object.keys(names)])
    const extra = list.filter((k) => k.person && !seen.has(k.person.userId) && seen.add(k.person.userId))
    who.replaceChildren(option('', 'Nobody'),
      ...Object.entries(names).map(([id, name]) => option(id, id === state.me.userId ? `${name} (you)` : name, id === c.assignee)),
      extra.length ? el('optgroup', { label: 'From your contacts' }, ...extra.map((k) => option(k.person.userId, k.name || k.person.name || 'Someone', k.person.userId === c.assignee))) : '')
  }
  put([])
  contacts().then((list) => { if (who.isConnected && document.activeElement !== who) put(list) })
}

// Giving a task to someone from your contacts who isn't on the board yet:
// it's theirs, and they see it once you share the board with them.
function assign (v, userId, patch) {
  patch({ assignee: userId })
  if (!userId || members(v).some((m) => m.userId === userId)) return
  toast(`${knownPerson(userId)?.name || 'They'} can’t see this yet.`, { label: 'Share it', run: async () => (await import('./share.js')).shareDialog(v.o.docId) }, { timeout: 8000 })
}
