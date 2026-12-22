// Mail merge, and reading the other files a document works with.

import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import * as Y from 'yjs'
import { fieldsIn, fill, together } from '@commonplace/docs/merge'
import { openDocx } from '@commonplace/docs/docx'
import { DEFAULT_PAGE } from '@commonplace/docs/page'
import { sheetList, readSheet } from '@commonplace/sheets/model'
import { letters, letterFiles, readOther } from '../apps/desktop/src/other-files.js'

const t = (text, bold) => ({ type: 'text', text, ...(bold ? { marks: [{ type: 'bold' }] } : {}) })
const p = (...content) => ({ type: 'paragraph', content })
const letter = { type: 'doc', content: [p(t('Dear {{First '), t('name}}', true), t(', you owe {{ amount }}.')), { type: 'table', content: [{ type: 'tableRow', content: [{ type: 'tableCell', content: [p(t('{{Amount}}', true))] }] }] }, p(t('{{Nobody}} {not a field}'))] }
const words = (n) => (n.type === 'text' ? n.text : (n.content || []).map(words).join(''))

test('fields: found, filled, and left when no column has them', () => {
  assert.deepEqual(fieldsIn(letter), ['First name', 'amount', 'Nobody'])
  const one = fill(letter, { 'first  NAME': 'Ana', Amount: '£5 & {{x}}' })
  assert.equal(words(one), 'Dear Ana, you owe £5 & {{x}}.£5 & {{x}}{{Nobody}} {not a field}')
  assert.equal(one.content[0].content[0].text, 'Dear Ana')
  assert.equal(one.content[1].content[0].content[0].content[0].content[0].marks[0].type, 'bold')
  assert.equal(words(fill(letter, { 'First name': '', Amount: 1 })), 'Dear , you owe 1.1{{Nobody}} {not a field}')
  assert.equal(together([one, one]).content.filter((n) => n.type === 'pageBreak').length, 1)
})

test('letters as one Word file, or one each', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'letters-'))
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  const job = { json: letter, rows: [{ 'First name': 'Ana', Amount: '5' }, { 'First name': 'B/en', Amount: '7' }, { 'First name': 'Ana', Amount: '9' }], setup: { ...DEFAULT_PAGE }, title: 'Dues', named: 'First name' }
  const read = async (bytes) => { const d = new Y.Doc(); await openDocx(d, bytes); return d.getXmlFragment('content').toString().replace(/<[^>]+>/g, '') }
  const all = await read(await letters(job))
  for (const x of ['Dear Ana, you owe 5.', 'Dear B/en, you owe 7.', 'owe 9.']) assert.ok(all.includes(x), all)
  assert.equal(await letterFiles(job, dir), 3)
  assert.deepEqual(fs.readdirSync(dir).sort(), ['Dues - Ana (2).docx', 'Dues - Ana.docx', 'Dues - B-en.docx'])
  assert.match(await read(fs.readFileSync(path.join(dir, 'Dues - B-en.docx'))), /Dear B\/en, you owe 7\./)
  await assert.rejects(letterFiles({ ...job, rows: [] }, dir), /no rows/)
})

test('a file on this computer, read to compare or fill from', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'other-'))
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  fs.writeFileSync(path.join(dir, 'people.csv'), 'Name,Town\nAna,Deal\n')
  fs.writeFileSync(path.join(dir, 'a.md'), '# Hello\n\nThere\n')
  const doc = (r) => { const d = new Y.Doc(); Y.applyUpdate(d, r.state); return d }
  const sheet = doc(await readOther(path.join(dir, 'people.csv'), 'table'))
  assert.equal(readSheet(sheet, sheetList(sheet)[0].id).get(1, 1).text, 'Deal')
  assert.match(doc(await readOther(path.join(dir, 'a.md'), 'document')).getXmlFragment('content').toString(), /Hello.*There/)
  await assert.rejects(readOther(path.join(dir, 'a.md'), 'table'), /can’t read/)
})
