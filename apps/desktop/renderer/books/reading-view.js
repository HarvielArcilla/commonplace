// Your reading: today against what you mean to read, days in a row, the last
// month, the hours you read at, and each book. Only yours: it's kept in My
// Drive, and never shared.

import { $t, locale } from '@commonplace/words'
import { el, dialog, toast, cleanError, confirmAction } from '../ui.js'
import { cp } from '../state.js'
import { readingSummary } from '@commonplace/drive/reading'
import { dayKey, addDays, fromDayKey } from '@commonplace/calendar/model'

const DAYS = 30
const time = (seconds) => {
  const m = Math.round(seconds / 60)
  return m < 60 ? `${m} min` : $t('{m} h{isM, select, true { {m2} min} other {}}', { m: Math.floor(m / 60), m2: m % 60 ? m % 60 : '', isM: Boolean(m % 60) })
}
const hourName = (h) => new Date(2000, 0, 1, h).toLocaleTimeString(locale(), { hour: 'numeric' })

const tile = (label, value, under) => el('div', { class: 'read-tile' }, el('p', {}, label), el('strong', {}, value), el('small', {}, under))

// Bars, each with what it is on pointing at it. rows: [{ value, name, tick }].
// line: { at, label } across them.
function bars (label, rows, line = null) {
  const most = Math.max(60, line?.at || 0, ...rows.map((r) => r.value)) * 1.08
  return el('figure', { class: 'read-bars' },
    el('figcaption', {}, label),
    el('div', { class: 'read-plot' },
      line ? el('span', { class: 'read-line', style: `bottom:${(line.at / most) * 100}%` }, el('small', {}, line.label)) : null,
      ...rows.map((r) => el('span', { class: 'read-bar', tabindex: r.value ? '0' : null, 'aria-label': `${r.name}: ${time(r.value)}`, 'data-says': `${r.name}: ${r.value ? time(r.value) : 'nothing'}` }, el('i', { style: `height:${(r.value / most) * 100}%` })))),
    el('div', { class: 'read-ticks', 'aria-hidden': 'true' }, ...rows.map((r) => el('span', {}, r.tick || ''))))
}

// goal: minutes you mean to read a day.
export async function showReading (goal) {
  let rows
  try { rows = await cp.readingLog() } catch (err) { toast(cleanError(err)); return }
  const body = el('div', { class: 'reading-page' })
  const draw = () => {
    if (!rows.length) { body.replaceChildren(el('p', { class: 'read-none' }, $t('Your reading time in commonBooks appears here. It’s stored in My Drive on each of your computers, and only you can see it.'))); return }
    const now = new Date()
    const r = readingSummary(rows, now)
    const days = Array.from({ length: DAYS }, (_, i) => dayKey(addDays(now, i - DAYS + 1)))
    const seconds = (d) => r.days.get(d)?.seconds || 0
    const week = days.slice(-7).reduce((n, d) => n + seconds(d), 0)
    const done = Math.min(1, r.today.seconds / (goal * 60))
    body.replaceChildren(
      el('div', { class: 'read-tiles' },
        el('div', { class: 'read-tile' }, el('p', {}, $t('Today')), el('strong', {}, time(r.today.seconds)), el('span', { class: 'read-meter', role: 'meter', 'aria-valuenow': String(Math.round(done * 100)), 'aria-valuemin': '0', 'aria-valuemax': '100', 'aria-label': $t('Progress toward your daily goal') }, el('i', { style: `width:${done * 100}%` })),
          el('small', {}, $t('of {goal} min', { goal }))),
        tile($t('Streak'), $t('{n, plural, one {# day} other {# days}}', { n: r.streak }), $t('Best: {best}', { best: r.best })),
        tile($t('This week'), time(week), $t('{time} per day', { time: time(week / 7) })),
        tile($t('Reading speed'), r.pace ? `${Math.round(r.pace)}` : '–', r.pace ? $t('words per minute') : $t('available after more reading')),
        tile($t('Total'), time(r.all.seconds), `${r.all.pages.toLocaleString(locale())} pages`)),
      bars($t('Last 30 days'), days.map((d, i) => ({ value: seconds(d), name: fromDayKey(d).toLocaleDateString(locale(), { weekday: 'long', month: 'long', day: 'numeric' }), tick: i % 7 === 1 ? fromDayKey(d).toLocaleDateString(locale(), { month: 'short', day: 'numeric' }) : '' })), { at: goal * 60, label: $t('{n} min', { n: goal }) }),
      bars($t('Time of day'), r.hours.map((value, h) => ({ value, name: hourName(h), tick: h % 6 === 0 ? hourName(h) : '' }))),
      el('table', { class: 'read-books' },
        el('thead', {}, el('tr', {}, ...[$t('Book'), $t('Time'), $t('Days'), $t('Last read')].map((h) => el('th', {}, h)))),
        el('tbody', {}, ...r.books.slice(0, 50).map((b) => el('tr', {}, el('td', {}, b.title || $t('A book')), el('td', {}, time(b.seconds)), el('td', {}, String(b.days)), el('td', {}, fromDayKey(b.last).toLocaleDateString(locale(), { month: 'short', day: 'numeric', year: 'numeric' }))))))
    )
  }
  draw()
  const did = await dialog({ title: $t('Reading statistics'), body, wide: true, confirm: $t('Done'), cancel: null, extraActions: rows.length ? [{ label: $t('Save as CSV…'), value: 'csv' }, { label: $t('Delete all statistics…'), value: 'forget' }] : [] })
  if (did?.action === 'csv') await cp.saveText('Reading.csv', ['day,book,seconds,pages,words', ...rows.map((r) => [r.day, `"${String(r.title).replace(/"/g, '""')}"`, r.seconds, r.pages, r.words].join(','))].join('\n'))
  if (did?.action === 'forget' && await confirmAction({ title: $t('Delete reading statistics?'), body: $t('This deletes your reading history from all of your computers. Your books, positions, highlights and bookmarks are kept.'), confirm: $t('Delete') })) await cp.forgetReading()
}
