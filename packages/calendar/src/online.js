// A calendar kept in step with one online. Node only. Two kinds:
//
//   'link'    an .ics address, as Google, Outlook, schools and sports clubs
//             give out. Only read.
//   'caldav'  an account that offers CalDAV (RFC 4791): iCloud, Fastmail,
//             Nextcloud, Google and most others. Both ways.
//
// Going both ways needs to know who changed what. For every item on the
// server, `state` keeps its text as it was the last time the two agreed.
// What's different on the server since then was changed there, and is put
// here, field by field; then what's different here was changed here, and is
// put there, line by line (ics.js), so whatever else is in the item stays.
// The server refuses a change to something that has changed since (its
// ETag), and then the next time sorts it out. A change to an event on one
// side wins over deleting it on the other.
//
// state: { items: { href: { etag, text } } } for caldav, { etag } for a link

import { $t } from '@commonplace/words'
import { DOMParser } from '@xmldom/xmldom'
import { changedRecords } from '@commonplace/core/records'
import { addEvent, EVENTS, readEvent } from './model.js'
import { emptyCalendar, isCalendar, readEvents, rewriteEvents, uidOf } from './ics.js'

export const MOST_BYTES = 30e6
const MOST_ITEMS = 20000
const AT_ONCE = 60
const WAIT = 40e3

// ---- asking a server ---------------------------------------------------------------

export const isLocal = (host) => /^(localhost|127\.0\.0\.1|\[::1\])$/.test(host)

// Where it may be asked: over an encrypted connection, except on this
// computer. webcal: is what some links start with.
export function addressOf (typed) {
  let url
  try { url = new URL(String(typed).trim().replace(/^webcals?:/i, 'https:')) } catch { throw new Error($t('This isn’t a web address.')) }
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && isLocal(url.hostname))) throw new Error($t('The address has to start with https://.'))
  return url
}

export class Server {
  // key: null, { user, password } or { token }.
  constructor (key, get = fetch) { this.key = key; this.get = get }

  async ask (url, { method = 'GET', body, headers = {}, depth } = {}) {
    const at = addressOf(url)
    const k = this.key
    let res
    try {
      res = await this.get(at, { method, body, signal: AbortSignal.timeout(WAIT), headers: { 'user-agent': 'commonplace', ...(k ? { authorization: k.token ? `Bearer ${k.token}` : `Basic ${Buffer.from(`${k.user}:${k.password}`).toString('base64')}` } : {}), ...(depth != null ? { depth: String(depth) } : {}), ...(body && method !== 'PUT' ? { 'content-type': 'application/xml; charset=utf-8' } : {}), ...headers } })
    } catch (err) { throw new Error($t('The calendar server couldn’t be reached. Check your connection and the address.'), { cause: err }) }
    addressOf(res.url || at) // (and not sent on to somewhere in the clear)
    if (res.status === 401) throw Object.assign(new Error($t('The account rejected the sign-in. Check the address and password. iCloud and some other providers require an app password.')), { signIn: true })
    return res
  }

  // What it says, up to a size.
  async text (res) {
    const parts = []
    let n = 0
    for await (const part of res.body || []) { n += part.length; if (n > MOST_BYTES) throw new Error($t('This calendar is too large.')); parts.push(part) }
    return Buffer.concat(parts).toString('utf8')
  }

  // A question with several answers: [{ href, get(name), all(name) }].
  async several (url, method, depth, body) {
    const res = await this.ask(url, { method, depth, body: `<?xml version="1.0" encoding="utf-8"?>${body}` })
    if (res.status !== 207) { await res.body?.cancel(); return null }
    return answers(await this.text(res), res.url || String(url))
  }
}

const within = (n, name) => Array.from(n.getElementsByTagNameNS('*', name))
function answers (xml, base) {
  if (/<!DOCTYPE|<!ENTITY/i.test(xml)) throw new Error($t('The calendar server gave an answer that couldn’t be read.'))
  let doc
  try { doc = new DOMParser({ onError () {} }).parseFromString(xml, 'text/xml') } catch (err) { throw new Error($t('The calendar server gave an answer that couldn’t be read.'), { cause: err }) }
  return within(doc, 'response').map((r) => {
    const href = Array.from(r.childNodes).find((n) => n.localName === 'href')?.textContent.trim()
    if (!href) return null
    const good = within(r, 'propstat').filter((p) => !/ [45]\d\d /.test(` ${within(p, 'status')[0]?.textContent} `))
    const all = (name) => good.flatMap((p) => within(p, name))
    return { href: new URL(href, base).href, gone: / 404 /.test(` ${Array.from(r.childNodes).find((n) => n.localName === 'status')?.textContent} `), get: (name) => all(name)[0]?.textContent.trim() ?? null, all }
  }).filter(Boolean)
}

const DAV = 'xmlns:d="DAV:" xmlns:c="urn:ietf:params:xml:ns:caldav" xmlns:a="http://apple.com/ns/ical/"'

// ---- finding the calendars in an account -----------------------------------------------

const KNOWN = [[/@(icloud|me|mac)\.com$/, 'https://caldav.icloud.com/'], [/@fastmail\.(com|fm)$/, 'https://caldav.fastmail.com/'], [/@yahoo\./, 'https://caldav.calendar.yahoo.com/'], [/@(gmx|web)\.[a-z]+$/, 'https://caldav.gmx.net/'], [/@mailbox\.org$/, 'https://dav.mailbox.org/'], [/@posteo\.[a-z]+$/, 'https://posteo.de:8443/']]
export const serverFor = (user) => KNOWN.find(([re]) => re.test(String(user).toLowerCase()))?.[1] || ''
export const googleServer = (user) => `https://apidata.googleusercontent.com/caldav/v2/${encodeURIComponent(user)}/user`

// -> [{ url, name, readOnly }]
export async function findCalendars (server, start) {
  const who = `<d:propfind ${DAV}><d:prop><d:current-user-principal/><c:calendar-home-set/><d:resourcetype/></d:prop></d:propfind>`
  const link = (r, name) => { const n = r?.all(name)[0]; const href = n && within(n, 'href')[0]?.textContent.trim(); return href ? new URL(href, r.href).href : null }
  const at = addressOf(start)
  const looked = new Set()
  let here = null
  for (const url of [at.href, new URL('/.well-known/caldav', at).href]) {
    const [r] = await server.several(url, 'PROPFIND', 0, who) || []
    if (!r) continue
    looked.add(r.href)
    here = link(r, 'calendar-home-set')
    if (!here) { const me = link(r, 'current-user-principal'); if (me && !looked.has(me)) here = link((await server.several(me, 'PROPFIND', 0, who) || [])[0], 'calendar-home-set') }
    if (!here && r.all('calendar').length) here = r.href // (the address of one calendar)
    if (here) break
  }
  if (!here) throw new Error($t('No calendars were found at this address.'))
  const list = await server.several(here, 'PROPFIND', 1, `<d:propfind ${DAV}><d:prop><d:resourcetype/><d:displayname/><c:supported-calendar-component-set/><d:current-user-privilege-set/></d:prop></d:propfind>`) || []
  return list.filter((r) => r.all('resourcetype').some((n) => within(n, 'calendar').length)).filter((r) => { const kinds = r.all('comp').map((n) => n.getAttribute('name')); return !kinds.length || kinds.includes('VEVENT') }).map((r) => {
    const may = r.all('privilege').flatMap((p) => Array.from(p.childNodes).map((n) => n.localName).filter(Boolean))
    return { url: r.href, name: r.get('displayname') || $t('Calendar'), readOnly: may.length > 0 && !may.some((p) => ['write', 'write-content', 'all', 'bind'].includes(p)) }
  })
}

// ---- what an event says, as both sides can say it ------------------------------------------

const SAID = ['title', 'location', 'notes', 'allDay', 'start', 'end', 'color', 'repeat', 'rule', 'until', 'skip', 'reminder', 'busy', 'from', 'number', 'asked']
const none = (v) => v == null || v === '' || v === 'none' || (Array.isArray(v) && !v.length)
const said = (e) => Object.fromEntries(Object.entries(e || {}).filter(([k, v]) => (SAID.includes(k) || k.startsWith('guest:')) && !(none(v) || (v === false && k !== 'busy') || (k === 'title' && v === $t('Untitled event')))).map(([k, v]) => [k, k.startsWith('guest:') ? { name: v?.name || '', says: v?.says || '' } : v]))
const maps = (events) => new Map([...events].map(([id, e]) => [id, new Map(Object.entries(said(e)))]))
const diff = (was, now) => changedRecords(maps(was), maps(now))
const unfold = (text) => text.replace(/\r\n?/g, '\n')

// Puts what changed there, here. was, now: events by id.
function pull (ydoc, was, now) {
  const { gone, fresh, changed } = diff(was, now)
  const map = ydoc.getMap(EVENTS)
  let n = 0
  const put = (id, fields) => { const e = map.get(id); for (const k of fields) { const v = now.get(id)[k]; if (v == null) e.delete(k); else if (JSON.stringify(e.get(k)) !== JSON.stringify(v)) e.set(k, v) } }
  ydoc.transact(() => {
    for (const id of gone) {
      // (Changed here since? Then it stays, and goes back there.)
      const e = readEvent(ydoc, id)
      if (e && !diff(new Map([[id, was.get(id)]]), new Map([[id, e]])).changed.length) { map.delete(id); n++ }
    }
    for (const { id } of fresh) { if (map.has(id)) put(id, Object.keys(now.get(id))); else addEvent(ydoc, { ...now.get(id), id }); n++ }
    for (const { id, fields } of changed) { if (map.has(id)) put(id, fields); else addEvent(ydoc, { ...now.get(id), id }); n++ }
  }, 'online')
  return n
}
const here = (ydoc) => new Map([...ydoc.getMap(EVENTS).keys()].map((id) => [id, readEvent(ydoc, id)]).filter(([, e]) => e?.start))

// ---- a link -------------------------------------------------------------------------------

export async function syncLink (ydoc, { url }, state, server) {
  const res = await server.ask(url, { headers: state.etag ? { 'if-none-match': state.etag } : {} })
  if (res.status === 304) return { state, pulled: 0, pushed: 0 }
  if (!res.ok) { await res.body?.cancel(); throw new Error($t('There’s no calendar at this address anymore.')) }
  const text = unfold(await server.text(res))
  if (!isCalendar(text)) throw new Error($t('This address isn’t a calendar. It should be an iCal (.ics) link.'))
  // (It's theirs: whatever it says now is what's here.)
  return { state: { etag: res.headers.get('etag') }, pulled: pull(ydoc, here(ydoc), readEvents(text)), pushed: 0 }
}

// ---- an account ------------------------------------------------------------------------------

export async function syncAccount (ydoc, { url, readOnly }, state, server) {
  const items = { ...state.items }
  const listed = await server.several(url, 'REPORT', 1, `<c:calendar-query ${DAV}><d:prop><d:getetag/></d:prop><c:filter><c:comp-filter name="VCALENDAR"><c:comp-filter name="VEVENT"/></c:comp-filter></c:filter></c:calendar-query>`)
  if (!listed) throw new Error($t('This calendar is no longer in the account.'))
  if (listed.length > MOST_ITEMS) throw new Error($t('This calendar is too large.'))
  const there = new Map(listed.filter((r) => !r.gone).map((r) => [r.href, r.get('getetag')]))
  let pulled = 0
  let pushed = 0

  // From there: what's gone, and what's new or different.
  for (const href of Object.keys(items)) if (!there.has(href)) { pulled += pull(ydoc, readEvents(items[href].text), new Map()); delete items[href] }
  const wanted = [...there].filter(([href, etag]) => !items[href] || !etag || items[href].etag !== etag).map(([href]) => href)
  for (let i = 0; i < wanted.length; i += AT_ONCE) {
    const some = await server.several(url, 'REPORT', 1, `<c:calendar-multiget ${DAV}><d:prop><d:getetag/><c:calendar-data/></d:prop>${wanted.slice(i, i + AT_ONCE).map((h) => `<d:href>${new URL(h).pathname.replace(/&/g, '&amp;').replace(/</g, '&lt;')}</d:href>`).join('')}</c:calendar-multiget>`) || []
    for (const r of some) {
      const text = unfold(r.get('calendar-data') || '')
      if (!isCalendar(text)) continue
      const was = items[r.href]
      if (was?.text !== text) pulled += pull(ydoc, was ? readEvents(was.text) : new Map(), readEvents(text))
      items[r.href] = { etag: r.get('getetag'), text }
    }
  }
  if (readOnly) { const all = new Map(Object.values(items).flatMap((x) => [...readEvents(x.text)])); return { state: { items }, pulled: pulled + pull(ydoc, here(ydoc), all), pushed } }

  // And from here. (One event at a time: one the server won't have doesn't
  // hold up the others.)
  const put = async (href, text, etag) => {
    const res = await server.ask(href, { method: 'PUT', body: text.replace(/\n/g, '\r\n'), headers: { 'content-type': 'text/calendar; charset=utf-8', ...(etag ? { 'if-match': etag } : items[href] ? {} : { 'if-none-match': '*' }) } })
    await res.body?.cancel()
    if (res.ok) { items[href] = { etag: res.headers.get('etag'), text }; pushed++ }
    return res
  }
  const refused = []
  const check = (res, title) => { if (!res.ok && ![404, 409, 412].includes(res.status)) refused.push(title) }
  const now = here(ydoc)
  const placed = new Set()
  for (const [href, item] of Object.entries(items)) {
    const was = readEvents(item.text)
    for (const id of was.keys()) placed.add(id)
    const mine = new Map([...now].filter(([id]) => was.has(id)))
    const what = diff(was, mine)
    if (!what.gone.length && !what.changed.length) continue
    if (!mine.size) {
      const res = await server.ask(href, { method: 'DELETE', headers: item.etag ? { 'if-match': item.etag } : {} })
      await res.body?.cancel()
      if (res.ok || res.status === 404) { delete items[href]; pushed++ } else check(res, was.values().next().value.title)
      continue
    }
    // (With what each says besides, which the lines are written from.)
    const full = { gone: what.gone, fresh: [], changed: what.changed.map((c) => ({ id: c.id, fields: c.fields, was: was.get(c.id), now: { ...was.get(c.id), ...Object.fromEntries(c.fields.map((k) => [k, mine.get(c.id)[k]])) } })) }
    const text = rewriteEvents(item.text, full)
    const after = diff(was, readEvents(text))
    if (!after.gone.length && !after.changed.length) continue // (something this format can't say: not sent for ever)
    check(await put(href, text, item.etag), mine.values().next().value.title)
  }
  for (const [id, e] of now) {
    if (placed.has(id) || id.includes(' at ')) continue
    const uid = uidOf(id)
    const href = new URL(`${encodeURIComponent(uid)}.ics`, url.endsWith('/') ? url : `${url}/`).href
    check(await put(href, rewriteEvents(emptyCalendar(), { gone: [], fresh: [{ id, now: e }], changed: [] }), null), e.title)
  }
  return { state: { items }, pulled, pushed, ...(refused.length ? { error: $t('The server didn’t accept “{title}”{more, plural, =0 {} one { and # other event} other { and # other events}}.', { title: refused[0], more: refused.length - 1 }) } : {}) }
}
