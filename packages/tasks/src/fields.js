// A board's own fields and types of task, on top of the ones every task has.
// No DOM code.
//
//   ydoc.getMap('fields')   id -> { name, type, options, required, pos }
//   ydoc.getMap('types')    id -> { name, color, pos }
//
// A task keeps its answer to a field under "f:<id>" and its type's id in
// `type` (issues.js has the built-in ones). Deleting a field or a type
// leaves what tasks say in it: it's back if the field is.
//
// A queue of requests (@commonplace/requests) asks for fields the same way.

import { $t } from '@commonplace/words'
import { newId } from '@commonplace/core/ids'
import { isDay } from './days.js'

export const FIELDS = 'fields'
export const TYPES_MAP = 'types'
export const FIELD_TYPES = { text: $t('Text'), number: $t('Number'), date: $t('Date'), choice: $t('Select'), check: $t('Yes or no'), link: $t('Web address') }
export const TYPE_COLORS = ['#3d6fb6', '#3f8a4f', '#a3852b', '#a4566b', '#2f7d80', '#8c5a3c', '#5c6470']
const MOST = 40
const text = (v, max) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, max)
const byPos = (a, b) => a.pos - b.pos || (a.id < b.id ? -1 : 1)
const next = (list) => list.reduce((m, x) => Math.max(m, x.pos), 0) + 1

export function readFields (ydoc) {
  return [...ydoc.getMap(FIELDS)]
    .filter(([, f]) => f && typeof f === 'object' && FIELD_TYPES[f.type])
    .map(([id, f]) => ({ id, name: text(f.name, 60) || $t('Untitled field'), type: f.type, options: Array.isArray(f.options) ? f.options.map((o) => text(o, 60)).filter(Boolean).slice(0, 60) : [], required: Boolean(f.required), pos: Number(f.pos) || 0 }))
    .sort(byPos).slice(0, MOST)
}

// Makes a field, or changes one. Returns its id.
export function setField (ydoc, { id = newId(), name, type, options, required }) {
  const all = readFields(ydoc)
  const was = all.find((f) => f.id === id)
  if (!was && all.length >= MOST) throw new Error($t('The limit is {MOST} fields.', { MOST }))
  const f = { name: text(name ?? was?.name, 60), type: FIELD_TYPES[type] ? type : was?.type || 'text', options: (options ?? was?.options ?? []).map((o) => text(o, 60)).filter(Boolean), required: Boolean(required ?? was?.required), pos: was?.pos ?? next(all) }
  if (!f.name) throw new Error($t('Enter a field name.'))
  if (f.type === 'choice' && !f.options.length) throw new Error($t('Add at least one option.'))
  ydoc.getMap(FIELDS).set(id, f)
  return id
}

export const deleteField = (ydoc, id) => ydoc.getMap(FIELDS).delete(id)
export const fieldKey = (id) => `f:${id}`

// What can be kept for a field, or null for nothing.
export function cleanValue (field, v) {
  if (v == null || v === '') return null
  if (field.type === 'number') return Number.isFinite(Number(v)) ? Number(v) : null
  if (field.type === 'date') return isDay(v) ? v : null
  if (field.type === 'choice') return field.options.includes(v) ? v : null
  if (field.type === 'check') return v === true || v === 'yes' ? true : null
  if (field.type === 'link') { const s = String(v).trim().slice(0, 2000); return /^(https?:\/\/|mailto:)/i.test(s) ? s : /^[\w-]+(\.[\w-]+)+/.test(s) ? `https://${s}` : null }
  return String(v).slice(0, 2000)
}

export const showValue = (field, v) => (v == null ? '' : field.type === 'check' ? $t('Yes') : String(v))

export function readTypes (ydoc) {
  return [...ydoc.getMap(TYPES_MAP)]
    .filter(([, t]) => t && typeof t === 'object' && text(t.name, 30))
    .map(([id, t]) => ({ id, name: text(t.name, 30), color: /^#[0-9a-f]{6}$/i.test(t.color) ? t.color : TYPE_COLORS[0], pos: Number(t.pos) || 0 }))
    .sort(byPos).slice(0, MOST)
}

export function setType (ydoc, { id = newId(), name, color }) {
  const all = readTypes(ydoc)
  const was = all.find((t) => t.id === id)
  if (!text(name ?? was?.name, 30)) throw new Error($t('Enter a type name.'))
  ydoc.getMap(TYPES_MAP).set(id, { name: text(name ?? was.name, 30), color: color || was?.color || TYPE_COLORS[all.length % TYPE_COLORS.length], pos: was?.pos ?? next(all) })
  return id
}

export const deleteType = (ydoc, id) => ydoc.getMap(TYPES_MAP).delete(id)
