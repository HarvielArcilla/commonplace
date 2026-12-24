import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import * as Y from 'yjs'
import { Drive } from '@commonplace/drive'
import { AUTHORS, PEOPLE } from '@commonplace/core'
import { markdownApp } from '@commonplace/docs'
import { sheetsApp } from '@commonplace/sheets'
import { setCell, sheetList } from '@commonplace/sheets/model'
import { toY } from '../packages/docs/src/schema.js'

const p = (text) => toY([{ type: 'paragraph', content: [{ type: 'text', text }] }])

// Someone else's edit, as it arrives from them.
function theirs (drive, docId, edit, userId = 'u-tom') {
  const { ydoc } = drive.getDoc(docId)
  const copy = new Y.Doc()
  Y.applyUpdate(copy, Y.encodeStateAsUpdate(ydoc))
  copy.getMap(AUTHORS).set(String(copy.clientID), { userId })
  copy.getMap(PEOPLE).set(userId, { name: 'Tom' })
  edit(copy)
  Y.applyUpdate(ydoc, Y.encodeStateAsUpdate(copy, Y.encodeStateVector(ydoc)), 'local-meta')
}

test('what others changed since I put a file away', async () => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'since-'))
  const drive = new Drive({ dataDir, apps: [markdownApp, sheetsApp], transport: false, lan: false })
  await drive.start()
  const id = await drive.create('markdown', 'Notes', { build: (y) => y.getXmlFragment('content').insert(0, [...p('We meet at nine.'), ...p('Bring rope.'), ...p('That is all.')]) })
  assert.equal(drive.sinceLast(id), null) // (never put away)
  drive.sawAll(id)
  assert.equal(drive.sinceLast(id), null)
  // (Something of mine isn't news to me.)
  drive.getDoc(id).ydoc.transact(() => drive.getDoc(id).ydoc.getXmlFragment('content').insert(3, p('Mine.')), 'local')
  assert.equal(drive.sinceLast(id), null)
  drive.sawAll(id)
  theirs(drive, id, (y) => {
    const f = y.getXmlFragment('content')
    f.get(0).get(0).delete(11, 4)
    f.get(0).get(0).insert(11, 'ten')
    f.delete(1, 1)
    f.insert(3, p('See you there.'))
  })
  const s = drive.sinceLast(id)
  assert.deepEqual(s.by, [{ name: 'Tom' }])
  assert.deepEqual(s.changes.map((c) => [c.what, c.index, c.text]), [['changed', 0, 'We meet at ten.'], ['added', 3, 'See you there.'], ['removed', null, 'Bring rope.']])
  assert.ok(s.changes[0].parts.some((x) => x.out?.includes('nine')) && s.changes[0].parts.some((x) => x.in?.includes('ten')))
  drive.sawAll(id)
  assert.equal(drive.sinceLast(id), null)

  const sheet = await drive.create('sheet', 'Budget')
  drive.sawAll(sheet)
  theirs(drive, sheet, (y) => setCell(y, sheetList(y)[0].id, 2, 1, 'Rope'))
  assert.deepEqual(drive.sinceLast(sheet).changes.map((c) => [c.place, c.text]), [['B3', 'Rope']])
  await drive.stop()
  fs.rmSync(dataDir, { recursive: true, force: true })
})
