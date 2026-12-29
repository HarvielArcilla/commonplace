// Calendars kept in step with one online (packages/calendar/src/online.js),
// and when people are free (free.js).
import test from 'node:test'
import assert from 'node:assert/strict'
import http from 'node:http'
import * as Y from 'yjs'
import { addEvent, allEvents, EVENTS, readEvent, updateEvent } from '@commonplace/calendar/model'
import { addressOf, findCalendars, Server, syncAccount, syncLink } from '@commonplace/calendar/online'
import { busyTimes, freeTimes, showBusy } from '@commonplace/calendar/free'

const ics = (uid, title, more = [], start = '20270416T170000Z') => ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Someone//Else//EN', 'BEGIN:VEVENT', `UID:${uid}`, 'DTSTAMP:20270101T000000Z', `DTSTART:${start}`, 'DTEND:20270416T180000Z', `SUMMARY:${title}`, ...more, 'END:VEVENT', 'END:VCALENDAR', ''].join('\r\n')
const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;')

// A small CalDAV server: one account, one calendar, some items.
async function server (t, items = {}) {
  let tag = 0
  const s = { items: new Map(Object.entries(items).map(([k, text]) => [`/cal/home/${k}`, { text, etag: `"${++tag}"` }])), log: [], refuse: null }
  s.set = (k, text) => s.items.set(`/cal/home/${k}`, { text, etag: `"${++tag}"` })
  const many = (list) => `<?xml version="1.0"?><multistatus xmlns="DAV:" xmlns:C="urn:ietf:params:xml:ns:caldav">${list.map(([href, props]) => `<response><href>${href}</href><propstat><prop>${props}</prop><status>HTTP/1.1 200 OK</status></propstat><propstat><prop><nothing/></prop><status>HTTP/1.1 404 Not Found</status></propstat></response>`).join('')}</multistatus>`
  const web = http.createServer(async (req, res) => {
    let body = ''; for await (const d of req) body += d
    s.log.push(req.method)
    const say = (code, text = '', headers = {}) => { res.writeHead(code, headers); res.end(text) }
    if (req.url === '/public.ics') return req.headers['if-none-match'] === s.link?.etag ? say(304) : say(200, s.link.text, { etag: s.link.etag })
    if (req.headers.authorization !== `Basic ${Buffer.from('maya:right').toString('base64')}`) return say(401)
    if (req.method === 'PROPFIND') {
      if (req.url === '/') return say(207, many([['/', '<current-user-principal><href>/me/</href></current-user-principal>']]))
      if (req.url === '/me/') return say(207, many([['/me/', '<C:calendar-home-set><href>/cal/</href></C:calendar-home-set>']]))
      if (req.url === '/cal/') return say(207, many([['/cal/', '<resourcetype><collection/></resourcetype>'], ['/cal/home/', '<resourcetype><collection/><C:calendar/></resourcetype><displayname>Home</displayname><C:supported-calendar-component-set><C:comp name="VEVENT"/></C:supported-calendar-component-set>'], ['/cal/todo/', '<resourcetype><collection/><C:calendar/></resourcetype><displayname>To do</displayname><C:supported-calendar-component-set><C:comp name="VTODO"/></C:supported-calendar-component-set>'], ['/cal/hols/', '<resourcetype><collection/><C:calendar/></resourcetype><displayname>Holidays</displayname><current-user-privilege-set><privilege><read/></privilege></current-user-privilege-set>']]))
      return say(404)
    }
    if (req.method === 'REPORT') {
      if (body.includes('calendar-multiget')) return say(207, many([...body.matchAll(/<d:href>([^<]+)<\/d:href>/g)].filter(([, h]) => s.items.has(h)).map(([, h]) => [h, `<getetag>${s.items.get(h).etag}</getetag><C:calendar-data>${esc(s.items.get(h).text)}</C:calendar-data>`])))
      return say(207, many([...s.items].map(([h, x]) => [h, `<getetag>${x.etag}</getetag>`])))
    }
    const has = s.items.get(req.url)
    if (s.refuse && req.method === 'PUT' && s.refuse.test(body)) return say(403)
    if ((req.headers['if-match'] && req.headers['if-match'] !== has?.etag) || (req.headers['if-none-match'] === '*' && has)) return say(412)
    if (req.method === 'PUT') { s.items.set(req.url, { text: body, etag: `"${++tag}"` }); return say(has ? 204 : 201, '', { etag: s.items.get(req.url).etag }) }
    if (req.method === 'DELETE') { s.items.delete(req.url); return say(has ? 204 : 404) }
    say(405)
  })
  await new Promise((resolve) => web.listen(0, '127.0.0.1', resolve))
  t.after(() => web.close())
  s.at = `http://127.0.0.1:${web.address().port}`
  s.ask = new Server({ user: 'maya', password: 'right' })
  return s
}
const titles = (ydoc) => allEvents(ydoc).map((e) => e.title).sort()

test('only over an encrypted connection, except on this computer', () => {
  assert.throws(() => addressOf('http://example.org/a.ics'), /https/)
  assert.throws(() => addressOf('file:///etc/passwd'), /https/)
  assert.throws(() => addressOf('what'), /web address/)
  assert.equal(addressOf('webcal://example.org/a.ics').href, 'https://example.org/a.ics')
  assert.equal(addressOf('http://localhost:9/a').port, '9')
})

test('an account’s calendars are found, with which can be changed', async (t) => {
  const s = await server(t)
  assert.deepEqual((await findCalendars(s.ask, `${s.at}/`)).map((c) => [c.name, c.readOnly, new URL(c.url).pathname]), [['Home', false, '/cal/home/'], ['Holidays', true, '/cal/hols/']])
  await assert.rejects(findCalendars(new Server({ user: 'maya', password: 'wrong' }), `${s.at}/`), /rejected/)
})

test('both ways: what changes on one side changes on the other, and nothing else does', async (t) => {
  const s = await server(t, { 'a.ics': ics('a@x', 'Seeds', ['X-SOMETHING:kept', 'LOCATION:Shed']), 'b.ics': ics('b@x', 'Beds') })
  const ydoc = new Y.Doc()
  const from = { url: `${s.at}/cal/home/` }
  let state = {}
  const sync = async () => { const r = await syncAccount(ydoc, from, state, s.ask); state = r.state; return r }
  assert.equal((await sync()).pulled, 2)
  assert.deepEqual(titles(ydoc), ['Beds', 'Seeds'])
  assert.deepEqual([(await sync()).pulled, (await sync()).pushed], [0, 0])

  // Different things about one event, changed on both sides at once.
  updateEvent(ydoc, 'a@x', { title: 'Seed swap' })
  s.set('a.ics', ics('a@x', 'Seeds', ['X-SOMETHING:kept', 'LOCATION:Barn']))
  const mine = addEvent(ydoc, { title: 'Ours', start: '2027-04-17T10:00:00.000Z', end: '2027-04-17T11:00:00.000Z' })
  addEvent(ydoc, { title: '', start: '2027-04-18', allDay: true })
  await sync()
  assert.deepEqual([readEvent(ydoc, 'a@x').title, readEvent(ydoc, 'a@x').location], ['Seed swap', 'Barn'])
  const there = s.items.get('/cal/home/a.ics').text
  for (const line of ['SUMMARY:Seed swap', 'LOCATION:Barn', 'X-SOMETHING:kept', 'PRODID:-//Someone//Else//EN']) assert.ok(there.includes(line), line)
  assert.equal(s.items.size, 4)
  assert.match([...s.items].find(([h]) => h.includes(mine))[1].text, /SUMMARY:Ours/)
  s.log.length = 0
  await sync()
  assert.ok(!s.log.includes('PUT'), 'nothing is sent twice')

  // Deleted on each side.
  ydoc.getMap(EVENTS).delete('b@x')
  s.items.delete('/cal/home/a.ics')
  await sync()
  assert.ok(!s.items.has('/cal/home/b.ics'))
  assert.equal(readEvent(ydoc, 'a@x'), null)

  // Changed there while deleted here: it's back.
  s.set('c.ics', ics('c@x', 'Paths')); await sync()
  ydoc.getMap(EVENTS).delete('c@x'); s.set('c.ics', ics('c@x', 'Paths and walls')); await sync()
  assert.equal(readEvent(ydoc, 'c@x').title, 'Paths and walls')
  // Changed here while deleted there: it goes back.
  updateEvent(ydoc, 'c@x', { title: 'Walls' }); s.items.delete('/cal/home/c.ics'); await sync()
  assert.equal(readEvent(ydoc, 'c@x').title, 'Walls')
  assert.ok([...s.items.values()].some((x) => /SUMMARY:Walls/.test(x.text)))
})

test('one event the server won’t have doesn’t hold up the rest', async (t) => {
  const s = await server(t)
  s.refuse = /Bad one/
  const ydoc = new Y.Doc()
  addEvent(ydoc, { title: 'Bad one', start: '2027-04-17T10:00:00.000Z' }); addEvent(ydoc, { title: 'Good one', start: '2027-04-17T10:00:00.000Z' })
  const r = await syncAccount(ydoc, { url: `${s.at}/cal/home/` }, {}, s.ask)
  assert.match(r.error, /“Bad one”/)
  assert.equal(s.items.size, 1)
  assert.equal(titles(ydoc).length, 2)
})

test('a link is only read, and what it says is what’s here', async (t) => {
  const s = await server(t)
  s.link = { text: ics('m1@club', 'Match'), etag: '"1"' }
  const ydoc = new Y.Doc()
  let { state } = await syncLink(ydoc, { url: `${s.at}/public.ics` }, {}, new Server(null))
  updateEvent(ydoc, 'm1@club', { title: 'Mine now', 'page:2027-04-16': 'notes' })
  assert.equal((await syncLink(ydoc, { url: `${s.at}/public.ics` }, state, new Server(null))).pulled, 0) // (it says nothing new)
  s.link = { text: ics('m1@club', 'Match moved', ['TRANSP:TRANSPARENT']), etag: '"2"' }
  state = (await syncLink(ydoc, { url: `${s.at}/public.ics` }, state, new Server(null))).state
  const e = readEvent(ydoc, 'm1@club')
  assert.deepEqual([e.title, e.busy, e['page:2027-04-16'], s.log.every((m) => m === 'GET')], ['Match moved', false, 'notes', true])
  s.link = { text: '<html>', etag: '"3"' }
  await assert.rejects(syncLink(ydoc, { url: `${s.at}/public.ics` }, state, new Server(null)), /iCal/)
  assert.equal(titles(ydoc).length, 1)
})

test('when everyone’s free, and telling others only that you’re busy', () => {
  const [a, b, shown] = [new Y.Doc(), new Y.Doc(), new Y.Doc()]
  const at = (h, m = 0) => new Date(2027, 3, 14, h, m).toISOString() // a Wednesday
  addEvent(a, { title: 'Secret', start: at(9), end: at(11) }); addEvent(a, { title: 'Also', start: at(11), end: at(12) }); addEvent(a, { title: 'Birthday', allDay: true, start: '2027-04-14' })
  addEvent(b, { title: 'Lunch', start: at(12, 30), end: at(14) }); addEvent(b, { title: 'Not really', start: at(15), end: at(17), busy: false })
  const from = new Date(2027, 3, 14, 8)
  const busy = busyTimes([a, b], new Date(2027, 3, 14), new Date(2027, 3, 16))
  assert.equal(busy.length, 2)
  assert.deepEqual(freeTimes(busy, { from, days: 1, minutes: 60 }).map(([x]) => new Date(x).getHours() * 60 + new Date(x).getMinutes()), [840, 870, 900, 930, 960])
  assert.deepEqual(freeTimes(busy, { from, days: 1, minutes: 30, most: 1 }).map(([x]) => new Date(x).getHours()), [12])
  assert.equal(freeTimes([], { from: new Date(2027, 3, 17), days: 2, minutes: 30 }).length, 0) // a weekend

  assert.equal(showBusy(shown, [a, b], { now: from, title: 'Busy' }), 2)
  assert.deepEqual(allEvents(shown).map((e) => [e.title, e.start, e.end]), [['Busy', at(9), at(12)], ['Busy', at(12, 30), at(14)]])
  assert.doesNotMatch(JSON.stringify(shown.toJSON()), /Secret|Lunch/)
  assert.equal(showBusy(shown, [a, b], { now: from, title: 'Busy' }), 0)
  updateEvent(a, allEvents(a)[1].id, { end: at(12, 15) })
  showBusy(shown, [a, b], { now: from, title: 'Busy' })
  assert.equal(allEvents(shown).find((e) => e.start === at(9)).end, at(12, 15))
})
