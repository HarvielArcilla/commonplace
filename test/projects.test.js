// Projects, tags, my work and the summary, in the Drive.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import * as Y from 'yjs'
import createTestnet from 'hyperdht/testnet.js'
import DHT from 'hyperdht'
import { Drive } from '@commonplace/drive'
import { docsApp, CONTENT_FIELD } from '@commonplace/docs'
import { tasksApp, taskApp } from '@commonplace/tasks'
import { projectsApp } from '@commonplace/projects'
import { setPlan, readProject, link, keyFor, initProject } from '@commonplace/projects/model'
import { addCard, updateCard, moveCard, readLists, readCard, allCards } from '@commonplace/tasks/model'
import { dayOf } from '../packages/drive/src/parts/summary.js'

const APPS = [docsApp, tasksApp, taskApp, projectsApp]
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'cp-proj-'))
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
async function until (fn, what, ms = 40000) {
  const end = Date.now() + ms
  while (Date.now() < end) { if (await fn()) return; await sleep(50) }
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
// (A project's or a list's, with its tasks where they're looked for.)
const ydoc = (d, id) => (['project', 'tasks'].includes(d.files.get(id)?.type) ? d.workOf(id) : d.getDoc(id).ydoc)
const card = (d, board, title, patch = {}) => { const id = addCard(ydoc(d, board), readLists(ydoc(d, board))[0].id, title); updateCard(ydoc(d, board), id, patch); return id }

test('a project gathers its boards and files, and a file knows what it’s part of', async (t) => {
  const d = await alone(t)
  const project = await d.create('project', 'Launch')
  const [one, two] = [await d.create('tasks', 'Site'), await d.create('tasks', 'Press')]
  const brief = await d.create('docs', 'Brief')
  d.linkToProject(project, [one, two, brief, project, 'f'.repeat(32)])
  assert.equal(d.project(project).links.length, 3, 'not itself, nor something I don’t have')
  assert.deepEqual(d.describe(brief).projects, [{ id: project, title: 'Launch', linked: true }])

  const late = card(d, one, 'Write copy', { due: '2027-01-05', assignee: uid(d) })
  card(d, two, 'Call the paper', { due: '2027-01-02' })
  card(d, two, 'Someday', { assignee: uid(d) })
  let p = d.project(project)
  assert.deepEqual([p.tasks.total, p.tasks.done], [3, 0])
  assert.deepEqual(p.tasks.open.map((x) => x.title), ['Call the paper', 'Write copy', 'Someday'], 'soonest first, across boards')
  assert.deepEqual(d.myWork().open.map((x) => [x.title, x.boardTitle, x.projects[0].title]), [['Write copy', 'Site', 'Launch'], ['Someday', 'Press', 'Launch']])

  updateCard(ydoc(d, one), late, { done: true })
  p = d.project(project)
  assert.deepEqual([p.tasks.done, p.tasks.finished[0].title], [1, 'Write copy'])
  assert.equal(d.myWork().finished.length, 1)

  // Done, with its date; and going again.
  setPlan(ydoc(d, project), { status: 'done', due: 'soon' })
  assert.ok(d.project(project).doneAt > 0 && d.project(project).due === null)
  assert.equal(d.describe(project).project.status, 'done')
  setPlan(ydoc(d, project), { status: 'active' })
  assert.equal(d.project(project).doneAt, null)

  d.unlinkFromProject(project, brief)
  assert.deepEqual(d.describe(brief).projects, [])
  d.trash(project)
  assert.deepEqual(d.describe(one).projects, [], 'nothing is part of a project in the trash')
})

test('a folder with a project’s file in it is the project, down to the next one', async (t) => {
  const d = await alone(t)
  const project = await d.createProject('Spring launch')
  const folder = d.folderOfProject(project)
  assert.deepEqual([d.folders.get(folder).name, d.listFolders()[0].project, d.describe(project).project.folderId], ['Spring launch', project, folder])
  const sub = d.createFolder('Drafts', folder)
  const brief = await d.create('docs', 'Brief', { folderId: sub })
  const list = await d.create('tasks', 'Press', { folderId: folder })
  const out = await d.create('docs', 'Elsewhere')
  assert.deepEqual(d.describe(brief).projects, [{ id: project, title: 'Spring launch', linked: false }], 'in it, folders inside and all')
  assert.deepEqual([d.describe(out).projects, d.describe(project).projects], [[], []])

  // Its own tasks and its lists' are one amount of work.
  card(d, project, 'Write copy', { assignee: uid(d) })
  updateCard(ydoc(d, list), card(d, list, 'Call the paper'), { done: true })
  const p = d.project(project)
  assert.deepEqual([p.tasks.total, p.tasks.done, p.files.count, p.tasks.open[0].key, p.tasks.boards.map((b) => b.own)], [2, 1, 2, 'SL-1', [true, false]])
  assert.deepEqual(d.myWork().open.map((x) => [x.title, x.boardTitle]), [['Write copy', 'Spring launch']])

  // A project inside it keeps what's its own.
  const inner = await d.makeProject(sub)
  assert.deepEqual(d.describe(brief).projects.map((x) => x.title), ['Drafts'])
  assert.deepEqual([d.project(project).projects.map((x) => x.title), d.project(project).files.count, d.project(inner).around.title], [['Drafts'], 1, 'Spring launch'])
  await assert.rejects(d.makeProject(sub), /already/)

  // One name for both, whichever's renamed.
  d.renameFolder(folder, 'Summer launch')
  assert.equal(d.files.get(project).title, 'Summer launch')
  ydoc(d, project).transact(() => ydoc(d, project).getMap('meta').set('title', 'Autumn launch'), 'renderer')
  await until(() => d.folders.get(folder).name === 'Autumn launch', 'the folder to be renamed')

  d.stopProject(sub)
  assert.deepEqual([d.describe(brief).projects.map((x) => x.title), Boolean(d.files.get(inner).trashedAt), d.folders.has(sub)], [['Autumn launch'], true, true])
})

test('two project files in one folder: the older counts, and the other’s work can come into it', async (t) => {
  const d = await alone(t)
  const first = await d.createProject('Launch')
  const folder = d.folderOfProject(first)
  await sleep(5)
  const second = await d.create('project', 'Launch too', { folderId: folder })
  assert.deepEqual([d.projectIn(folder).docId, d.folderOfProject(second), d.project(first).twins.map((x) => x.docId)], [first, null, [second]])
  card(d, first, 'One')
  const epic = card(d, second, 'Big', { type: 'epic' })
  card(d, second, 'Two', { epic })
  setPlan(ydoc(d, second), { goal: 'Sell out' })
  assert.equal(d.project(first).tasks.total, 2, 'its tasks are in the folder, so they’re the project’s already')
  d.mergeWork(first, second)
  const cards = allCards(ydoc(d, first))
  assert.equal(cards.find((c) => c.title === 'One').num, 1)
  assert.deepEqual(cards.map((c) => c.num).sort(), [1, 2, 3], 'the ones that came are numbered after')
  assert.equal(cards.find((c) => c.title === 'Two').epic, epic)
  assert.equal(readLists(ydoc(d, first)).length, 3, 'lists of the same name are one')
  assert.ok(cards.every((c) => readLists(ydoc(d, first)).some((l) => l.id === c.list)), 'and its tasks are in them')
  assert.deepEqual([d.project(first).goal, d.project(first).twins, Boolean(d.files.get(second).trashedAt)], ['Sell out', [], true])

  // A file in no folder is given one.
  const loose = await d.create('project', 'Loose')
  assert.equal(d.folderOfProject(loose), null)
  assert.equal(d.folderOfProject(loose), null)
  assert.equal(d.folderOfProject(loose) || d.giveFolder(loose), d.folderOfProject(loose))
  assert.deepEqual(['Spring launch', 'Website', '2027 plan', 'Émile'].map(keyFor), ['SL', 'WEB', 'P', 'EMI'])
})

test('when a task was finished: ticked, or moved into the last list', async (t) => {
  const d = await alone(t)
  const board = await d.create('tasks', 'Site')
  const y = ydoc(d, board)
  const [first, , last] = readLists(y)
  const id = card(d, board, 'One')
  assert.equal(readCard(y, id).finishedAt ?? null, null)
  moveCard(y, id, last.id)
  const at = readCard(y, id).finishedAt
  assert.ok(at)
  updateCard(y, id, { done: true, title: 'Uno' })
  assert.equal(readCard(y, id).finishedAt, at, 'finished once')
  updateCard(y, id, { done: false })
  moveCard(y, id, first.id)
  assert.equal(readCard(y, id).finishedAt, null)
})

test('a project gives nobody access, and says who can’t open what', async (t) => {
  const testnet = await createTestnet(3)
  const open = async (name) => { const d = new Drive({ dataDir: tmp(), apps: APPS, lan: false, swarm: { dht: new DHT({ bootstrap: testnet.bootstrap, host: '127.0.0.1' }), refreshMs: 500 } }); d.setProfile({ name }); await d.start(); return d }
  const maya = await open('Maya')
  const lee = await open('Lee')
  t.after(async () => { await maya.stop(); await lee.stop(); await testnet.destroy() })
  const project = await maya.create('project', 'Launch')
  const secret = await maya.create('docs', 'Salaries')
  maya.setTag(secret, 'sensitive', true)
  maya.linkToProject(project, [secret])
  assert.deepEqual(maya.project(project).links[0].cannot, [], 'nobody else in it yet')
  await lee.join(maya.invite(project, 'editor'))
  await until(() => lee.project(project)?.links.length === 1 && maya.project(project).links[0].cannot[0]?.name === 'Lee', 'Lee to be in the project')
  const [seen] = lee.project(project).links
  assert.deepEqual([seen.here, seen.byName, seen.title], [false, 'Maya', undefined], 'who linked it, and not its name')
  assert.ok(!lee.files.has(secret))
  const [mine] = maya.project(project).links
  assert.deepEqual([mine.cannot, mine.manage], [[{ userId: uid(lee), name: 'Lee', given: false }], true])

  // Given the file, he has it; and tags on the file come with it, mine don't.
  maya.setTag(secret, 'Finance', true, { mine: false })
  assert.throws(() => maya.giveLinked(project, [secret], 'owner'), /role/)
  assert.deepEqual(maya.giveLinked(project, [secret]), { given: 1, not: [] })
  assert.equal(maya.project(project).links[0].cannot[0].given, true)
  await until(() => lee.project(project).links[0].given, 'Lee to be offered it')
  assert.ok(!lee.files.has(secret), 'his to take')
  await assert.rejects(maya.takeGiven(project, secret), /for you/)
  assert.equal(await lee.takeGiven(project, secret), secret)
  await until(() => lee.project(project).links[0].title === 'Salaries' && maya.project(project).links[0].cannot.length === 0, 'Lee to have it')
  await until(() => lee.describe(secret).tags.length, 'the tag')
  assert.equal(lee.describe(secret).role, 'viewer')
  assert.deepEqual(lee.describe(secret).tags, [{ name: 'Finance', mine: false }])
  assert.throws(() => lee.setTag(secret, 'finance', false), /only people who can edit/)
  assert.throws(() => lee.setTag(secret, 'Read', true, { mine: false }), /only view/)
  lee.setTag(secret, 'Read', true)
  assert.deepEqual(lee.describe(secret).tags.map((x) => x.name), ['Finance', 'Read'])
  assert.deepEqual(maya.describe(secret).tags.map((x) => x.name), ['Finance', 'sensitive'])
})

test('tags: one name whatever the capitals, renamed everywhere, kept when a file is closed', async (t) => {
  const dir = tmp()
  const d = new Drive({ dataDir: dir, apps: APPS, transport: false, lan: false })
  await d.start()
  const [a, b] = [await d.create('docs', 'A'), await d.create('docs', 'B')]
  d.setTag(a, '  #Draft ', true)
  d.setTag(a, 'draft', true, { mine: false })
  assert.deepEqual(d.describe(a).tags, [{ name: 'draft', mine: false }])
  d.setTag(b, 'DRAFT', true)
  assert.throws(() => d.setTag(b, ' # ', true), /name/)
  assert.equal(d.renameTag('draft', 'Rough'), 0)
  await d.stop()
  const again = await alone(t, dir)
  assert.deepEqual([again.describe(a).tags, again.describe(b).tags], [[{ name: 'Rough', mine: false }], [{ name: 'Rough', mine: true }]])
  again.renameTag('rough', '')
  assert.deepEqual([again.describe(a).tags, again.describe(b).tags], [[], []])
})

test('the summary: days I changed things, what takes the space, what got finished', async (t) => {
  const d = await alone(t)
  const a = await d.create('docs', 'A')
  const board = await d.create('tasks', 'Site')
  const now = Date.now()
  d.countEdit(a, now + 1000) // (the same stretch as making it)
  d.countEdit(a, now + 6 * 60e3)
  ydoc(d, a).transact(() => { const p = new Y.XmlElement('paragraph'); p.insert(0, [new Y.XmlText('x'.repeat(5000))]); ydoc(d, a).getXmlFragment(CONTENT_FIELD).push([p]) }, 'renderer')
  updateCard(ydoc(d, board), card(d, board, 'One', { assignee: uid(d) }), { done: true })
  const project = await d.create('project', 'Launch')
  d.linkToProject(project, [board])
  setPlan(ydoc(d, project), { status: 'done' })
  const s = await d.summary(now + 7 * 60e3)
  const days = s.days.filter((x) => x.day === dayOf(now) || x.day === dayOf(now + 6 * 60e3))
  assert.equal(days.flatMap((x) => x.files).filter((f) => f.id === a).reduce((n, f) => n + f.n, 0), 2)
  assert.equal(s.space.kinds[0].name, 'Markdown document')
  assert.ok(s.space.kinds[0].bytes > 5000 && s.space.used >= s.space.kinds[0].bytes)
  assert.deepEqual([s.space.others.used, s.space.today.used], [0, 0])
  assert.deepEqual(s.tasks.weeks.at(-1), { to: now + 7 * 60e3, all: 1, mine: 1 })
  assert.deepEqual(s.projects.map((p) => [p.title, p.status, p.total, p.done]), [['Launch', 'done', 1, 1]])

  // Files from before days were counted are found once, by when they were made.
  d.index.getMap('days').delete('before')
  d.files.set(a, { ...d.files.get(a), addedAt: now - 40 * 864e5 })
  const old = (await d.summary(now)).days.find((x) => x.day === dayOf(now - 40 * 864e5))
  assert.deepEqual([old.n, old.files], [1, [{ id: a, n: 1 }]])
})

test('two people link things at once, and both stay', () => {
  const [a, b] = [new Y.Doc(), new Y.Doc()]
  initProject(a, 'Launch', 1)
  link(a, ['a'.repeat(32), 'nonsense'], 'maya', 1)
  link(b, ['b'.repeat(32)], 'lee', 2)
  Y.applyUpdate(a, Y.encodeStateAsUpdate(b))
  assert.deepEqual(readProject(a).linked.map((l) => l.by), ['maya', 'lee'])
})

test('a project in a shared folder: everyone in it has it all, and stopping it is for everyone', async (t) => {
  const testnet = await createTestnet(3)
  const open = async (name) => { const d = new Drive({ dataDir: tmp(), apps: APPS, lan: false, swarm: { dht: new DHT({ bootstrap: testnet.bootstrap, host: '127.0.0.1' }), refreshMs: 500 } }); d.setProfile({ name }); await d.start(); return d }
  const maya = await open('Maya')
  const lee = await open('Lee')
  t.after(async () => { await maya.stop(); await lee.stop(); await testnet.destroy() })
  const folder = await maya.createSharedFolder('Launch')
  const project = await maya.makeProject(folder)
  card(maya, project, 'Write copy')
  await lee.join(maya.invite(folder, 'editor'))
  await until(() => lee.project(project)?.tasks.total === 1, 'Lee to have the project')
  lee.markOpened(project)
  assert.equal(lee.folderOfProject(project), folder)
  const inner = await lee.createProject('Press', folder)
  await until(() => maya.project(project).projects[0]?.docId === inner, 'the project inside to arrive')
  assert.ok(maya.shared.isFolder(maya.folderOfProject(inner)), 'a shared folder too')
  maya.stopProject(folder)
  await until(() => lee.projectIn(folder) === null, 'it to stop being one for Lee')
  assert.ok(lee.shared.isFolder(folder))
})
