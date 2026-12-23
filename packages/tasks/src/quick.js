// A task written in one line: "Fix the sign-in page /bug #web @tom !high *3
// friday every week". What's understood comes out of the title; anything
// that isn't stays in it. No DOM code.
//
//   #label   @person   !highest..!lowest (or !1..!5)   /type   *points
//   a day at the end, or after "by", "due" or "on": today, tomorrow, fri,
//   next week, in 3 days, 24 dec, dec 24, 2026-12-24
//   every day / every 2 weeks / every month
//
// (Inside words, and where nobody or nothing is by that name, these mean
// themselves: "C#", "me@home", "50/50".)

import { PRIORITIES } from './issues.js'
import { cleanLabel } from './parts.js'
import { addDays, dayOf, isDay, weekday } from './days.js'

const WEEKDAYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat']
const LONG_DAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday']
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec']
const LONG_MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december']
const NAMES = (short, long) => [...long, ...short].join('|')
const WHEN = new RegExp(`(?:\\b(?:by|due|on)\\s+)?\\b(today|tonight|tomorrow|next week|in (\\d{1,3}) (day|week)s?|(?:next )?(${NAMES(WEEKDAYS, LONG_DAYS)})|(\\d{4}-\\d{2}-\\d{2})|(\\d{1,2}) (${NAMES(MONTHS, LONG_MONTHS)})|(${NAMES(MONTHS, LONG_MONTHS)}) (\\d{1,2}))$`, 'i')
const AFTER_BY = new RegExp(WHEN.source.replace('(?:\\b(?:by|due|on)\\s+)?', '\\b(?:by|due|on)\\s+').replace(/\$$/, '(?=\\s|$)'), 'i')
const EVERY = /\bevery(?: (\d{1,3}))? (day|week|month)s?\b/i

function dayIn (m, today) {
  const [, all, n, unit, wd, iso, d1, m1, m2, d2] = m
  const word = all.toLowerCase()
  if (word === 'today' || word === 'tonight') return today
  if (word === 'tomorrow') return addDays(today, 1)
  if (word === 'next week') return addDays(today, ((8 - weekday(today)) % 7) || 7)
  if (n) return addDays(today, Number(n) * (unit.toLowerCase() === 'week' ? 7 : 1))
  if (wd) return addDays(today, ((WEEKDAYS.indexOf(wd.slice(0, 3).toLowerCase()) - weekday(today) + 7) % 7) || 7)
  if (iso) return isDay(iso) ? iso : null
  const month = MONTHS.indexOf((m1 || m2).slice(0, 3).toLowerCase()) + 1
  const day = Number(d1 || d2)
  const at = (y) => `${y}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`
  const year = Number(today.slice(0, 4))
  const real = (s) => isDay(s) && new Date(`${s}T12:00:00Z`).getUTCDate() === day
  if (!real(at(year))) return null
  return at(year) >= today ? at(year) : at(year + 1)
}

// people: [{ userId, name }]; types: [{ id, name }].
// Returns { title, fields } with only the fields that were said.
export function readQuick (line, { people = [], types = [], today = dayOf() } = {}) {
  let text = ` ${String(line || '').replace(/\s+/g, ' ').trim()} `
  const fields = {}
  const take = (re, use) => { text = text.replace(re, (all, ...m) => (use(...m) === false ? all : ' ')) }
  const plain = (s) => s.toLowerCase().replace(/[\s.]+/g, '')

  take(/(?<=\s)#([\p{L}\p{N}][\p{L}\p{N}_-]*)(?=\s)/gu, (l) => { if (/^\d+$/.test(l)) return false; fields.labels = [...(fields.labels || []), cleanLabel(l)] })
  take(/(?<=\s)!([a-z]+|[1-5])(?=\s)/gi, (p) => { const key = PRIORITIES[Number(p) - 1] || PRIORITIES.find((x) => x === p.toLowerCase()); if (!key) return false; fields.priority = key })
  take(/(?<=\s)\*(\d{1,3}(?:\.\d)?)(?=\s)/g, (n) => { fields.estimate = Number(n) })
  take(/(?<=\s)\/([\p{L}\p{N}-]+)(?=\s)/gu, (t) => { const type = types.find((x) => plain(x.name) === plain(t) || x.id === t.toLowerCase()); if (!type) return false; fields.type = type.id })
  take(/(?<=\s)@([\p{L}\p{N}.'’_-]+)(?=\s)/gu, (n) => {
    const who = people.find((p) => plain(p.name) === plain(n)) || people.find((p) => plain(p.name).startsWith(plain(n)))
    if (!who) return false
    fields.assignee = who.userId
  })
  take(EVERY, (n, unit) => { fields.repeat = { every: Number(n) || 1, unit: unit.toLowerCase() } })
  text = text.replace(/\s+/g, ' ').trim()
  const m = AFTER_BY.exec(text) || WHEN.exec(text)
  const due = m && dayIn(m, today)
  // (A day on its own is the task's name.)
  if (due && text.length > m[0].length) { fields.due = due; text = `${text.slice(0, m.index)} ${text.slice(m.index + m[0].length)}`.replace(/\s+/g, ' ').trim() }
  return { title: text.slice(0, 500), fields }
}

// Several lines pasted at once: a task each, without their bullets.
export const linesOf = (text) => String(text || '').split(/\r?\n/).map((l) => l.replace(/^\s*(?:[-*•]\s+|\d+[.)]\s+)?(?:\[[ xX]?\]\s*)?/, '').trim()).filter(Boolean).slice(0, 500)
