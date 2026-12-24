// A task's story: who did what to it, and how it's going.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import * as Y from 'yjs'
import { bringNotes, notesOf } from '@commonplace/docs/notes'
import { Drive } from '@commonplace/drive'
import { taskApp } from '@commonplace/tasks'
import { projectsApp } from '@commonplace/projects'
import { addCard, readCard, readLists, updateCard, moveCard } from '@commonplace/tasks/model'
import { change } from '@commonplace/tasks/where'

test('what’s done to a task is told once, as it read then', async (t) => {
  const d = new Drive({ dataDir: fs.mkdtempSync(path.join(os.tmpdir(), 'cp-story-')), apps: [taskApp, projectsApp], transport: false, lan: false })
  d.setProfile({ name: 'Ada' })
  await d.start()
  t.after(() => d.stop())
  const p = await d.createProject('Boat')
  const y = d.workOf(p)
  const lists = readLists(y)
  let id, epic
  change(y, () => { id = addCard(y, lists[0].id, 'Paint the hull'); epic = addCard(y, lists[0].id, 'Hull', { fields: { type: 'epic' } }) }, 'local')
  const did = () => d.taskStory(id).filter((x) => x.what).map((x) => [x.what, x.from, x.to])
  assert.deepEqual(did(), [], 'being made isn’t a change')

  moveCard(y, id, lists[1].id)
  updateCard(y, id, { due: '2027-05-01', assignee: d.identity.userId, epic, notes: 'Two coats' })
  assert.deepEqual(did().sort(), [['assignee', null, 'you'], ['due', null, '2027-05-01'], ['epic', null, 'Hull'], ['list', lists[0].name, lists[1].name]])
  updateCard(y, id, { due: '2027-05-04' })
  assert.deepEqual(did().filter(([w]) => w === 'due'), [['due', null, '2027-05-04']], 'one change, not two')
  updateCard(y, id, { due: null })
  assert.deepEqual(did().filter(([w]) => w === 'due'), [], 'and put back, none')

  d.sayOnTask(id, 'The paint is late', 'risk')
  const last = d.taskStory(id).at(-1)
  assert.deepEqual([last.text, last.how, last.mine], ['The paint is late', 'risk', true])
  assert.equal(readCard(d.workOf(p), id).how.is, 'risk')
  assert.throws(() => d.sayOnTask(id, 'x', 'great'), /Only people/)
  assert.deepEqual(d.whereIsTask(id), { project: p, loose: false })
  const other = await d.createProject('Sails')
  d.moveTask(id, other)
  assert.deepEqual(did().at(-1), ['place', 'Boat', 'Sails'])
})

test('a task’s notes as a document: put in once, however many open it at once', () => {
  const notes = 'Two coats.\n\n- Sand it\n- Prime it'
  const [a, b] = [new Y.Doc(), new Y.Doc()]
  for (const d of [a, b]) bringNotes(d, notes, 'task-1')
  Y.applyUpdate(a, Y.encodeStateAsUpdate(b))
  Y.applyUpdate(b, Y.encodeStateAsUpdate(a))
  assert.deepEqual([notesOf(a), notesOf(b)], [notes, notes])
  // Changed elsewhere (an AI, a file on disk): only what's different changes.
  bringNotes(a, notes.replace('Two', 'Three'), 'task-1')
  assert.equal(notesOf(a), notes.replace('Two', 'Three'))
})
