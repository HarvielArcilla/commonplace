// The dates of your projects, as the Drive gathers them (drive/parts/
// dates.js), and a month to show things on. A project's Calendar and your
// own calendars both draw with these.

import { $t, locale } from '@commonplace/words'
import { dayKey, addDays, COLORS } from '@commonplace/calendar/model'
import { el, toast, cleanError, listNames } from './ui.js'
import { cp, openFile } from './state.js'
import { openTask, dayName } from './work-view.js'
import { moveAfter } from './task-links.js'

const DRAG = 'application/x-commonplace-date'
const SAYS = { due: $t('Deadline'), milestone: $t('Milestone'), sprint: $t('Sprint'), task: $t('Due'), event: 'Event' }
const time = (iso) => new Date(iso).toLocaleTimeString(locale(), { hour: 'numeric', minute: '2-digit' })

export const weekStart = (d) => addDays(new Date(d.getFullYear(), d.getMonth(), d.getDate()), -d.getDay())
export const monthName = (d) => d.toLocaleDateString(locale(), { month: 'long', year: 'numeric' })

// Six weeks around a day's month. cell(day, key) gives what's on a day, of
// which it shows what it has room for; more(day): sees them all; add(day):
// double-clicked; ready(node, day): each day once it's made.
export function month (cursor, { cell, more, add = null, ready = null }) {
  const first = new Date(cursor.getFullYear(), cursor.getMonth(), 1)
  const start = weekStart(first)
  const today = dayKey(new Date())
  const sizes = new ResizeObserver((entries) => { for (const { target } of entries) showWhatFits(target) })
  return el('div', { class: 'month' },
    el('div', { class: 'month-names' }, ...Array.from({ length: 7 }, (_, i) => el('span', {}, addDays(start, i).toLocaleDateString(locale(), { weekday: 'short' })))),
    el('div', { class: 'month-grid' }, ...Array.from({ length: 42 }, (_, i) => {
      const day = addDays(start, i)
      const key = dayKey(day)
      const node = el('div', {
        class: `month-day${day.getMonth() !== first.getMonth() ? ' other' : ''}${key === today ? ' today' : ''}`,
        'data-day': key,
        ondblclick: (e) => { if (add && !e.target.closest('button')) add(day) }
      }, el('span', { class: 'day-num' }, String(day.getDate())), ...cell(day, key), el('button', { type: 'button', class: 'more-events', hidden: true, onclick: () => more(day) }))
      ready?.(node, day)
      sizes.observe(node)
      return node
    })))
}

// As many of a day's things as it has room for, and how many more there are.
function showWhatFits (node) {
  const more = node.lastElementChild
  const things = [...node.children].slice(1, -1)
  for (const x of things) x.hidden = false
  more.hidden = true
  if (node.scrollHeight <= node.clientHeight) return
  more.hidden = false
  for (let left = 1; left <= things.length; left++) {
    things[things.length - left].hidden = true
    more.textContent = $t('{left} more', { left })
    if (node.scrollHeight <= node.clientHeight) return
  }
}

// The first and last days a month shows.
export const monthSpan = (cursor) => { const start = weekStart(new Date(cursor.getFullYear(), cursor.getMonth(), 1)); return [dayKey(start), dayKey(addDays(start, 41))] }

// One date. where: say which project it's in; open(x): what a click does.
export function dateChip (x, { where = false, open = openDate } = {}) {
  const event = x.kind === 'event'
  return el('button', {
    type: 'button',
    class: event ? `cal-event${x.at ? '' : ' all-day'}` : `cal-task ${x.kind}${x.done ? ' done' : ''}`,
    style: event ? `--ev:${x.color || COLORS[0]}` : null,
    title: [x.title, event ? [x.at ? time(x.at) : $t('All day'), x.location].filter(Boolean).join(', ') : `${SAYS[x.kind]} ${dayName(x.day)}`, where ? x.placeTitle : null, x.edit ? $t('Drag to another day') : null].filter(Boolean).join('\n'),
    draggable: x.edit ? 'true' : null,
    ondragstart: (e) => { e.dataTransfer.setData(DRAG, JSON.stringify(x)); e.dataTransfer.effectAllowed = 'move' },
    onclick: () => open(x)
  },
  event ? (x.at ? el('span', { class: 'ev-time' }, time(x.at)) : null) : el('span', { class: 'cal-task-box', 'aria-hidden': 'true' }),
  el('span', { class: 'ev-title' }, x.title))
}

// Where a date is kept.
export function openDate (x) {
  if (x.kind === 'task' || x.kind === 'milestone') openTask({ board: x.place, id: x.id })
  else openFile(x.place, { room: x.kind === 'due' ? 'home' : x.kind === 'sprint' ? 'sprints' : 'calendar', day: x.day })
}

// Dropping a date on a day moves it there. moved(): once it has.
export function takesDates (node, day, moved) {
  const has = (e) => e.dataTransfer.types.includes(DRAG)
  node.addEventListener('dragover', (e) => { if (has(e)) { e.preventDefault(); node.classList.add('drop-over') } })
  node.addEventListener('dragleave', () => node.classList.remove('drop-over'))
  node.addEventListener('drop', async (e) => {
    if (!has(e)) return
    e.preventDefault()
    node.classList.remove('drop-over')
    const x = JSON.parse(e.dataTransfer.getData(DRAG))
    if (x.day !== dayKey(day)) await moveDate(x, dayKey(day), moved)
  })
}

async function moveDate (x, to, moved) {
  try {
    await cp.work('moveDate', x, to)
    const early = x.kind === 'task' || x.kind === 'milestone' ? await cp.work('clashesOf', x.id) : []
    if (early.length) toast($t('{listNames} {earlyCount, plural, one {starts} other {start}} before “{title}” is due.', { listNames: listNames(early.map((name) => ({ name }))), earlyCount: early.length, title: x.title }), { label: early.length === 1 ? $t('Move it') : $t('Move them'), run: async () => { await moveAfter(x.id); moved() } }, { timeout: 9000 })
    else toast(`${x.title}: ${dayName(to)}`, { label: $t('Undo'), run: async () => { await cp.work('moveDate', { ...x, day: to }, x.day); moved() } })
  } catch (err) { toast(cleanError(err)) }
  moved()
}
