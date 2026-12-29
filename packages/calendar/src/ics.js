// .ics (iCalendar): events to and from Google Calendar, Apple Calendar and
// Outlook, and a file of them opened and saved where it is. Saving changes
// only the lines that say something else now: guests, links, attachments,
// time zones and whatever else other calendars put there stay.
//
// Every event is a map as in model.js; its id is the file's own (UID, and
// for one time of a repeating event that was changed on its own, which).

import { $t } from '@commonplace/words'
import { decodeFile, encodeFile } from '@commonplace/formats/text-file'
import { splice } from '@commonplace/formats/ooxml'
import { takeRecords, changedRecords } from '@commonplace/core/records'
import { addEvent, COLORS, EVENTS } from './model.js'
import { readRule } from './rules.js'
import { knows, there, moment } from './zones.js'

const pad = (n) => String(n).padStart(2, '0')
const stamp = ([y, m, d, h, min, s]) => `${String(y).padStart(4, '0')}${pad(m)}${pad(d)}T${pad(h)}${pad(min)}${pad(s)}`
const utcStamp = (d) => `${stamp([d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate(), d.getUTCHours(), d.getUTCMinutes(), d.getUTCSeconds()])}Z`
const hereStamp = (d) => stamp([d.getFullYear(), d.getMonth() + 1, d.getDate(), d.getHours(), d.getMinutes(), d.getSeconds()])
const dateStamp = (key) => key.replace(/-/g, '')
const escape = (s) => String(s || '').replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n')
const unescape = (s) => String(s || '').replace(/\\([\\;,nN])/g, (_, c) => (c === 'n' || c === 'N' ? '\n' : c))
// (The format has names for colors; these are nearest to ours.)
const COLOR_NAMES = ['royalblue', 'seagreen', 'chocolate', 'darkorchid', 'darkgoldenrod', 'steelblue', 'crimson', 'slategray']
export const OURS = '@commonplace'
const RRULE = { daily: 'FREQ=DAILY', weekdays: 'FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR', weekly: 'FREQ=WEEKLY', monthly: 'FREQ=MONTHLY', yearly: 'FREQ=YEARLY' }

// Lines longer than 75 octets are folded, as the format requires.
function fold (line) {
  const bytes = Buffer.from(line)
  if (bytes.length <= 75) return line
  const parts = []
  let start = 0
  while (start < bytes.length) {
    let end = Math.min(bytes.length, start + (parts.length ? 74 : 75))
    while (end < bytes.length && (bytes[end] & 0xc0) === 0x80) end-- // don't split a character
    parts.push(bytes.subarray(start, end).toString())
    start = end
  }
  return parts.join('\n ')
}
const lines = (list) => list.filter(Boolean).map((l) => `${fold(l)}\n`).join('')

// ---- reading ---------------------------------------------------------------------

// A line's name and parameters, up to the first colon outside quotes.
function headOf (line) {
  const parts = []
  let [from, quoted] = [0, false]
  for (let i = 0; i < line.length; i++) {
    if (line[i] === '"') quoted = !quoted
    else if (!quoted && (line[i] === ';' || line[i] === ':')) {
      parts.push(line.slice(from, i))
      if (line[i] === ':') return { colon: i, parts }
      from = i + 1
    }
  }
  return { colon: -1, parts: [line] }
}

// A file's events: [{ from, to, props, alarms }], each line with where it
// is in the text ({ name, params, head, value, from, to }).
function parse (text) {
  const out = []
  let end = text.length
  let cur = null
  let alarm = null
  let depth = 0 // (inside something else: a time zone, a to-do)
  for (const m of text.matchAll(/[^\n]+(?:\n[ \t][^\n]*)*(?:\n|$)/g)) {
    const line = m[0].replace(/\n$/, '').replace(/\n[ \t]/g, '')
    if (!line.trim()) continue
    const { colon, parts: [name, ...params] } = headOf(line)
    const head = line.slice(0, colon)
    const p = { name: name.toUpperCase(), head, params: Object.fromEntries(params.map((x) => { const [k, ...v] = x.split('='); return [k.toUpperCase(), v.join('=').replace(/^"|"$/g, '')] })), value: line.slice(colon + 1), from: m.index, to: m.index + m[0].length }
    const what = p.value.trim().toUpperCase()
    if (p.name === 'BEGIN') {
      if (cur && !alarm && what === 'VALARM') cur.alarms.push(alarm = { from: p.from, to: p.to, props: [] })
      else if (!cur && !depth && what === 'VEVENT') out.push(cur = { from: p.from, to: p.to, props: [], alarms: [] })
      else if (what !== 'VCALENDAR') depth++
      continue
    }
    if (p.name === 'END') {
      if (alarm && what === 'VALARM') { alarm.to = p.to; alarm = null } else if (cur && what === 'VEVENT') { cur.end = p.from; cur.to = p.to; cur = null } else if (what === 'VCALENDAR') end = p.from
      else depth--
      continue
    }
    if (alarm) alarm.props.push(p); else if (cur && !depth) cur.props.push(p)
  }
  return { events: out.filter((e) => e.end), end }
}

// A DTSTART-style value: { allDay, date: 'YYYY-MM-DD' } or { iso }.
function readTime (value, params = {}) {
  const m = /^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})?(Z)?)?$/.exec(value.trim())
  if (!m) return null
  const [, y, mo, d, h, mi, s, z] = m
  if (params.VALUE === 'DATE' || h == null) return { allDay: true, date: `${y}-${mo}-${d}` }
  const at = [+y, +mo, +d, +h, +mi, +(s || 0)]
  const when = z ? Date.UTC(at[0], at[1] - 1, ...at.slice(2)) : params.TZID && knows(params.TZID) ? moment(at, params.TZID) : new Date(at[0], at[1] - 1, ...at.slice(2)).getTime()
  return { allDay: false, iso: new Date(when).toISOString() }
}

function readDuration (value) {
  const m = /^([+-])?P(?:(\d+)W)?(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/.exec(String(value).trim())
  if (!m) return null
  const [, sign, w, d, h, mi, s] = m
  const ms = ((+(w || 0) * 7 + +(d || 0)) * 86400 + +(h || 0) * 3600 + +(mi || 0) * 60 + +(s || 0)) * 1000
  return sign === '-' ? -ms : ms
}

function repeats (value) {
  const r = readRule(value)
  if (!r.freq || !r.whole) return null
  const rule = value.trim().split(';').filter((p) => p && !/^UNTIL=/i.test(p)).join(';')
  const until = /UNTIL=([^;]+)/i.exec(value)?.[1]
  const t = until && readTime(until)
  const simple = Object.keys(RRULE).find((k) => RRULE[k].split(';').sort().join() === rule.split(';').filter((p) => !/^(WKST=|INTERVAL=1$)/.test(p)).sort().join())
  return { repeat: simple || 'custom', ...(simple ? {} : { rule }), until: t ? (t.allDay ? t.date : new Date(t.iso).toLocaleDateString('en-CA')) : null }
}

const one = (e, name) => e.props.find((p) => p.name === name) || null
const remindersOf = (e) => e.alarms.map((a) => ({ a, p: a.props.find((p) => p.name === 'TRIGGER') })).map((x) => ({ ...x, ms: x.p && !x.p.params.VALUE ? readDuration(x.p.value) : null })).filter((x) => x.ms != null && x.ms <= 0)
const reminderOf = (e) => remindersOf(e)[0] || null

const ASKED = 'X-COMMONPLACE-ASKED:1' // (people were asked to it from here, not by somebody else)
// Who's asked, and who's asking: { 'guest:<address>': { name, says, at } }.
const address = (p) => p.value.replace(/^mailto:/i, '').trim().toLowerCase()
const PART = { yes: 'ACCEPTED', maybe: 'TENTATIVE', no: 'DECLINED', '': 'NEEDS-ACTION' }
const guestsIn = (e) => Object.fromEntries(e.props.filter((p) => p.name === 'ATTENDEE').slice(0, 500).filter((p) => /^\S+@\S+$/.test(address(p))).map((p) => [`guest:${address(p)}`, { name: (p.params.CN || '').slice(0, 200), says: Object.keys(PART).find((k) => PART[k] === (p.params.PARTSTAT || '').toUpperCase()) || '', at: 0 }]))
const named = (name, mail) => `CN="${String(name || mail).replace(/["\r\n]/g, '')}":mailto:${mail}`
const guestLine = (key, g) => `ATTENDEE;ROLE=REQ-PARTICIPANT;PARTSTAT=${PART[g.says] || PART['']};RSVP=TRUE;${named(g.name, key.slice(6))}`
const guestKeys = (e) => Object.keys(e).filter((k) => k.startsWith('guest:') && e[k])

function eventOf (e) {
  const said = (name) => unescape(one(e, name)?.value)
  const start = one(e, 'DTSTART') && readTime(one(e, 'DTSTART').value, one(e, 'DTSTART').params)
  if (!start) return null
  const end = one(e, 'DTEND') && readTime(one(e, 'DTEND').value, one(e, 'DTEND').params)
  const long = one(e, 'DURATION') && readDuration(one(e, 'DURATION').value)
  const rule = one(e, 'RRULE') && repeats(one(e, 'RRULE').value)
  const skip = e.props.filter((p) => p.name === 'EXDATE').flatMap((p) => p.value.split(',').map((v) => readTime(v, p.params))).filter(Boolean).map((t) => t.date || t.iso)
  const color = COLOR_NAMES.indexOf((one(e, 'COLOR')?.value || '').trim().toLowerCase())
  return {
    title: said('SUMMARY') || $t('Untitled event'),
    location: said('LOCATION'),
    notes: said('DESCRIPTION'),
    allDay: start.allDay,
    start: start.date || start.iso,
    end: end ? (start.allDay ? end.date || null : end.iso || null) : long == null ? null : start.allDay ? new Date(Date.parse(start.date) + long).toISOString().slice(0, 10) : new Date(Date.parse(start.iso) + long).toISOString(),
    repeat: rule?.repeat || 'none',
    ...(rule?.rule ? { rule: rule.rule } : {}),
    until: rule?.until || null,
    skip,
    reminder: start.allDay ? null : reminderOf(e) ? Math.round(-reminderOf(e).ms / 60000) : null,
    color: COLORS[Math.max(0, color)],
    ...(/^TRANSPARENT$/i.test(one(e, 'TRANSP')?.value.trim() || '') ? { busy: false } : start.allDay && /^OPAQUE$/i.test(one(e, 'TRANSP')?.value.trim() || '') ? { busy: true } : {}),
    ...(one(e, 'ORGANIZER') ? { from: address(one(e, 'ORGANIZER')) } : {}),
    ...(Number(one(e, 'SEQUENCE')?.value) ? { number: Number(one(e, 'SEQUENCE').value) } : {}),
    ...(one(e, ASKED.split(':')[0]) ? { asked: true } : {}),
    ...guestsIn(e)
  }
}

// Every event in a file, by its id: Map(id -> { at, event }).
function readAll (text) {
  const { events, end } = parse(text)
  const out = new Map()
  const changedOnes = []
  events.forEach((at, i) => {
    const event = eventOf(at)
    if (!event) return
    const uid = (one(at, 'UID')?.value || `event ${i + 1}`).trim().replace(new RegExp(`${OURS}$`), '')
    const which = one(at, 'RECURRENCE-ID')
    let id = which ? `${uid} at ${which.value}` : uid
    while (out.has(id)) id += '+'
    out.set(id, { at, event })
    if (which) changedOnes.push([uid, readTime(which.value, which.params)])
  })
  // (One time of a repeating event, changed on its own: not the usual one too.)
  for (const [uid, t] of changedOnes) { const e = out.get(uid)?.event; if (e && t) e.skip = [...new Set([...e.skip, t.date || t.iso])] }
  return { events: out, end }
}

// Each event as it's written, with every line of it: what an invitation
// says besides (invites.js).
export const eventsIn = (text) => parse(text).events.map((at) => ({ uid: (one(at, 'UID')?.value || '').trim(), event: eventOf(at) })).filter((e) => e.uid && e.event)

// A file's events, by id: Map(id -> event). uidOf: what an event goes by
// everywhere else.
export const readEvents = (text) => new Map([...readAll(text).events].map(([id, x]) => [id, x.event]))
export const uidOf = (id) => { const uid = id.split(' at ')[0]; return /@/.test(uid) ? uid : uid + OURS }
export const emptyCalendar = () => `${lines(['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//commonplace//commonCalendar//EN', 'CALSCALE:GREGORIAN'])}END:VCALENDAR\n`

export const isCalendar = (text) => /^\s*BEGIN:VCALENDAR/i.test(text)

// Adds every event in an .ics file to a calendar. Returns { added,
// simplified }: how many repeat in a way that couldn't be kept.
export function importIcs (ydoc, text) {
  const plain = String(text).replace(/\r\n?/g, '\n')
  let simplified = 0
  const { events } = readAll(plain)
  ydoc.transact(() => {
    for (const { at, event } of events.values()) {
      if (one(at, 'RRULE') && event.repeat === 'none') simplified++
      addEvent(ydoc, event)
    }
  }, 'local')
  return { added: events.size, simplified }
}

// ---- a file of its own -------------------------------------------------------------

export async function openIcs (ydoc, bytes) {
  updateFromIcs(ydoc, bytes)
  const { text } = decodeFile(bytes)
  return { left: /^BEGIN:VTODO/mi.test(text) ? ['to-dos'] : [] }
}

export function updateFromIcs (ydoc, bytes) {
  const { text } = decodeFile(bytes)
  if (!isCalendar(text)) throw new Error($t('This isn’t a calendar file, or it’s damaged.'))
  ydoc.transact(() => takeRecords(ydoc.getMap(EVENTS), new Map([...readAll(text).events].map(([id, x]) => [id, x.event]))))
}

export async function saveIcs (bytes, base, now) {
  const { text, like } = decodeFile(bytes)
  const after = rewriteEvents(text, changedRecords(base.getMap(EVENTS), now.getMap(EVENTS)))
  return after === text ? bytes : encodeFile(after, like)
}

// A file's text, with its events deleted, added and changed as
// changedRecords says.
export function rewriteEvents (text, { gone, fresh, changed }) {
  if (!gone.length && !fresh.length && !changed.length) return text
  const { events, end } = readAll(text)
  const edits = []
  for (const id of gone) { const at = events.get(id)?.at; if (at) edits.push({ from: at.from, to: at.to, text: '' }) }
  for (const { id, was, now: is, fields } of changed) { const at = events.get(id)?.at; if (at) edits.push(...change(at, was, is, new Set(fields))) }
  if (fresh.length) edits.push({ from: end, to: end, text: fresh.map((x) => newEvent(x.id, x.now)).join('') })
  return splice(text, edits)
}

// ---- writing -----------------------------------------------------------------------

// A time as the line it's on writes them: in its zone, or here, or
// everywhere's.
function timeLine (name, e, value, like) {
  if (e.allDay) return `${name};VALUE=DATE:${dateStamp(value)}`
  const d = new Date(value)
  const zone = like?.params.TZID
  if (zone && knows(zone)) return `${name};TZID=${/[:;,]/.test(zone) ? `"${zone}"` : zone}:${stamp(there(d.getTime(), zone))}`
  if (like && !/Z$/.test(like.value.trim()) && /T/.test(like.value) && !zone) return `${name}:${hereStamp(d)}`
  return `${name}:${utcStamp(d)}`
}
const ruleLine = (e, like) => {
  const rule = e.repeat === 'custom' ? e.rule : RRULE[e.repeat]
  if (!rule) return null
  const last = e.until && new Date(`${e.until}T23:59:59`)
  return `RRULE:${rule}${e.until ? `;UNTIL=${e.allDay ? dateStamp(e.until) : like && !like.params.TZID && !/Z$/.test(like.value) ? hereStamp(last) : utcStamp(last)}` : ''}`
}
const alarm = (e) => (e.reminder == null || e.allDay ? [] : ['BEGIN:VALARM', 'ACTION:DISPLAY', `DESCRIPTION:${escape(e.title)}`, `TRIGGER:-PT${Number(e.reminder)}M`, 'END:VALARM'])

const transp = (e) => (typeof e.busy === 'boolean' ? `TRANSP:${e.busy ? 'OPAQUE' : 'TRANSPARENT'}` : null)

function newEvent (id, e) {
  if (!e.start) return ''
  return lines(['BEGIN:VEVENT', `UID:${e.uid || (/@/.test(id) ? id : id + OURS)}`, `DTSTAMP:${utcStamp(new Date())}`, timeLine('DTSTART', e, e.start), e.end && timeLine('DTEND', e, e.end), `SUMMARY:${escape(e.title)}`, e.location && `LOCATION:${escape(e.location)}`, e.notes && `DESCRIPTION:${escape(e.notes)}`, ruleLine(e), ...(e.skip || []).map((key) => timeLine('EXDATE', e, key)), COLORS.indexOf(e.color) > 0 && `COLOR:${COLOR_NAMES[COLORS.indexOf(e.color)]}`, transp(e), e.from && `ORGANIZER;${named(e.fromName, e.from)}`, ...guestKeys(e).map((k) => guestLine(k, e[k])), e.number && `SEQUENCE:${e.number}`, e.asked && ASKED, e.off && 'STATUS:CANCELLED', ...alarm(e), 'END:VEVENT'])
}

// The lines of an event that say something else now.
function change (at, was, is, fields) {
  const edits = []
  const add = []
  const set = (name, line) => {
    const p = one(at, name)
    if (p) edits.push({ from: p.from, to: p.to, text: line ? lines([line]) : '' }); else if (line) add.push(line)
  }
  // (Its language and the like stay said; another version of it doesn't.)
  const words = (name, value) => { const p = one(at, name); set(name, value ? `${p ? p.head.split(';').filter((x) => !/^(ALTREP|ENCODING)=/i.test(x)).join(';') : name}:${escape(value)}` : null) }
  if (fields.has('title')) words('SUMMARY', is.title)
  if (fields.has('location')) words('LOCATION', is.location)
  if (fields.has('notes')) { words('DESCRIPTION', is.notes); if (one(at, 'X-ALT-DESC')) set('X-ALT-DESC', null) }
  const start = one(at, 'DTSTART')
  const like = was.allDay ? null : start
  if (fields.has('start') || fields.has('allDay')) set('DTSTART', timeLine('DTSTART', is, is.start, like))
  if (fields.has('end') || fields.has('allDay')) { set('DTEND', is.end ? timeLine('DTEND', is, is.end, was.allDay ? null : one(at, 'DTEND') || start) : null); if (one(at, 'DURATION')) set('DURATION', null) }
  if (['repeat', 'until', 'rule', 'allDay'].some((k) => fields.has(k))) set('RRULE', ruleLine(is, like))
  if (fields.has('skip') || (fields.has('allDay') && is.skip?.length)) {
    const had = new Set(was.skip || [])
    const have = new Set(is.skip || [])
    if ([...had].some((k) => !have.has(k)) || fields.has('allDay')) { for (const p of at.props) if (p.name === 'EXDATE') edits.push({ from: p.from, to: p.to, text: '' }); had.clear() }
    for (const k of have) if (!had.has(k)) add.push(timeLine('EXDATE', is, k, like))
  }
  if (fields.has('color')) set('COLOR', COLORS.indexOf(is.color) > 0 ? `COLOR:${COLOR_NAMES[COLORS.indexOf(is.color)]}` : null)
  if (fields.has('busy')) set('TRANSP', transp(is))
  if (fields.has('reminder')) {
    const r = reminderOf(at)
    if (is.reminder == null) for (const x of remindersOf(at)) edits.push({ from: x.a.from, to: x.a.to, text: '' })
    else if (r) edits.push({ from: r.p.from, to: r.p.to, text: lines([`TRIGGER:-PT${Number(is.reminder)}M`]) })
    else add.push(...alarm(is))
  }
  if (fields.has('from')) set('ORGANIZER', is.from ? `ORGANIZER;${named(is.fromName, is.from)}` : null)
  if (fields.has('asked')) set(ASKED.split(':')[0], is.asked ? ASKED : null)
  if (fields.has('number')) set('SEQUENCE', is.number ? `SEQUENCE:${is.number}` : null)
  for (const key of [...fields].filter((k) => k.startsWith('guest:'))) {
    const p = at.props.find((x) => x.name === 'ATTENDEE' && `guest:${address(x)}` === key)
    // (An answer changes only what it says: their role and the rest stay.)
    const line = !is[key] ? null : p ? `${[...p.head.split(';').filter((x) => !/^PARTSTAT=/i.test(x)), `PARTSTAT=${PART[is[key].says] || PART['']}`].join(';')}:${p.value}` : guestLine(key, is[key])
    if (p) edits.push({ from: p.from, to: p.to, text: line ? lines([line]) : '' }); else if (line) add.push(line)
  }
  set('LAST-MODIFIED', `LAST-MODIFIED:${utcStamp(new Date())}`)
  if (add.length) edits.push({ from: at.end, to: at.end, text: lines(add) })
  return edits
}

// One event, sent to somebody: what's asked of them, or their answer.
export const eventMessage = (method, id, e) => `${lines(['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//commonplace//commonCalendar//EN', 'CALSCALE:GREGORIAN', `METHOD:${method}`])}${newEvent(id, { ...e, reminder: null })}END:VCALENDAR\n`.replace(/\n/g, '\r\n')

// A calendar as a new .ics file.
export function exportIcs (ydoc, name = 'Calendar') {
  const all = [...ydoc.getMap(EVENTS).entries()].map(([id, e]) => newEvent(id, e.toJSON())).join('')
  return `${lines(['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//commonplace//commonCalendar//EN', 'CALSCALE:GREGORIAN', `X-WR-CALNAME:${escape(name)}`])}${all}END:VCALENDAR\n`.replace(/\n/g, '\r\n')
}

