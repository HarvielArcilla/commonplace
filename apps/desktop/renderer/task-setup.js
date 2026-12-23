// How a board is set up: its key, its own fields and types of task, and
// what can follow what. Also used for what a queue of requests asks.

import { readLists } from '@commonplace/tasks/model'
import { change } from '@commonplace/tasks/where'
import { projectKey, setProjectKey, nextStates, setNextStates } from '@commonplace/tasks/issues'
import { readFields, setField, deleteField, readTypes, setType, deleteType, FIELD_TYPES, TYPE_COLORS } from '@commonplace/tasks/fields'
import { el, dialog, toast } from './ui.js'

// Rows for a list of fields. read() gives them back as they stand.
export function fieldRows (fields, { required = false } = {}) {
  const box = el('ul', { class: 'setup-rows' })
  const row = (f = { name: '', type: 'text', options: [] }) => {
    const options = el('input', { class: 'setup-options', value: f.options.join(', '), placeholder: 'Choices, with commas between', 'aria-label': 'Choices' })
    const type = el('select', { 'aria-label': 'Kind of answer', onchange: () => { options.hidden = type.value !== 'choice' } }, ...Object.entries(FIELD_TYPES).map(([k, name]) => el('option', { value: k, selected: k === f.type || null }, name)))
    options.hidden = f.type !== 'choice'
    const name = el('input', { value: f.name, placeholder: 'Name', 'aria-label': 'Field name', maxlength: '60' })
    const must = required ? el('label', { class: 'check' }, el('input', { type: 'checkbox', checked: f.required || null }), 'Needed') : null
    const li = el('li', {}, name, type, must, el('button', { type: 'button', class: 'btn btn-quiet btn-icon', 'aria-label': 'Remove this field', onclick: () => li.remove() }, '×'), options)
    li.read = () => ({ ...(f.id ? { id: f.id } : {}), name: name.value.trim(), type: type.value, options: options.value.split(',').map((o) => o.trim()).filter(Boolean), ...(must ? { required: must.firstElementChild.checked } : {}) })
    return li
  }
  box.append(...fields.map(row))
  return {
    nodes: [box, el('button', { type: 'button', class: 'link-button', onclick: () => { const r = row(); box.append(r); r.firstElementChild.focus() } }, '+ Add a field')],
    read: () => [...box.children].map((li) => li.read()).filter((f) => f.name),
    problem: () => ([...box.children].map((li) => li.read()).some((f) => f.name && f.type === 'choice' && !f.options.length) ? 'Write the choices for each field that has them.' : null)
  }
}

export async function setupDialog (v) {
  const { ydoc } = v
  const key = projectKey(ydoc)
  const fields = fieldRows(readFields(ydoc))
  const types = el('ul', { class: 'setup-rows' })
  const typeRow = (t = { name: '', color: TYPE_COLORS[types.childElementCount % TYPE_COLORS.length] }) => {
    const color = el('input', { type: 'color', value: t.color, 'aria-label': 'Colour' })
    const name = el('input', { value: t.name, placeholder: 'Visit, Order, Idea…', 'aria-label': 'Type’s name', maxlength: '30' })
    const li = el('li', {}, color, name, el('button', { type: 'button', class: 'btn btn-quiet btn-icon', 'aria-label': 'Remove this type', onclick: () => li.remove() }, '×'))
    li.read = () => ({ ...(t.id ? { id: t.id } : {}), name: name.value.trim(), color: color.value })
    return li
  }
  types.append(...readTypes(ydoc).map(typeRow))
  const res = await dialog({
    title: 'Set up tasks here',
    wide: true,
    fields: [
      el('h3', {}, 'Numbers'),
      el('label', { class: 'field' }, 'Each task gets one, like WEB-142. With them come types, points, epics, sprints and a backlog. Leave it empty for a plain list.', el('input', { name: 'key', value: key || '', placeholder: 'WEB', maxlength: '10', autocapitalize: 'characters', spellcheck: 'false' })),
      el('h3', {}, 'Your own fields'), el('p', { class: 'fineprint-plain' }, 'Every task here can then have them: a budget, a room, a customer.'), ...fields.nodes,
      el('h3', {}, 'Your own types'), el('p', { class: 'fineprint-plain' }, 'Beside Task, Bug, Story, Epic and Milestone.'), types, el('button', { type: 'button', class: 'link-button', onclick: () => { const r = typeRow(); types.append(r); r.children[1].focus() } }, '+ Add a type')
    ],
    confirm: 'Save',
    validate: (d) => (d.key.trim() && !/^[A-Za-z][A-Za-z0-9]{0,9}$/.test(d.key.trim()) ? 'A key is a letter, then up to nine letters or digits.' : fields.problem())
  })
  if (!res) return
  try {
    change(ydoc, () => {
      if ((res.data.key.trim().toUpperCase() || null) !== key) setProjectKey(ydoc, res.data.key)
      const kept = fields.read().map((f) => setField(ydoc, f))
      for (const f of readFields(ydoc)) if (!kept.includes(f.id)) deleteField(ydoc, f.id)
      const now = [...types.children].map((li) => li.read()).filter((t) => t.name).map((t) => setType(ydoc, t))
      for (const t of readTypes(ydoc)) if (!now.includes(t.id)) deleteType(ydoc, t.id)
    })
  } catch (err) { toast(err.message) }
}

// Which lists a card in this one may move to.
export async function workflowDialog (v, l) {
  const lists = readLists(v.ydoc).filter((x) => x.id !== l.id)
  const now = nextStates(v.ydoc, l.id)
  const any = el('input', { type: 'checkbox', name: '__any', checked: !now ? '' : null })
  const boxes = lists.map((x) => el('label', { class: 'check' }, el('input', { type: 'checkbox', name: x.id, checked: !now || now.includes(x.id) ? '' : null }), ` ${x.name}`))
  const res = await dialog({
    title: `What can follow “${l.name}”`,
    body: 'A task in this list can be moved to the lists you tick. It keeps tasks going through review, say, before they’re done.',
    fields: [el('label', { class: 'check' }, any, ' Any list'), el('div', { class: 'workflow-boxes' }, ...boxes)],
    confirm: 'Save'
  })
  if (!res) return
  setNextStates(v.ydoc, l.id, res.data.__any ? null : lists.filter((x) => res.data[x.id]).map((x) => x.id))
}
