// Automations: what sets them off, what they do, once for each thing, and
// when they stop.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import * as Y from 'yjs'
import { Drive } from '@commonplace/drive'
import { docsApps } from '@commonplace/docs'
import { sheetsApp } from '@commonplace/sheets'
import { tablesApp } from '@commonplace/tables'
import { addRecord, addField, optionsFrom, readRecords, readTables, readFields, setCell, updateField } from '@commonplace/tables/model'
import { taskApp } from '@commonplace/tasks'
import { allCards, readLists, updateCard, addCard } from '@commonplace/tasks/model'
import { change } from '@commonplace/tasks/where'
import { projectsApp } from '@commonplace/projects'
import { formsApp } from '@commonplace/forms'
import { addQuestion, readQuestions, updateQuestion } from '@commonplace/forms/model'
import { answerUpdate } from '@commonplace/forms/responses'
import { reader, text } from '@commonplace/tables/values'
import { formServices } from '../apps/desktop/src/forms.js'
import { formTable } from '../apps/desktop/src/form-table.js'
import { Automations, lastDue } from '../apps/desktop/src/automations.js'
import { linkServices } from '../apps/desktop/src/links.js'

async function setUp (t) {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cp-auto-'))
  const drive = new Drive({ dataDir, apps: [...docsApps, sheetsApp, tablesApp, taskApp, projectsApp, formsApp], transport: false, lan: false })
  drive.setProfile({ name: 'Ada' })
  await drive.start()
  t.after(() => drive.stop())
  const clock = { at: new Date(2027, 3, 14, 10, 0).getTime() } // a Wednesday
  const told = []
  const forms = formServices(drive)
  const open = () => new Automations({ drive, answers: (id) => forms.responses(id), links: linkServices(drive), tell: (x) => told.push(x), now: () => clock.at })
  const auto = open()
  t.after(() => auto.destroy())
  // Time passes, and they look twice: once to see it, once when it's been still.
  const later = async (a = auto) => { await a.check(); clock.at += 11e3; await a.check() }

  const deals = await drive.create('table', 'Deals')
  const { ydoc } = drive.getDoc(deals)
  const table = readTables(ydoc)[0].id
  for (const { id } of readRecords(ydoc, table)) ydoc.getMap('tables').get(table).get('records').delete(id)
  const name = readFields(ydoc, table)[0].id
  const stage = addField(ydoc, table, { name: 'Stage', type: 'choice' })
  const [talks, won] = optionsFrom(['Talks', 'Won'])
  updateField(ydoc, table, stage, { options: [talks, won] })
  const owner = addField(ydoc, table, { name: 'Next step', type: 'text' })
  const add = (n, s = talks) => { let id; ydoc.transact(() => { id = addRecord(ydoc, table, { [name]: n, [stage]: s.id }) }, 'local'); return id }
  const set = (id, f, v) => ydoc.transact(() => setCell(ydoc, table, id, f, v), 'local')
  const project = await drive.createProject('Sales')
  const tasks = () => allCards(drive.workOf(project)).map((c) => c.title)
  const whenWon = { type: 'record', docId: deals, tableId: table, test: { field: stage, op: 'is', value: won.id } }
  return { drive, forms, auto, open, clock, told, later, deals, ydoc, table, name, stage, owner, talks, won, add, set, project, tasks, whenWon, dataDir }
}

test('a record that comes to match does it once, with its own words', async (t) => {
  const { drive, auto, open, clock, later, add, set, stage, won, talks, project, tasks, whenWon, owner, ydoc, table } = await setUp(t)
  add('Old mill', won)
  const quay = add('North Quay')
  assert.deepEqual(auto.preview({ when: whenWon, then: [{ do: 'task', docId: project, title: 'Send {{Name}} the contract' }] }), { n: 1, next: null, example: ['Add the task “Send Old mill the contract” to Sales'] })
  const id = auto.save({ when: whenWon, then: [{ do: 'task', docId: project, title: 'Send {{name}} the contract', dueIn: 2 }, { do: 'set', field: owner, value: 'Contract, {{Nobody}}' }] })
  assert.match(auto.list()[0].says, /^When Stage is Won in .*Deals.*: add the task “Send \{\{name\}\} the contract” to Sales; set Next step to Contract/)
  await later()
  assert.deepEqual(tasks(), [], 'not for what matched already')

  set(quay, stage, won.id)
  await auto.check()
  assert.deepEqual(tasks(), [], 'not until it’s been left alone')
  await later()
  assert.deepEqual(tasks(), ['Send North Quay the contract'])
  assert.equal(allCards(drive.workOf(project))[0].due, '2027-04-16')
  assert.equal(readRecords(ydoc, table).find((r) => r.id === quay)[owner], 'Contract, {{Nobody}}')
  set(quay, stage, talks.id); await later()
  set(quay, stage, won.id); await later()
  assert.equal(tasks().length, 1, 'once for each record')

  // What happened while commonplace was closed is caught up on.
  auto.destroy()
  const mill = add('Water tower', won)
  const again = open()
  t.after(() => again.destroy())
  clock.at += 864e5
  await later(again)
  assert.deepEqual(tasks().sort(), ['Send North Quay the contract', 'Send Water tower the contract'])
  assert.equal(again.list()[0].id, id)
  assert.equal(again.list()[0].log.length, 4)
  assert.ok(mill)

  // Off, then on: what happened between is left alone.
  again.turn(id, false)
  add('Lighthouse', won); await later(again)
  again.turn(id, true); await later(again)
  assert.equal(tasks().length, 2)
  // Changed to do something else, it doesn't start over.
  again.save({ id, when: whenWon, then: [{ do: 'task', docId: project, title: 'Ring {{Name}}' }] })
  await later(again)
  assert.equal(tasks().length, 2)
})

test('tasks, new files, approvals and the clock', async (t) => {
  const { drive, auto, clock, told, later, project, tasks, deals, table, name, owner, ydoc } = await setUp(t)
  const team = drive.createFolder('Team')
  auto.save({ when: { type: 'task', docId: project, is: 'done' }, then: [{ do: 'record', docId: deals, tableId: table, values: { [name]: 'After {{Task}}', [owner]: '{{Who}}' } }] })
  auto.save({ when: { type: 'file', folderId: team }, then: [{ do: 'tell', text: '{{File}} is new' }] })
  auto.save({ when: { type: 'approved', folderId: team }, then: [{ do: 'task', docId: null, title: 'Send out {{File}}' }] })
  auto.save({ when: { type: 'time', every: 'week', on: 1, at: '09:00' }, then: [{ do: 'page', folderId: team, title: 'Update, {{Date}}', template: drive.templates.forKind('update') }] })

  const board = drive.workOf(project)
  let card
  change(board, () => { card = addCard(board, readLists(board)[0].id, 'Paint the hull') }, 'local')
  await later()
  change(board, () => updateCard(board, card, { done: true }), 'local')
  await new Promise((resolve) => setTimeout(resolve, 300))
  await later()
  assert.ok(readRecords(ydoc, table).some((r) => r[name] === 'After Paint the hull'))

  const plan = await drive.create('markdown', 'Plan', { folderId: team })
  await new Promise((resolve) => setTimeout(resolve, 200))
  await later()
  assert.deepEqual(told.map((x) => x.text), ['Plan is new'])
  const ask = drive.askSignoff(plan, { kind: 'approve', people: [drive.identity.userId] })
  await later()
  assert.equal(allCards(drive.workOf(null)).length, 0)
  drive.answerSignoff(plan, ask, { yes: true })
  await new Promise((resolve) => setTimeout(resolve, 200))
  await later()
  assert.deepEqual(allCards(drive.workOf(null)).map((c) => c.title), ['Send out Plan'])

  const updates = () => drive.list().filter((f) => f.folderId === team && /^Update,/.test(f.title))
  assert.equal(updates().length, 0)
  clock.at = new Date(2027, 3, 26, 14, 0).getTime() // closed over two Mondays
  await later()
  assert.equal(updates().length, 1, 'once, however many were missed')
  await new Promise((resolve) => setTimeout(resolve, 200))
  await later()
  assert.equal(told.length, 1, 'what automations make doesn’t set off others')
  assert.deepEqual(tasks(), ['Paint the hull'])
})

test('one that can’t do its work stops and says why, then goes on; so does one that runs away', async (t) => {
  const { drive, auto, told, later, add, won, project, tasks, whenWon, owner, ydoc, table } = await setUp(t)
  const other = await drive.create('table', 'Orders')
  const o = drive.getDoc(other).ydoc
  const orders = readTables(o)[0].id
  const amount = addField(o, orders, { name: 'Amount', type: 'number' })
  const first = readFields(o, orders)[0].id
  const id = auto.save({ when: whenWon, then: [{ do: 'task', docId: project, title: 'Ring {{Name}}' }, { do: 'record', docId: other, tableId: orders, values: { [first]: '{{Name}}', [amount]: '{{Next step}}' } }] })
  add('Mill', won)
  ydoc.transact(() => setCell(ydoc, table, readRecords(ydoc, table).at(-1).id, owner, 'lots'), 'local')
  await later()
  assert.equal(auto.list()[0].on, false)
  assert.match(auto.list()[0].problem, /“lots” doesn’t fit “Amount”/)
  assert.match(told[0].text, /turned off/)
  ydoc.transact(() => setCell(ydoc, table, readRecords(ydoc, table).at(-1).id, owner, '40'), 'local')
  auto.turn(id, true)
  await later()
  assert.ok(readRecords(o, orders).some((r) => r[amount] === 40))
  assert.deepEqual(tasks(), ['Ring Mill'], 'what it had done isn’t done again')

  for (let i = 0; i < 70; i++) add(`Deal ${i}`, won)
  await later()
  assert.match(auto.list()[0].problem, /60 times in an hour/)
  assert.ok(tasks().length <= 60)
  auto.turn(id, true)
  await later()
  assert.equal(tasks().length, 71)
  auto.remove(id)
  assert.throws(() => auto.save({ when: { type: 'time', every: 'month', on: 31, at: '09:00' }, then: [{ do: 'tell', text: 'x' }] }), /1 to 28/)
  assert.throws(() => auto.save({ when: { type: 'file', folderId: 'x' }, then: [{ do: 'set', field: owner, value: 'x' }] }), /watches a table/)
})

test('when the clock ones are due', () => {
  const at = (...a) => new Date(2027, 3, ...a)
  assert.equal(lastDue({ every: 'day', at: '09:00' }, at(14, 8)), at(13, 9).getTime())
  assert.equal(lastDue({ every: 'weekday', at: '09:00' }, at(18, 12)), at(16, 9).getTime())
  assert.equal(lastDue({ every: 'week', on: 1, at: '09:00' }, at(14, 8)), at(12, 9).getTime())
  assert.equal(lastDue({ every: 'month', on: 28, at: '09:00' }, at(14, 8)), new Date(2027, 2, 28, 9).getTime())
})

test('a form’s answers fill a table: those there are, and new ones as they come', async (t) => {
  const { drive, forms, auto, later } = await setUp(t)
  const form = await drive.create('form', 'Lunch')
  const { ydoc } = drive.getDoc(form)
  const [name] = readQuestions(ydoc)
  const dish = addQuestion(ydoc, { type: 'choice', title: 'What would {you} like?' })
  updateQuestion(ydoc, dish, { options: ['Soup', 'Pie'] })
  const sides = addQuestion(ydoc, { type: 'checkboxes', title: 'And with it' })
  updateQuestion(ydoc, sides, { options: ['Bread', 'Salad'] })
  const many = addQuestion(ydoc, { type: 'scale', title: 'How hungry?' })
  forms.setup(form)
  // (As one arrives from someone who can only answer.)
  Y.applyUpdate(ydoc, answerUpdate(ydoc, drive.identity, { [name.id]: 'Ada', [dish]: 'Pie', [sides]: ['Bread', 'Salad'], [many]: 4 }), 'response')

  const { docId, made, mine } = await formTable(drive, auto, form)
  assert.ok(made && !mine)
  await later()
  const rows = () => { const r = reader(drive.getDoc(docId).ydoc); const [tb] = r.tables; return r.records(tb.id).map((rec) => tb.fields.map((f) => text(f, r.value(tb.id, rec, f), { plain: true }))) }
  assert.deepEqual(reader(drive.getDoc(docId).ydoc).tables[0].fields.map((f) => [f.name, f.type]), [['Respondent', 'text'], ['Submitted', 'date'], ['Your name', 'text'], ['What would you like?', 'choice'], ['And with it', 'choices'], ['How hungry?', 'number']])
  assert.equal(rows().length, 1)
  assert.deepEqual(rows()[0].slice(2), ['Ada', 'Pie', 'Bread, Salad', '4'])
  await later()
  assert.equal(rows().length, 1, 'once each')
  assert.deepEqual(await formTable(drive, auto, form), { docId, made: false }, 'the same table, asked again')

  // In a folder others can see, the answers aren't put where they'd be read.
  const folder = await drive.createSharedFolder('Team')
  const open = await drive.create('form', 'Reviews', { folderId: folder })
  const theirs = await formTable(drive, auto, open)
  assert.ok(theirs.mine)
  assert.equal(drive.describe(theirs.docId).folderId || null, null)
})
