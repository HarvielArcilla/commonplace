// Writing a task in one line (@commonplace/tasks/quick): what's understood
// shows under the line as it's typed. Several lines pasted at once are a
// plan: tasks, with epics over them and steps in them.

import { readQuick } from '@commonplace/tasks/quick'
import { addLine as addLineTo, addOutline, readOutline } from '@commonplace/tasks/outline'
import { deleteCard } from '@commonplace/tasks/model'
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
export const addLine = (v, line, { list = null, more = {} } = {}) => addLineTo(v.ydoc, line, { list, more, context: context(v) })

// Several lines pasted where one goes: a list, or a whole plan (outline.js).
// Answers whether it was.
export function pastePlan (v, e, { list = null, more = {} } = {}) {
  const text = e.clipboardData.getData('text/plain')
  if (readOutline(text).length < 2) return false
  e.preventDefault()
  const { ids, epics, links, missed } = addOutline(v.ydoc, text, { list, more, context: context(v) })
  const tasks = ids.length - epics
  toast(`Added ${[tasks && plural(tasks, 'task'), epics && plural(epics, 'epic'), links && plural(links, 'link')].filter(Boolean).join(', ')}${missed.length ? `. There’s no “${missed[0]}” to wait for${missed.length > 1 ? `, nor ${missed.length - 1} more` : ''}` : ''}`, { label: 'Undo', run: () => change(v.ydoc, () => { for (const id of ids) deleteCard(v.ydoc, id) }) })
  return true
}

// A line to write tasks in, in place of `button`. more: a function giving
// fields for what's added; after(again) puts things back, and again says
// another line is wanted.
export function writeTask (v, button, { list = null, more = () => ({}), after }) {
  const hint = el('p', { class: 'entry-hint', 'aria-live': 'polite' }, HINT)
  const input = el('input', { class: 'new-card-input', placeholder: 'What needs doing? Or paste a list', 'aria-label': 'New task', maxlength: '600', oninput: () => { const s = said(v, readQuick(input.value, context(v))); hint.replaceChildren(...(s.length ? s.map((x) => el('span', { class: 'chip' }, x)) : [HINT])) } })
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
    if (!pastePlan(v, e, { list, more: more() })) return
    over = true
    input.blur()
    after(false)
  })
  input.addEventListener('blur', () => { if (input.isConnected) commit(false) }, { once: true })
}
