import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { Drive } from '@commonplace/drive'
import { simple } from '../packages/drive/src/words.js'
import { markdownApp } from '@commonplace/docs'
import { codeApp } from '@commonplace/code'
import { sheetsApp } from '@commonplace/sheets'
import { toY } from '../packages/docs/src/schema.js'

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

test('anything is found by the words inside it, and what points to it', async () => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'words-'))
  const make = () => new Drive({ dataDir, apps: [markdownApp, codeApp, sheetsApp], transport: false, lan: false, storageKey: Buffer.alloc(32, 7), readWords: async (bytes, name) => `${name} says ${bytes}` })
  let drive = make()
  await drive.start()
  const p = (...content) => ({ type: 'paragraph', content })
  const code = await drive.createFromText('code', 'boat.py', 'def launch():\n    return "Éveil at low water"\n')
  const page = await drive.create('markdown', 'Notes', { build: (y) => y.getXmlFragment('content').insert(0, toY([p({ type: 'text', text: 'The tide turns, as said in ' }, { type: 'chip', attrs: { kind: 'file', ref: code, label: 'boat.py' } }), p({ type: 'text', text: 'Rope is on the quay by morning' })])) })
  const file = path.join(dataDir, 'letter.txt')
  fs.writeFileSync(file, 'a lantern')
  const up = await drive.upload(file)

  assert.deepEqual((await drive.words.find('low wat')).map((h) => [h.docId, h.word]), [[code, 'low wat']])
  assert.equal((await drive.words.find('eveil'))[0].word, 'Éveil')
  assert.deepEqual((await drive.words.find('tide'))[0], { docId: page, before: 'The ', word: 'tide', after: ' turns, as said in boat.py' })
  assert.equal((await drive.words.find('quay rope'))[0].docId, page) // (both in a line, in any order)
  assert.equal((await drive.words.find('tide quay')).length, 0) // (not across lines)
  assert.equal((await drive.words.find('lantern'))[0].docId, up)
  assert.deepEqual(await drive.words.linking(code), [page])

  // A change is found at once, and what's gone isn't.
  drive.getDoc(code).ydoc.getText('source').insert(0, '# a new harbour\n')
  assert.equal((await drive.words.find('new harbour'))[0].docId, code)
  await drive.trash(up)
  assert.equal((await drive.words.find('lantern')).length, 0)

  // Kept for next time, encrypted, and not read again.
  await wait(50)
  await drive.stop()
  const kept = fs.readFileSync(path.join(drive.engine.store.dir, page, 'words.json'))
  assert.ok(!kept.includes('tide'))
  drive = make()
  await drive.start()
  assert.equal((await drive.words.find('tide'))[0].docId, page)
  await drive.stop()
  fs.rmSync(dataDir, { recursive: true, force: true })
})

test('folding keeps every letter in its place', () => {
  for (const s of ['İstanbul ÇA', 'ﬁn', 'Straße', 'e\u0301', '日本語 ABC']) assert.equal(simple(s).length, s.length)
  assert.equal(simple('Éclair ŻÓŁĆ').slice(0, 9), 'eclair zo')
})
