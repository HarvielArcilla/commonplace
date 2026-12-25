// How tasks relate (@commonplace/tasks/links): what a task's panel says of
// the others, choosing one to link to, and offering to move what's after a
// task when it's due later than that starts.

import { $t } from '@commonplace/words'
import { allCards, readCard, updateCard } from '@commonplace/tasks/model'
import { issueKey, isFinished } from '@commonplace/tasks/issues'
import { cardMap } from '@commonplace/tasks/where'
import { clash, clashesAfter, comesBefore, link, linksOf, needs, startOf, taskAt, unlink, waitingFor, IN_A_CIRCLE } from '@commonplace/tasks/links'
import { el, svg, dialog, toast, cleanError, listNames } from './ui.js'
import { icons } from './icons.js'
import { state, cp, openFile } from './state.js'
import { dayName } from './work-view.js'

export const nameOf = (t) => t?.title || $t('Untitled task')
const here = (v) => (v.alone ? null : v.o.docId)

// Opens a task: here in the panel, or where it is, in its own tab.
export const goTo = (v, t) => (t.elsewhere ? openFile(t.id) : v.openCard(t.id))

// ---- making and breaking ---------------------------------------------------------------

// how: 'waits' (this for that), 'holds' (that for this), 'relates', 'copies'.
export async function relate (v, id, other, how) {
  const [from, to, type] = how === 'holds' ? [other, id, 'waits'] : [id, other, how]
  try {
    // (Here it's a change like any other, to undo with the rest.)
    const why = type === 'waits' ? await cp.work('whyNotWait', from, to) : null
    if (why) throw new Error(why)
    if (readCard(v.ydoc, from)) link(v.ydoc, from, to, type, { by: state.me.userId }); else await cp.work('linkTasks', from, to, type)
    if (type === 'waits') offerMove(v, to)
  } catch (err) { toast(cleanError(err)) }
}

async function part (v, id, l) {
  const [from, to] = l.way === 'out' ? [id, l.id] : [l.id, id]
  try { if (cardMap(v.ydoc).has(from)) unlink(v.ydoc, from, to); else await cp.work('unlinkTasks', from, to) } catch (err) { toast(cleanError(err)) }
}
export const stopWaiting = (v, from, to) => part(v, from, { way: 'out', id: to })

// ---- dates that clash --------------------------------------------------------------------

export async function moveAfter (id) {
  try {
    const { moved, stuck } = await cp.work('moveAfter', id)
    const says = moved.length ? $t('{n, plural, one {# task} other {# tasks}} moved', { n: moved.length }) : $t('No dates were changed')
    toast(stuck ? $t('{says}. {stuck, plural, one {# more is} other {# more are}} in a project you can only view.', { says, stuck }) : says, moved.length ? { label: $t('Undo'), run: () => cp.work('putDates', moved).catch((err) => toast(cleanError(err))) } : null)
  } catch (err) { toast(cleanError(err)) }
}

const which = (tasks) => listNames(tasks.map((t) => ({ name: nameOf(t) })))

// After a date changed: says so if something waiting now starts too soon.
export function offerMove (v, id) {
  const clashing = clashesAfter(v.ydoc, id)
  if (clashing.length) toast($t('{which} {clashingCount, plural, one {starts} other {start}} before “{nameOf}” is due.', { which: which(clashing), clashingCount: clashing.length, nameOf: nameOf(readCard(v.ydoc, id)) }), { label: clashing.length === 1 ? $t('Move it') : $t('Move them'), run: () => moveAfter(id) }, { timeout: 9000 })
}

// A task's dates, changed by hand.
export function setDates (v, id, patch) { updateCard(v.ydoc, id, patch); offerMove(v, id) }

// What a card says about waiting: [class, title, words], or null.
export function waitMark (ydoc, c) {
  if (isFinished(ydoc, c)) return null
  const on = waitingFor(ydoc, c.id)
  if (!on.length) return null
  const tasks = on.map((id) => taskAt(ydoc, id))
  const early = tasks.find((t) => clash(t, c))
  if (early) return ['clash', $t('Starts {dayName}, but is blocked by “{nameOf}”, due {dayName2}', { dayName: dayName(startOf(c)), nameOf: nameOf(early), dayName2: dayName(early.due) }), $t('Conflict')]
  return ['waiting', $t('Blocked by {map}', { map: tasks.map((t) => (t ? `“${nameOf(t)}”` : $t('a task in a project you don’t have access to'))).join(', ') }), $t('Blocked')]
}

// ---- in the panel ------------------------------------------------------------------------

const ORDER = [['waits', 'out'], ['waits', 'in'], ['relates'], ['copies']]

export function linkParts (v, c, { heading, off }) {
  const all = linksOf(v.ydoc, c.id)
  const done = isFinished(v.ydoc, c)
  return ORDER.flatMap(([type, way]) => {
    const mine = all.filter((l) => l.type === type && (!way || l.way === way)).sort((a, b) => a.done - b.done || (a.task?.due || '9').localeCompare(b.task?.due || '9'))
    if (!mine.length) return []
    const waits = type === 'waits' && way === 'out'
    const holds = type === 'waits' && way === 'in'
    const clashing = done ? [] : holds ? clashesAfter(v.ydoc, c.id) : waits ? mine.filter((l) => !l.done && clash(l.task, c)).map((l) => l.task) : []
    return [heading(mine[0].name), el('ul', { class: 'panel-links' }, ...mine.map((l) => {
      const t = l.task
      const key = t && (t.elsewhere ? t.key : issueKey(v.ydoc, t))
      const can = v.writable && (l.way === 'out' || !t?.elsewhere || t.edit)
      return el('li', { class: l.done ? 'done' : null },
        t ? el('button', { type: 'button', class: 'link-button', onclick: () => goTo(v, t) }, `${key ? `${key} ` : ''}${nameOf(t)}`) : el('span', { class: 'fineprint-plain' }, $t('A task in a project you don’t have access to')),
        t?.elsewhere ? el('span', { class: 'link-place' }, t.placeTitle) : null,
        l.done ? el('span', { class: 'link-day' }, $t('done')) : t?.due ? el('span', { class: `link-day${clashing.some((x) => x.id === l.id) ? ' clash' : ''}` }, holds && t.start ? $t('starts {dayName}', { dayName: dayName(t.start) }) : $t('due {day}', { day: dayName(t.due) })) : null,
        can ? off($t('Tasks unlinked'), () => part(v, c.id, l)) : null)
    })),
    clashing.length ? el('p', { class: 'panel-clash' },
      waits ? $t('This is scheduled to start {dayName}, before {clashingCount, plural, one {that’s} other {they’re}} due.', { dayName: dayName(startOf(c)), clashingCount: clashing.length }) + ' ' : $t('{clashingCount, plural, one {One task starts} other {{clashingCount} tasks start}} before this is due.', { clashingCount: clashing.length }) + ' ',
      v.writable ? el('button', { type: 'button', class: 'link-button', onclick: () => { for (const t of waits ? clashing : [c]) moveAfter(t.id) } }, waits ? $t('Reschedule this') : clashing.length === 1 ? $t('Reschedule it') : $t('Reschedule them')) : null) : null].filter(Boolean)
  })
}

// ---- choosing a task ----------------------------------------------------------------------

// A line to look for a task with, and what it finds. within(text): the tasks
// that match, or a promise. Returns { node, chosen() }.
function finder (v, within) {
  let found = []
  let chosen = null
  let asked = 0
  const list = el('ul', { class: 'find-list', role: 'listbox', 'aria-label': $t('Tasks') })
  const input = el('input', { placeholder: $t('Search by name or number'), autocomplete: 'off', spellcheck: 'false', 'aria-label': $t('Task') })
  const pick = (t) => { chosen = t; draw() }
  const draw = () => list.replaceChildren(...(found.length
    ? found.map((t) => el('li', { role: 'option', 'aria-selected': String(t.id === chosen?.id), class: t.finished ? 'done' : null, onclick: () => pick(t), ondblclick: () => { pick(t); input.form.requestSubmit() } },
      svg(icons.work), el('span', { class: 'find-name' }, t.key ? `${t.key} ` : '', nameOf(t)), t.place !== undefined && t.place !== here(v) ? el('span', { class: 'link-place' }, t.placeTitle) : null))
    : [el('li', { class: 'find-none' }, $t('No matching tasks.'))]))
  const look = async () => {
    const n = ++asked
    const res = await within(input.value)
    if (n !== asked) return
    found = res
    chosen = input.value.trim() && found[0] ? found[0] : null
    draw()
  }
  input.addEventListener('input', look)
  input.addEventListener('keydown', (e) => {
    const by = { ArrowDown: 1, ArrowUp: -1 }[e.key]
    if (!by || !found.length) return
    e.preventDefault()
    pick(found[(found.findIndex((t) => t.id === chosen?.id) + by + found.length) % found.length])
    list.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' })
  })
  look()
  setTimeout(() => input.focus()) // (rather than the first thing in the dialog)
  return { node: el('div', { class: 'field find-task' }, input, list), chosen: () => chosen }
}

const HOW = [['waits', $t('is blocked by')], ['holds', 'blocks'], ['relates', $t('is related to')], ['copies', $t('is a duplicate of')]]

export async function linkDialog (v, id, how = 'waits') {
  const find = finder(v, (text) => cp.work('findTasks', text, { near: here(v), not: [id] }))
  const res = await dialog({
    title: $t('Link to another task'),
    body: $t('From any of your projects, or your inbox. People without access to that project see only that a link exists.'),
    fields: [el('label', { class: 'field' }, $t('This task'), el('select', { name: 'how' }, ...HOW.map(([k, name]) => el('option', { value: k, selected: k === how || null }, name)))), find.node],
    confirm: $t('Link'),
    validate: () => (find.chosen() ? null : $t('Choose a task first.'))
  })
  if (res) await relate(v, id, find.chosen().id, res.data.how)
}

export async function partOfDialog (v, id) {
  const needed = needs(allCards(v.ydoc))
  const find = finder(v, (text) => {
    const words = text.toLowerCase().split(/\s+/).filter(Boolean)
    return allCards(v.ydoc).filter((c) => c.id !== id && c.type !== 'epic' && c.type !== 'milestone' && !isFinished(v.ydoc, c)).map((c) => ({ ...c, key: issueKey(v.ydoc, c) }))
      .filter((c) => words.every((w) => `${c.key || ''} ${c.title || ''}`.toLowerCase().includes(w))).slice(0, 12)
  })
  const res = await dialog({ title: $t('Choose a parent task'), fields: [find.node], confirm: $t('Move'), validate: () => (!find.chosen() ? $t('Choose a task first.') : comesBefore(needed, find.chosen().id, id) ? IN_A_CIRCLE : null) })
  if (res) updateCard(v.ydoc, id, { parent: find.chosen().id })
}
