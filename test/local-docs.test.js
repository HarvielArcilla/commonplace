// Files on this computer edited where they are: an Excel workbook, with
// something else changing it too.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { registerHooks } from 'node:module'
import * as Y from 'yjs'
import { sheetsApp } from '@commonplace/sheets'
import { exportXlsx, openXlsx } from '@commonplace/sheets/xlsx'
import { initSheets, insertRows, readSheet, setCell, sheetList } from '@commonplace/sheets/model'
import { LocalFolders } from '@commonplace/drive/local-folders'

// (The parts that show files need Electron; the parts that edit them don't.)
registerHooks({ resolve: (name, ctx, next) => (name === 'electron' ? { url: 'data:text/javascript,export const protocol = {}, nativeImage = {}', shortCircuit: true } : next(name, ctx)) })
const { LocalDocs } = await import('../apps/desktop/src/local-docs.js')

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
const until = async (fn) => { for (let i = 0; i < 100; i++) { if (await fn()) return; await wait(100) } throw new Error('It never happened') }
const cell = (ydoc, r, c) => readSheet(ydoc, sheetList(ydoc)[0].id).get(r, c)?.text ?? ''
const edit = (ydoc, r, c, v) => setCell(ydoc, sheetList(ydoc)[0].id, r, c, v)
async function onDisk (file) { const d = new Y.Doc(); await openXlsx(d, fs.readFileSync(file)); return d }

test('an .xlsx is edited in place, and changes made elsewhere come in', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cp-local-'))
  const data = fs.mkdtempSync(path.join(os.tmpdir(), 'cp-data-'))
  t.after(() => { for (const d of [dir, data]) fs.rmSync(d, { recursive: true, force: true }) })
  const file = path.join(dir, 'budget.xlsx')
  const first = new Y.Doc()
  initSheets(first)
  ;[['Seeds', '4'], ['Soil', '12'], ['Sum', '=SUM(B1:B2)']].forEach((row, r) => row.forEach((v, c) => edit(first, r, c, v)))
  fs.writeFileSync(file, await exportXlsx(first))

  const folders = new LocalFolders({ dataDir: data })
  const root = folders.add(dir)
  const said = []
  const docs = new LocalDocs({ folders, apps: new Map([['sheet', sheetsApp]]), send: (...a) => said.push(a[0]) })
  const { docId } = await docs.open(root.id, 'budget.xlsx')
  const live = docs.docs.get(docId).ydoc
  assert.equal(cell(live, 2, 1), '16')
  await wait(1500)
  assert.ok(!said.includes('local:saved'), 'opening it doesn’t save it')

  // Edited here, with a row added: saved in the same file.
  insertRows(live, sheetList(live)[0].id, 1, 1)
  edit(live, 1, 0, 'Hose')
  edit(live, 1, 1, '20')
  await until(async () => cell(await onDisk(file), 3, 1) === '36')

  // Changed by something else, while someone types here: both are kept.
  const other = await onDisk(file)
  edit(other, 0, 1, '5')
  fs.writeFileSync(file, await exportXlsx(other))
  edit(live, 2, 1, '13')
  await until(async () => { const d = await onDisk(file); return cell(d, 0, 1) === '5' && cell(d, 2, 1) === '13' })
  assert.deepEqual([cell(live, 0, 1), cell(live, 1, 0), cell(live, 2, 1), cell(live, 3, 1)], ['5', 'Hose', '13', '38'])
  assert.ok(folders.history(root.id, 'budget.xlsx').length > 0)

  // Closed right after a change: it's saved first.
  edit(live, 0, 0, 'Seeds, mixed')
  await docs.close(docId)
  assert.equal(cell(await onDisk(file), 0, 0), 'Seeds, mixed')

  // Another app won't let go of it: kept, and saved once it does.
  await docs.open(root.id, 'budget.xlsx')
  const write = folders.write
  folders.write = () => { throw Object.assign(new Error('busy'), { code: 'EBUSY' }) }
  edit(docs.docs.get(docId).ydoc, 0, 0, 'Late')
  await docs.close(docId)
  assert.ok(said.includes('local:problem') && docs.has(docId))
  await docs.destroy()
  assert.equal(cell(await onDisk(path.join(dir, 'budget (your changes).xlsx')), 0, 0), 'Late')
  folders.write = write
})
