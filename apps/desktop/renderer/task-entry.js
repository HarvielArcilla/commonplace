// Writing a task in one line (@commonplace/tasks/quick): what's understood
// shows under the line as it's typed. Several lines pasted at once are a
// task each.

import { readQuick, linesOf } from '@commonplace/tasks/quick'
import { addCard, updateCard, readLists, deleteCard } from '@commonplace/tasks/model'
import { change } from '@commonplace/tasks/where'
import { repeatName } from '@commonplace/tasks/parts'
import { el, toast, plural } from './ui.js'
import { state } from './state.js'
import { members, typesOf, PRIORITY_MARK, dayName } from './task-common.js'

const HINT = '#label  @person  !high  /bug  *3  friday  every week'

export const context = (v) => ({ people: members(v), types: typesOf(v.ydoc) })

export function said (v, { fields }) {
  const who = fields.assignee && members(v).find((m) => m.userId === fields.assignee)
  return [
    fields.due && `Due ${dayName(fields.due)}`,
    who && (who.userId === state.me.userId ? 'For you' : `For ${who.name}`),
    fields.priority && PRIORITY_MARK[fields.priority][1],
    fields.type && typesOf(v.ydoc).find((t) => t.id === fields.type)?.name,
    fields.estimate != null && plural(fields.estimate, 'point'),
    ...(fields.labels || []).map((l) => `#${l}`),
    fields.repeat && repeatName(fields.repeat)
  ].filter(Boolean)
}

// Adds a task from a line. more: fields it has whatever the line says.
export function addLine (v, line, { list = null, more = {} } = {}) {
  const { title, fields } = readQuick(line, context(v))
  if (!title) return null
  const { due = null, assignee = null, ...rest } = { ...more, ...fields, ...(more.labels || fields.labels ? { labels: [...(more.labels || []), ...(fields.labels || [])] } : {}) }
  let id
  change(v.ydoc, () => {
    id = addCard(v.ydoc, list || readLists(v.ydoc)[0]?.id, title, { fields: rest })
    if (due || assignee) updateCard(v.ydoc, id, { due, assignee })
  })
  return id
}

// A line to write tasks in, in place of `button`. more: a function giving
// fields for what's added; after(again) puts things back, and again says
// another line is wanted.
export function writeTask (v, button, { list = null, more = () => ({}), after }) {
  const hint = el('p', { class: 'entry-hint', 'aria-live': 'polite' }, HINT)
  const input = el('input', { class: 'new-card-input', placeholder: 'What needs doing?', 'aria-label': 'New task', maxlength: '600', oninput: () => { const s = said(v, readQuick(input.value, context(v))); hint.replaceChildren(...(s.length ? s.map((x) => el('span', { class: 'chip' }, x)) : [HINT])) } })
  const box = el('div', { class: 'task-entry' }, input, hint)
  button.replaceWith(box)
  input.focus()
  let over = false
  const commit = (again) => {
    if (over) return // (Enter, then the blur it causes)
    over = true
    const line = input.value.trim()
    input.blur()
    const id = line && addLine(v, line, { list, more: more() })
    after(Boolean(id && again))
  }
  input.addEventListener('keydown', (e) => {
    if (e.isComposing) return
    if (e.key === 'Enter') { e.preventDefault(); commit(true) }
    if (e.key === 'Escape') { e.stopPropagation(); input.value = ''; commit(false) }
  })
  input.addEventListener('paste', (e) => {
    const lines = linesOf(e.clipboardData.getData('text/plain'))
    if (lines.length < 2) return
    e.preventDefault()
    over = true
    let ids = []
    change(v.ydoc, () => { ids = lines.map((l) => addLine(v, l, { list, more: more() })).filter(Boolean) })
    input.blur()
    after(false)
    toast(`Added ${plural(ids.length, 'task')}`, { label: 'Undo', run: () => change(v.ydoc, () => { for (const id of ids) deleteCard(v.ydoc, id) }) })
  })
  input.addEventListener('blur', () => { if (input.isConnected) commit(false) }, { once: true })
}
