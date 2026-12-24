// Tasks as files: moving anywhere with everything on them, the inbox, what
// people say, two people at once, and as text on disk.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import * as Y from 'yjs'
import createTestnet from 'hyperdht/testnet.js'
import DHT from 'hyperdht'
import { Drive } from '@commonplace/drive'
import { taskApp } from '@commonplace/tasks'
import { projectsApp } from '@commonplace/projects'
import { addCard, updateCard, readCard, readLists, allCards, deleteCard } from '@commonplace/tasks/model'
import { NOTHING, matches } from '@commonplace/tasks/views'
import { addSprint, moveToSprint, startSprint } from '@commonplace/tasks/issues'
import { addSteps, stepsOf } from '@commonplace/tasks/parts'
import { readTask, writeTask, readText, writeText } from '@commonplace/tasks/file'
import { cardsDoc, idFrom } from '@commonplace/tasks/where'
import { initContainer } from '@commonplace/core/container'

const APPS = [taskApp, projectsApp]
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'cp-task-'))
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
async function until (fn, what, ms = 40000) {
  const end = Date.now() + ms
  while (Date.now() < end) { if (await fn()) return; await sleep(30) }
  throw new Error(`timed out waiting for ${what}`)
}
const alone = async (t, dataDir = tmp()) => {
  const d = new Drive({ dataDir, apps: APPS, transport: false, lan: false })
  d.setProfile({ name: 'Maya' })
  await d.start()
  t.after(() => d.stop())
  return d
}
const uid = (d) => d.identity.userId
const add = (d, board, title, patch = {}) => { const y = d.workOf(board); const id = addCard(y, readLists(y)[0].id, title); updateCard(y, id, patch); return id }
const titles = (d, board) => allCards(d.workOf(board)).map((c) => c.title).sort()

test('a project’s tasks are files in its folder, gathered again when the app starts', async (t) => {
  const dir = tmp()
  const d = new Drive({ dataDir: dir, apps: APPS, transport: false, lan: false })
  await d.start()
  const p = await d.createProject('Launch')
  const id = add(d, p, 'Write copy', { due: '2027-01-05', notes: 'Short' })
  const e = d.files.get(id)
  assert.deepEqual([e.type, e.title, e.folderId, d.projectAround(id).docId], ['task', 'Write copy', d.folderOfProject(p), p])
  assert.ok(!d.getDoc(p).ydoc.getMap('cards').size, 'none in the project’s own file')
  assert.deepEqual([d.list().map((f) => f.type).sort(), d.list().find((f) => f.type === 'task').folderId], [['project', 'task'], d.folderOfProject(p)], 'and it’s in the Drive like any file')
  // Taken off, and back.
  deleteCard(d.workOf(p), id)
  assert.ok(d.files.get(id).trashedAt && !d.projectAround(id))
  d.untrash(id)
  d.moveFile(id, d.folderOfProject(p))
  assert.deepEqual(titles(d, p), ['Write copy'])
  await d.stop()
  const again = await alone(t, dir)
  assert.deepEqual([again.project(p).tasks.total, readCard(again.workOf(p), id).due], [1, '2027-01-05'])
})

test('moving a task: to another project, the inbox and out of a folder, with what’s on it', async (t) => {
  const d = await alone(t)
  const [site, print, folder] = [await d.createProject('New site'), await d.createProject('Print'), d.createFolder('Odds and ends')]
  const y = d.workOf(site)
  const id = add(d, site, 'A sign', { notes: 'A metre wide' })
  const part = add(d, site, 'Measure the window', { parent: id })
  addSteps(y, id, ['Draw it'])
  moveToSprint(y, id, addSprint(y))
  updateCard(y, id, { list: readLists(y)[1].id })
  d.sayOnTask(id, 'Blue, please')
  add(d, print, 'Order paper')
  assert.equal(d.moveTask(id, print), id)
  const c = readCard(d.workOf(print), id)
  assert.deepEqual([c.notes, stepsOf(c)[0].text, c.was, c.num, c.sprint, d.taskStory(id).find((x) => x.text).text], ['A metre wide', 'Draw it', ['NS-1'], 2, null, 'Blue, please'])
  assert.equal(readLists(d.workOf(print)).find((l) => l.id === c.list).name, 'Doing', 'the list of the same name')
  assert.equal(readCard(d.workOf(print), part).parent, id, 'the tasks in it come too')
  assert.deepEqual([titles(d, site), titles(d, print)], [[], ['A sign', 'Measure the window', 'Order paper']])
  d.moveTask(id, null)
  assert.deepEqual([d.myWork().inbox.open.map((x) => x.title).sort(), titles(d, print), readCard(d.workOf(null), id).was], [['A sign', 'Measure the window'], ['Order paper'], ['NS-1', 'PRI-2']])
  // In a folder it's a file like any other; dragged into a project's, or a
  // folder in one, it's one of the project's tasks.
  const loose = await d.create('task', 'Ring Ana', { folderId: folder, build: (doc) => writeTask(doc, { title: 'Ring Ana', due: '2027-02-01', created: 1 }) })
  const sub = d.createFolder('Calls', d.folderOfProject(site))
  d.moveFile(loose, sub)
  assert.deepEqual([titles(d, site), readCard(d.workOf(site), loose).due, readCard(d.workOf(site), loose).num, d.files.get(loose).folderId], [['Ring Ana'], '2027-02-01', 1, sub])
  d.moveFile(loose, d.folderOfProject(print))
  assert.deepEqual([titles(d, site), titles(d, print), readCard(d.workOf(print), loose).was], [[], ['Order paper', 'Ring Ana'], ['NS-1']])
  d.moveFile(loose, d.folderOfProject(site))
  assert.throws(() => d.moveTask(id, folder), /Choose a project/)
  const jotted = d.jot('Buy stamps', { due: '2027-01-02' })
  assert.deepEqual(d.myWork().inbox.open.find((x) => x.id === jotted).due, '2027-01-02')

  // An ordinary folder again: its tasks stay in it, as files.
  const was = d.folderOfProject(site)
  d.stopProject(was)
  assert.deepEqual(d.list().filter((f) => f.folderId === was).map((f) => [f.type, f.title]), [['task', 'Ring Ana']])
})

test('two people on one board: tasks, changes and words reach each other, and a viewer changes nothing', async (t) => {
  const testnet = await createTestnet(4)
  const open = async (name) => { const d = new Drive({ dataDir: tmp(), apps: APPS, lan: false, swarm: { dht: new DHT({ bootstrap: testnet.bootstrap, host: '127.0.0.1' }), refreshMs: 500 } }); d.setProfile({ name }); await d.start(); return d }
  const [maya, lee, ana] = [await open('Maya'), await open('Lee'), await open('Ana')]
  t.after(async () => { for (const d of [maya, lee, ana]) await d.stop(); await testnet.destroy() })
  const folder = await maya.createSharedFolder('Launch')
  const p = await maya.makeProject(folder)
  const ids = Array.from({ length: 40 }, (_, i) => add(maya, p, `Task ${i}`))
  await lee.join(maya.invite(folder, 'editor'))
  await ana.join(maya.invite(folder, 'commenter'))
  await until(() => [lee, ana].every((d) => d.projectIn(folder) && titles(d, p).length === 40), 'forty tasks to reach both, without anyone having to agree')
  assert.ok(![...lee.files.values()].some((e) => e.held))
  assert.ok(!lee.activity.list().some((i) => i.count > 1), 'nor forty pieces of news')

  // Heard on a board that's open, both ways.
  const seen = []
  lee.on('cards', (id, update, origin) => { if (origin !== 'renderer') seen.push(id) })
  updateCard(maya.workOf(p), ids[0], { title: 'Renamed' })
  updateCard(lee.workOf(p), ids[0], { due: '2027-03-01' })
  await until(() => [maya, lee].every((d) => { const c = readCard(d.workOf(p), ids[0]); return c.title === 'Renamed' && c.due === '2027-03-01' }), 'both changes to one task')
  updateCard(lee.workOf(p), ids[4], { done: true })
  await until(() => maya.changedSince(p, 1).find((x) => x.docId === ids[4])?.by === 'Lee' && maya.describe(ids[4]).lastChangedBy === 'Lee', 'Maya to see who did')
  assert.ok(seen.includes(p))
  // Only opening one isn't a change to it.
  lee.touchPerson(ids[7])
  await until(() => maya.getDoc(ids[7]).ydoc.getMap('people').has(uid(lee)), 'Maya to have Lee’s name')
  assert.ok(!maya.changedSince(p, 1).some((x) => x.docId === ids[7]))

  ana.sayOnTask(ids[1], 'Is this right, @Maya?')
  await until(() => maya.taskStory(ids[1]).filter((x) => x.text).length === 1 && readCard(maya.workOf(p), ids[1]).talk === 1, 'a commenter’s words')
  await until(() => maya.activity.list().some((i) => i.kind === 'mention'), 'Maya to be told')
  updateCard(ana.workOf(p), ids[1], { title: 'Mine now' })
  await until(() => readCard(ana.workOf(p), ids[1]).title === 'Task 1', 'her change to be undone here')

  // One finished on two computers comes round once.
  updateCard(maya.workOf(p), ids[2], { repeat: { every: 1, unit: 'week' }, due: '2027-01-04' })
  await until(() => readCard(lee.workOf(p), ids[2]).repeat, 'the repeat')
  updateCard(maya.workOf(p), ids[2], { done: true })
  updateCard(lee.workOf(p), ids[2], { done: true })
  await sleep(1500)
  for (const d of [maya, lee]) assert.equal(allCards(d.workOf(p)).filter((c) => c.title === 'Task 2').length, 2)

  // Moved out to where Lee isn't: gone for him.
  const own = await maya.createProject('Private')
  maya.moveTask(ids[3], own)
  await until(() => !titles(lee, p).includes('Task 3'), 'it to leave Lee’s board')
})

test('an epic moves with its tasks', async (t) => {
  const d = await alone(t)
  const [site, print] = [await d.createProject('New site'), await d.createProject('Print')]
  const epic = add(d, site, 'Signs', { type: 'epic' })
  const one = add(d, site, 'Draw', { epic })
  add(d, site, 'Something else')
  d.moveTask(epic, print)
  assert.deepEqual([titles(d, site), titles(d, print), readCard(d.workOf(print), one).epic], [['Something else'], ['Draw', 'Signs'], epic])
  d.moveTask(one, site)
  assert.equal(readCard(d.workOf(site), one).epic, null, 'one on its own leaves its epic')
})

test('views: across every project, and what changes from there', async (t) => {
  const d = await alone(t)
  const [site, print, list] = [await d.createProject('New site'), await d.createProject('Print'), await d.createProject('List')]
  const late = add(d, site, 'Copy', { due: '2026-01-05', priority: 'highest', assignee: uid(d) })
  add(d, print, 'Paper', { due: '2099-01-05', priority: 'high', labels: ['Ink'] })
  add(d, list, 'Milk')
  d.jot('Stamps')
  const s = addSprint(d.workOf(site))
  startSprint(d.workOf(site), s)
  moveToSprint(d.workOf(site), late, s)
  const see = (only) => { const { cards } = d.everything(); return cards.filter((c) => matches(c, { ...NOTHING, ...only }, { me: uid(d), key: (x) => x.key, finished: (x) => x.finished, running: (x) => x.running })).map((c) => c.title).sort() }
  assert.deepEqual(see({}), ['Copy', 'Milk', 'Paper', 'Stamps'])
  assert.deepEqual([see({ priority: 'urgent' }), see({ due: 'late' }), see({ due: 'none' }), see({ person: 'me' }), see({ person: 'nobody' }), see({ sprint: 'now' }), see({ label: 'ink' }), see({ place: print }), see({ text: 'ns-1' })], [['Copy', 'Paper'], ['Copy'], ['Milk', 'Stamps'], ['Copy', 'Stamps'], ['Milk', 'Paper'], ['Copy'], ['Paper'], ['Paper'], ['Copy']])
  d.changeTask(site, late, { listName: 'done' })
  assert.deepEqual([see({ state: 'done' }), see({ due: 'late' })], [['Copy'], []])
  assert.throws(() => d.changeTask(site, late, { listName: 'Review' }), /New site has no list called/)

  const id = d.setMyView({ name: ' Urgent  ones ', only: { priority: 'urgent', nonsense: 'x', text: 3 }, layout: 'table' })
  assert.deepEqual(d.myViews().map((v) => [v.name, v.only.priority, v.only.text, v.only.nonsense, v.layout]), [['Urgent ones', 'urgent', '', undefined, 'table']])
  assert.throws(() => d.setMyView({ name: ' ' }), /name/)
  d.setMyView({ id, name: 'Now', only: {} })
  assert.equal(d.myViews().length, 1)
  d.dropMyView(id)
  assert.equal(d.myViews().length, 0)
})

test('the window’s board: its changes are written into the files', async (t) => {
  const d = await alone(t)
  const p = await d.createProject('Launch')
  const mine = new Y.Doc()
  Y.applyUpdate(mine, d.cardsState(p), 'main')
  mine.on('update', (u, origin) => { if (origin !== 'main') d.applyCards(p, u) })
  const card = new Y.Map()
  const id = 'ab'.repeat(16)
  mine.transact(() => { mine.getMap('cards').set(id, card); for (const [k, v] of Object.entries({ title: 'From here', list: readLists(d.workOf(p))[0].id, pos: 1, done: false, created: 1 })) card.set(k, v) })
  assert.equal(d.files.get(id).title, 'From here')
  card.set('done', true)
  assert.equal(readTask(d.getDoc(id).ydoc).done, true)
  assert.notEqual(cardsDoc(d.workOf(p)), d.getDoc(p).ydoc)
  assert.equal(idFrom('a b'), idFrom('a b'))
  assert.match(idFrom('x'), /^[0-9a-f]{32}$/)
})

test('a task as text: read, changed and read back', () => {
  const y = new Y.Doc()
  initContainer(y, { type: 'task', title: 'A sign', owner: { userId: 'u', name: 'U' }, schemaVersion: 1 })
  writeText(y, '---\ndone: no\ndue: 2027-01-05\npriority: high\npoints: 3\nlabels: web, press\n---\n\n# A big sign\n\n- [x] Draw it\n- [ ] Print it\n\nA metre wide.\n\n- not a step\n')
  const t = readTask(y)
  assert.deepEqual([t.title, t.due, t.priority, t.estimate, t.labels, t.notes, stepsOf(t).map((s) => [s.text, s.done])], ['A big sign', '2027-01-05', 'high', 3, ['web', 'press'], 'A metre wide.\n\n- not a step', [['Draw it', true], ['Print it', false]]])
  const text = readText(y)
  writeText(y, text)
  assert.equal(readText(y), text, 'the same text says the same')
  const ids = stepsOf(readTask(y)).map((s) => s.id)
  y.getMap('task').set('sprint', 's1')
  writeText(y, text.replace('- [ ] Print it', '- [x] Print it').replace('done: no', 'done: yes'))
  const after = readTask(y)
  assert.deepEqual([stepsOf(after).map((s) => s.id), after.done, Boolean(after.finishedAt), after.sprint], [ids, true, true, 's1'], 'what the text doesn’t say stays')
})

test('one change in a big project is one task’s work', async (t) => {
  const d = await alone(t)
  const p = await d.createProject('Big')
  const ids = Array.from({ length: 300 }, (_, i) => add(d, p, `Task ${i}`))
  d._workIn(p)
  let looked = 0
  const look = d._look.bind(d)
  d._look = (id) => { looked++; return look(id) }
  let kept = 0
  d._gather(p).cards.on('update', () => kept++)
  updateCard(d.workOf(p), ids[7], { due: '2027-01-05' })
  d._workIn(p)
  await sleep(100)
  assert.ok(looked < 10, `looked at ${looked} files`)
  assert.ok(kept < 5, `the board changed ${kept} times`)
})

test('a project kept as real files: a task is Markdown an AI can change, or make', async (t) => {
  const d = await alone(t)
  const p = await d.createProject('Launch')
  const id = add(d, p, 'Write copy', { notes: 'Short' })
  const root = path.join(tmp(), 'Drive')
  await d.openFolder(null, root)
  const file = path.join(root, 'Launch', 'Write copy.task.md')
  assert.match(fs.readFileSync(file, 'utf8'), /^---\ndone: no\n---\n\n# Write copy\n\nShort\n/)
  fs.writeFileSync(file, fs.readFileSync(file, 'utf8').replace('done: no', 'done: yes\nlabels: words').replace('Short', '- [ ] Ask Lee\n\nShort and warm'))
  await d.openFolders.sync(d.indexId)
  const c = readCard(d.workOf(p), id)
  assert.deepEqual([c.done, c.labels, c.notes, stepsOf(c)[0].text], [true, ['words'], 'Short and warm', 'Ask Lee'])
  fs.writeFileSync(path.join(root, 'Launch', 'From a script.task.md'), '---\ndue: 2027-02-03\n---\n\n# From a script\n')
  await d.openFolders.sync(d.indexId)
  await d.openFolders.sync(d.indexId)
  assert.deepEqual(allCards(d.workOf(p)).filter((x) => x.due === '2027-02-03').map((x) => x.title), ['From a script'])
})
