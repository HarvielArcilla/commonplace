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
import { tasksApp } from '@commonplace/tasks'
import { projectsApp } from '@commonplace/projects'
import { setPlan, readProject, link } from '@commonplace/projects/model'
import { addCard, updateCard, moveCard, readLists, readCard } from '@commonplace/tasks/model'
import { dayOf } from '../packages/drive/src/parts/summary.js'

const APPS = [docsApp, tasksApp, projectsApp]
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
const ydoc = (d, id) => d.getDoc(id).ydoc
const card = (d, board, title, patch = {}) => { const id = addCard(ydoc(d, board), readLists(ydoc(d, board))[0].id, title); updateCard(ydoc(d, board), id, patch); return id }

test('a project gathers its boards and files, and a file knows what it’s part of', async (t) => {
  const d = await alone(t)
  const project = await d.create('project', 'Launch')
  const [one, two] = [await d.create('tasks', 'Site'), await d.create('tasks', 'Press')]
  const brief = await d.create('docs', 'Brief')
  d.linkToProject(project, [one, two, brief, project, 'f'.repeat(32)])
  assert.equal(d.project(project).links.length, 3, 'not itself, nor something I don’t have')
  assert.deepEqual(d.describe(brief).projects, [{ id: project, title: 'Launch' }])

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
  link(a, ['a'.repeat(32), 'nonsense'], 'maya', 1)
  link(b, ['b'.repeat(32)], 'lee', 2)
  Y.applyUpdate(a, Y.encodeStateAsUpdate(b))
  assert.deepEqual(readProject(a).linked.map((l) => l.by), ['maya', 'lee'])
})
