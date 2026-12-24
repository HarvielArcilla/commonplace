import test from 'node:test'
import assert from 'node:assert/strict'
import * as Y from 'yjs'
import { allCards, initTasks } from '@commonplace/tasks/model'
import { stepsOf } from '@commonplace/tasks/parts'
import { waitingFor } from '@commonplace/tasks/links'
import { addLine, addOutline, readOutline } from '@commonplace/tasks/outline'
import { importJiraCsv } from '@commonplace/tasks/import'
import { exportCsv } from '@commonplace/tasks/convert'

const board = () => { const y = new Y.Doc(); initTasks(y); return y }
const waits = (y, c) => waitingFor(y, c.id).map((id) => allCards(y).find((x) => x.id === id).title)
const byTitle = (y) => Object.fromEntries(allCards(y).map((c) => [c.title, c]))

test('a list is read however it’s indented and marked', () => {
  assert.deepEqual(readOutline('# Plan\n\n- one\n\t- [ ] two\n\t\t3. three\n  \n* four').map((x) => [x.depth, x.line]), [[0, 'Plan'], [0, 'one'], [1, 'two'], [2, 'three'], [0, 'four']])
})

test('a pasted plan becomes epics, tasks, steps and what waits for what', () => {
  const y = board()
  const res = addOutline(y, 'Search\n  Words in pictures *3 (after find words)\n  Find words inside files *5 !high\n    Keep it up to date\nBuy cake\n  Ask who comes (after nobody)\nAlone (after Buy cake; Words in pictures)')
  const c = byTitle(y)
  assert.equal(res.epics, 2)
  assert.equal(c.Search.type, 'epic')
  assert.equal(c['Find words inside files'].epic, c.Search.id)
  assert.equal(c['Find words inside files'].priority, 'high')
  assert.deepEqual(stepsOf(c['Find words inside files']).map((s) => s.text), ['Keep it up to date'])
  assert.deepEqual(waits(y, c['Words in pictures']), ['Find words inside files'])
  assert.equal(waitingFor(y, c.Alone.id).length, 2)
  assert.equal(c.Alone.epic || null, null)
  assert.deepEqual(res.missed, ['nobody'])
  assert.match(exportCsv(y), /Words in pictures,no,,,,Search,Find words inside files,/)
  // One line does it too, when there is such a task; otherwise it's words.
  addLine(y, 'Tidy up (after alone)')
  addLine(y, 'Sing (after midnight)')
  const d = byTitle(y)
  assert.equal(waits(y, d['Tidy up'])[0], 'Alone')
  assert.ok(d['Sing (after midnight)'])
  // Round in a circle: said once, and nothing breaks.
  const z = board()
  assert.equal(addOutline(z, 'a (after b)\nb (after a)').links, 1)
})

test('what blocks what in Jira comes over', () => {
  const y = board()
  importJiraCsv(y, 'Summary,Issue key,Issue Type,Inward issue link (Blocks),Outward issue link (Blocks),Outward issue link (Relates)\nPaint,W-1,Task,W-2,,\nPrime,W-2,Task,,W-1,\nHang,W-3,Task,W-1,,W-2')
  const c = byTitle(y)
  assert.deepEqual(waits(y, c.Paint), ['Prime'])
  assert.deepEqual(waits(y, c.Hang), ['Paint'])
})
