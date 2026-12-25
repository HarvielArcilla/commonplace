// Saved views: a choice of which tasks to see and how, kept by name. It
// holds no tasks; they're looked for each time. No DOM code.
//
//   ydoc.getMap('views')   id -> { name, only, layout, group, hideDone, pos }
//
// In a project, for everyone in it. One across projects is just yours, in
// the same shape (drive/parts/tasks.js).
//
//   only: { epic, sprint: id | 'now' (any that's running) | 'none',
//           person: userId | 'me' (whoever's looking) | 'nobody',
//           label, text, priority: 'urgent' (high or highest) or one of
//           them, type, due: 'late' | 'today' | 'week' | 'none',
//           state: 'open' | 'done', place: a project's id }

import { $t } from '@commonplace/words'
import { newId } from '@commonplace/core/ids'
import { labelsOf } from './parts.js'
import { addDays, dayOf } from './days.js'

export const VIEWS = 'views'
export const NOTHING = { epic: null, sprint: null, person: null, label: null, text: '', priority: null, type: null, due: null, state: null, place: null }
const MOST = 60

export const isNarrowed = (only) => Object.keys(NOTHING).some((k) => only[k])

// what: { me, today, key(c), finished(c), running(c): is its sprint going }
export function matches (c, only, { me = null, today = dayOf(), key = () => '', finished = (x) => x.done, running = () => false } = {}) {
  const person = only.person === 'me' ? me : only.person
  if (only.place && c.place !== only.place) return false
  if (only.epic && c.epic !== only.epic && c.id !== only.epic) return false
  if (only.sprint && (only.sprint === 'now' ? !running(c) : only.sprint === 'none' ? c.sprint : c.sprint !== only.sprint)) return false
  if (person && (person === 'nobody' ? c.assignee : c.assignee !== person)) return false
  if (only.label && !labelsOf(c).some((l) => l.toLowerCase() === only.label.toLowerCase())) return false
  if (only.priority && (only.priority === 'urgent' ? !['high', 'highest'].includes(c.priority) : c.priority !== only.priority)) return false
  if (only.type && (c.type || 'task') !== only.type) return false
  if (only.state && finished(c) !== (only.state === 'done')) return false
  if (only.due === 'none' ? c.due : only.due && !(c.due && (only.due === 'late' ? c.due < today && !finished(c) : only.due === 'today' ? c.due === today : c.due >= today && c.due <= addDays(today, 7)))) return false
  return !only.text || `${key(c) || ''} ${c.title} ${c.notes || ''} ${labelsOf(c).map((l) => `#${l}`).join(' ')}`.toLowerCase().includes(only.text.toLowerCase())
}

// A view as it's kept: only what it says.
export function cleanView ({ name, only = {}, layout = 'board', group = 'none', hideDone = false }) {
  const title = String(name || '').replace(/\s+/g, ' ').trim().slice(0, 60)
  if (!title) throw new Error($t('Enter a view name.'))
  return { name: title, only: Object.fromEntries(Object.keys(NOTHING).filter((k) => typeof only[k] === 'string' && only[k]).map((k) => [k, only[k].slice(0, 200)])), layout: String(layout).slice(0, 20), group: String(group).slice(0, 20), hideDone: Boolean(hideDone) }
}

export const readViews = (map) => [...map].filter(([, v]) => v?.name && v.only && typeof v.only === 'object').map(([id, v]) => ({ ...v, id, only: { ...NOTHING, ...v.only }, pos: Number(v.pos) || 0 })).sort((a, b) => a.pos - b.pos || (a.id < b.id ? -1 : 1)).slice(0, MOST)

// Keeps a view, new or changed. Returns its id.
export function setView (map, view) {
  const all = readViews(map)
  const id = view.id || newId()
  if (!view.id && all.length >= MOST) throw new Error($t('The limit is {MOST} views.', { MOST }))
  map.set(id, { ...cleanView(view), pos: all.find((v) => v.id === id)?.pos ?? all.reduce((m, v) => Math.max(m, v.pos), 0) + 1 })
  return id
}
