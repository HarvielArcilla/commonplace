// How tasks relate: waiting, circles, dates moved along, the tree, and
// tasks in other projects, for people who have them and people who don't.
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
import { addCard, updateCard, readCard, readLists, initTasks, deleteCard } from '@commonplace/tasks/model'
import { canBePartOf } from '@commonplace/tasks/parts'
import { along, clash, clashesAfter, link, linksOf, pushedBy, taskAt, tree, unlink, waitingFor } from '@commonplace/tasks/links'

const board = () => { const d = new Y.Doc(); initTasks(d); return d }
const put = (y, title, patch = {}) => { const id = addCard(y, readLists(y)[0].id, title); updateCard(y, id, patch); return id }

test('waiting for another task, read from both', () => {
  const y = board()
  const [a, b] = [put(y, 'Take photographs'), put(y, 'Print menus')]
  link(y, b, a, 'waits', { by: 'me' })
  assert.deepEqual(linksOf(y, b).map((l) => [l.name, l.task.title, l.done]), [['Blocked by', 'Take photographs', false]])
  assert.deepEqual(linksOf(y, a).map((l) => [l.name, l.task.title]), [['Blocks', 'Print menus']])
  assert.deepEqual(waitingFor(y, b), [a])
  updateCard(y, a, { done: true })
  assert.deepEqual(waitingFor(y, b), [], 'not once it’s done')
  link(y, a, b, 'relates')
  assert.equal(linksOf(y, a).length, 2)
  link(y, b, put(y, 'x'), 'copies')
  unlink(y, a, b)
  assert.equal(linksOf(y, a).length, 1)
  deleteCard(y, a)
  assert.deepEqual(linksOf(y, b).map((l) => l.type), ['copies'], 'a deleted task isn’t waited for')
  assert.throws(() => link(y, b, b, 'waits'), /itself/)
  assert.throws(() => link(y, b, 'nonsense', 'waits'), /Unknown/)
})

test('nothing waits in a circle, through the tasks in it either', () => {
  const y = board()
  const [a, b, c] = ['a', 'b', 'c'].map((t) => put(y, t))
  link(y, b, a, 'waits')
  link(y, c, b, 'waits')
  assert.throws(() => link(y, a, c, 'waits'), /circular/)
  const part = put(y, 'part of a', { parent: a })
  assert.throws(() => link(y, part, c, 'waits'), /circular/, 'a can’t be done before the task in it')
  assert.throws(() => link(y, part, a, 'waits'), /circular/)
  assert.ok(!canBePartOf(y, c, a) && !canBePartOf(y, a, part) && !canBePartOf(y, a, a))
  assert.ok(canBePartOf(y, a, c))
})

test('dates that clash, and moving what’s after just far enough', () => {
  assert.ok(clash({ due: '2027-01-08' }, { start: '2027-01-07', due: '2027-01-20' }))
  assert.ok(!clash({ due: '2027-01-08' }, { start: '2027-01-08' }), 'the same day is fine')
  assert.ok(clash({ due: '2027-01-08' }, { due: '2027-01-05' }))
  assert.ok(!clash({ due: null }, { due: '2027-01-05' }))

  const tasks = {
    a: { due: '2027-01-10' },
    b: { start: '2027-01-06', due: '2027-01-08' }, // 4 late: ends on the 12th
    c: { start: '2027-01-11' }, // waits for b: 1 late
    d: { start: '2027-02-01' }, // waits for b, with room
    e: { due: '2027-01-02', finished: true },
    f: {} // no dates
  }
  const waits = { a: ['b', 'e', 'f'], b: ['c', 'd'], c: ['a'] } // (c -> a: a circle two people made at once)
  assert.deepEqual([...pushedBy('a', { task: (x) => tasks[x], after: (x) => waits[x] || [] })], [['b', 4], ['c', 1]])

  const y = board()
  const [a, b] = [put(y, 'a', { due: '2027-01-10' }), put(y, 'b', { due: '2027-01-08' })]
  link(y, b, a, 'waits')
  assert.deepEqual(clashesAfter(y, a).map((c) => c.id), [b])
  updateCard(y, b, { done: true })
  assert.deepEqual(clashesAfter(y, a), [])
})

test('the tree: columns by what waits for what, with the tasks in each', () => {
  const y = board()
  const [photos, menus, sign, open, loose] = ['photos', 'menus', 'sign', 'open', 'loose'].map((t) => put(y, t))
  const [layout, proof] = [put(y, 'layout', { parent: menus }), put(y, 'proof', { parent: menus })]
  link(y, layout, photos, 'waits')
  link(y, open, proof, 'waits')
  link(y, open, sign, 'waits')
  const names = () => tree(y).groups.map((g) => g.columns.map((col) => col.map((b) => [b.task.title, ...b.inside.map((x) => x.task.title)].join('+')).sort()))
  assert.deepEqual(names(), [[['photos', 'sign'], ['menus+layout+proof'], ['open']]])
  assert.equal(tree(y).lines.length, 3)
  assert.deepEqual([...along(tree(y).lines, layout)].map((id) => readCard(y, id).title).sort(), ['layout', 'photos'])
  updateCard(y, loose, { parent: sign })
  assert.ok(names()[0][0].includes('sign+loose'))
  // A circle two people made at once still draws.
  updateCard(y, photos, { [`link:${open}`]: { type: 'waits' } })
  assert.equal(tree(y).groups.length, 1)
  assert.deepEqual(tree(y, () => false).groups, [])
})

const APPS = [taskApp, projectsApp]
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'cp-link-'))
async function until (fn, what, ms = 40000) {
  const end = Date.now() + ms
  while (Date.now() < end) { if (await fn()) return; await new Promise((resolve) => setTimeout(resolve, 30)) }
  throw new Error(`timed out waiting for ${what}`)
}
const uid = (d) => d.identity.userId
const add = (d, place, title, patch = {}) => put(d.workOf(place), title, patch)

test('across projects: linked from either side, moved along, and kept when one moves', async (t) => {
  const d = new Drive({ dataDir: tmp(), apps: APPS, transport: false, lan: false })
  await d.start()
  t.after(() => d.stop())
  const [launch, print] = [await d.createProject('Spring launch'), await d.createProject('Print shop')]
  const proofs = add(d, print, 'Check the proofs', { due: '2027-01-08' })
  const menus = add(d, launch, 'Fold the menus', { start: '2027-01-05', due: '2027-01-06' })
  const party = add(d, launch, 'Opening party', { due: '2027-01-07' })
  d.linkTasks(menus, proofs, 'waits')
  d.linkTasks(party, menus, 'waits')
  assert.deepEqual(linksOf(d.workOf(launch), menus).map((l) => [l.name, l.task.key, l.task.placeTitle, l.done]).slice(0, 1), [['Blocked by', 'PS-1', 'Print shop', false]])
  assert.deepEqual(linksOf(d.workOf(print), proofs).map((l) => [l.name, l.task.title]), [['Blocks', 'Fold the menus']])
  assert.match(d.whyNotWait(proofs, party), /circular/, 'through a project and back')
  assert.throws(() => d.linkTasks(proofs, party, 'waits'), /circular/)
  assert.equal(d.whyNotWait(party, proofs), null)

  assert.deepEqual(clashesAfter(d.workOf(print), proofs).map((c) => c.title), ['Fold the menus'])
  const { moved, stuck } = d.moveAfter(proofs)
  assert.equal(stuck, 0)
  const at = (id) => { const c = readCard(d.workOf(launch), id); return [c.start || null, c.due] }
  assert.deepEqual([at(menus), at(party)], [['2027-01-08', '2027-01-09'], [null, '2027-01-09']])
  assert.deepEqual(clashesAfter(d.workOf(print), proofs), [])
  d.putDates(moved)
  assert.deepEqual([at(menus), at(party)], [['2027-01-05', '2027-01-06'], [null, '2027-01-07']])

  // The board hears of a change elsewhere, and of what's finished there.
  updateCard(d.workOf(print), proofs, { title: 'Check every proof' })
  assert.equal(taskAt(d.workOf(launch), proofs).title, 'Check every proof')
  updateCard(d.workOf(print), proofs, { done: true })
  assert.deepEqual(waitingFor(d.workOf(launch), menus), [])
  updateCard(d.workOf(print), proofs, { done: false })

  // Moved into the same project, it's a task like the others there.
  d.moveTask(proofs, launch)
  assert.deepEqual(linksOf(d.workOf(launch), menus).filter((l) => l.way === 'out').map((l) => [l.task.elsewhere, l.id]), [[undefined, proofs]])
  assert.deepEqual(linksOf(d.workOf(print), proofs), [])

  assert.deepEqual(d.findTasks('fold menu', { near: print }).map((x) => x.id), [menus])
  assert.deepEqual(d.findTasks('sl-1', { near: print }).map((x) => x.title), ['Fold the menus'])
  d.unlinkTasks(menus, proofs)
  assert.equal(linksOf(d.workOf(launch), menus).filter((l) => l.way === 'out').length, 0)
  // From the inbox, and in a folder that's no project.
  const loose = add(d, null, 'Buy string')
  d.linkTasks(loose, menus, 'waits')
  d.moveFile(loose, d.createFolder('Odds'))
  assert.deepEqual(Object.values(d.tasksAround(loose)).map((x) => x.title), ['Fold the menus'])
  d.unlinkTasks(loose, menus)
  assert.deepEqual(d.tasksAround(loose), {})
})

test('someone without the other project sees that there’s something, and when it’s done', async (t) => {
  const testnet = await createTestnet(4)
  const open = async (name) => { const d = new Drive({ dataDir: tmp(), apps: APPS, lan: false, swarm: { dht: new DHT({ bootstrap: testnet.bootstrap, host: '127.0.0.1' }), refreshMs: 500 } }); d.setProfile({ name }); await d.start(); return d }
  const [maya, tom] = [await open('Maya'), await open('Tom')]
  t.after(async () => { for (const d of [maya, tom]) await d.stop(); await testnet.destroy() })
  const folder = await maya.createSharedFolder('Spring launch')
  const [launch, print] = [await maya.makeProject(folder), await maya.createProject('Print shop')]
  const proofs = add(maya, print, 'A secret proof')
  const menus = add(maya, launch, 'Fold the menus')
  maya.linkTasks(menus, proofs, 'waits')
  await tom.join(maya.invite(folder, 'editor'))
  await until(() => tom.files.get(launch)?.type === 'project' && readCard(tom.workOf(launch), menus), 'Tom to have it')
  const his = () => linksOf(tom.workOf(launch), menus)
  assert.deepEqual(his().map((l) => [l.name, l.task, l.done]), [['Blocked by', null, false]])
  assert.ok(!JSON.stringify(readCard(tom.workOf(launch), menus)).includes('secret'))
  assert.deepEqual(waitingFor(tom.workOf(launch), menus), [proofs])
  const [group] = tree(tom.workOf(launch)).groups
  assert.ok(group.columns[0][0].task.unknown)
  updateCard(maya.workOf(print), proofs, { done: true })
  await until(() => his()[0]?.done, 'Tom to hear it’s done')
  assert.deepEqual(waitingFor(tom.workOf(launch), menus), [])
  assert.equal(readCard(maya.workOf(launch), menus)[`link:${proofs}`].by, uid(maya))
})
