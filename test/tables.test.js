import test from 'node:test'
import assert from 'node:assert/strict'
import * as Y from 'yjs'
import { tablesApp } from '@commonplace/tables'
import * as M from '@commonplace/tables/model'
import { reader, text, storeFormula, showFormula } from '@commonplace/tables/values'
import { look, passes, totalOf } from '@commonplace/tables/views'
import { placeFrom, placeText, isPlaced } from '@commonplace/tables/places'
import { importTableCsv, tableCsv, guessField } from '@commonplace/tables/csv'

const both = (a, b) => { const [x, y] = [Y.encodeStateAsUpdate(a), Y.encodeStateAsUpdate(b)]; Y.applyUpdate(a, y); Y.applyUpdate(b, x) }
const show = (d, t, rec, f) => { const r = reader(d); return text(r.field(t, f), r.value(t, r.record(t, rec), r.field(t, f))) }

function shop () {
  const d = new Y.Doc()
  const makers = M.addTable(d, { name: 'Makers', fields: [{ name: 'Maker', type: 'text' }] })
  const goods = M.addTable(d, { name: 'Goods', fields: [{ name: 'Item', type: 'text' }, { name: 'Price', type: 'number' }, { name: 'Many', type: 'number' }, { name: 'From', type: 'link', table: makers, back: 'Goods' }] })
  const f = Object.fromEntries(M.readFields(d, goods).map((x) => [x.name, x.id]))
  const back = M.readFields(d, makers)[1].id
  const ada = M.addRecord(d, makers, { [M.mainField(d, makers).id]: 'Ada' })
  const rope = M.addRecord(d, goods, { [f.Item]: 'Rope', [f.Price]: 12.5, [f.Many]: 4, [f.From]: [ada] })
  const lamp = M.addRecord(d, goods, { [f.Item]: 'Lamp', [f.Price]: 8, [f.Many]: 10 })
  return { d, makers, goods, f, back, ada, rope, lamp }
}

test('links show on both sides, and change from either', () => {
  const { d, makers, goods, f, back, ada, rope, lamp } = shop()
  assert.equal(show(d, makers, ada, back), 'Rope')
  M.setCell(d, makers, ada, back, [lamp])
  assert.equal(show(d, goods, rope, f.From), '')
  assert.equal(show(d, goods, lamp, f.From), 'Ada')
  M.deleteRecords(d, makers, [ada])
  assert.equal(show(d, goods, lamp, f.From), '')
})

test('formulas, lookups and rollups', () => {
  const { d, makers, goods, f, back, ada, rope, lamp } = shop()
  M.setCell(d, goods, lamp, f.From, [ada])
  const fields = M.readFields(d, goods)
  const code = storeFormula('{Price} * {Many}', fields)
  const worth = M.addField(d, goods, { name: 'Worth', type: 'formula', code })
  assert.equal(show(d, goods, rope, worth), '50')
  M.updateField(d, goods, f.Price, { name: 'Each' })
  assert.equal(showFormula(code, M.readFields(d, goods)), '{Each} * {Many}')
  assert.equal(show(d, goods, rope, worth), '50')
  const sum = M.addField(d, makers, { name: 'All', type: 'rollup', link: back, of: worth, how: 'sum' })
  assert.equal(show(d, makers, ada, sum), '130')
  const names = M.addField(d, makers, { name: 'Prices', type: 'lookup', link: back, of: f.Price })
  assert.equal(show(d, makers, ada, names), '12.5, 8')
  // Round in a circle: said, not hung.
  M.updateField(d, goods, worth, { code: storeFormula('{Worth} + 1', M.readFields(d, goods)) })
  assert.equal(show(d, goods, rope, worth), 'Error')
  const word = M.addField(d, goods, { name: 'Say', type: 'formula', code: storeFormula('IF({Many} < 5, "Few {Many}", UPPER({Item}))', M.readFields(d, goods)) })
  assert.equal(show(d, goods, rope, word), 'Few {Many}')
  assert.equal(show(d, goods, lamp, word), 'LAMP')
})

test('two people at once: different cells of one record, and a renamed column', () => {
  const { d, goods, f, rope } = shop()
  const e = new Y.Doc()
  Y.applyUpdate(e, Y.encodeStateAsUpdate(d))
  M.setCell(d, goods, rope, f.Price, 13)
  M.setCell(e, goods, rope, f.Many, 5)
  M.updateField(e, goods, f.Price, { name: 'Each' })
  both(d, e)
  for (const x of [d, e]) assert.equal(tableCsv(x, goods).split('\r\n')[1], 'Rope,13,5,Ada')
  assert.deepEqual(tableCsv(d, goods), tableCsv(e, goods))
})

test('views filter, sort, group and add up', () => {
  const { d, goods, f, lamp } = shop()
  const kind = M.addField(d, goods, { name: 'Kind', type: 'choice', options: M.optionsFrom(['Light', 'Line']) })
  const light = M.readFields(d, goods).at(-1).options[0]
  M.setCell(d, goods, lamp, kind, light.id)
  const r = reader(d)
  const names = (v) => look(r, goods, v).rows.map((x) => r.name(goods, x))
  assert.deepEqual(names({ filters: { list: [{ field: f.Price, op: 'more', value: '10' }] } }), ['Rope'])
  assert.deepEqual(names({ filters: { any: true, list: [{ field: f.Price, op: 'more', value: '10' }, { field: kind, op: 'is', value: light.id }] } }), ['Rope', 'Lamp'])
  assert.deepEqual(names({ sorts: [{ field: f.Price }] }), ['Lamp', 'Rope'])
  assert.deepEqual(names({ sorts: [{ field: kind, down: true }] }), ['Lamp', 'Rope'], 'empty ones last')
  assert.deepEqual(look(r, goods, { type: 'board', group: kind }).groups.map((g) => [g.name, g.rows.length]), [['Light', 1], ['Line', 0], ['No kind', 1]])
  assert.equal(totalOf(r, goods, r.records(goods), r.field(goods, f.Many), 'sum'), '14')
  assert.equal(passes({ type: 'date' }, '2020-01-01', { op: 'past', value: '7' }), false)
})

test('a column becomes another kind and keeps what it can', () => {
  const { d, goods, f, rope } = shop()
  M.updateField(d, goods, f.Many, { type: 'text' })
  assert.equal(show(d, goods, rope, f.Many), '4')
  M.updateField(d, goods, f.Many, { type: 'choice' })
  assert.deepEqual(M.readFields(d, goods).find((x) => x.id === f.Many).options.map((o) => o.name), ['4', '10'])
  M.updateField(d, goods, f.Many, { type: 'number' })
  assert.equal(M.readRecord(d, goods, rope)[f.Many], 4)
  assert.throws(() => M.deleteField(d, goods, f.Item), /can’t be deleted/)
})

test('CSV in, with kinds worked out, and out', () => {
  const csv = 'Name,Price,When,Done,Kind,Site\nRope,"$1,200.50",2027-04-16,yes,Line,https://a.example\nLamp,$8,"April 17, 2027",no,Light,\nOar,$3,4/18/2027,no,Line,\nSail,$4,4/19/2027,no,Line,\n'
  const d = new Y.Doc()
  tablesApp.initContent(d)
  const { tableId } = importTableCsv(d, csv, { name: 'Shop' })
  assert.deepEqual(M.readTables(d).map((t) => t.name), ['Shop'])
  assert.deepEqual(M.readFields(d, tableId).map((x) => x.type), ['text', 'number', 'date', 'check', 'choice', 'url'])
  assert.equal(tableCsv(d, tableId).split('\r\n')[1], 'Rope,1200.5,2027-04-16,yes,Line,https://a.example')
  assert.equal(tableCsv(d, tableId).split('\r\n')[2], 'Lamp,8,2027-04-17,,Light,')
  assert.equal(guessField('Zip', ['02139', '10001']).type, 'text')
  assert.match(tablesApp.words(d), /Rope {2}\$1,200\.50/)
  assert.equal(tablesApp.thumbnail(d).count, 4)
  assert.equal([...tablesApp.units(d).values()].find((u) => u.text === 'Rope').where, 'Rope, Name')
})

test('templates build, and ten thousand records are quick enough', () => {
  for (const t of tablesApp.templates) { const d = new Y.Doc(); tablesApp.initContent(d); t.build(d); assert.ok(M.readTables(d).length); assert.doesNotMatch(tableCsv(d), /Error/) }
  const d = new Y.Doc()
  const t = M.addTable(d, { fields: [{ name: 'N', type: 'text' }, { name: 'A', type: 'number' }] })
  const [n, a] = M.readFields(d, t)
  M.addField(d, t, { name: 'B', type: 'formula', code: storeFormula('{A} * 2 + 1', [n, a]) })
  d.transact(() => { for (let i = 0; i < 10000; i++) M.addRecord(d, t, { [n.id]: `r${i}`, [a.id]: i }) })
  const at = performance.now()
  assert.equal(tableCsv(d, t).split('\r\n')[10000], 'r9999,9999,19999')
  const took = performance.now() - at
  assert.ok(took < 4000, `${Math.round(took)} ms`)
  console.log('ten thousand:', Math.round(took), 'ms')
})

test('a place is read from what people have to hand, and written so it reads back', () => {
  const at = (s) => { const p = placeFrom(s); return p && [p.name || '', p.lat, p.lon] }
  assert.deepEqual(at('47.6062, -122.3321'), ['', 47.6062, -122.3321])
  assert.deepEqual(at('Pike Place (47.6097, -122.3425)'), ['Pike Place', 47.6097, -122.3425])
  assert.deepEqual(at('51.5074° N, 0.1278° W'), ['', 51.5074, -0.1278])
  assert.deepEqual(at('51°30′26″N 0°7′39″W').map((x) => (typeof x === 'number' ? x.toFixed(3) : x)), ['', '51.507', '-0.128'])
  assert.deepEqual(at('https://www.google.com/maps/place/Space+Needle/@47.62,-122.36,17z/data=!3d47.6205!4d-122.3493'), ['Space Needle', 47.6205, -122.3493])
  assert.deepEqual(at('https://maps.apple.com/?ll=48.8584,2.2945&q=Eiffel%20Tower'), ['Eiffel Tower', 48.8584, 2.2945])
  assert.deepEqual(at('https://www.openstreetmap.org/?mlat=35.6586&mlon=139.7454#map=17/35.6/139.7'), ['', 35.6586, 139.7454])
  assert.deepEqual(at('geo:59.33,18.06'), ['', 59.33, 18.06])
  assert.deepEqual(at('Lisbon'), ['Lisbon', undefined, undefined])
  assert.deepEqual(at('99.1, 200'), ['99.1, 200', undefined, undefined], 'nowhere on Earth')
  assert.deepEqual(at('https://evil.example/@1.5,2.5'), ['https://evil.example/@1.5,2.5', undefined, undefined])
  assert.equal(at('  '), null)
  for (const s of ['Pike Place (47.6097, -122.3425)', '47.6062, -122.3321', 'Lisbon']) assert.equal(placeText(placeFrom(s)), s)

  // In a table: words become places, group by name, and go out and in as CSV.
  const { d, goods, rope } = shop()
  const f = M.addField(d, goods, { name: 'Shelf', type: 'text' })
  M.setCell(d, goods, rope, f, 'Quay (47.6, -122.3)')
  M.updateField(d, goods, f, { type: 'place' })
  assert.equal(show(d, goods, rope, f), 'Quay')
  const groups = look(reader(d), goods, { type: 'grid', group: f }).groups
  assert.deepEqual(groups.map((g) => g.name), ['Quay', 'No shelf'])
  assert.match(tableCsv(d, goods), /Quay \(47\.6, -122\.3\)/)
  assert.equal(guessField('Where', ['Quay (47.6, -122.3)', '1.5, 2.5']).type, 'place')
  M.updateField(d, goods, f, { type: 'text' })
  assert.equal(M.readRecord(d, goods, rope)[f], 'Quay (47.6, -122.3)')
  assert.ok(isPlaced({ lat: 0, lon: 0 }))
})

test('records linked in another file: their names, what they hold, the other side, and without that file', async () => {
  const { library, filesBeside, text } = await import('@commonplace/tables/values')
  const { freshenNames, addTable, addField, readFields, addRecord, setCell, updateField, deleteRecords } = M
  const [clients, work] = [new Y.Doc(), new Y.Doc()]
  const docs = { clients, work }
  const people = addTable(clients, { name: 'Clients', fields: [{ name: 'Name', type: 'text' }, { name: 'Rate', type: 'number' }] })
  const jobs = addTable(work, { name: 'Jobs', fields: [{ name: 'Job', type: 'text' }, { name: 'Hours', type: 'number' }, { name: 'Client', type: 'link', file: 'clients', table: people, one: true }] })
  const f = Object.fromEntries([...readFields(clients, people), ...readFields(work, jobs)].map((x) => [x.name, x]))
  f.back = { id: addField(clients, people, { name: 'Jobs', type: 'back', file: 'work', table: jobs, field: f.Client.id }) }
  f.hours = { id: addField(clients, people, { name: 'Hours in all', type: 'rollup', link: f.back.id, of: f.Hours.id, how: 'sum' }) }
  f.rate = { id: addField(work, jobs, { name: 'Their rate', type: 'lookup', link: f.Client.id, of: f.Rate.id }) }
  f.bill = { id: addField(work, jobs, { name: 'Bill', type: 'formula', code: `={r:${f.Hours.id}}*{r:${f.rate.id}}` }) }
  f.round = { id: addField(clients, people, { name: 'Round', type: 'rollup', link: f.back.id, of: f.bill.id, how: 'sum' }) }
  const ann = addRecord(clients, people, { [f.Name.id]: 'Ann', [f.Rate.id]: 40 })
  const one = addRecord(work, jobs, { [f.Job.id]: 'Fence', [f.Hours.id]: 3, [f.Client.id]: [{ id: ann, name: 'Ann' }] })
  addRecord(work, jobs, { [f.Job.id]: 'Shed', [f.Hours.id]: 5, [f.Client.id]: [{ id: ann, name: 'Ann' }] })
  assert.deepEqual([filesBeside(work), filesBeside(clients)], [['clients'], ['work']])
  assert.deepEqual([...tablesApp.linksTo(work)], ['clients'])

  const lib = library((id) => docs[id] || null)
  const see = (name, table, rec, id) => { const r = lib.of(name); const x = r.field(table, id); return text(x, r.value(table, r.record(table, rec), x)) }
  setCell(clients, people, ann, f.Name.id, 'Anna')
  assert.equal(see('work', jobs, one, f.Client.id), 'Anna')
  assert.equal(see('work', jobs, one, f.bill.id), '120')
  assert.equal(see('clients', people, ann, f.back.id), 'Fence, Shed')
  assert.equal(see('clients', people, ann, f.hours.id), '8')
  assert.equal(see('clients', people, ann, f.round.id), '320') // (through one file and back)

  // One that goes round between two files says so, and doesn't hang.
  updateField(clients, people, f.Rate.id, { type: 'rollup', link: f.back.id, of: f.bill.id, how: 'sum' })
  lib.drop()
  assert.equal(typeof see('work', jobs, one, f.bill.id), 'string')
  updateField(clients, people, f.Rate.id, { type: 'number' })
  lib.drop()

  // Without the other file: the name it had, and nothing looked up.
  const alone = reader(work)
  const rec = alone.record(jobs, one)
  assert.deepEqual(alone.value(jobs, rec, alone.field(jobs, f.Client.id)), [{ id: ann, table: people, file: 'clients', name: 'Ann', away: true }])
  assert.deepEqual(alone.value(jobs, rec, alone.field(jobs, f.rate.id)), [])
  assert.equal(freshenNames(work, alone), 0)
  assert.equal(freshenNames(work, lib.of('work')), 2)
  assert.equal(reader(work).value(jobs, reader(work).record(jobs, one), f.Client)[0].name, 'Anna')
  assert.match(tableCsv(work, jobs, null, lib.of('work')), /Fence,3,Anna/)

  // A column that says it's the other side of a link that isn't to this file isn't one.
  const liar = addField(clients, people, { name: 'Not ours', type: 'back', file: 'work', table: jobs, field: f.Job.id })
  lib.drop()
  assert.equal(see('clients', people, ann, liar), '')
  // Gone from its file: still says who it was.
  deleteRecords(clients, people, [ann])
  lib.drop()
  const r = lib.of('work')
  assert.equal(r.value(jobs, r.record(jobs, one), r.field(jobs, f.Client.id))[0].gone, true)
})
