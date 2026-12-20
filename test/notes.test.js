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
  await drive.addMyNote(fileId, { anchor: { kind: 'pdf', page: 1, start: 0, end: 4 }, color: 'purple' })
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
  await assert.rejects(drive.addMyNote(fileId, { anchor: {} }), /Where is this note/)
  await assert.rejects(drive.addMyNote('0'.repeat(32), { anchor: { kind: 'pdf' } }), /isn’t in your Drive/)

  // The notes file is mine alone, and never shows as a file.
  assert.ok(!drive.list().some((f) => f.type === 'notes'))
  const entry = [...drive.files.values()].find((e) => e.type === 'notes')
  assert.equal(entry.space, drive.indexId, 'in My Drive')
  assert.equal(drive.invite(entry.docId, 'viewer'), null, 'nothing to share it with')
})
