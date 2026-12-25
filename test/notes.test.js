// Private highlights and notes (drive/parts/notes.js): kept in a hidden file
// in My Drive, per file, never listed or shared.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { Drive } from '@commonplace/drive'
import { docsApp } from '@commonplace/docs'

test('my notes on a file: add, change, remove, and only mine', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cp-notes-'))
  const drive = new Drive({ dataDir: dir, apps: [docsApp], swarm: false, transport: false, lan: false })
  await drive.start()
  t.after(() => drive.stop())
  const fileId = await drive.create('docs', 'Reading')
  const events = []
  drive.on('notes', (id) => events.push(id))

  assert.deepEqual(await drive.myNotes(fileId), [])
  const id = await drive.addMyNote(fileId, { anchor: { kind: 'pdf', page: 2, start: 10, end: 25 }, color: 'green', quote: 'early in the morning' })
  await drive.addMyNote(fileId, { anchor: { kind: 'pdf', page: 1, start: 0, end: 4 }, color: 'chartreuse' })
  let notes = await drive.myNotes(fileId)
  assert.equal(notes.length, 2)
  assert.deepEqual(notes[0].anchor, { kind: 'pdf', page: 2, start: 10, end: 25 })
  assert.equal(notes[1].color, 'yellow', 'unknown colours become yellow')
  assert.ok(events.includes(fileId))

  await drive.updateMyNote(fileId, id, { text: 'Set a reminder', color: 'blue' })
  notes = await drive.myNotes(fileId)
  assert.equal(notes[0].text, 'Set a reminder')
  assert.equal(notes[0].color, 'blue')
  assert.ok(notes[0].editedAt)

  await drive.removeMyNote(fileId, id)
  assert.equal((await drive.myNotes(fileId)).length, 1)
  await assert.rejects(drive.addMyNote(fileId, { anchor: {} }), /The note has no position\./)
  await assert.rejects(drive.addMyNote('0'.repeat(32), { anchor: { kind: 'pdf' } }), /isn’t in your Drive/)

  // Where I am in a book: mine, and only a real place.
  assert.equal(await drive.myPlace(fileId), null)
  await drive.setMyPlace(fileId, { cfi: 'epubcfi(/6/4!/4/2/1:0)', progress: 0.25 })
  assert.deepEqual((({ cfi, progress }) => ({ cfi, progress }))(await drive.myPlace(fileId)), { cfi: 'epubcfi(/6/4!/4/2/1:0)', progress: 0.25 })
  await drive.setMyPlace(fileId, { cfi: 'javascript:alert(1)' })
  assert.equal((await drive.myPlace(fileId)).cfi, 'epubcfi(/6/4!/4/2/1:0)', 'not something that isn’t a place')
  const styled = await drive.addMyNote(fileId, { anchor: { kind: 'epub', cfi: 'epubcfi(/6/4!/4/2,/1:0,/1:9)' }, color: 'teal', style: 'wavy' })
  assert.equal((await drive.myNotes(fileId)).find((x) => x.id === styled).style, 'wavy')

  // The notes file is mine alone, and never shows as a file.
  assert.ok(!drive.list().some((f) => f.type === 'notes'))
  const entry = [...drive.files.values()].find((e) => e.type === 'notes')
  assert.equal(entry.space, drive.indexId, 'in My Drive')
  assert.equal(drive.invite(entry.docId, 'viewer'), null, 'nothing to share it with')
})

test('a comment can hang on a long place in a book', async () => {
  const { addThread, readThreads } = await import('@commonplace/core/threads')
  const Y = await import('yjs')
  const ydoc = new Y.Doc()
  const cfi = `epubcfi(/6/14!/4/2/${'10/'.repeat(40)}1:0)`
  addThread(ydoc, { anchor: { kind: 'epub', cfi, color: 'pink', style: 'marker' }, quote: 'x', userId: 'a'.repeat(64), text: '' })
  const [t] = readThreads(ydoc)
  assert.ok(cfi.length > 100)
  assert.equal(t.anchor.cfi, cfi)
  assert.equal(t.anchor.style, 'marker')
})

test('time spent reading: each computer adds to its own, and it’s all there', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cp-reading-'))
  const drive = new Drive({ dataDir: dir, apps: [docsApp], swarm: false, transport: false, lan: false })
  await drive.start()
  t.after(() => drive.stop())
  const id = await drive.create('docs', 'A book')
  assert.deepEqual(await drive.readingLog(), [])
  const at = new Date(2026, 11, 25, 21, 5)
  await drive.logReading(id, { title: 'A book', seconds: 60, pages: 2, words: 500 }, at)
  await drive.logReading(id, { title: 'A book', seconds: 45, pages: 1, words: 250 }, at)
  await drive.logReading(null, { title: 'From | a folder', seconds: 30 }, at)
  await drive.logReading('0'.repeat(32), { seconds: 30 }, at) // (not in the Drive)
  await drive.logReading(id, { seconds: NaN, pages: 'x' }, at)
  const log = await drive.readingLog()
  assert.deepEqual(log.map(({ day, title, seconds, pages, words, hours }) => ({ day, title, seconds, pages, words, hours })), [
    { day: '2026-12-25', title: 'A book', seconds: 105, pages: 3, words: 750, hours: { 21: 105 } },
    { day: '2026-12-25', title: 'From   a folder', seconds: 30, pages: 0, words: 0, hours: { 21: 30 } }
  ])
  await drive.forgetReading()
  assert.deepEqual(await drive.readingLog(), [])
})
