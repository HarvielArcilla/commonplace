// What a task can hold, tasks written in one line, repeats, and plans.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import * as Y from 'yjs'
import { initTasks, addCard, readCard, readLists, updateCard, allCards, moveCard, limitList } from '@commonplace/tasks/model'
import { addSprint, startSprint, completeSprint, setIssueFields, sprintCards } from '@commonplace/tasks/issues'
import { setField, readFields, cleanValue, setType, readTypes, deleteField } from '@commonplace/tasks/fields'
import { cleanLabels, allLabels, addSteps, setStep, stepsOf, addRef, refsOf, canBePartOf, nextDue } from '@commonplace/tasks/parts'
import { readQuick, linesOf } from '@commonplace/tasks/quick'
import { timeline, burndown, velocity, pace, workload } from '@commonplace/tasks/plan'
import { work } from '@commonplace/tasks/work'
import { dayOf, addDays, addMonths } from '@commonplace/tasks/days'

const board = () => { const d = new Y.Doc(); initTasks(d); return d }
const [TODAY, WED] = ['2026-12-23', { today: '2026-12-23', people: [{ userId: 'u1', name: 'Tom Ade' }, { userId: 'u2', name: 'Maya' }], types: [{ id: 'bug', name: 'Bug' }, { id: 'x1', name: 'Site visit' }] }]
const first = (d) => readLists(d)[0].id
const last = (d) => readLists(d).at(-1).id

test('a task in one line: labels, people, priority, type, points, days and repeats', () => {
  const all = readQuick('Fix the sign-in page /bug #web #Web-forms @tom !high *3 friday every 2 weeks', WED)
  assert.equal(all.title, 'Fix the sign-in page')
  assert.deepEqual(all.fields, { labels: ['web', 'Web-forms'], priority: 'high', estimate: 3, type: 'bug', assignee: 'u1', repeat: { every: 2, unit: 'week' }, due: '2026-12-25' })
  const due = (line) => { const { title, fields } = readQuick(line, WED); return [title, fields.due] }
  assert.deepEqual(due('Call Ana tomorrow'), ['Call Ana', '2026-12-24'])
  assert.deepEqual(due('Send it by 3 jan to the printer'), ['Send it to the printer', '2027-01-03'])
  assert.deepEqual(due('Plan next week'), ['Plan', '2026-12-28'])
  assert.deepEqual(due('Ship in 2 weeks'), ['Ship', '2027-01-06'])
  assert.deepEqual(due('Review wednesday'), ['Review', '2026-12-30'], 'a weekday is the next one')
  assert.equal(readQuick('Look round /sitevisit', WED).fields.type, 'x1')
})

test('what isn’t meant as a mark stays in the title', () => {
  for (const line of ['Learn C# and F#', 'Write to me@home.org', 'Split it 50/50', 'Ask @nobody', 'Fix #42', 'Wow !really', 'Friday', 'The Friday report', 'Due 31 feb', 'Try /etc']) {
    assert.deepEqual(readQuick(line, WED), { title: line, fields: {} }, line)
  }
  assert.deepEqual(linesOf('- [ ] One\n\n* Two\r\n 3. Three\n[x] Four'), ['One', 'Two', 'Three', 'Four'])
})

test('labels, checklists and links: two people’s changes both land', () => {
  const [a, b] = [board(), new Y.Doc()]
  const id = addCard(a, first(a), 'One')
  addSteps(a, id, ['Dig', ' ', 'Plant'])
  Y.applyUpdate(b, Y.encodeStateAsUpdate(a))
  const [dig, plant] = stepsOf(readCard(a, id))
  setStep(a, id, dig.id, { done: true })
  setStep(b, id, plant.id, { done: true })
  addRef(b, id, 'https://example.org/x', 'u2', 1)
  assert.throws(() => addRef(b, id, 'javascript:alert(1)'), /web address/)
  Y.applyUpdate(a, Y.encodeStateAsUpdate(b))
  assert.deepEqual(stepsOf(readCard(a, id)).map((s) => [s.text, s.done]), [['Dig', true], ['Plant', true]])
  assert.deepEqual(refsOf(readCard(a, id)).map((r) => r.to), ['https://example.org/x'])
  assert.deepEqual(cleanLabels(['#Web', 'web', ' two  words ', '']), ['Web', 'two words'])
  updateCard(a, id, { labels: ['Web'] })
  updateCard(a, addCard(a, first(a), 'Two'), { labels: ['web', 'b'] })
  assert.deepEqual(allLabels(allCards(a)), [{ name: 'Web', n: 2 }, { name: 'b', n: 1 }])
})

test('a task can be part of another, never of itself', () => {
  const d = board()
  const [a, b, c] = ['A', 'B', 'C'].map((t) => addCard(d, first(d), t))
  updateCard(d, b, { parent: a })
  updateCard(d, c, { parent: b })
  assert.deepEqual([canBePartOf(d, a, c), canBePartOf(d, a, a), canBePartOf(d, c, a), canBePartOf(d, a, 'gone')], [false, false, true, false])
})

test('a board’s own fields and types', () => {
  const d = board()
  const size = setField(d, { name: 'Size', type: 'choice', options: ['S', ' M ', ''] })
  setField(d, { name: 'Cost', type: 'number' })
  assert.throws(() => setField(d, { name: ' ' }), /name/)
  assert.throws(() => setField(d, { name: 'X', type: 'choice' }), /Add at least one option/)
  const [s, cost] = readFields(d)
  assert.deepEqual([s.options, cleanValue(s, 'M'), cleanValue(s, 'L'), cleanValue(cost, '12.5'), cleanValue(cost, 'lots')], [['S', 'M'], 'M', null, 12.5, null])
  assert.equal(cleanValue({ type: 'link' }, 'example.org/a'), 'https://example.org/a')
  assert.equal(cleanValue({ type: 'link' }, 'javascript:x'), null)
  setField(d, { id: size, name: 'Shirt size' })
  assert.deepEqual(readFields(d).map((f) => [f.name, f.type]), [['Shirt size', 'choice'], ['Cost', 'number']])
  deleteField(d, size)
  assert.equal(readFields(d).length, 1)
  const visit = setType(d, { name: 'Visit' })
  const id = addCard(d, first(d), 'Look round')
  setIssueFields(d, id, { type: visit })
  assert.equal(readCard(d, id).type, visit)
  setIssueFields(d, id, { type: 'made up' })
  assert.equal(readCard(d, id).type, 'task')
  assert.equal(readTypes(d)[0].name, 'Visit')
})

test('a repeating task comes round again when it’s finished, once', () => {
  assert.equal(addMonths('2027-01-31', 1), '2027-02-28')
  assert.equal(nextDue({ every: 1, unit: 'week' }, '2026-11-25', TODAY), TODAY, 'missed ones aren’t piled up')
  assert.equal(nextDue({ every: 1, unit: 'month' }, '2026-12-31', TODAY), '2027-01-31')
  const [a, b] = [board(), new Y.Doc()]
  const id = addCard(a, first(a), 'Water the plants')
  const due = dayOf()
  updateCard(a, id, { due, repeat: { every: 1, unit: 'day' } })
  addSteps(a, id, ['Ferns'])
  setStep(a, id, stepsOf(readCard(a, id))[0].id, { done: true })
  Y.applyUpdate(b, Y.encodeStateAsUpdate(a))
  updateCard(a, id, { done: true })
  moveCard(b, id, last(b))
  Y.applyUpdate(a, Y.encodeStateAsUpdate(b))
  const open = allCards(a).filter((c) => c.id !== id)
  assert.equal(open.length, 1, 'finished on two computers, and one copy')
  assert.deepEqual([open[0].due, open[0].done, open[0].list, open[0].finishedAt ?? null, stepsOf(open[0])[0].done], [addDays(due, 1), false, first(a), null, false])
  updateCard(a, id, { done: false, list: first(a) })
  assert.equal(allCards(a).length, 1, 'not finished after all')
})

test('timeline: tasks, epics spanning theirs, milestones; and what’s outside the work', () => {
  const d = board()
  const epic = addCard(d, first(d), 'Site', { fields: { type: 'epic' } })
  const task = (title, start, due, f = {}) => updateCard(d, addCard(d, first(d), title, { fields: f }), { start, due })
  task('Draw', '2027-01-04', '2027-01-08', { epic })
  task('Build', null, '2027-01-20', { epic })
  task('Launch', null, '2027-01-25', { type: 'milestone' })
  addCard(d, first(d), 'Someday')
  assert.deepEqual(timeline(d).map((t) => [t.card.title, t.kind, t.start, t.end]), [['Draw', 'task', '2027-01-04', '2027-01-08'], ['Site', 'epic', '2027-01-04', '2027-01-20'], ['Build', 'task', '2027-01-20', '2027-01-20'], ['Launch', 'milestone', '2027-01-25', '2027-01-25']])
  const w = work(d)
  assert.deepEqual([w.total, w.epics[0].total, w.milestones[0].title], [3, 2, 'Launch'])
  limitList(d, first(d), 3)
  assert.equal(readLists(d)[0].limit, 3)
})

test('who has how much to do: spread over working days, late work now, and what has no date', () => {
  const d = board()
  const today = '2026-12-23' // a Wednesday
  const put = (title, fields) => addCard(d, first(d), title, { fields })
  put('Two weeks', { assignee: 'ana', start: '2026-12-21', due: '2027-01-01', estimate: 8 })
  put('Late', { assignee: 'ana', due: '2026-12-01', estimate: 2 })
  put('Weekend', { assignee: 'bo', due: '2026-12-27', start: '2026-12-26', estimate: 1 })
  put('Some day', { assignee: 'bo', estimate: 5 })
  put('Nobody’s', { due: '2027-01-05', estimate: 3 })
  updateCard(d, put('Finished', { assignee: 'bo', due: today, estimate: 9 }), { done: true })
  const w = workload(d, { today, weeks: 3 })
  assert.deepEqual(w.weeks[0], { from: '2026-12-21', to: '2026-12-27' })
  const of = (id) => { const p = w.people.find((x) => x.id === id); return [p.weeks, p.undated, p.tasks] }
  assert.deepEqual(of('ana'), [[5, 5, 0], 0, 2]) // 8 over the 8 days left, and 2 that are late
  assert.deepEqual(of('bo'), [[1, 0, 0], 5, 2])
  assert.deepEqual(of(null), [[0, 0, 3], 0, 1])
  assert.deepEqual([w.unit, w.most], ['points', 5])
})

test('how sprints went', () => {
  const d = board()
  const start = addDays(dayOf(), -2)
  const s = addSprint(d, { name: 'S1', start, end: addDays(start, 4) })
  startSprint(d, s)
  const [a] = [3, 2].map((estimate, i) => addCard(d, first(d), `T${i}`, { fields: { sprint: s, estimate } }))
  updateCard(d, a, { done: true })
  const b = burndown(d, { id: s, start, end: addDays(start, 4) })
  assert.deepEqual([b.unit, b.total, b.days.map((x) => x.left)], ['points', 5, [5, 5, 2, null, null]])
  assert.equal(b.days.at(-1).ideal, 0)
  completeSprint(d, s)
  assert.deepEqual(velocity(d), { unit: 'points', sprints: [{ name: 'S1', planned: 5, finished: 3 }], usual: 3 })
  assert.equal(sprintCards(d, null).length, 1)
  const p = pace(d)
  assert.deepEqual([p.weeks.at(-1).added, p.weeks.at(-1).finished, Math.round(p.days)], [2, 1, 0])
})
