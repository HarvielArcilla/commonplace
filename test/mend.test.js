// Plain files saved in place: their own encoding, line ends and style.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import * as Y from 'yjs'
import { decodeFile, encodeFile } from '@commonplace/formats/text-file'
import { sheetsApp } from '@commonplace/sheets'
import { initSheets, setCell, sheetList, insertRows } from '@commonplace/sheets/model'
import { markdownApp } from '@commonplace/docs'

test('a text file keeps its encoding, its mark and its line ends', () => {
  const same = (b) => { const { text, like } = decodeFile(b); assert.deepEqual([...encodeFile(text, like)], [...b]); return { text, like } }
  same(Buffer.from('a\r\nb\r\n'))
  same(Buffer.from('\uFEFFa\nb', 'utf8'))
  same(Buffer.from('\uFEFFhé\r\n', 'utf16le'))
  same(Buffer.from('\uFEFFhé\n', 'utf16le').swap16())
  const { text, like } = same(Buffer.from([0x63, 0x61, 0x66, 0xe9, 0x20, 0x80, 0x0d, 0x0a])) // café € in Windows-1252
  assert.equal(text, 'café €\n')
  assert.deepEqual([...encodeFile(text + 'é\n', like)].slice(-3), [0xe9, 0x0d, 0x0a])
  assert.equal(encodeFile(text + '日', like).toString('utf8'), 'café €\r\n日')
  const mixed = decodeFile(Buffer.from('a\r\nb\nc\r\nd'))
  assert.equal(encodeFile('a\nb\nx\nc\nd', mixed.like).toString(), 'a\r\nb\nx\r\nc\r\nd')
})

function sheet (raw, change) {
  const { disk } = sheetsApp
  const delimiter = disk.delimiterOf(raw)
  const d = new Y.Doc()
  initSheets(d)
  disk.take(d, raw, delimiter)
  const base = disk.read(d)
  change(d, sheetList(d)[0].id)
  return disk.mend(raw, base, disk.read(d), delimiter)
}

test('a .csv keeps the values nobody changed as they were written', () => {
  const raw = 'id;zip;price\n1;007;"1.50"\n2;01234;=A1\n\n'
  assert.equal(sheet(raw, () => {}), raw)
  assert.equal(sheet(raw, (d, id) => setCell(d, id, 1, 0, '9')), 'id;zip;price\n9;007;"1.50"\n2;01234;=A1\n\n')
  assert.equal(sheet(raw, (d, id) => setCell(d, id, 1, 2, 'a;b')), 'id;zip;price\n1;007;"a;b"\n2;01234;=A1\n\n')
  assert.equal(sheet('a\tb\n1\t02\n', (d, id) => { insertRows(d, id, 1, 1); setCell(d, id, 1, 0, 'x') }), 'a\tb\nx\t\n1\t02\n')
  assert.equal(sheet('a,b,\n1,,\n', (d, id) => setCell(d, id, 1, 1, '2')), 'a,b,\n1,2,\n')
})

function doc (raw, change) {
  const { disk } = markdownApp
  const d = new Y.Doc()
  disk.write(d, raw)
  const base = disk.read(d)
  change(d.getXmlFragment('content'))
  return disk.mend(raw, base, disk.read(d))
}

test('a Markdown file keeps its own style where it wasn’t edited', () => {
  const raw = '---\ntitle:   x\n---\n# Hi\n\n\n* one\n* two\n* [ ] three\n\nA line\nwrapped, with __bold__.\n\nTerm\n====\n\n<!-- note -->\n\n1) a\n2) b\n'
  assert.equal(doc(raw, () => {}), raw)
  const words = (el) => { const t = []; const walk = (n) => (n instanceof Y.XmlText ? t.push(n) : n.toArray().forEach(walk)); walk(el); return t }
  assert.equal(doc(raw, (f) => words(f.get(0))[0].insert(2, ' there')), raw.replace('# Hi', '# Hi there'))
  assert.equal(doc(raw, (f) => words(f.get(2))[0].insert(5, '!')), raw.replace('three', 'three!'))
  assert.equal(doc(raw, (f) => f.delete(3, 1)), raw.replace('A line\nwrapped, with __bold__.\n\n', ''))
  const added = doc(raw, (f) => { const li = f.get(1).get(0).clone(); f.get(1).insert(1, [li]) })
  assert.equal(added, raw.replace('* one\n', '* one\n* one\n'))
})

test('Markdown read here says the same when written: code in links, badges, one odd block', () => {
  const { disk } = markdownApp
  const round = (md) => { const d = new Y.Doc(); disk.write(d, md); return disk.read(d) }
  for (const md of ['See `x` and [`y`](https://y.org), **`z`**.\n', '# Name [![npm](https://a.org/b.svg)](https://npm.org)\n\nWords ![pic](p.png) here.\n', '![alone](p.png)\n']) assert.equal(round(md), md)
})
