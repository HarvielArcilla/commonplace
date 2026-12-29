// Time spent on a task, on its page: a timer, what's been put down, and how
// long it was meant to take.

import { $t } from '@commonplace/words'
import { addTime, deleteTime, minutesIn, plannedFor, setPlanned, showMinutes, spentOn, startTimer, stopTimer, timersOn, timesOf } from '@commonplace/tasks/time'
import { dayOf } from '@commonplace/tasks/days'
import { cleanError, dialog, el, svg, toast } from './ui.js'
import { icons } from './icons.js'
import { state } from './state.js'
import { dayName, memberNames } from './task-common.js'

const FEW = 5
export const hasTime = (v, c) => timesOf(c).length > 0 || timersOn(c).length > 0 || plannedFor(c) != null || v.started.has('time')
const going = (since) => { const s = Math.max(0, Math.floor((Date.now() - since) / 1000)); const two = (n) => String(n).padStart(2, '0'); return `${Math.floor(s / 3600)}:${two(Math.floor(s / 60) % 60)}:${two(s % 60)}` }

export function timePart (v, c, { heading, off }) {
  if (!hasTime(v, c)) return []
  const me = state.me.userId
  const names = memberNames(v)
  const all = timesOf(c)
  const planned = plannedFor(c)
  const spent = spentOn(c)
  const timers = timersOn(c)
  const mine = timers.find((t) => t.by === me)
  const nameOf = (id) => (id === me ? $t('You') : names[id] || $t('Someone'))
  const clock = (t) => { const n = el('span', { class: 'time-going', role: 'timer' }, going(t.since)); const tick = setInterval(() => { if (!n.isConnected) clearInterval(tick); else n.textContent = going(t.since) }, 1000); return n }
  const shown = v.allTimes ? all : all.slice(0, FEW)
  return [
    heading($t('Time spent'), planned ? $t('{spent} of {planned}', { spent: showMinutes(spent), planned: showMinutes(planned) }) : spent ? showMinutes(spent) : null),
    planned ? el('div', { class: `going-bar time-bar${spent > planned ? ' over' : ''}`, role: 'img', 'aria-label': spent > planned ? $t('{over} over the plan', { over: showMinutes(spent - planned) }) : $t('{left} left', { left: showMinutes(planned - spent) }) }, el('i', { style: `--done:${Math.min(1, spent / planned)}` }), el('span', {}, spent > planned ? $t('{over} over the plan', { over: showMinutes(spent - planned) }) : $t('{left} left', { left: showMinutes(planned - spent) }))) : null,
    v.writable
      ? el('div', { class: 'time-tools' },
        el('button', { type: 'button', class: `btn btn-small${mine ? ' btn-primary' : ''}`, onclick: () => { if (mine) { const n = stopTimer(v.ydoc, c.id, me); toast(n ? $t('Added {time}.', { time: showMinutes(n) }) : $t('Less than a minute, so nothing was added.')) } else startTimer(v.ydoc, c.id, me); v.render() } }, svg(mine ? icons.pause || icons.clock : icons.play || icons.clock), mine ? $t('Stop') : $t('Start timer')),
        mine ? clock(mine) : null,
        el('button', { type: 'button', class: 'btn btn-quiet btn-small', onclick: () => addDialog(v, c) }, $t('Add time…')),
        el('button', { type: 'button', class: 'btn btn-quiet btn-small', onclick: () => planDialog(v, c) }, planned ? $t('Change the plan…') : $t('Set a plan…')))
      : null,
    ...timers.filter((t) => t.by !== me).map((t) => el('p', { class: 'fineprint-plain' }, $t('{name} is working on this.', { name: nameOf(t.by) }), ' ', clock(t))),
    shown.length ? el('ul', { class: 'panel-steps time-list' }, ...shown.map((t) => el('li', {}, el('b', {}, showMinutes(t.minutes)), el('span', {}, [nameOf(t.by), dayName(t.day), t.note].filter(Boolean).join(', ')), v.writable && t.by === me ? off($t('Delete this entry'), () => deleteTime(v.ydoc, c.id, t.id)) : null))) : null,
    all.length > shown.length ? el('button', { type: 'button', class: 'link-button', onclick: () => { v.allTimes = true; v.render() } }, $t('Show all {n}', { n: all.length })) : null
  ].filter(Boolean)
}

async function addDialog (v, c) {
  const res = await dialog({
    title: $t('Add time'),
    fields: [
      el('label', { class: 'field' }, $t('Time'), el('input', { name: 'time', placeholder: '1h 30m', autocomplete: 'off' })),
      el('label', { class: 'field' }, $t('Day'), el('input', { name: 'day', type: 'date', value: dayOf(), max: dayOf() })),
      el('label', { class: 'field' }, $t('Note (optional)'), el('input', { name: 'note', maxlength: '300' }))
    ],
    confirm: $t('Add'),
    validate: (d) => (minutesIn(d.time) ? null : $t('Enter a time such as 1h 30m.'))
  })
  if (res?.action !== 'confirm') return
  try { addTime(v.ydoc, c.id, { by: state.me.userId, minutes: minutesIn(res.data.time), day: res.data.day || dayOf(), note: res.data.note }) } catch (err) { toast(cleanError(err)) }
}

async function planDialog (v, c) {
  const now = plannedFor(c)
  const res = await dialog({
    title: $t('How long should this take?'),
    fields: [el('label', { class: 'field' }, $t('Time'), el('input', { name: 'time', value: now ? showMinutes(now) : '', placeholder: '4h', autocomplete: 'off' }))],
    validate: (d) => (!d.time.trim() || minutesIn(d.time) ? null : $t('Enter a time such as 1h 30m.'))
  })
  if (res?.action === 'confirm') setPlanned(v.ydoc, c.id, minutesIn(res.data.time) || 0)
}
