// Issues and sprints on a task board (packages/tasks/src/issues.js).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import * as Y from 'yjs'
import { initTasks, readLists, addCard, readCard, allCards, moveCard } from '@commonplace/tasks/model'
import {
  setProjectKey, projectKey, issueKey, findByKey, numberAll, setIssueFields, epicProgress, isFinished,
  addSprint, startSprint, completeSprint, nextSprint, readSprints, activeSprints, sprintCards, moveToSprint, sprintTotals, deleteSprint,
  setNextStates, canMove, nextStates
} from '@commonplace/tasks/issues'
import { daysBetween } from '@commonplace/tasks/days'
import { exportCsv } from '@commonplace/tasks/convert'
import { projectTemplates } from '@commonplace/projects/templates'

const board = () => { const d = new Y.Doc(); initTasks(d); return d }
const sync = (a, b) => { Y.applyUpdate(b, Y.encodeStateAsUpdate(a)); Y.applyUpdate(a, Y.encodeStateAsUpdate(b)) }

test('keys: numbered as they come, and the same on every computer', () => {
  const d = board()
  const [todo] = readLists(d)
  const a = addCard(d, todo.id, 'One')
  assert.equal(issueKey(d, readCard(d, a)), null, 'no key: a plain board')
  assert.throws(() => setProjectKey(d, 'web site'), /A prefix starts with a letter, followed/)
  setProjectKey(d, 'web')
  assert.equal(projectKey(d), 'WEB')
  const b = addCard(d, todo.id, 'Two')
  assert.deepEqual([a, b].map((id) => issueKey(d, readCard(d, id))), ['WEB-1', 'WEB-2'])
  assert.equal(findByKey(d, 'web-2').id, b)
  assert.equal(findByKey(d, 'APP-2'), null)

  // Two people add a card apart: both take WEB-3.
  const other = new Y.Doc()
  sync(d, other)
  const mine = addCard(d, todo.id, 'Mine')
  const theirs = addCard(other, todo.id, 'Theirs')
  sync(d, other)
  assert.equal(readCard(d, mine).num, 3)
  assert.equal(readCard(d, theirs).num, 3)
  // Each renumbers on its own, and they agree.
  numberAll(d)
  numberAll(other)
  sync(d, other)
  const nums = (doc) => allCards(doc).map((c) => `${c.title}:${c.num}`).sort()
  assert.deepEqual(nums(d), nums(other))
  assert.deepEqual(new Set(allCards(d).map((c) => c.num)).size, 4, 'all different')
  assert.equal(numberAll(d), 0, 'and settled')
})

test('types, priorities, points and epics', () => {
  const d = board()
  const [todo, , done] = readLists(d)
  const epic = addCard(d, todo.id, 'Release', { fields: { type: 'epic' } })
  const a = addCard(d, todo.id, 'A')
  const b = addCard(d, todo.id, 'B')
  setIssueFields(d, a, { type: 'bug', priority: 'high', estimate: '3', epic })
  setIssueFields(d, b, { type: 'spaceship', priority: 'urgent', estimate: -2, epic: a })
  assert.deepEqual((({ type, priority, estimate, epic: e }) => ({ type, priority, estimate, epic: e }))(readCard(d, a)), { type: 'bug', priority: 'high', estimate: 3, epic })
  assert.deepEqual((({ type, priority, estimate, epic: e }) => ({ type, priority, estimate, epic: e }))(readCard(d, b)), { type: 'task', priority: null, estimate: null, epic: null }, 'only real values; only epics hold issues')
  setIssueFields(d, b, { epic })
  moveCard(d, a, done.id)
  assert.ok(isFinished(d, readCard(d, a)), 'in the last list: finished')
  assert.deepEqual(epicProgress(d, epic), { total: 2, done: 1 })
})

test('sprints: plan, start, complete', () => {
  const d = board()
  setProjectKey(d, 'APP')
  const [todo, , done] = readLists(d)
  const ids = ['a', 'b', 'c', 'd'].map((t) => addCard(d, todo.id, t, { fields: { estimate: 2 } }))
  const s1 = addSprint(d)
  const s2 = addSprint(d, { name: 'Polish' })
  assert.deepEqual(readSprints(d).map((s) => s.name), ['APP Sprint 1', 'Polish'])
  moveToSprint(d, ids[1], s1)
  moveToSprint(d, ids[0], s1, ids[1])
  moveToSprint(d, ids[2], s1)
  assert.deepEqual(sprintCards(d, s1).map((c) => c.title), ['a', 'b', 'c'])
  assert.deepEqual(sprintCards(d, null).map((c) => c.title), ['d'], 'the backlog')

  startSprint(d, s1, { start: '2027-01-04' })
  assert.equal(activeSprints(d)[0].end, '2027-01-17', 'two weeks')

  moveCard(d, ids[0], done.id)
  assert.deepEqual(sprintTotals(d, s1), { cards: 3, done: 1, points: 6, donePoints: 2 })
  assert.deepEqual(completeSprint(d, s1, { moveTo: s2 }), { finished: 1, moved: 2 })
  assert.deepEqual(sprintCards(d, s2).map((c) => c.title), ['b', 'c'])
  assert.equal(readSprints(d).find((s) => s.id === s1).state, 'closed')
  assert.deepEqual(activeSprints(d), [])
  startSprint(d, s2, { start: '2027-01-18' })
  startSprint(d, addSprint(d, { name: 'Print' }), { start: '2027-01-20' })
  assert.equal(activeSprints(d).length, 2, 'two teams, a sprint each')
  deleteSprint(d, s2)
  assert.deepEqual(sprintCards(d, null).map((c) => c.title).sort(), ['b', 'c', 'd'])
})

test('workflows', () => {
  const d = board()
  const [todo, doing, done] = readLists(d)
  assert.ok(canMove(d, todo.id, done.id), 'anywhere, by default')
  setNextStates(d, todo.id, [doing.id, todo.id])
  assert.deepEqual(nextStates(d, todo.id), [doing.id])
  assert.ok(canMove(d, todo.id, doing.id))
  assert.ok(!canMove(d, todo.id, done.id))
  setNextStates(d, todo.id, null)
  assert.ok(canMove(d, todo.id, done.id))
})

test('the software template, and a project’s CSV', () => {
  const d = new Y.Doc()
  setProjectKey(d, 'PROJ')
  projectTemplates.find((t) => t.id === 'project.software').build(d)
  assert.equal(readSprints(d).length, 1)
  const csv = exportCsv(d)
  assert.match(csv.split('\r\n')[0], /^Key,Type,Priority,Points,Sprint,List,Task/)
  assert.match(csv, /PROJ-3,bug,highest,2,PROJ Sprint 1,To do,Fix the crash/)
})

test('a sprint ends into the next one, made there and then', () => {
  const d = board()
  const a = { id: addCard(d, readLists(d)[0].id, 'a') }
  const s = addSprint(d, { name: 'Sprint 4' })
  startSprint(d, s, { start: '2027-01-04', end: '2027-01-10' })
  moveToSprint(d, a.id, s)
  const r = nextSprint(d, s)
  const next = readSprints(d).find((x) => x.id === r.next)
  assert.equal(next.name, 'Sprint 5')
  assert.equal(next.state, 'active')
  assert.equal(daysBetween(next.start, next.end), 6, 'as long as the last')
  assert.deepEqual(sprintCards(d, r.next).map((c) => c.id), [a.id])
  // Or back to the backlog, with nothing started.
  assert.equal(nextSprint(d, r.next, { to: null }).next, null)
  assert.deepEqual(activeSprints(d), [])
  assert.ok(sprintCards(d, null).some((c) => c.id === a.id))
})
