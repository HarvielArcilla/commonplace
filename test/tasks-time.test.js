// Time spent on tasks: what's typed, timers, and what's made of it all.

import test from 'node:test'
import assert from 'node:assert/strict'
import * as Y from 'yjs'
import { initTasks, addCard, readCard, readLists, updateCard } from '@commonplace/tasks/model'
import { addTime, allTimes, deleteTime, minutesIn, plannedFor, setPlanned, showMinutes, spentOn, startTimer, stopTimer, timeReport, timersOn, timesOf } from '@commonplace/tasks/time'
import { exportTimes } from '@commonplace/tasks/convert'

const board = () => { const d = new Y.Doc(); initTasks(d); const [l] = readLists(d); return { d, a: addCard(d, l.id, 'Paint the pier'), b: addCard(d, l.id, 'Mend nets') } }

test('how long, as people type it', () => {
  assert.deepEqual(['1h 30m', '1:30', '90m', '1.5h', '1,5 h', '2', '45 min', '2 hours', '1h30', '', 'soon', '0', '1:75'].map(minutesIn), [90, 90, 90, 90, 90, 120, 45, 120, 90, null, null, null, null])
  assert.deepEqual([5, 60, 95].map(showMinutes), ['5m', '1h', '1h 35m'])
})

test('timers: one going for each person, put down when it stops', () => {
  const { d, a, b } = board()
  const at = Date.parse('2026-03-02T10:00:00')
  startTimer(d, a, 'maya', at)
  startTimer(d, a, 'sam', at)
  startTimer(d, b, 'maya', at + 30 * 60e3)
  assert.deepEqual(timersOn(readCard(d, a)).map((t) => t.by), ['sam'])
  assert.deepEqual(timesOf(readCard(d, a)).map((t) => [t.by, t.minutes, t.day]), [['maya', 30, '2026-03-02']])
  startTimer(d, b, 'maya', at + 40 * 60e3)
  assert.equal(stopTimer(d, b, 'maya', at + 45 * 60e3), 15, 'starting it twice is starting it once')
  assert.equal(stopTimer(d, b, 'maya'), 0)
  startTimer(d, b, 'maya', at)
  assert.equal(stopTimer(d, b, 'maya', at + 9000), 0)
  assert.equal(timesOf(readCard(d, b)).length, 1, 'a few seconds are nothing')
})

test('entries, a plan, the report and the timesheet', () => {
  const { d, a, b } = board()
  addTime(d, a, { by: 'maya', minutes: 90, day: '2026-03-02', note: 'first coat, "blue"' })
  addTime(d, a, { by: 'sam', minutes: 60, day: '2026-02-25' })
  addTime(d, b, { by: 'maya', minutes: 30, day: '2025-01-01' })
  assert.throws(() => addTime(d, a, { by: 'maya', minutes: -5 }))
  assert.throws(() => addTime(d, a, { by: 'maya', minutes: 5, day: 'today' }))
  setPlanned(d, a, 120)
  assert.deepEqual([spentOn(readCard(d, a)), plannedFor(readCard(d, a))], [150, 120])
  const r = timeReport(d, { today: '2026-03-04' })
  assert.equal(r.weeks.at(-1), '2026-03-02')
  assert.deepEqual(r.people.map((p) => [p.id, p.weeks.slice(-2), p.total]), [['maya', [0, 90], 120], ['sam', [60, 0], 60]])
  assert.deepEqual(r.tasks.map((t) => t.spent), [150, 30])
  const rows = exportTimes(d, { maya: 'Maya' }).trim().split('\r\n')
  assert.equal(rows.length, 4)
  assert.match(rows[3], /^2026-03-02,Maya,.*Paint the pier,.*,1\.5,"first coat, ""blue"""$/)
  deleteTime(d, a, timesOf(readCard(d, a))[0].id)
  assert.equal(allTimes(d).length, 2)
  // (Someone else's copy can say anything.)
  updateCard(d, b, { 'time:x': { minutes: 1e12, day: '2026-01-01' }, 'time:y': 'no', 'timer:z': 4 })
  assert.equal(timesOf(readCard(d, b))[0].minutes, 44640)
  assert.deepEqual(timersOn(readCard(d, b)), [])
})
