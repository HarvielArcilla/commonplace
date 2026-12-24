// A task's page: what's needed, written as a document together; how it's
// going; what it's made of and waits for; and its story, which is what
// people have said and everything that's been done to it. Beside it, the
// facts: where it's got to, whose it is, when it's due. What a task doesn't
// have stays out of the way, behind "Add". (task-window.js puts it up.)

import { readLists, readCard, addCard, updateCard, deleteCard } from '@commonplace/tasks/model'
import {
  issueKey, setIssueFields, epics, epicProgress, isFinished, isWork, PRIORITIES, readSprints, moveToSprint
} from '@commonplace/tasks/issues'
import { cleanLabels, labelsOf, allLabels, addSteps, setStep, deleteStep, stepsOf, partsOf, addRef, removeRef, refsOf, cleanRepeat, repeatName, UNITS } from '@commonplace/tasks/parts'
import { readFields, fieldKey, cleanValue } from '@commonplace/tasks/fields'
import { HOW } from '@commonplace/tasks/story'
import { linesOf } from '@commonplace/tasks/quick'
import { el, svg, ago, openMenu, dialog, toast, promptText, cleanError, plural } from './ui.js'
import { icons, kindIcon } from './icons.js'
import { state, cp, openFile, can } from './state.js'
import { atMenu } from './at-menu.js'
import { contacts, knownPerson } from './people.js'
import { linksOf } from '@commonplace/tasks/links'
import { linkDialog, linkParts, partOfDialog, setDates } from './task-links.js'
import { PRIORITY_MARK, kindsOf, typeOf, memberNames, members, allCardsOf, moveChecked, sprintsOn, dayName } from './task-common.js'

const option = (value, label, on = false) => el('option', { value, selected: on || null }, label)
const field = (label, control, cls = '') => el('label', { class: `field ${cls}`.trim() }, label, control)
const fact = (label, control, cls = '') => el('label', { class: `fact ${cls}`.trim() }, el('span', {}, label), control)

const ASKS = {
  task: 'What’s needed, and how you’ll know it’s done',
  bug: 'What happens, what should happen instead, and how to see it',
  story: 'Who wants what, and why',
  epic: 'What this adds up to, and how you’ll know it’s done',
  milestone: 'What has to be true by this day'
}
export const asks = (c) => ASKS[c?.type] || ASKS.task

// v.panel is the page; v.text, the box its document goes in.
export function buildPage (v, c) {
  const ro = !v.writable || null
  const patch = (p) => updateCard(v.ydoc, c.id, p)
  const set = (p) => setIssueFields(v.ydoc, c.id, p)
  const part = (name) => el('div', { class: `panel-part panel-${name}` })
  const title = el('textarea', { class: 'task-name', rows: '1', placeholder: 'What’s to be done?', 'aria-label': 'Task', readOnly: ro, oninput: () => { patch({ title: title.value.replace(/\n/g, ' ') }); grow(title) }, onkeydown: (e) => { if (e.key === 'Enter') { e.preventDefault(); v.toText() } } })
  v.started = new Set()
  v.told = ''
  v.panel.replaceChildren(
    el('div', { class: 'task-main' },
      el('header', { class: 'task-top' }, el('p', { class: 'task-crumbs' }), title, el('div', { class: 'task-going' })),
      part('asked'),
      el('section', { class: 'task-needed' }, v.text),
      part('steps'), part('parts'), part('links'), part('refs'),
      v.writable ? part('add') : null,
      el('section', { class: 'task-story' }, el('h2', {}, 'Updates'), sayBox(v, c), el('ol', { class: 'story' }))),
    el('aside', { class: 'task-side', 'aria-label': 'About this task' },
      el('div', { class: 'task-state' },
        el('select', { class: 'panel-list tool-select', 'aria-label': 'Where it’s got to', disabled: ro, onchange: (e) => { if (!moveChecked(v, c.id, e.target.value, null)) v.render() } }),
        el('label', { class: 'check panel-ticked' }, el('input', { type: 'checkbox', class: 'panel-done', disabled: ro, onchange: (e) => patch({ done: e.target.checked }) }), 'Done'),
        v.writable ? el('button', { type: 'button', class: 'btn btn-quiet btn-icon', title: 'More', 'aria-label': 'More for this task', onclick: (e) => moreMenu(v, e.currentTarget, c.id) }, svg(icons.more)) : null),
      fact('For', el('select', { class: 'panel-who', disabled: ro, onchange: (e) => assign(v, e.target.value || null, patch) })),
      fact('Due', el('input', { type: 'date', class: 'panel-due', readOnly: ro, onchange: (e) => setDates(v, c.id, { due: e.target.value || null }) })),
      fact('Starts', el('input', { type: 'date', class: 'panel-start', readOnly: ro, onchange: (e) => patch({ start: e.target.value || null }) }), 'panel-starts'),
      fact('Priority', el('select', { class: 'panel-priority', disabled: ro, onchange: (e) => set({ priority: e.target.value || null }) }, option('', 'None'), ...PRIORITIES.map((p) => option(p, PRIORITY_MARK[p][1])))),
      fact('Kind', el('select', { class: 'panel-type', disabled: ro, onchange: (e) => set({ type: e.target.value }) }), 'for-work'),
      fact('Epic', el('select', { class: 'panel-epic', disabled: ro, onchange: (e) => set({ epic: e.target.value || null }) }), 'for-work'),
      fact('Sprint', el('select', { class: 'panel-sprint', disabled: ro, onchange: (e) => moveToSprint(v.ydoc, c.id, e.target.value || null) }), 'for-work'),
      fact('Points', el('input', { type: 'number', min: '0', step: '0.5', class: 'panel-points', readOnly: ro, placeholder: '–', onchange: (e) => set({ estimate: e.target.value }) }), 'for-work'),
      part('own'), part('labels'),
      el('p', { class: 'fineprint-plain task-made' })))
}

const on = (at) => dayName(new Date(at).toLocaleDateString('sv')).replace(/^(To|Yester)day$/, (d) => d.toLowerCase())
const grow = (box) => { box.style.height = 'auto'; box.style.height = `${box.scrollHeight}px` }

export function fillPage (v, c) {
  v.known = {}
  const at = (sel) => v.panel.querySelector(sel)
  const set = (sel, value) => { const n = at(sel); if (n && document.activeElement !== n) n.value = value ?? '' }
  const show = (sel, on) => { at(sel).closest('label').hidden = !on }
  // (A part someone's typing in is left alone until they're done; a line to
  // add with that's still empty is only waiting, and keeps its place.)
  const part = (name, ...nodes) => { const box = at(`.panel-${name}`); const waiting = box?.contains(document.activeElement) && document.activeElement.matches('.panel-adder') && !document.activeElement.value; if (box && (waiting || !(box.contains(document.activeElement) && document.activeElement.matches('input:not([type=checkbox]), select')))) { box.replaceChildren(...nodes.filter(Boolean)); box.hidden = !nodes.some(Boolean); if (waiting) box.querySelector('.panel-adder')?.focus() } }
  const cards = allCardsOf(v)
  const work = isWork(c)
  set('.task-name', c.title)
  requestAnimationFrame(() => { const n = at('.task-name'); if (n) grow(n) })
  set('.panel-start', c.start)
  set('.panel-due', c.due)
  set('.panel-points', c.estimate)
  set('.panel-priority', c.priority)
  at('.panel-done').checked = Boolean(c.done)
  at('.panel-list').replaceChildren(...readLists(v.ydoc).map((l) => option(l.id, l.name || 'Untitled list', l.id === c.list)))
  for (const n of ['.panel-list', '.panel-who']) if (v.alone) (at(n).closest('.fact') || at(n)).hidden = true
  at('.panel-list').hidden ||= !v.projectId || !work
  show('.panel-start', c.type !== 'milestone')
  const kinds = kindsOf(v.ydoc)
  at('.panel-type').replaceChildren(...kinds.map((t) => option(t.id, t.name, t.id === (c.type || 'task'))))
  const all = epics(v.ydoc).filter((e) => e.id !== c.id)
  at('.panel-epic').replaceChildren(option('', 'None'), ...all.map((e) => option(e.id, e.title || 'Untitled epic', e.id === c.epic)))
  at('.panel-sprint').replaceChildren(option('', 'None yet'), ...readSprints(v.ydoc).filter((s) => s.state !== 'closed' || s.id === c.sprint).map((s) => option(s.id, s.state === 'active' ? `${s.name} (now)` : s.name, s.id === c.sprint)))
  show('.panel-type', work)
  show('.panel-epic', work && all.length > 0)
  show('.panel-sprint', work && sprintsOn(v))
  show('.panel-points', work && (sprintsOn(v) || c.estimate != null))
  fillPeople(v, c)

  crumbs(v, c)
  going(v, c, cards)
  part('asked', c.asked ? el('p', { class: 'fineprint-plain' }, `Asked for by ${c.asked.name}. `, state.files.some((f) => f.docId === c.asked.queue) ? el('button', { type: 'button', class: 'link-button', onclick: () => openFile(c.asked.queue, { request: c.asked.request }) }, 'See the request') : null) : null)
  part('own', ...readFields(v.ydoc).map((f) => ownField(v, c, f)))
  part('labels', ...labels(v, c, cards))
  part('steps', ...steps(v, c))
  part('parts', ...parts(v, c, cards))
  part('links', ...linkParts(v, c, { heading, off }))
  part('refs', ...refs(v, c))
  part('add', addMenu(v, c))
  at('.task-made').textContent = [`Added ${on(c.created || Date.now())}`, c.was?.length ? `was ${c.was.join(', then ')}` : null, c.finishedAt ? `finished ${on(c.finishedAt)}` : null].filter(Boolean).join(', ')
  tellStory(v, c)
}

// Where it is: its project, the epic or task it's part of, then what it is.
function crumbs (v, c) {
  const project = v.projectId && state.files.find((f) => f.docId === v.projectId)
  const over = [c.epic, c.parent].map((id) => id && readCard(v.ydoc, id)).filter(Boolean)
  const key = issueKey(v.ydoc, c)
  const type = typeOf(v.ydoc, c)
  v.panel.querySelector('.task-crumbs').replaceChildren(...[
    ...(project ? [el('button', { type: 'button', class: 'link-button', onclick: () => openFile(project.docId) }, project.title || 'Untitled project')] : [v.alone ? null : el('span', {}, 'My inbox')]),
    ...over.map((x) => el('button', { type: 'button', class: 'link-button', onclick: () => v.openCard(x.id) }, x.title || 'Untitled'))
  ].filter(Boolean).flatMap((n) => [n, el('span', { class: 'crumb-sep', 'aria-hidden': 'true' }, '/')]),
  el('span', {}, [type.name, key].filter(Boolean).join(' ')))
}

// How it's going, at a glance: how much is done, what it waits for, and the
// last update that said.
function going (v, c, cards) {
  const steps = stepsOf(c)
  const inside = c.type === 'epic' ? cards.filter((x) => x.epic === c.id) : partsOf(cards, c.id)
  const total = steps.length + inside.length
  const done = steps.filter((s) => s.done).length + inside.filter((x) => isFinished(v.ydoc, x)).length
  const finished = isFinished(v.ydoc, c)
  const waits = finished ? [] : linksOf(v.ydoc, c.id).filter((l) => l.name === 'Waits for' && !l.done)
  const box = v.panel.querySelector('.task-going')
  box.replaceChildren(...[
    total ? el('div', { class: 'going-bar', role: 'img', 'aria-label': `${done} of ${total} done` }, el('i', { style: `--done:${done / total}` }), el('span', {}, `${done} of ${total} done`)) : null,
    waits.length ? el('p', { class: 'going-waits' }, 'Waiting for ', ...waits.flatMap((l, i) => [i ? ', ' : '', l.task ? el('button', { type: 'button', class: 'link-button', onclick: () => v.openCard(l.task.id) }, l.task.title || 'Untitled task') : 'something in a project you don’t have'])) : null,
    c.how && !finished ? el('p', { class: 'going-says' }, howMark(c.how.is), ` ${c.how.text} `, el('span', { class: 'story-when' }, ago(c.how.at))) : null
  ].filter(Boolean))
  box.hidden = !box.childElementCount
}
export const howMark = (is) => (HOW[is] ? el('span', { class: `how how-${is}` }, HOW[is]) : null)

// ---- its story --------------------------------------------------------------------

// Saying something: a comment, or an update that says how it's going.
function sayBox (v, c) {
  const file = state.files.find((f) => f.docId === c.id)
  if (!can(file, 'comment')) return ''
  let how = null
  const words = el('textarea', { rows: '2', class: 'say-words', placeholder: 'Say how it’s going, or ask something. @ a name tells them.', 'aria-label': 'Write an update or a comment', oninput: () => grow(words), onkeydown: (e) => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); say() } } })
  atMenu(words, { people: () => members(v) })
  const picks = v.writable ? Object.entries(HOW).map(([is, name]) => el('button', { type: 'button', class: `how how-${is}`, 'aria-pressed': 'false', onclick: (e) => { how = how === is ? null : is; for (const b of picks) b.setAttribute('aria-pressed', String(b === e.currentTarget && how === is)); words.focus() } }, name)) : []
  const say = async () => {
    const text = words.value.trim() || (how ? `${HOW[how]}.` : '')
    if (!text) { words.focus(); return }
    try {
      await cp.work('sayOnTask', c.id, text, how)
      v.o.touched = true
      words.value = ''
      how = null
      for (const b of picks) b.setAttribute('aria-pressed', 'false')
      grow(words)
      v.told = ''
      v.render()
    } catch (err) { toast(cleanError(err)) }
  }
  return el('div', { class: 'say' }, words, el('div', { class: 'say-row' }, ...picks, el('span', { class: 'spacer' }), el('button', { type: 'button', class: 'btn btn-small', onclick: say }, 'Post')))
}

const PRIORITY = (p) => (PRIORITY_MARK[p]?.[1] || 'none').toLowerCase()
const DID = {
  done: (x) => (x.to ? 'finished it' : 'opened it again'),
  list: (x) => (x.to ? `moved it to ${x.to}` : 'moved it'),
  assignee: (x) => (x.to ? (x.to === 'you' && x.mine ? 'took it' : `gave it to ${x.to}`) : `took it from ${x.from}`),
  due: (x) => (x.to ? (x.from ? `moved it from ${dayName(x.from)} to ${dayName(x.to)}` : `made it due ${dayName(x.to)}`) : 'took its date off'),
  priority: (x) => `made its priority ${PRIORITY(x.to)}`,
  type: (x, v) => `made it ${/^[aeio]/i.test(typeOf(v.ydoc, { type: x.to }).name) ? 'an' : 'a'} ${typeOf(v.ydoc, { type: x.to }).name.toLowerCase()}`,
  epic: (x) => (x.to ? `put it in ${x.to}` : `took it out of ${x.from}`),
  sprint: (x) => (x.to ? `put it in ${x.to}` : `took it out of ${x.from}`),
  place: (x) => `moved it to ${x.to || 'an inbox'}${x.from ? ` from ${x.from}` : ''}`
}
const FEW = 3 // changes in a row, before the rest are folded

// Newest first. What people said stands out; what was done is a line each.
async function tellStory (v, c) {
  const all = await cp.work('taskStory', c.id).catch(() => null)
  const list = v.panel.querySelector('.story')
  if (!all || !list) return
  const now = JSON.stringify([all, v.unfolded, Math.floor(Date.now() / 60e3)])
  if (v.told === now) return
  v.told = now
  const who = (x) => (x.mine ? 'You' : x.name)
  const said = (x) => el('li', { class: 'story-said' }, el('p', { class: 'story-by' }, el('strong', {}, who(x)), howMark(x.how), el('span', { class: 'story-when' }, ago(x.at))), el('p', { class: 'story-text' }, x.text))
  const done = (x) => el('li', { class: 'story-did' }, `${who(x)} ${DID[x.what](x, v)}`, el('span', { class: 'story-when' }, ago(x.at)))
  const out = []
  let run = []
  const flush = () => {
    const more = v.unfolded ? 0 : Math.max(0, run.length - FEW)
    out.push(...run.slice(0, run.length - more).map(done))
    if (more) out.push(el('li', { class: 'story-did' }, el('button', { type: 'button', class: 'link-button', onclick: () => { v.unfolded = true; tellStory(v, c) } }, `${plural(more, 'more change')}`)))
    run = []
  }
  for (const x of all.reverse()) if (x.what) run.push(x); else { flush(); out.push(said(x)) }
  flush()
  const by = state.files.find((f) => f.docId === c.id)?.owner
  if (c.created) out.push(el('li', { class: 'story-did' }, `${by ? (by.userId === state.me.userId ? 'You' : by.name) : 'Someone'} added it`, el('span', { class: 'story-when' }, ago(c.created))))
  list.replaceChildren(...out)
}

// ---- its parts --------------------------------------------------------------------

const heading = (text, count = null) => el('p', { class: 'panel-heading' }, text, count ? el('span', { class: 'list-count' }, count) : null)
const off = (label, run) => el('button', { type: 'button', class: 'btn btn-quiet btn-icon row-off', 'aria-label': label, title: label, onclick: run }, '×')
// A line to add to a list with; Enter adds and keeps going.
const adder = (placeholder, add, extra = {}) => el('input', { class: 'panel-adder', placeholder, 'aria-label': placeholder, ...extra, onkeydown: (e) => { if (e.key !== 'Enter' || e.isComposing) return; e.preventDefault(); const n = e.target; const t = n.value.trim(); n.value = ''; if (t) add(t) } })
// After adding, the part is drawn again around the line, which keeps focus.
function again (v, name) { document.activeElement?.blur(); v.render(); v.panel.querySelector(`.panel-${name} .panel-adder`)?.focus() }

function ownField (v, c, f) {
  const now = c[fieldKey(f.id)]
  const save = (value) => { const clean = cleanValue(f, value); if (value && clean == null) toast(f.type === 'link' ? 'That isn’t a web address.' : 'That doesn’t fit this field.'); updateCard(v.ydoc, c.id, { [fieldKey(f.id)]: clean }) }
  const ro = !v.writable || null
  if (f.type === 'check') return el('label', { class: 'check' }, el('input', { type: 'checkbox', checked: now || null, disabled: ro, onchange: (e) => save(e.target.checked) }), f.name)
  if (f.type === 'choice') return fact(f.name, el('select', { disabled: ro, onchange: (e) => save(e.target.value) }, option('', '–'), ...f.options.map((o) => option(o, o, o === now))))
  return fact(f.name, el('input', { type: { number: 'number', date: 'date' }[f.type] || 'text', step: f.type === 'number' ? 'any' : null, value: now ?? '', readOnly: ro, onchange: (e) => { save(e.target.value); e.target.blur() } }))
}

function labels (v, c, cards) {
  const mine = labelsOf(c)
  const put = (list) => updateCard(v.ydoc, c.id, { labels: cleanLabels(list) })
  return [el('span', { class: 'fact-name' }, 'Labels'), el('div', { class: 'panel-chips' },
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

// Tasks that are parts of this one (or in it, for an epic).
function parts (v, c, cards) {
  const epic = c.type === 'epic'
  const inside = epic ? cards.filter((x) => x.epic === c.id) : partsOf(cards, c.id)
  if (!inside.length && !epic && !v.started.has('parts')) return []
  const p = epic ? epicProgress(v.ydoc, c.id) : null
  const add = (title) => { addCard(v.ydoc, readLists(v.ydoc)[0]?.id, title, { fields: epic ? { epic: c.id } : { parent: c.id, epic: c.epic || null, sprint: c.sprint || null } }); again(v, 'parts') }
  return [
    inside.length || epic || v.started.has('parts') ? heading(epic ? 'Tasks in this epic' : 'Tasks in it', inside.length ? `${p ? p.done : inside.filter((x) => isFinished(v.ydoc, x)).length} of ${inside.length}` : null) : null,
    inside.length ? el('ul', { class: 'panel-steps' }, ...inside.map((x) => el('li', { class: isFinished(v.ydoc, x) ? 'done' : null },
      el('input', { type: 'checkbox', checked: isFinished(v.ydoc, x) || null, disabled: !v.writable || null, 'aria-label': x.title, onchange: (e) => updateCard(v.ydoc, x.id, { done: e.target.checked }) }), taskLink(v, x)))) : null,
    v.writable && (inside.length || epic || v.started.has('parts')) ? adder('Add a task', add) : null]
}

function refs (v, c) {
  const all = refsOf(c)
  if (!all.length) return []
  return [heading('Files and pages'), el('ul', { class: 'panel-links' }, ...all.map(({ to }) => {
    const f = state.files.find((x) => x.docId === to)
    const web = /^https?:/i.test(to)
    return el('li', {}, svg(web ? icons.link : kindIcon(f?.kind, f?.thumb?.kind)),
      web ? el('a', { href: to, target: '_blank', rel: 'noreferrer', title: to }, to.replace(/^https?:\/\/(www\.)?/, '').slice(0, 40)) : f ? el('button', { type: 'button', class: 'link-button', 'data-peek': to, onclick: () => openFile(to) }, f.title || 'Untitled') : el('span', { class: 'fineprint-plain' }, 'A file you don’t have'),
      v.writable ? off('Take it off this task', () => removeRef(v.ydoc, c.id, to)) : null)
  }))]
}

function addMenu (v, c) {
  const start = (name) => () => { v.started.add(name); v.render(); v.panel.querySelector(`.panel-${name} .panel-adder`)?.focus() }
  const add = (label, run, mark = '+') => el('button', { type: 'button', class: 'link-button', onclick: run }, `${mark} ${label}`)
  return el('div', { class: 'panel-adds' },
    stepsOf(c).length || v.started.has('steps') ? null : add('Checklist', start('steps')),
    v.alone || c.type === 'epic' || v.started.has('parts') || partsOf(allCardsOf(v), c.id).length ? null : add('Tasks in it', start('parts')),
    add('File…', () => fileRef(v, c.id)),
    add('Web address…', () => webRef(v, c.id)),
    add('Link to a task…', () => linkDialog(v, c.id)),
    add(c.repeat ? repeatName(c.repeat) : 'Repeat…', () => repeatDialog(v, c), c.repeat ? '↻' : '+'))
}

function moreMenu (v, anchor, id) {
  const c = readCard(v.ydoc, id)
  if (!c) return
  const key = issueKey(v.ydoc, c)
  openMenu(anchor, [
    { label: v.alone ? 'Move to a project…' : 'Move to…', hint: 'With its comments, checklist and links', icon: icons.project, onSelect: () => moveDialog(v, id) },
    { label: 'Make a copy', disabled: v.alone, onSelect: () => v.openCard(copyCard(v, c)) },
    { label: 'Make it part of another task…', disabled: v.alone || !isWork(c), onSelect: () => partOfDialog(v, id) },
    c.parent ? { label: 'Take it out of the task it’s in', onSelect: () => updateCard(v.ydoc, id, { parent: null }) } : null,
    { sep: true },
    ...[['task', 'Make it a task', 'Something to do'], ['epic', 'Make it an epic', 'A bigger thing, with tasks in it'], ['milestone', 'Make it a milestone', 'A day by which something’s true']].filter(([t]) => (t === 'task' ? !isWork(c) : t !== c.type)).map(([t, label, hint]) => ({ label, hint, disabled: v.alone, onSelect: () => setIssueFields(v.ydoc, id, { type: t }) })),
    key ? { label: `Copy “${key}”`, onSelect: () => navigator.clipboard.writeText(key) } : null,
    { sep: true },
    { label: 'Delete', danger: true, onSelect: () => { if (v.alone) { cp.trashFile(id); v.openCard(null); return } const n = partsOf(allCardsOf(v), id).length; deleteCard(v.ydoc, id); v.openCard(null); toast(n ? `Deleted. The ${plural(n, 'task')} in it stayed.` : 'Deleted. It’s in the trash.') } }
  ].filter(Boolean), { align: 'end', label: 'Task' })
}

function copyCard (v, c) {
  const { id, num, created, finishedAt, done, pos, rank, next, asked, title, list, was, series, talk, how, noted, ...rest } = c
  const copy = addCard(v.ydoc, list, `${title} (copy)`, { fields: rest })
  for (const s of stepsOf(c)) setStep(v.ydoc, copy, s.id, { done: false })
  return copy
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
    await cp.work('moveTask', id, res.data.to || null)
    toast(`Moved to ${res.data.to ? places.find((f) => f.docId === res.data.to).title : 'your inbox'}`)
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
