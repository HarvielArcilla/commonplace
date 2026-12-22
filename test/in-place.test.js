// Calendars, contacts and diagrams opened and saved where they are: only
// what changed is written, and what this app has no idea of stays.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import * as Y from 'yjs'
import { openIcs, saveIcs, updateFromIcs, exportIcs } from '@commonplace/calendar/ics'
import { addEvent, allEvents, occurrences, updateEvent, deleteEvent, EVENTS } from '@commonplace/calendar/model'
import { sayRule } from '@commonplace/calendar/rules'
import { openVcf, saveVcf } from '@commonplace/contacts/vcard'
import { addContact, allContacts, updateContact } from '@commonplace/contacts/model'
import { openExcalidraw, saveExcalidraw, exportExcalidraw } from '@commonplace/whiteboard/excalidraw'
import { openDrawio, saveDrawio } from '@commonplace/whiteboard/drawio'
import { addShape, allShapes, deleteShapes, moveShapes, readShape, shapeText, updateShape } from '@commonplace/whiteboard/model'

const copy = (d) => { const c = new Y.Doc(); Y.applyUpdate(c, Y.encodeStateAsUpdate(d)); return c }
const opened = async (open, bytes) => { const d = new Y.Doc(); const r = await open(d, bytes); return Object.assign(d, { left: r.left }) }
// The lines two files don't share: [only in a, only in b].
const apart = (a, b) => { const [x, y] = [a, b].map((t) => t.split(/\r?\n/)); return [x.filter((l) => !y.includes(l)), y.filter((l) => !x.includes(l))] }

const ICS = ['BEGIN:VCALENDAR', 'PRODID:-//Google//EN', 'BEGIN:VTIMEZONE', 'TZID:America/New_York', 'BEGIN:STANDARD', 'DTSTART:20071104T020000', 'END:STANDARD', 'END:VTIMEZONE',
  'BEGIN:VEVENT', 'DTSTART;TZID=America/New_York:20261201T180000', 'DTEND;TZID=America/New_York:20261201T193000', 'RRULE:FREQ=WEEKLY;INTERVAL=2;BYDAY=TU,TH', 'UID:board@x', 'ATTENDEE;CN=Ana;PARTSTAT=ACCEPTED:mailto:ana@x', 'SUMMARY;LANGUAGE=en:Board', ' \\, meeting', 'BEGIN:VALARM', 'ACTION:DISPLAY', 'TRIGGER:-PT30M', 'END:VALARM', 'END:VEVENT',
  'BEGIN:VEVENT', 'DTSTART;TZID=America/New_York:20261216T100000', 'RECURRENCE-ID;TZID=America/New_York:20261215T180000', 'UID:board@x', 'SUMMARY:Board (moved)', 'END:VEVENT',
  'BEGIN:VEVENT', 'DTSTART;VALUE=DATE:20261219', 'UID:fair@x', 'SUMMARY:Fair', 'END:VEVENT', 'END:VCALENDAR', ''].join('\r\n')

test('.ics in place', async () => {
  const bytes = Buffer.from(ICS)
  const base = await opened(openIcs, bytes)
  const board = allEvents(base).find((e) => e.title === 'Board, meeting')
  assert.equal(board.start, '2026-12-01T23:00:00.000Z', 'six in New York')
  assert.equal(sayRule(board.rule), 'Every 2 weeks on Tuesday and Thursday')
  assert.deepEqual(board.skip, ['2026-12-15T23:00:00.000Z'], 'one that was moved isn’t shown twice')
  assert.equal(await saveIcs(bytes, base, copy(base)), bytes)

  const now = copy(base)
  updateEvent(now, board.id, { title: 'Committee', start: '2026-12-01T22:00:00.000Z' })
  const [gone, come] = apart(ICS, (await saveIcs(bytes, base, now)).toString())
  assert.deepEqual(gone, ['DTSTART;TZID=America/New_York:20261201T180000', 'SUMMARY;LANGUAGE=en:Board', ' \\, meeting'])
  assert.deepEqual(come.filter((l) => !l.startsWith('LAST-MODIFIED')), ['DTSTART;TZID=America/New_York:20261201T170000', 'SUMMARY;LANGUAGE=en:Committee'], 'in the zone it was in')

  const more = copy(base)
  deleteEvent(more, 'fair@x')
  addEvent(more, { title: 'New', start: '2026-12-05T09:00:00.000Z', reminder: 10 })
  updateEvent(more, board.id, { reminder: null })
  const out = (await saveIcs(bytes, base, more)).toString()
  assert.doesNotMatch(out, /fair@x|PT30M/)
  assert.match(out, /ATTENDEE;CN=Ana/)
  assert.ok(out.endsWith('END:VCALENDAR\r\n') && !/[^\r]\n/.test(out), 'lines end the way they did')
  const again = copy(base)
  updateFromIcs(again, Buffer.from(out))
  assert.deepEqual(allEvents(again).map((e) => e.title).sort(), ['Board (moved)', 'Board, meeting', 'New'])
})

test('repeating in more ways than every week', () => {
  const at = (rule, more = {}) => { const d = new Y.Doc(); addEvent(d, { title: 'x', allDay: true, start: '2026-01-06', repeat: 'custom', rule, ...more }); return occurrences(d, new Date(2026, 0, 1), new Date(2026, 4, 1)).map((o) => o.key) }
  assert.deepEqual(at('FREQ=MONTHLY;BYDAY=1TU'), ['2026-01-06', '2026-02-03', '2026-03-03', '2026-04-07'])
  assert.deepEqual(at('FREQ=MONTHLY;BYDAY=-1FR').slice(0, 2), ['2026-01-30', '2026-02-27'])
  assert.deepEqual(at('FREQ=WEEKLY;INTERVAL=3;BYDAY=TU,SA;COUNT=4'), ['2026-01-06', '2026-01-10', '2026-01-27', '2026-01-31'])
  assert.deepEqual(at('FREQ=MONTHLY;BYDAY=MO,TU,WE,TH,FR;BYSETPOS=-1', { until: '2026-02-28' }), ['2026-01-30', '2026-02-27'])
  assert.deepEqual(at('FREQ=DAILY;INTERVAL=40'), ['2026-01-06', '2026-02-15', '2026-03-27'])
  const far = new Y.Doc()
  addEvent(far, { title: 'x', allDay: true, start: '1990-01-01', repeat: 'custom', rule: 'FREQ=WEEKLY;INTERVAL=2' })
  assert.equal(occurrences(far, new Date(2026, 0, 1), new Date(2026, 1, 1)).length, 2)
  assert.equal(sayRule('FREQ=MONTHLY;BYDAY=-1FR;COUNT=6'), 'Every month on the last Friday, 6 times')
  const back = exportIcs(far)
  assert.match(back, /RRULE:FREQ=WEEKLY;INTERVAL=2/)
})

const VCF = 'BEGIN:VCARD\nVERSION:3.0\nN:Ruiz;Ana;;;\nFN:Ana Ruiz\nitem1.EMAIL;TYPE=INTERNET;TYPE=pref:ana@x.org\nitem1.X-ABLabel:Garden\nTEL;TYPE=CELL,VOICE:+1 206\nPHOTO;ENCODING=b;TYPE=JPEG:/9j/4AAQ\n SkZJRg==\nEND:VCARD\nBEGIN:VCARD\nVERSION:3.0\nFN:Bo\nTEL:1\nEND:VCARD\n'
test('.vcf in place', async () => {
  const bytes = Buffer.from(VCF)
  const base = await opened(openVcf, bytes)
  assert.deepEqual(base.left, ['photos'])
  assert.equal(await saveVcf(bytes, base, copy(base)), bytes)
  const now = copy(base)
  const ana = allContacts(now).find((c) => c.name === 'Ana Ruiz')
  updateContact(now, ana.id, { phones: [{ label: 'mobile', value: '+1 425' }], org: 'Garden club', name: 'Ana Ruiz' })
  addContact(now, { name: 'Cy Lee' })
  const [gone, come] = apart(VCF, (await saveVcf(bytes, base, now)).toString())
  assert.deepEqual(gone, ['TEL;TYPE=CELL,VOICE:+1 206'])
  assert.deepEqual(come, ['TEL;TYPE=CELL,VOICE:+1 425', 'ORG:Garden club', 'FN:Cy Lee', 'N:Lee;Cy;;;'])
})

test('.excalidraw in place: a box takes its words and its arrows along', async () => {
  const el = (id, type, more) => ({ id, type, x: 0, y: 0, width: 100, height: 60, strokeColor: '#1e1e1e', backgroundColor: 'transparent', roughness: 2, link: 'https://x', groupIds: ['g'], ...more })
  const file = JSON.stringify({ type: 'excalidraw', elements: [
    el('a', 'rectangle', { boundElements: [{ id: 't', type: 'text' }, { id: 'r', type: 'arrow' }] }), el('t', 'text', { x: 20, y: 20, width: 60, height: 20, text: 'Hi', containerId: 'a', fontSize: 16 }),
    el('b', 'ellipse', { x: 300, boundElements: [{ id: 'r', type: 'arrow' }] }), el('r', 'arrow', { x: 100, y: 30, width: 200, height: 0, points: [[0, 0], [200, 0]], startBinding: { elementId: 'a' }, endBinding: { elementId: 'b' } }), el('f', 'frame', { name: 'Page' })
  ], appState: { gridSize: 20 }, files: {} }, null, 2)
  const bytes = Buffer.from(file)
  const base = await opened(openExcalidraw, bytes)
  assert.equal(allShapes(base).length, 4)
  assert.deepEqual(base.left, ['frames'])
  assert.equal(await saveExcalidraw(bytes, base, copy(base)), bytes)
  const now = copy(base)
  moveShapes(now, ['a'], 0, 200, new Map([['a', { x: 0, y: 0 }]]))
  shapeText(now, 'a').insert(2, ' there')
  const made = addShape(now, { type: 'cylinder', x: 500, y: 0, text: 'Data' })
  const out = await saveExcalidraw(bytes, base, now)
  const e = Object.fromEntries(JSON.parse(out).elements.map((x) => [x.id, x]))
  assert.deepEqual([e.a.y, e.a.roughness, e.a.link, e.t.text], [200, 2, 'https://x', 'Hi there'])
  assert.ok(e.t.y > 200 && e.r.y > 150, 'its words and its arrow with it')
  assert.deepEqual(JSON.parse(out).appState, { gridSize: 20 })
  const again = await opened(openExcalidraw, out)
  assert.equal(readShape(again, made).type, 'cylinder', 'a shape Excalidraw hasn’t got is still that here')
  const all = await opened(openExcalidraw, Buffer.from(exportExcalidraw(now)))
  assert.equal(allShapes(all).filter((s) => s.type !== 'kept').length, 4)
})

test('.drawio in place: other pages, groups and links stay', async () => {
  const file = `<mxfile host="app.diagrams.net"><diagram name="One" id="p1"><mxGraphModel dx="10" grid="1"><root><mxCell id="0"/><mxCell id="1" parent="0"/><mxCell id="box" value="Shed" style="swimlane;html=1;shadow=1;" vertex="1" parent="1"><mxGeometry x="100" y="100" width="300" height="200" as="geometry"/></mxCell><UserObject label="Tools" link="https://x" id="in"><mxCell style="ellipse;html=1;fillColor=#dae8fc;" vertex="1" parent="box"><mxGeometry x="20" y="40" width="80" height="40" as="geometry"/></mxCell></UserObject><mxCell id="e" style="endArrow=block;html=1;" edge="1" parent="1" source="in" target="out"><mxGeometry relative="1" as="geometry"/></mxCell><mxCell id="el" value="uses" style="edgeLabel;html=1;" vertex="1" connectable="0" parent="e"><mxGeometry relative="1" as="geometry"/></mxCell><mxCell id="out" value="Out&lt;br&gt;side" style="rounded=0;html=1;" vertex="1" parent="1"><mxGeometry x="600" y="100" width="80" height="40" as="geometry"/></mxCell></root></mxGraphModel></diagram><diagram name="Two" id="p2">7VY=</diagram></mxfile>`
  const bytes = Buffer.from(file)
  const base = await opened(openDrawio, bytes)
  assert.deepEqual(base.left, ['another page'])
  const by = (d, id) => readShape(d, id)
  assert.deepEqual([by(base, 'in').x, by(base, 'in').y, by(base, 'out').text, by(base, 'e').text], [120, 140, 'Out\nside', 'uses'])
  assert.equal(await saveDrawio(bytes, base, copy(base)), bytes)
  const now = copy(base)
  updateShape(now, 'box', { x: 150 })
  shapeText(now, 'in').insert(5, ' & more')
  const out = (await saveDrawio(bytes, base, now)).toString()
  assert.match(out, /<mxGeometry x="150" y="100" width="300" height="200" as="geometry"\/>/)
  assert.match(out, /<UserObject label="Tools &amp;amp; more" link="https:\/\/x" id="in"><mxCell style="ellipse;html=1;fillColor=#dae8fc;" vertex="1" parent="box"><mxGeometry x="-30" y="40"/, 'what’s in a box stays where it was seen')
  assert.match(out, /<diagram name="Two" id="p2">7VY=<\/diagram>/)
  const less = copy(base)
  deleteShapes(less, ['box'])
  const left = await opened(openDrawio, await saveDrawio(bytes, base, less))
  assert.deepEqual([by(left, 'in').x, by(left, 'in').y], [120, 140], 'and is still there without it')
})

test('files that aren’t what they say', async () => {
  for (const [open, name] of [[openIcs, 'calendar'], [openVcf, 'contacts'], [openExcalidraw, 'Excalidraw'], [openDrawio, 'draw.io']]) await assert.rejects(open(new Y.Doc(), Buffer.from('hello')), new RegExp(name))
  assert.equal(new Y.Doc().getMap(EVENTS).size, 0)
})
