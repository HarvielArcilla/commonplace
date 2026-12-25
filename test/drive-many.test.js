// Several files at once: saved as a .zip in their usual formats, new names
// for all of them, and archives opened.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import createTestnet from 'hyperdht/testnet.js'
import DHT from 'hyperdht'
import { Drive } from '@commonplace/drive'
import { docsApp, pagedApp } from '@commonplace/docs'
import { applyMarkdown } from '@commonplace/docs/markdown-in'
import { suggest } from '@commonplace/docs/suggest'
import { openDocx } from '@commonplace/docs/convert'
import { sheetsApp } from '@commonplace/sheets'
import { exportCsv } from '@commonplace/sheets/convert'
import { setCell, sheetList } from '@commonplace/sheets/model'
import { openXlsx } from '@commonplace/sheets/xlsx'
import { paintApp } from '@commonplace/paint'
import { listArchive, readEntry } from '@commonplace/formats/archive'
import * as Y from 'yjs'
import { zipFiles } from '../apps/desktop/src/file-forms.js'
import { newNames } from '../apps/desktop/renderer/bulk-names.js'

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'cp-many-'))

test('a .zip of several files: each in its usual format, in its folder, none over another', async (t) => {
  const net = await createTestnet(3)
  const drive = new Drive({ dataDir: tmp(), name: 'Maya', apps: [docsApp, pagedApp, sheetsApp, paintApp], swarm: { dht: new DHT({ bootstrap: net.bootstrap }) } })
  await drive.start()
  t.after(async () => { await drive.stop(); await net.destroy() })
  const doc = await drive.create(pagedApp.type, 'Report')
  applyMarkdown(drive.getDoc(doc).ydoc, '# Costs\n\nAll **paid**.')
  // (What's only suggested isn't part of it yet.)
  suggest(drive.getDoc(doc).ydoc, (d) => applyMarkdown(d, '# Costs\n\nAll **paid**. Perhaps.'), { by: 'Claude', userId: 'u' })
  const same = await drive.create(pagedApp.type, 'Report')
  const sheet = await drive.create('sheet', 'Q1: costs/plan')
  const ydoc = drive.getDoc(sheet).ydoc
  setCell(ydoc, sheetList(ydoc)[0].id, 0, 0, 'Rent')
  const from = path.join(tmp(), 'photo.bin')
  fs.writeFileSync(from, Buffer.alloc(300000, 7))
  const upload = await drive.upload(from)
  const paint = await drive.create('paint', 'Sketch')

  const to = path.join(tmp(), 'All.zip')
  const res = await zipFiles(drive, [{ docId: doc, dir: ['Work'] }, { docId: same, dir: ['Work'] }, { docId: sheet, dir: ['Work', '..', 'a/b'] }, { docId: upload, dir: [] }, { docId: paint, dir: [] }], to)
  assert.deepEqual(res, { done: 4, left: ['Sketch'] })
  const bytes = fs.readFileSync(to)
  const names = (await listArchive(bytes, 'zip')).map((f) => f.path).sort()
  assert.deepEqual(names, ['Work/Report (2).docx', 'Work/Report.docx', 'Work/file/a_b/Q1_ costs_plan.xlsx', 'photo.bin'])
  assert.deepEqual(await readEntry(bytes, 'zip', 'photo.bin', 1e6), fs.readFileSync(from))
  const book = new Y.Doc()
  await openXlsx(book, await readEntry(bytes, 'zip', names[2], 1e6))
  assert.match(exportCsv(book), /^Rent/)
  const back = new Y.Doc()
  await openDocx(back, await readEntry(bytes, 'zip', 'Work/Report.docx', 1e6))
  assert.match(back.getXmlFragment('content').toString(), /Costs[\s\S]*paid/)
  assert.doesNotMatch(back.getXmlFragment('content').toString(), /Perhaps/)
  // Nothing half-written is left when it can't be made.
  await assert.rejects(zipFiles(drive, [{ docId: paint, dir: [] }], path.join(path.dirname(to), 'No.zip')), /can be saved this way/)
  assert.deepEqual(fs.readdirSync(path.dirname(to)), ['All.zip'])
})

test('new names for several files: replaced, added to, or numbered, and uploads keep their extension', () => {
  const files = [{ title: 'IMG_1.jpg', whole: true }, { title: 'img_2.JPG', whole: true }, { title: 'Notes v1.2', whole: false }]
  assert.deepEqual(newNames(files, { way: 'replace', find: 'img_', to: 'Oslo $& ' }), ['Oslo $& 1.jpg', 'Oslo $& 2.JPG', 'Notes v1.2'])
  assert.deepEqual(newNames(files, { way: 'add', before: 'A ', after: ' (old)' }), ['A IMG_1 (old).jpg', 'A img_2 (old).JPG', 'A Notes v1.2 (old)'])
  assert.deepEqual(newNames(files, { way: 'number', name: 'Trip', from: '9' }), ['Trip 09.jpg', 'Trip 10.JPG', 'Trip 11'])
  // Never nothing, and never a pattern.
  assert.deepEqual(newNames([{ title: 'a.b', whole: false }], { way: 'replace', find: 'a.b', to: '' }), ['a.b'])
  assert.deepEqual(newNames([{ title: 'axb', whole: false }], { way: 'replace', find: 'a.b', to: 'z' }), ['axb'])
})
