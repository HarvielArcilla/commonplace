// Records laid out as pages (tables/pages.js), and columns that number them.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import * as Y from 'yjs'
import { addRecord, addTable, deleteRecords, doubled, duplicateRecord, fromText, nextNumber, readFields, readRecord, readRecords, readTables, updateField } from '@commonplace/tables/model'
import { reader, text } from '@commonplace/tables/values'
import { addBlock, addPage, copyPage, deletePage, firstPage, moveBlock, pagesHtml, PAPERS, readBlocks, readPages, recordHtml, showWords, sizeOf, storeWords, updateBlock } from '@commonplace/tables/pages'
import { tablesApp } from '@commonplace/tables'
const tableTemplates = tablesApp.templates

function invoices () {
  const y = new Y.Doc()
  tableTemplates.find((t) => t.id === 'table.invoices').build(y)
  const by = Object.fromEntries(readTables(y).map((t) => [t.name, { ...t, f: Object.fromEntries(readFields(y, t.id).map((f) => [f.name, f])) }]))
  return { y, by, r: reader(y), page: readPages(y)[0] }
}

test('the invoice template: numbered, added up, and on a page', () => {
  const { y, by, r, page } = invoices()
  const [rec] = readRecords(y, by.Invoices.id)
  const say = (name) => text(by.Invoices.f[name], r.value(by.Invoices.id, rec, by.Invoices.f[name]), { plain: true })
  assert.equal(say('Number'), 'INV-0001')
  assert.equal(say('Subtotal'), '1400')
  assert.equal(say('To pay'), '1540')
  const html = recordHtml(r, page, readBlocks(y, page.id), rec)
  for (const x of ['A first client', '1 The Quay<br>North Quay', 'INV-0001', 'Printing', '$1,540.00', 'rp-last']) assert.ok(html.includes(x), x)
  assert.ok(!html.includes('{'), 'nothing left to fill in')
  assert.ok(tablesApp.history.roots.some((x) => x.name === 'tablePages.blocks'))
})

test('a column that numbers records', () => {
  const { y, by } = invoices()
  const { id, f } = by.Invoices
  assert.equal(nextNumber(y, id, f.Number.id), 2)
  const made = Array.from({ length: 5 }, () => addRecord(y, id))
  assert.deepEqual(made.map((x) => readRecord(y, id, x)[f.Number.id]), [2, 3, 4, 5, 6])
  deleteRecords(y, id, made.slice(2))
  assert.equal(readRecord(y, id, addRecord(y, id))[f.Number.id], 4)
  assert.equal(readRecord(y, id, addRecord(y, id, { [f.Number.id]: 40 }))[f.Number.id], 40)
  assert.equal(readRecord(y, id, duplicateRecord(y, id, made[0]))[f.Number.id], 41, 'a copy has a number of its own')
  assert.equal(fromText(f.Number, 'INV-0012'), 12)
  assert.equal(fromText(f.Number, 'none'), null)

  // Two people add one at once, apart.
  const other = new Y.Doc()
  Y.applyUpdate(other, Y.encodeStateAsUpdate(y))
  const [a, b] = [addRecord(y, id), addRecord(other, id)]
  Y.applyUpdate(y, Y.encodeStateAsUpdate(other))
  assert.deepEqual([...doubled(y, id, f.Number.id)].sort(), [a, b].sort(), 'both are told apart')
  assert.equal(nextNumber(y, id, f.Number.id), 43)
})

test('columns named in words follow their names', () => {
  const { y, by, r } = invoices()
  const { id, f } = by.Invoices
  const stored = storeWords('To {Client.Address}, for {Number} {Nothing} {client}', r, id)
  assert.ok(stored.includes(`{f:${f.Client.id}.`) && stored.includes('{Nothing}'))
  assert.equal(showWords(stored, r, id), 'To {Client.Address}, for {Number} {Nothing} {Client}')
  updateField(y, id, f.Number.id, { name: 'Invoice no' })
  assert.equal(showWords(stored, reader(y), id), 'To {Client.Address}, for {Invoice no} {Nothing} {Client}')
  assert.equal(showWords('{f:gone}', r, id), '{?}')
})

test('nothing in a record or a page can be more than words', () => {
  const y = new Y.Doc()
  const t = addTable(y, { name: 'T', fields: [{ name: 'A <b>', type: 'text' }, { name: 'N', type: 'note' }] })
  const [a, n] = readFields(y, t)
  addRecord(y, t, { [a.id]: '<img src=x onerror=alert(1)>', [n.id]: 'one\ntwo {f:x} **"three"**' })
  const p = addPage(y, t, { size: 'rocket', margin: 'wide', blocks: [{ kind: 'words', words: `<script>x</script> {f:${a.id}}\n{f:${n.id}}`, align: 'center;background:url(x)' }, { kind: 'fields', fields: [a.id, 'gone', 7] }, { kind: 'image', src: 'https://example.com/spy.png' }, { kind: 'image', src: 'data:image/png;base64,AA"onload="x' }, { kind: 'lines', link: a.id }, { kind: 'odd' }] })
  const page = readPages(y)[0]
  assert.equal(page.size, 'letter')
  const [html] = pagesHtml(reader(y), page, readBlocks(y, p), readRecords(y, t))
  assert.ok(!/<script|<img|onload|url\(/.test(html), html)
  assert.ok(html.includes('&lt;img src=x onerror=alert(1)&gt;') && html.includes('one<br>two'))
})

test('pages and what’s on them: added, moved, copied, taken away', () => {
  const { y, by, r } = invoices()
  const id = addPage(y, by.Clients.id, { name: 'Label', size: '5160', blocks: firstPage(r, by.Clients.id) })
  assert.equal(readPages(y, by.Clients.id).length, 1)
  const first = readBlocks(y, id)[0]
  const rule = addBlock(y, id, { kind: 'rule' }, first.id)
  assert.equal(readBlocks(y, id)[0].id, rule)
  moveBlock(y, id, rule)
  assert.equal(readBlocks(y, id).at(-1).id, rule)
  updateBlock(y, first.id, { size: 's', align: 'right' })
  const copy = copyPage(y, id)
  assert.deepEqual(readBlocks(y, copy).map((b) => [b.kind, b.size, b.align]), readBlocks(y, id).map((b) => [b.kind, b.size, b.align]))
  for (let i = 0; i < 64; i++) addRecord(y, by.Clients.id)
  const sheets = pagesHtml(reader(y), readPages(y, by.Clients.id)[0], readBlocks(y, id), readRecords(y, by.Clients.id))
  assert.deepEqual(sheets.map((s) => s.match(/rp-label/g).length), [30, 30, 5])
  for (const [k, { w, h, labels: l }] of Object.entries(PAPERS)) if (l) assert.ok(l.x + (l.across - 1) * l.dx + l.w <= w + 0.5 && l.y + (l.down - 1) * l.dy + l.h <= h + 0.5, `${k} fits its sheet`)
  assert.deepEqual(sizeOf({ size: 'a4', landscape: true }), { w: 297, h: 210 })
  deletePage(y, id)
  assert.equal(readBlocks(y, id).length, 0)
  assert.equal(readPages(y, by.Clients.id).length, 1)
})

test('a column that starts to number gives the records there theirs, and thousands added at once stay quick', () => {
  const y = new Y.Doc()
  const t = addTable(y, { name: 'T', records: 3, fields: [{ name: 'A', type: 'text' }, { name: 'No', type: 'number' }] })
  const no = readFields(y, t)[1].id
  updateField(y, t, no, { each: { prefix: 'T-', digits: 2, from: 10 } })
  assert.deepEqual(readRecords(y, t).map((r) => r[no]), [10, 11, 12])
  const at = performance.now()
  y.transact(() => { for (let i = 0; i < 20000; i++) addRecord(y, t) })
  assert.ok(performance.now() - at < 3000)
  assert.equal(readRecords(y, t).at(-1)[no], 20012)
})
