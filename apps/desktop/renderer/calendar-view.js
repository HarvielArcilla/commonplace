// commonCalendar window: a month, a week, a day or a list of what's coming, events you can add, open,
// change and drag to another day. Everything edits the file's Y.Doc through
// @commonplace/calendar/model; times show in this computer's time zone.

import { arrive } from './arrive.js'
import { $t, locale } from '@commonplace/words'
import * as Y from 'yjs'
import {
  occurrences, addEvent, updateEvent, moveEvent, deleteEvent, skipOccurrence, readEvent, dayKey, fromDayKey, addDays,
  COLORS, REPEATS, EVENTS, ONLINE, readOnline, sayRepeat
} from '@commonplace/calendar/model'
import { readRule, writeRule } from '@commonplace/calendar/rules'
import { $, el, svg, dialog, selectField, toast, cleanError } from './ui.js'
import { toolButton, labeledButton, toolbarGroups, setToolbar } from './toolbar.js'
import { countBy, badges } from './comment-marks.js'
import { cp, state, openFile } from './state.js'
import { guestFields, guestsOf, SAYS } from '@commonplace/calendar/invites'
import { peopleIn, typedAs } from '@commonplace/mail/drafts'
import { contacts } from './people.js'
import { dateChip, month, monthName, monthSpan, takesDates, weekStart } from './dates.js'
import { findTime, onlineSection, watchOnline } from './calendar-online.js'
import { META } from '@commonplace/core/container'

export const ICON = {
  prev: '<svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"><path d="m10 3-5 5 5 5"/></svg>',
  next: '<svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"><path d="m6 3 5 5-5 5"/></svg>',
  add: '<svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"><path d="M8 3v10M3 8h10"/></svg>',
  undo: '<svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"><path d="M5 4 2 7l3 3"/><path d="M2.5 7H10a3.5 3.5 0 0 1 0 7H7"/></svg>',
  redo: '<svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"><path d="m11 4 3 3-3 3"/><path d="M13.5 7H6a3.5 3.5 0 0 0 0 7h3"/></svg>'
}
const VIEW_KEY = 'commonplace.calendarView'
const HIDDEN_KEY = 'commonplace.calendarHidden'
const LAYOUTS = { month: $t('Month'), week: $t('Week'), day: $t('Day'), agenda: $t('Agenda') }
const AGENDA = 60 // days
const HOUR_PX = 44
const DRAG = 'application/x-commonplace-event'
const REMINDERS = [['', $t('No reminder')], ['0', $t('At start time')], ['5', $t('5 minutes before')], ['10', $t('10 minutes before')], ['30', $t('30 minutes before')], ['60', $t('1 hour before')], ['1440', $t('1 day before')]]

export function mountCalendar (o) {
  const v = {
    o,
    ydoc: o.ydoc,
    writable: true,
    layout: (() => { try { return LAYOUTS[localStorage.getItem(VIEW_KEY)] ? localStorage.getItem(VIEW_KEY) : 'month' } catch { return 'month' } })(),
    cursor: new Date(), // a day in the period shown
    // Your projects' dates (dates.js), beside this calendar's events: only
    // you see them here, each project yours to show or hide.
    dates: [],
    hidden: new Set((() => { try { return JSON.parse(localStorage.getItem(HIDDEN_KEY)) || [] } catch { return [] } })()),
    undo: new Y.UndoManager([o.ydoc.getMap(EVENTS)], { trackedOrigins: new Set([null]) })
  }
  v.root = el('div', { class: 'cal-app' })
  v.margin = el('nav', { class: 'cal-nav', 'aria-label': $t('Month, upcoming events and projects') })
  $('#desk').replaceChildren(v.root)
  let frame = 0
  const schedule = () => { if (!frame) frame = requestAnimationFrame(() => { frame = 0; render(v); o.refreshMargin() }) }
  o.ydoc.getMap(EVENTS).observeDeep(schedule)
  // (One that only follows another can be read here, by whoever could change it.)
  v.may = true
  const hold = () => { v.writable = v.may && !readOnline(o.ydoc)?.readOnly; schedule() }
  o.ydoc.getMap(ONLINE).observe(hold)
  hold()
  v.online = watchOnline(o, () => render(v))
  // Keep "now" current in the week view.
  const tick = setInterval(() => { if (hours(v)) render(v) }, 60e3)
  const onKey = (e) => {
    if (!v.writable || e.target.closest?.('input, textarea, select, dialog')) return
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z') { e.preventDefault(); e.shiftKey ? v.undo.redo() : v.undo.undo() }
  }
  document.addEventListener('keydown', onKey)
  let asked = ''
  v.load = async () => {
    const span = shownSpan(v)
    asked = span.join()
    const dates = await cp.work('dates', ...span).catch(() => [])
    if (asked !== span.join()) return
    v.dates = dates.filter((x) => x.in !== o.docId)
    v.loaded = asked
    schedule()
  }
  let loading = 0
  const loadSoon = () => { loading ||= setTimeout(() => { loading = 0; v.load() }, 400) }
  window.addEventListener('commonplace:files', loadSoon)
  v.destroy = () => { o.ydoc.getMap(ONLINE).unobserve(hold); v.online.stop(); cancelAnimationFrame(frame); o.ydoc.getMap(EVENTS).unobserveDeep(schedule); clearInterval(tick); clearTimeout(loading); window.removeEventListener('commonplace:files', loadSoon); document.removeEventListener('keydown', onKey); v.undo.destroy() }
  renderToolbar(v)
  render(v)
  toMorning(v)

  return {
    focus: () => {},
    margin: { element: v.margin },
    sight: { surface: () => v.root, place: () => ({ layout: v.layout, day: +v.cursor, top: v.root.querySelector('.week-scroll')?.scrollTop ?? null }), go (p) { if (v.layout !== p.layout || +v.cursor !== p.day) { v.layout = LAYOUTS[p.layout] ? p.layout : 'month'; v.cursor = new Date(p.day); render(v) } const s = v.root.querySelector('.week-scroll'); if (s && p.top != null) s.scrollTop = p.top } },
    setEditable (writable) { if (writable !== v.may) { v.may = writable; hold() } },
    notes () {
      const now = new Date()
      const next = occurrences(v.ydoc, now, addDays(now, 365))[0]
      const n = v.ydoc.getMap(EVENTS).size
      return [{ text: $t('{n, plural, one {# event} other {# events}}', { n }) }, next ? { text: $t('Next: {title}, {when}', { title: next.event.title || $t('Untitled event'), when: when(next) }) } : null].filter(Boolean)
    },
    preview (update) {
      const ydoc = new Y.Doc()
      Y.applyUpdate(ydoc, update)
      v.root.hidden = true
      const shown = el('div', { class: 'cal-app' }, monthGrid({ ...v, ydoc, writable: false, dates: [] }))
      $('#desk').append(shown)
      return { title: ydoc.getMap(META).get('title') || '', close () { shown.remove(); ydoc.destroy(); v.root.hidden = false } }
    },
    async exportPayload () { return { payload: {} } },
    comments: {
      current: () => { const e = v.picked && readEvent(v.ydoc, v.picked); return e ? { anchor: { kind: 'event', id: v.picked }, label: `“${e.title || $t('Untitled event')}”` } : null },
      label: (a) => { const e = readEvent(v.ydoc, a.id); return e ? $t('Event “{title}”', { title: e.title || $t('Untitled event') }) : null },
      reveal: (a) => {
        const e = readEvent(v.ydoc, a.id)
        if (!e) return
        const next = occurrences(v.ydoc, addDays(new Date(), -1), addDays(new Date(), 400)).find((x) => x.id === a.id) || occurrences(v.ydoc, addDays(new Date(), -3650), addDays(new Date(), 3650)).find((x) => x.id === a.id)
        if (next) v.cursor = v.layout === 'month' ? new Date(next.start.getFullYear(), next.start.getMonth(), 1) : next.start
        v.picked = a.id
        render(v)
      },
      mark: (threads) => { v.commentCounts = countBy(threads, 'event'); badges(v.root, '.cal-event[data-event]', 'data-event', v.commentCounts) }
    },
    exportFormats: { ics: $t('Calendar file (.ics)') },
    exportHints: { ics: $t('Opens in Google Calendar, Apple Calendar and Outlook') },
    destroy: () => v.destroy()
  }
}

const time = (d) => d.toLocaleTimeString(locale(), { hour: 'numeric', minute: '2-digit' })
function when (occ) {
  const day = occ.start.toLocaleDateString(locale(), { weekday: 'short', month: 'short', day: 'numeric' })
  return occ.event.allDay ? day : `${day}, ${time(occ.start)}`
}

// ---- drawing ---------------------------------------------------------------------

// The days on screen, first and last.
const hours = (v) => v.layout === 'week' || v.layout === 'day'
// (All but a month: the first day, and how many.)
const daysShown = (v) => (v.layout === 'week' ? [weekStart(v.cursor), 7] : [new Date(v.cursor.getFullYear(), v.cursor.getMonth(), v.cursor.getDate()), v.layout === 'day' ? 1 : AGENDA])
const shownSpan = (v) => { if (v.layout === 'month') return monthSpan(v.cursor); const [first, n] = daysShown(v); return [dayKey(first), dayKey(addDays(first, n - 1))] }
const toMorning = (v) => { if (hours(v)) requestAnimationFrame(() => { const s = v.root.querySelector('.week-scroll'); if (s) s.scrollTop = HOUR_PX * 7.5 }) }

function render (v) {
  if (v.loaded !== shownSpan(v).join()) v.load()
  const scroll = v.root.querySelector('.week-scroll')?.scrollTop
  v.root.replaceChildren(head(v), v.layout === 'month' ? monthGrid(v) : v.layout === 'agenda' ? agenda(v) : hourGrid(v))
  if (scroll != null) { const s = v.root.querySelector('.week-scroll'); if (s) s.scrollTop = scroll }
  badges(v.root, '.cal-event[data-event]', 'data-event', v.commentCounts)
  drawMargin(v)
}

// ---- the margin: a small month, what's coming up, your projects ------------

function goTo (v, day) {
  const was = v.cursor
  v.cursor = v.layout === 'month' ? new Date(day.getFullYear(), day.getMonth(), 1) : day
  v.mini = null
  turn(v, Math.sign(day - was))
}
// Draws it, with what's now shown coming in from the side it's on.
function turn (v, way = 0) {
  render(v)
  arrive(v.root.querySelector('.cal-head')?.nextElementSibling, way * 18, way ? 0 : 8)
}

function drawMargin (v) {
  const today = dayKey(new Date())
  const month = v.mini || new Date(v.cursor.getFullYear(), v.cursor.getMonth(), 1)
  const first = weekStart(month)
  const busy = new Set(occurrences(v.ydoc, first, addDays(first, 42)).map((x) => dayKey(x.start)))
  const [shownFrom, n] = v.layout === 'month' ? [null, 0] : daysShown(v)
  const shownTo = shownFrom && addDays(shownFrom, n)
  const flip = (by) => { v.mini = new Date(month.getFullYear(), month.getMonth() + by, 1); drawMargin(v) }
  const weekdays = Array.from({ length: 7 }, (_, i) => addDays(first, i).toLocaleDateString(locale(), { weekday: 'narrow' }))
  const days = Array.from({ length: 42 }, (_, i) => {
    const d = addDays(first, i)
    const key = dayKey(d)
    return el('button', {
      type: 'button',
      class: ['mini-day', d.getMonth() !== month.getMonth() && 'other', key === today && 'today', hours(v) && d >= shownFrom && d < shownTo && 'shown', busy.has(key) && 'busy'].filter(Boolean).join(' '),
      'aria-label': d.toLocaleDateString(locale(), { weekday: 'long', month: 'long', day: 'numeric' }) + (busy.has(key) ? $t(', has events') : ''),
      onclick: () => goTo(v, d)
    }, String(d.getDate()))
  })
  const mini = el('section', { class: 'mini-month' },
    el('header', {},
      el('span', { class: 'mini-title' }, month.toLocaleDateString(locale(), { month: 'short', year: 'numeric' })),
      el('button', { type: 'button', class: 'tool', title: $t('Previous month'), 'aria-label': $t('Previous month'), onclick: () => flip(-1) }, svg(ICON.prev)),
      el('button', { type: 'button', class: 'tool', title: $t('Next month'), 'aria-label': $t('Next month'), onclick: () => flip(1) }, svg(ICON.next))),
    el('div', { class: 'mini-grid' }, ...weekdays.map((w) => el('span', { class: 'mini-wd', 'aria-hidden': 'true' }, w)), ...days))

  const now = new Date()
  const soon = occurrences(v.ydoc, now, addDays(now, 60)).slice(0, 6)
  const upcoming = el('section', { class: 'nav-group' },
    el('p', { class: 'margin-heading' }, $t('Upcoming')),
    soon.length
      ? el('ul', {}, ...soon.map((x) => el('li', {}, el('button', {
        type: 'button',
        class: 'nav-row',
        title: x.event.title || $t('Untitled event'),
        onclick: () => { v.picked = x.id; goTo(v, x.start) }
      }, el('span', { class: 'nav-row-label' }, x.event.title || $t('Untitled event')), el('span', { class: 'nav-row-when' }, when(x))))))
      : el('p', { class: 'nav-empty' }, $t('No events in the next two months.')))

  const places = [...state.files.filter((f) => f.project && f.project.status !== 'done' && !f.trashedAt).map((f) => [f.docId, f.title || $t('Untitled project')]).sort((a, b) => a[1].localeCompare(b[1])), ['inbox', $t('My inbox')]]
  const show = (id, on) => { v.hidden[on ? 'delete' : 'add'](id); try { localStorage.setItem(HIDDEN_KEY, JSON.stringify([...v.hidden])) } catch {} render(v) }
  const projects = el('section', { class: 'nav-group' },
    el('p', { class: 'margin-heading' }, $t('Show dates from')),
    ...places.map(([id, name]) => el('label', { class: 'nav-check', title: $t('Only you see these here') }, el('input', { type: 'checkbox', checked: !v.hidden.has(id) || null, onchange: (e) => show(id, e.target.checked) }), el('span', {}, name))))

  v.margin.replaceChildren(...[mini, v.layout === 'agenda' ? null : upcoming, projects, onlineSection(v)].filter(Boolean))
}

// Moving around is for everyone, so it's here rather than in the toolbar
// (which people who can only view don't get).
function head (v) {
  const go = (by) => {
    v.cursor = v.layout === 'month' ? new Date(v.cursor.getFullYear(), v.cursor.getMonth() + by, 1) : addDays(v.cursor, { week: 7, day: 1, agenda: 30 }[v.layout] * by)
    turn(v, by)
  }
  const setLayout = (layout) => {
    v.layout = layout
    try { localStorage.setItem(VIEW_KEY, layout) } catch {}
    turn(v)
    toMorning(v)
  }
  const nav = (label, icon, fn) => el('button', { type: 'button', class: 'tool', title: label, 'aria-label': label, onclick: fn }, svg(icon))
  return el('header', { class: 'cal-head' },
    el('button', { type: 'button', class: 'btn', onclick: () => goTo(v, new Date()) }, $t('Today')),
    nav($t('Previous'), ICON.prev, () => go(-1)),
    nav($t('Next'), ICON.next, () => go(1)),
    el('h2', { class: 'cal-period' }, periodLabel(v)),
    el('div', { class: 'seg', role: 'group', 'aria-label': $t('Show') },
      ...Object.entries(LAYOUTS).map(([layout, name]) => el('button', { type: 'button', 'aria-pressed': String(v.layout === layout), onclick: () => setLayout(layout) }, name))))
}

function periodLabel (v) {
  if (v.layout === 'month') return monthName(v.cursor)
  if (v.layout === 'day') return v.cursor.toLocaleDateString(locale(), { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' })
  const [start, n] = daysShown(v)
  const end = addDays(start, n - 1)
  return new Intl.DateTimeFormat(locale(), { year: 'numeric', month: 'short', day: 'numeric' }).formatRange(start, end)
}

function monthGrid (v) {
  const [from, to] = monthSpan(v.cursor)
  const occs = occurrences(v.ydoc, fromDayKey(from), addDays(fromDayKey(to), 1))
  return month(v.cursor, {
    cell: (day, key) => [...datesOn(v, key).map((x) => dateChip(x, { where: true })), ...occs.filter((o) => o.start < addDays(day, 1) && o.end > day).map((o) => eventChip(v, o, day))],
    more: (day) => { v.layout = 'day'; v.cursor = day; turn(v); toMorning(v) },
    add: v.writable ? (day) => editDialog(v, null, { day }) : null,
    ready: (node, day) => { if (v.writable) wireDayDrop(v, node, day); takesDates(node, day, v.load) }
  })
}

function eventChip (v, o, day) {
  const e = o.event
  const continues = !e.allDay && o.start < day // started on an earlier day
  return el('button', {
    type: 'button',
    class: `cal-event${e.allDay || o.end - o.start >= 864e5 ? ' all-day' : ''}${v.picked === o.id ? ' picked' : ''}`,
    'data-event': o.id,
    style: `--ev:${e.color || COLORS[0]}`,
    title: `${e.title || $t('Untitled event')}\n${when(o)}${e.location ? `\n${e.location}` : ''}`,
    draggable: v.writable ? 'true' : null,
    ondragstart: (ev) => { ev.dataTransfer.setData(DRAG, JSON.stringify({ id: o.id, from: dayKey(o.start) })); ev.dataTransfer.effectAllowed = 'move' },
    onclick: () => { v.picked = o.id; editDialog(v, o) }
  },
  !e.allDay && !continues && o.end - o.start < 864e5 ? el('span', { class: 'ev-time' }, time(o.start)) : null,
  el('span', { class: 'ev-title' }, e.title || $t('Untitled event')))
}

const datesOn = (v, key) => v.dates.filter((x) => x.day === key && !v.hidden.has(x.place || 'inbox'))

// Dropping an event on another day moves it (the whole series, if it repeats).
function wireDayDrop (v, cell, day) {
  cell.addEventListener('dragover', (e) => { if (e.dataTransfer.types.includes(DRAG)) { e.preventDefault(); cell.classList.add('drop-over') } })
  cell.addEventListener('dragleave', () => cell.classList.remove('drop-over'))
  cell.addEventListener('drop', (e) => {
    cell.classList.remove('drop-over')
    let data
    try { data = JSON.parse(e.dataTransfer.getData(DRAG)) } catch { return } // (something else)
    e.preventDefault()
    const shift = Math.round((day - fromDayKey(data.from)) / 864e5)
    if (shift) moveEvent(v.ydoc, data.id, shift)
  })
}

// What's coming, day by day: only the days that have something.
function agenda (v) {
  const [first, n] = daysShown(v)
  const occs = occurrences(v.ydoc, first, addDays(first, n))
  const days = Array.from({ length: n }, (_, i) => addDays(first, i)).map((d) => ({ d, key: dayKey(d), occs: occs.filter((o) => o.start < addDays(d, 1) && o.end > d) })).map((x) => ({ ...x, dates: datesOn(v, x.key) })).filter((x) => x.occs.length || x.dates.length)
  const row = (o, d) => el('button', { type: 'button', class: `agenda-row${v.picked === o.id ? ' picked' : ''}`, 'data-event': o.id, style: `--ev:${o.event.color || COLORS[0]}`, onclick: () => { v.picked = o.id; editDialog(v, o) } },
    el('span', { class: 'agenda-when' }, o.event.allDay || (o.start < d && o.end >= addDays(d, 1)) ? $t('All day') : `${o.start < d ? '…' : time(o.start)} – ${o.end > addDays(d, 1) ? '…' : time(o.end)}`),
    el('span', { class: 'agenda-title' }, o.event.title || $t('Untitled event')), o.event.location ? el('span', { class: 'agenda-place' }, o.event.location) : null)
  return el('div', { class: 'agenda' }, days.length
    ? days.map(({ d, key, occs, dates }) => el('section', { class: `agenda-day${key === dayKey(new Date()) ? ' today' : ''}` },
      el('h3', {}, el('span', { class: 'agenda-num' }, String(d.getDate())), el('span', {}, d.toLocaleDateString(locale(), { weekday: 'long' }), el('small', {}, d.toLocaleDateString(locale(), { month: 'long' })))),
      el('div', { class: 'agenda-list' }, ...dates.map((x) => dateChip(x, { where: true })), ...occs.map((o) => row(o, d)))))
    : el('p', { class: 'nav-empty' }, $t('No events in the next two months.')))
}

// One day or seven, by the hour.
function hourGrid (v) {
  const [start, n] = daysShown(v)
  const end = addDays(start, n)
  const occs = occurrences(v.ydoc, start, end)
  const today = dayKey(new Date())
  const days = Array.from({ length: n }, (_, i) => addDays(start, i))
  const long = (o) => o.event.allDay || o.end - o.start >= 864e5
  const head = el('div', { class: 'week-head' }, el('span'), ...days.map((d) => el('span', { class: `week-day${dayKey(d) === today ? ' today' : ''}` },
    el('span', { class: 'wd-name' }, d.toLocaleDateString(locale(), { weekday: 'short' })), el('span', { class: 'wd-num' }, String(d.getDate())))))
  const allDay = el('div', { class: 'week-allday' }, el('span', { class: 'hour-label' }, $t('All day')), ...days.map((d) => {
    const cell = el('div', { class: 'allday-cell', 'data-day': dayKey(d), ondblclick: (e) => { if (v.writable && !e.target.closest('.cal-event')) editDialog(v, null, { day: d }) } },
      ...datesOn(v, dayKey(d)).map((x) => dateChip(x, { where: true })),
      ...occs.filter((o) => long(o) && o.start < addDays(d, 1) && o.end > d).map((o) => eventChip(v, o, d)))
    if (v.writable) wireDayDrop(v, cell, d)
    takesDates(cell, d, v.load)
    return cell
  }))
  const hours = el('div', { class: 'hour-labels' }, ...Array.from({ length: 24 }, (_, h) => el('span', { class: 'hour-label', style: `top:${h * HOUR_PX}px` }, h ? new Date(2000, 0, 1, h).toLocaleTimeString(locale(), { hour: 'numeric' }) : '')))
  const cols = days.map((d) => {
    const dayEnd = addDays(d, 1)
    const col = el('div', {
      class: `week-col${dayKey(d) === today ? ' today' : ''}`,
      style: `height:${24 * HOUR_PX}px`,
      onclick: (e) => {
        if (!v.writable || e.target.closest('.cal-event')) return
        const r = col.getBoundingClientRect()
        const minutes = Math.max(0, Math.min(23.5 * 60, Math.floor(((e.clientY - r.top) / HOUR_PX) * 2) * 30))
        editDialog(v, null, { day: d, minutes })
      }
    })
    const here = occs.filter((o) => !long(o) && o.start < dayEnd && o.end > d)
    layoutColumn(here).forEach(({ o, lane, lanes }) => {
      const s = Math.max(o.start, d)
      const e = Math.min(o.end, dayEnd)
      const top = ((s - d) / 3600e3) * HOUR_PX
      const height = Math.max(18, ((e - s) / 3600e3) * HOUR_PX - 2)
      const chip = eventChip(v, o, d)
      chip.classList.add('timed')
      chip.style.cssText += `;top:${top}px;height:${height}px;left:calc(${(lane / lanes) * 100}% + 2px);width:calc(${100 / lanes}% - 4px)`
      col.append(chip)
    })
    if (dayKey(d) === today) {
      const now = new Date()
      col.append(el('div', { class: 'now-line', style: `top:${((now - d) / 3600e3) * HOUR_PX}px` }))
    }
    return col
  })
  return el('div', { class: 'week', style: `--days:${n}` }, n > 1 ? head : null, allDay, el('div', { class: 'week-scroll' }, el('div', { class: 'week-body' }, hours, ...cols)))
}

// Side by side when events overlap: each gets a lane within its group.
function layoutColumn (occs) {
  const out = []
  let group = []
  let groupEnd = 0
  const flush = () => { const lanes = Math.max(1, ...group.map((g) => g.lane + 1)); group.forEach((g) => out.push({ ...g, lanes })); group = [] }
  for (const o of occs.slice().sort((a, b) => a.start - b.start)) {
    if (group.length && o.start >= groupEnd) flush()
    const used = new Set(group.filter((g) => g.o.end > o.start).map((g) => g.lane))
    let lane = 0
    while (used.has(lane)) lane++
    group.push({ o, lane })
    groupEnd = Math.max(groupEnd, o.end.getTime())
  }
  flush()
  return out
}

// ---- the event dialog -------------------------------------------------------------

const hhmm = (d) => `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
const atTime = (key, t) => { const d = fromDayKey(key); const [h, m] = String(t || '00:00').split(':').map(Number); d.setHours(h, m); return d }

// occ: the occurrence clicked (null for a new event). New events start on
// `day`, at `minutes` past midnight if given.
async function editDialog (v, occ, { day = new Date(), minutes = null } = {}) {
  const e = occ ? readEvent(v.ydoc, occ.id) : null
  if (occ && !e) return
  const notes = occ && !v.o.local ? (day = dayKey(occ.start)) => openNotes(v.o.docId, e.id, day) : null
  if (occ && !v.writable) return showEvent(occ, { notes: Object.keys(e).some((k) => k === `page:${dayKey(occ.start)}` || (e.repeat === 'none' && k.startsWith('page:'))) ? notes : null })
  const res = await eventDialog(e, { day, minutes, allDay: minutes == null && v.layout === 'month', notes: Boolean(notes), guests: !v.o.local })
  if (res?.remove) return removeDialog(v, occ, e)
  if (!res) return
  const id = e?.id || addEvent(v.ydoc, res.fields)
  if (e) updateEvent(v.ydoc, id, res.fields)
  else toast($t('Added “{title}”', { title: res.fields.title || $t('Untitled event') }))
  await tellGuests(v, e, readEvent(v.ydoc, id))
  if (res.notes) notes(notesDay(res.fields, dayKey(occ.start)))
}

// Offers to email the people asked to an event: they're new to it, it's
// somewhere or some time else, or it's off.
async function tellGuests (v, was, now, { off = false } = {}) {
  const guests = guestsOf(now)
  if (v.o.local || !guests.length) return
  const fresh = guests.filter((g) => !was?.[`guest:${g.address}`])
  const moved = was?.asked && ['start', 'end', 'allDay', 'location', 'title', 'repeat', 'rule', 'until'].some((k) => JSON.stringify(was[k] ?? null) !== JSON.stringify(now[k] ?? null))
  if (!off && !fresh.length && !moved) return
  if (off && !now.asked) return // (they were never told of it)
  const boxes = (await cp.mailboxes()).filter((b) => !now.asked || b.address === now.from)
  if (!boxes.length) { if (!now.asked) toast($t('To email invitations, connect a mailbox in commonMail.'), null, { timeout: 6000 }); return }
  const res = await dialog({
    title: off ? $t('Notify guests?') : moved ? $t('Notify guests of the change?') : $t('Send the invitation?'),
    body: $t('To {guestsCount, plural, one {{name}} other {{guestsCount} people}}. {hasOff, select, true {The event is removed from their calendars.} other {They can reply from any mail or calendar app, and their replies appear here.}}', { guestsCount: guests.length, name: guests[0].name || guests[0].address, hasOff: Boolean(off) }),
    confirm: $t('Send'),
    cancel: $t('Not now'),
    fields: [selectField({ label: $t('From'), name: 'box', options: boxes.map((b) => ({ value: b.docId, label: b.address })), value: boxes[0].docId })]
  })
  if (res?.action !== 'confirm') return
  try {
    const how = await cp.mailInvite(v.o.docId, now.id, res.data.box, { off })
    toast(how === 'asked' ? $t('It’s sent by the computer that has the account.') : $t('Sent'))
  } catch (err) { toast(cleanError(err), null, { timeout: 8000 }) }
}

// (One that happens once may just have been moved.)
export const notesDay = (fields, day) => (fields.repeat !== 'none' ? day : fields.allDay ? fields.start : dayKey(new Date(fields.start)))

// The page of notes for one meeting, made if there isn't one yet.
export async function openNotes (calendarId, eventId, day) {
  try { openFile(await cp.meetingNotes(calendarId, eventId, day)) } catch (err) { toast(cleanError(err)) }
}

// An event's form (null for a new one). Resolves to { fields }, { remove:
// true }, { notes: true } or null. notes: whether it can have a page of them.
export async function eventDialog (e, { day = new Date(), minutes = null, allDay = false, notes = false, guests = false } = {}) {
  const base = new Date(day.getFullYear(), day.getMonth(), day.getDate())
  const start0 = e ? (e.allDay ? fromDayKey(e.start) : new Date(e.start)) : minutes != null ? new Date(base.getTime() + minutes * 60e3) : new Date(base.getFullYear(), base.getMonth(), base.getDate(), Math.min(23, new Date().getHours() + 1))
  const end0 = e ? (e.allDay ? addDays(fromDayKey(e.end || e.start), e.end ? -1 : 0) : new Date(e.end || start0.getTime() + 3600e3)) : new Date(start0.getTime() + 3600e3)
  const allDay0 = e ? e.allDay : allDay
  const f = {
    title: el('input', { name: 'title', value: e?.title || '', placeholder: $t('Add a title'), autocomplete: 'off', class: 'ev-title-input' }),
    allDay: el('input', { type: 'checkbox', name: 'allDay', checked: allDay0 || null }),
    startDay: el('input', { type: 'date', name: 'startDay', value: dayKey(start0), required: true }),
    startTime: el('input', { type: 'time', name: 'startTime', value: hhmm(start0), step: '300' }),
    endDay: el('input', { type: 'date', name: 'endDay', value: dayKey(end0) }),
    endTime: el('input', { type: 'time', name: 'endTime', value: hhmm(end0), step: '300' }),
    until: el('input', { type: 'date', name: 'until', value: e?.until || '' }),
    location: el('input', { name: 'location', value: e?.location || '', placeholder: $t('Location'), autocomplete: 'off' }),
    notes: el('textarea', { name: 'notes', rows: '2', placeholder: $t('Notes') }, e?.notes || '')
  }
  const asked = guestsOf(e)
  const theirs = Boolean(e?.from) && !e.asked // (somebody else's: who comes is theirs to say)
  const people = guests ? el('input', { name: 'guests', list: 'event-people', value: typedAs(asked), placeholder: $t('Email addresses'), autocomplete: 'off', spellcheck: 'false', disabled: theirs || null }) : null
  const known = el('datalist', { id: 'event-people' })
  if (guests) contacts().then((all) => known.replaceChildren(...all.flatMap((c) => c.emails.map((address) => el('option', { value: typedAs([{ name: c.name, address }]) })))))
  let color = e?.color || COLORS[0]
  const pick = (ev, c) => { color = c; ev.currentTarget.parentNode.querySelectorAll('button').forEach((b) => b.setAttribute('aria-checked', String(b === ev.currentTarget))) }
  const showAs = selectField({ label: $t('Show as'), name: 'busy', value: (typeof e?.busy === 'boolean' ? e.busy : !allDay0) ? 'busy' : 'free', options: [{ value: 'busy', label: $t('Busy') }, { value: 'free', label: $t('Free') }] })
  let saidAs = typeof e?.busy === 'boolean'
  showAs.addEventListener('change', () => { saidAs = true })
  const swatches = el('div', { class: 'ev-colors', role: 'radiogroup', 'aria-label': $t('Color') }, ...COLORS.map((c) =>
    el('button', { type: 'button', class: 'swatch-btn', style: `--swatch:${c}`, role: 'radio', 'aria-checked': String(c === color), 'aria-label': c, onclick: (ev) => pick(ev, c) })))
  const timeRow = () => { for (const n of [f.startTime, f.endTime]) n.hidden = f.allDay.checked; if (!saidAs) showAs.querySelector('select').value = f.allDay.checked ? 'free' : 'busy' }
  const suggest = async (ev) => {
    const got = await findTime(ev.currentTarget, Math.max(15, Math.round((atTime(f.endDay.value, f.endTime.value) - atTime(f.startDay.value, f.startTime.value)) / 60e3) || 60))
    if (!got) return
    const [from, to] = got.map((t) => new Date(t))
    f.allDay.checked = false; f.startDay.value = dayKey(from); f.startTime.value = hhmm(from); f.endDay.value = dayKey(to); f.endTime.value = hhmm(to)
    timeRow()
  }
  f.allDay.addEventListener('change', timeRow)
  timeRow()
  const repeat = selectField({ label: $t('Repeats'), name: 'repeat', value: e?.repeat || 'none', options: Object.entries(REPEATS).map(([value, label]) => ({ value, label })) })
  const reminder = selectField({ label: $t('Reminder'), name: 'reminder', value: e?.reminder != null ? String(e.reminder) : '', options: REMINDERS.map(([value, label]) => ({ value, label })) })
  const untilField = el('label', { class: 'field' }, $t('Repeat until (optional)'), f.until)
  const custom = customRepeat(e, start0)
  const showUntil = () => { const r = repeat.querySelector('select').value; untilField.hidden = r === 'none'; custom.element.hidden = r !== 'custom' }
  repeat.querySelector('select').addEventListener('change', showUntil)
  showUntil()
  const res = await dialog({
    title: e ? $t('Event') : $t('New event'),
    wide: true,
    fields: [
      f.title,
      el('div', { class: 'ev-when' },
        el('label', { class: 'field' }, $t('Starts'), el('span', { class: 'ev-pair' }, f.startDay, f.startTime)),
        el('label', { class: 'field' }, $t('Ends'), el('span', { class: 'ev-pair' }, f.endDay, f.endTime))),
      el('div', { class: 'ev-allday' }, el('label', { class: 'check' }, f.allDay, $t('All day')), el('button', { type: 'button', class: 'btn btn-quiet btn-small', onclick: suggest }, $t('Find a time…'))),
      el('div', { class: 'ev-when' }, repeat, untilField),
      custom.element,
      el('label', { class: 'field' }, $t('Location'), f.location),
      people ? el('label', { class: 'field' }, $t('Guests'), people, known) : null,
      asked.length ? el('ul', { class: 'ev-guests', 'aria-label': $t('Replies') }, ...asked.map((g) => el('li', { 'data-says': g.says }, el('span', {}, g.name || g.address), el('span', {}, SAYS[g.says])))) : null,
      theirs ? el('p', { class: 'fineprint-plain' }, $t('{from} invited you to this event.', { from: e.from })) : null,
      el('label', { class: 'field' }, $t('Notes'), f.notes),
      el('div', { class: 'ev-when ev-three' }, reminder, showAs, el('div', { class: 'field' }, $t('Color'), swatches)),
      el('p', { class: 'fineprint-plain' }, $t('Times are shown in each person’s own time zone. Reminders appear while commonplace is running.'))
    ],
    confirm: e ? $t('Save') : $t('Add event'),
    extraActions: e ? [{ label: $t('Delete'), value: 'delete', danger: true }, ...(notes ? [{ label: $t('Meeting notes'), value: 'notes', saves: true }] : [])] : [],
    validate: (d) => {
      if (!d.startDay) return $t('Select a day.')
      const s = d.allDay ? fromDayKey(d.startDay) : atTime(d.startDay, d.startTime)
      const en = d.allDay ? fromDayKey(d.endDay || d.startDay) : atTime(d.endDay || d.startDay, d.endTime)
      const { wrong } = peopleIn(d.guests)
      return en < s ? $t('The end is before the start.') : wrong.length ? $t('“{wrong}” isn’t an email address.', { wrong: wrong[0] }) : null
    }
  })
  if (res?.action === 'delete') return { remove: true }
  if (!res?.data) return null
  const d = res.data
  const fields = {
    title: d.title.trim(),
    allDay: Boolean(d.allDay),
    location: d.location.trim(),
    notes: d.notes,
    color,
    repeat: d.repeat,
    rule: d.repeat === 'custom' ? custom.rule(fromDayKey(d.startDay)) : null,
    until: d.repeat !== 'none' && d.until ? d.until : null,
    reminder: d.reminder === '' || d.allDay ? null : Number(d.reminder),
    busy: (d.busy === 'busy') === !d.allDay ? null : d.busy === 'busy',
    ...(people && !theirs ? guestFields(e, peopleIn(d.guests).people) : {})
  }
  if (fields.allDay) {
    fields.start = d.startDay
    fields.end = dayKey(addDays(fromDayKey(d.endDay || d.startDay), 1)) // the day after the last
  } else {
    fields.start = atTime(d.startDay, d.startTime).toISOString()
    fields.end = atTime(d.endDay || d.startDay, d.endTime).toISOString()
  }
  return { fields, notes: res.action === 'notes' }
}

// Every so many days, weeks, months or years, and on which: what "Custom…"
// opens to. A rule from another calendar that says more than this can is
// kept as it is, unless something here is changed.
function customRepeat (e, start) {
  const had = e?.repeat === 'custom' ? readRule(e.rule) : null
  const units = { DAILY: 'days', WEEKLY: 'weeks', MONTHLY: 'months', YEARLY: 'years' }
  let touched = false
  const every = el('input', { type: 'number', min: '1', max: '99', value: String(had?.interval || 2), 'aria-label': $t('Count'), class: 'ev-every' })
  const unit = el('select', { 'aria-label': $t('Weekday') }, ...Object.entries(units).map(([value, label]) => el('option', { value, selected: value === (had?.freq || 'WEEKLY') || null }, label)))
  const count = el('input', { type: 'number', min: '1', max: '999', value: had?.count ? String(had.count) : '', placeholder: $t('Any number'), class: 'ev-count' })
  const picked = new Set(had?.freq === 'WEEKLY' && had.byday.length ? had.byday.map((d) => d.day) : [start.getDay()])
  const first = (new Date(2023, 0, 1).getDay())
  const days = el('div', { class: 'ev-days', role: 'group', 'aria-label': $t('On') }, ...Array.from({ length: 7 }, (_, i) => {
    const d = (first + i) % 7
    const name = new Date(2023, 0, 1 + d)
    const b = el('button', { type: 'button', 'aria-pressed': String(picked.has(d)), 'aria-label': name.toLocaleDateString(locale(), { weekday: 'long' }), onclick: () => { touched = true; if (picked.has(d) && picked.size > 1) picked.delete(d); else picked.add(d); b.setAttribute('aria-pressed', String(picked.has(d))) } }, name.toLocaleDateString(locale(), { weekday: 'narrow' }))
    return b
  }))
  const nth = Math.ceil(start.getDate() / 7)
  const weekday = start.toLocaleDateString(locale(), { weekday: 'long' })
  const by = el('select', { 'aria-label': $t('On') },
    el('option', { value: 'date' }, $t('On day {getDate}', { getDate: start.getDate() })),
    el('option', { value: 'week', selected: (had?.freq === 'MONTHLY' && had.byday[0]?.n > 0) || null }, $t('On the {value} {weekday}', { value: ['first', 'second', 'third', 'fourth', 'fifth'][nth - 1], weekday })),
    el('option', { value: 'last', selected: (had?.freq === 'MONTHLY' && had.byday[0]?.n < 0) || null }, $t('On the last {weekday}', { weekday })))
  const show = () => { days.hidden = unit.value !== 'WEEKLY'; by.hidden = unit.value !== 'MONTHLY' }
  for (const n of [every, unit, count, by]) n.addEventListener('change', () => { touched = true; show() })
  show()
  return {
    element: el('div', { class: 'ev-custom' }, el('span', {}, $t('Every')), every, unit, days, by, el('label', { class: 'ev-times' }, $t('Occurrences'), count)),
    rule (day) {
      if (had && !touched) return e.rule
      const freq = unit.value
      const byday = freq === 'WEEKLY' ? [...picked].sort((a, b) => (a || 7) - (b || 7)).map((d) => ({ n: 0, day: d })) : freq === 'MONTHLY' && by.value !== 'date' ? [{ n: by.value === 'last' ? -1 : Math.ceil(day.getDate() / 7), day: day.getDay() }] : []
      return writeRule({ freq, interval: Math.max(1, Number(every.value) || 1), byday, count: Number(count.value) || null })
    }
  }
}

async function removeDialog (v, occ, e) {
  const off = async () => { const was = readEvent(v.ydoc, e.id); if (was && !(was.from && !was.asked)) await tellGuests(v, was, was, { off: true }); deleteEvent(v.ydoc, e.id) }
  if (e.repeat === 'none') return off()
  const res = await dialog({
    title: $t('Delete a repeating event'),
    body: $t('“{title}” repeats. Delete only this event, or every occurrence?', { title: e.title || $t('Untitled event') }),
    confirm: $t('All events'),
    danger: true,
    extraActions: [{ label: $t('Only this event'), value: 'one' }]
  })
  if (res?.action === 'one') skipOccurrence(v.ydoc, e.id, occ.key)
  else if (res?.action === 'confirm') return off()
}

// For people who can only view.
export async function showEvent (occ, { notes = null } = {}) {
  const e = occ.event
  const res = await dialog({
    title: e.title || $t('Untitled event'),
    fields: [
      el('p', {}, occ.event.allDay ? when(occ) : `${when(occ)} – ${time(occ.end)}`),
      e.repeat !== 'none' ? el('p', { class: 'fineprint-plain' }, sayRepeat(e)) : null,
      e.location ? el('p', {}, e.location) : null,
      e.notes ? el('p', { class: 'ev-notes' }, e.notes) : null
    ],
    confirm: $t('Close'),
    cancel: null,
    extraActions: notes ? [{ label: $t('Meeting notes'), value: 'notes' }] : []
  })
  if (res?.action === 'notes') notes()
}

// ---- toolbar ---------------------------------------------------------------------

function renderToolbar (v) {
  setToolbar(toolbarGroups([
    [labeledButton('newEvent', $t('New event'), ICON.add, () => editDialog(v, null, { day: v.cursor.getMonth() === new Date().getMonth() ? new Date() : new Date(v.cursor.getFullYear(), v.cursor.getMonth(), 1) }))],
    [toolButton('undo', $t('Undo'), ICON.undo, () => v.undo.undo(), { key: 'Mod-Z' }), toolButton('redo', $t('Redo'), ICON.redo, () => v.undo.redo(), { key: 'Mod-Shift-Z' })]
  ]))
}
