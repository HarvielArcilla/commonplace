// How tasks relate (@commonplace/tasks/links): what a task's panel says of
// the others, choosing one to link to, and offering to move what's after a
// task when it's due later than that starts.

import { allCards, readCard, updateCard } from '@commonplace/tasks/model'
import { issueKey, isFinished } from '@commonplace/tasks/issues'
import { cardMap } from '@commonplace/tasks/where'
import { clash, clashesAfter, comesBefore, link, linksOf, needs, startOf, taskAt, unlink, waitingFor, IN_A_CIRCLE } from '@commonplace/tasks/links'
import { el, svg, dialog, toast, cleanError, plural, listNames } from './ui.js'
import { icons } from './icons.js'
import { state, cp, openFile } from './state.js'
import { dayName } from './work-view.js'

export const nameOf = (t) => t?.title || 'Untitled task'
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
    const says = moved.length ? `Moved ${plural(moved.length, 'task')}` : 'Nothing was moved'
    toast(stuck ? `${says}. ${plural(stuck, 'more is', 'more are')} in a project you can only view.` : says, moved.length ? { label: 'Undo', run: () => cp.work('putDates', moved).catch((err) => toast(cleanError(err))) } : null)
  } catch (err) { toast(cleanError(err)) }
}

const which = (tasks) => listNames(tasks.map((t) => ({ name: nameOf(t) })))

// After a date changed: says so if something waiting now starts too soon.
export function offerMove (v, id) {
  const clashing = clashesAfter(v.ydoc, id)
  if (clashing.length) toast(`${which(clashing)} ${clashing.length === 1 ? 'starts' : 'start'} before “${nameOf(readCard(v.ydoc, id))}” is due.`, { label: clashing.length === 1 ? 'Move it' : 'Move them', run: () => moveAfter(id) }, { timeout: 9000 })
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
  if (early) return ['clash', `Starts ${dayName(startOf(c))}, but it waits for “${nameOf(early)}”, due ${dayName(early.due)}`, 'Clash']
  return ['waiting', `Waits for ${tasks.map((t) => (t ? `“${nameOf(t)}”` : 'something in a project you don’t have')).join(', ')}`, 'Waiting']
}

// ---- in the panel ------------------------------------------------------------------------

const ORDER = ['Waits for', 'Holds up', 'Related to', 'Same as']

export function linkParts (v, c, { heading, off }) {
  const all = linksOf(v.ydoc, c.id)
  const done = isFinished(v.ydoc, c)
  return ORDER.flatMap((name) => {
    const mine = all.filter((l) => l.name === name).sort((a, b) => a.done - b.done || (a.task?.due || '9').localeCompare(b.task?.due || '9'))
    if (!mine.length) return []
    const waits = name === 'Waits for'
    const clashing = done ? [] : name === 'Holds up' ? clashesAfter(v.ydoc, c.id) : waits ? mine.filter((l) => !l.done && clash(l.task, c)).map((l) => l.task) : []
    return [heading(name), el('ul', { class: 'panel-links' }, ...mine.map((l) => {
      const t = l.task
      const key = t && (t.elsewhere ? t.key : issueKey(v.ydoc, t))
      const can = v.writable && (l.way === 'out' || !t?.elsewhere || t.edit)
      return el('li', { class: l.done ? 'done' : null },
        t ? el('button', { type: 'button', class: 'link-button', onclick: () => goTo(v, t) }, `${key ? `${key} ` : ''}${nameOf(t)}`) : el('span', { class: 'fineprint-plain' }, 'Something in a project you don’t have'),
        t?.elsewhere ? el('span', { class: 'link-place' }, t.placeTitle) : null,
        l.done ? el('span', { class: 'link-day' }, 'done') : t?.due ? el('span', { class: `link-day${clashing.some((x) => x.id === l.id) ? ' clash' : ''}` }, name === 'Holds up' && t.start ? `starts ${dayName(t.start)}` : `due ${dayName(t.due)}`) : null,
        can ? off('They’re not linked', () => part(v, c.id, l)) : null)
    })),
    clashing.length ? el('p', { class: 'panel-clash' },
      waits ? `This is set to start ${dayName(startOf(c))}, before ${clashing.length === 1 ? 'that’s' : 'they’re'} due. ` : `${clashing.length === 1 ? 'It starts' : `${clashing.length} of them start`} before this is due. `,
      v.writable ? el('button', { type: 'button', class: 'link-button', onclick: () => { for (const t of waits ? clashing : [c]) moveAfter(t.id) } }, waits ? 'Move this after' : clashing.length === 1 ? 'Move it after' : 'Move them after') : null) : null].filter(Boolean)
  })
}

// ---- choosing a task ----------------------------------------------------------------------

// A line to look for a task with, and what it finds. within(text): the tasks
// that match, or a promise. Returns { node, chosen() }.
function finder (v, within) {
  let found = []
  let chosen = null
  let asked = 0
  const list = el('ul', { class: 'find-list', role: 'listbox', 'aria-label': 'Tasks' })
  const input = el('input', { placeholder: 'Search by name or number', autocomplete: 'off', spellcheck: 'false', 'aria-label': 'Task' })
  const pick = (t) => { chosen = t; draw() }
  const draw = () => list.replaceChildren(...(found.length
    ? found.map((t) => el('li', { role: 'option', 'aria-selected': String(t.id === chosen?.id), class: t.finished ? 'done' : null, onclick: () => pick(t), ondblclick: () => { pick(t); input.form.requestSubmit() } },
      svg(icons.work), el('span', { class: 'find-name' }, t.key ? `${t.key} ` : '', nameOf(t)), t.place !== undefined && t.place !== here(v) ? el('span', { class: 'link-place' }, t.placeTitle) : null))
    : [el('li', { class: 'find-none' }, 'No task like that.')]))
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

const HOW = [['waits', 'waits for'], ['holds', 'holds up'], ['relates', 'is related to'], ['copies', 'is the same as']]

export async function linkDialog (v, id, how = 'waits') {
  const find = finder(v, (text) => cp.work('findTasks', text, { near: here(v), not: [id] }))
  const res = await dialog({
    title: 'Link to another task',
    body: 'In any project of yours, or your inbox. Someone who hasn’t that project sees only that there’s something.',
    fields: [el('label', { class: 'field' }, 'This task', el('select', { name: 'how' }, ...HOW.map(([k, name]) => el('option', { value: k, selected: k === how || null }, name)))), find.node],
    confirm: 'Link',
    validate: () => (find.chosen() ? null : 'Choose a task first.')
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
  const res = await dialog({ title: 'Part of which task?', fields: [find.node], confirm: 'Put it there', validate: () => (!find.chosen() ? 'Choose a task first.' : comesBefore(needed, find.chosen().id, id) ? IN_A_CIRCLE : null) })
  if (res) updateCard(v.ydoc, id, { parent: find.chosen().id })
}
