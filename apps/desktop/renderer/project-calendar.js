// A project's Calendar room: its deadline, milestones, sprints, tasks and
// the events of the calendars in its folder, on a month. Each is where it
// always was (dates.js); a day clicked twice takes something new.

import { $t, locale } from '@commonplace/words'
import { dayKey, addDays, fromDayKey } from '@commonplace/calendar/model'
import { readLists, addCard } from '@commonplace/tasks/model'
import { el, svg, openMenu, dialog, confirmAction, toast, cleanError } from './ui.js'
import { cp } from './state.js'
import { eventDialog, notesDay, openNotes, showEvent, ICON } from './calendar-view.js'
import { month, monthName, monthSpan, dateChip, takesDates } from './dates.js'
import { dayName } from './work-view.js'

const FIT = 4

export function mountProjectCalendar (o, { into }) {
  const v = { cursor: new Date(), dates: [], writable: true, shown: false, day: null }
  const load = async () => {
    const span = monthSpan(v.cursor)
    const dates = await cp.work('dates', ...span, { project: o.docId }).catch(() => [])
    if (!v.shown || span[0] !== monthSpan(v.cursor)[0]) return
    v.dates = dates
    draw()
  }
  const go = (day) => { v.cursor = day; v.day = null; load() }
  const open = (x) => {
    if (x.kind === 'event') return changeEvent(x)
    if (x.kind === 'due') return v.go('home')
    if (x.kind === 'sprint') return v.go('sprints')
    return v.go('tasks', x.id)
  }
  const act = async (fn) => { try { await fn() } catch (err) { toast(cleanError(err)) } await load() }

  const addEvent = async (day) => {
    const res = await eventDialog(null, { day, allDay: false })
    if (res?.fields) act(() => cp.work('addProjectEvent', o.docId, res.fields))
  }
  const changeEvent = async (x) => {
    const e = await cp.work('event', x.in, x.id)
    if (!e) return load()
    if (!x.edit || !v.writable) { showEvent({ event: e, start: e.allDay ? fromDayKey(x.day) : new Date(e.start), end: e.allDay ? fromDayKey(x.day) : new Date(e.end || e.start) }); return }
    const res = await eventDialog(e, { notes: true })
    if (res?.fields) {
      await act(() => cp.work('setEvent', x.in, x.id, res.fields))
      if (res.notes) openNotes(x.in, x.id, notesDay(res.fields, x.day))
    } else if (res?.remove && await confirmAction({ title: $t('Delete “{title}”?', { title: e.title || $t('Untitled event') }), body: x.repeats ? $t('All occurrences are deleted, for everyone in the project.') : $t('It’s deleted for everyone in the project.'), confirm: $t('Delete') })) act(() => cp.work('setEvent', x.in, x.id, null))
  }
  const addTask = async (type, day) => {
    const milestone = type === 'milestone'
    const res = await dialog({
      title: milestone ? $t('New milestone') : $t('New task'),
      fields: [el('label', { class: 'field' }, milestone ? $t('Milestone name') : $t('Task name'), el('input', { name: 'title', maxlength: '500', autocomplete: 'off', placeholder: milestone ? $t('Proofs approved') : '' })), el('label', { class: 'field' }, milestone ? $t('On') : $t('Due'), el('input', { type: 'date', name: 'due', value: dayKey(day) }))],
      confirm: $t('Add'),
      validate: (d) => (!d.title.trim() ? $t('Enter a name.') : !d.due ? $t('Select a day.') : null)
    })
    if (!res) return
    addCard(o.ydoc, readLists(o.ydoc)[0]?.id, res.data.title.trim(), { fields: { due: res.data.due, ...(milestone ? { type } : {}) } })
    setTimeout(load, 150)
  }
  const addMenu = (e) => {
    const day = v.day ? fromDayKey(v.day) : v.cursor
    openMenu(e.currentTarget, [
      { label: $t('Event…'), hint: $t('A meeting, a trip or a day off'), onSelect: () => addEvent(day) },
      { label: $t('Milestone…'), hint: $t('A date by which something is reached'), onSelect: () => addTask('milestone', day) },
      { label: $t('Task…'), onSelect: () => addTask('task', day) }
    ], { align: 'end', label: $t('Add') })
  }

  // A day with more on it than fits.
  const dayBox = () => {
    const here = v.dates.filter((x) => x.day === v.day)
    return el('aside', { class: 'day-box', 'aria-label': dayName(v.day) },
      el('header', {}, el('h2', {}, fromDayKey(v.day).toLocaleDateString(locale(), { weekday: 'long', month: 'long', day: 'numeric' })), el('button', { type: 'button', class: 'btn btn-quiet btn-icon', 'aria-label': $t('Close'), onclick: () => { v.day = null; draw() } }, '×')),
      ...here.map((x) => dateChip(x, { open })))
  }
  const draw = () => {
    const nav = (label, icon, by) => el('button', { type: 'button', class: 'tool', title: label, 'aria-label': label, onclick: () => go(new Date(v.cursor.getFullYear(), v.cursor.getMonth() + by, 1)) }, svg(icon))
    into.replaceChildren(el('div', { class: 'cal-app' },
      el('header', { class: 'cal-head' },
        el('button', { type: 'button', class: 'btn', onclick: () => go(new Date()) }, $t('Today')),
        nav($t('Previous month'), ICON.prev, -1), nav($t('Next month'), ICON.next, 1),
        el('h2', { class: 'cal-period' }, monthName(v.cursor)),
        v.writable ? el('button', { type: 'button', class: 'btn', onclick: addMenu }, $t('Add')) : null),
      el('div', { class: 'cal-with-day' }, month(v.cursor, {
        cell: (day, key) => {
          const here = v.dates.filter((x) => x.day === key)
          const fit = here.length > FIT ? FIT - 1 : FIT
          return [here.slice(0, fit).map((x) => dateChip(x, { open })), here.length - fit]
        },
        more: (day) => { v.day = dayKey(day); draw() },
        add: v.writable ? (day) => addEvent(day) : null,
        ready: (node, day) => takesDates(node, day, load)
      }), v.day ? dayBox() : null)))
  }

  let timer = 0
  const soon = () => { if (v.shown) timer ||= setTimeout(() => { timer = 0; load() }, 250) }
  window.addEventListener('commonplace:files', soon)
  const off = cp.onCards((id) => { if (id === o.docId) soon() })
  o.ydoc.on('update', soon)
  return {
    // day: one to show ('YYYY-MM-DD').
    show (on, go, day = null) { v.shown = on; v.go = go; if (!on) return; if (day) v.cursor = addDays(fromDayKey(day), 0); draw(); load() },
    setEditable (writable) { if (writable !== v.writable) { v.writable = writable; if (v.shown) draw() } },
    destroy () { clearTimeout(timer); window.removeEventListener('commonplace:files', soon); off(); o.ydoc.off('update', soon) }
  }
}
