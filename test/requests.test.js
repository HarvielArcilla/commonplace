// Asking a group for work: in an organization, and shared on its own.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import createTestnet from 'hyperdht/testnet.js'
import DHT from 'hyperdht'
import { Drive } from '@commonplace/drive'
import { taskApp } from '@commonplace/tasks'
import { projectsApp } from '@commonplace/projects'
import { docsApp } from '@commonplace/docs'
import { requestsApp } from '@commonplace/requests'
import { readRequests } from '@commonplace/requests/read'
import { readCard, readLists, moveCard, updateCard } from '@commonplace/tasks/model'
import { readFields } from '@commonplace/tasks/fields'

const APPS = [docsApp, taskApp, projectsApp, requestsApp]
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'cp-req-'))
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
async function until (fn, what, ms = 40000) {
  const end = Date.now() + ms
  while (Date.now() < end) { if (await fn()) return; await sleep(50) }
  throw new Error(`timed out waiting for ${what}`)
}
async function network (t, names) {
  const testnet = await createTestnet(4)
  const out = {}
  for (const name of names) {
    const d = new Drive({ dataDir: tmp(), apps: APPS, lan: false, swarm: { dht: new DHT({ bootstrap: testnet.bootstrap, host: '127.0.0.1' }), refreshMs: 500 } })
    d.setProfile({ name })
    await d.start()
    out[name.toLowerCase()] = d
  }
  t.after(async () => { for (const d of Object.values(out)) await d.stop().catch(() => {}); await testnet.destroy() })
  return out
}
const uid = (d) => d.identity.userId
const queue = (d) => d.queues()[0]
const only = (d) => queue(d)?.requests[0]

test('a group in an organization takes requests: asked, accepted, done, and private', async (t) => {
  const { maya, lee, ana, zoe } = await network(t, ['Maya', 'Lee', 'Ana', 'Zoe'])
  const org = await maya.createOrg('Acme')
  for (const d of [lee, ana, zoe]) await d.join(maya.orgInvite(org, { ask: false }))
  await until(() => maya.orgs()[0].people.length === 4, 'everyone to be in')
  const design = maya.setOrgGroup(org, 'Design')
  maya.setInGroup(org, design, uid(lee), true)
  const id = await maya.createOrgQueue(org, design)
  await assert.rejects(maya.createOrgQueue(org, design), /already/)
  assert.deepEqual(maya.orgs()[0].queues, [{ id, group: design, name: 'Design requests' }])
  await until(() => queue(lee)?.handles && queue(ana)?.asks && queue(zoe)?.asks, 'the queue to reach everyone by itself')
  assert.deepEqual([queue(ana).handles, queue(ana).org.name, lee.describe(id).role, ana.describe(id).role], [false, 'Acme', 'editor', 'respondent'])
  await until(() => ana.getDoc(id).ydoc.getMap('keyGrants').has(uid(lee)), 'Lee to be given the key')

  // What it asks for.
  lee.setUpQueue(id, { about: 'Pictures and words', fields: [{ name: 'Size', type: 'choice', options: ['Small', 'Large'], required: true }] })
  assert.throws(() => ana.setUpQueue(id, { about: 'Mine' }), /Only the group/)
  await until(() => queue(ana).fields.length === 1, 'the question to arrive')
  assert.throws(() => ana.ask(id, { title: ' ' }), /title/)
  assert.throws(() => ana.ask(id, { title: 'A logo' }), /“Size” is required/)
  ana.ask(id, { title: 'A logo', details: 'For the van', kind: queue(ana).kinds[0].id, need: '2027-02-01', answers: { [queue(ana).fields[0].id]: 'Large' } })
  assert.deepEqual([only(ana).title, only(ana).state], ['A logo', 'new'], 'she sees her own at once')
  await until(() => only(lee), 'Lee to have it')
  assert.deepEqual([only(lee).name, only(lee).kind, only(lee).answers[0].value, only(lee).need], ['Ana', 'New request', 'Large', '2027-02-01'])
  await until(() => lee.activity.list().some((i) => i.kind === 'request' && i.text === 'A logo'), 'Lee to be told')

  // Zoe has the queue, and can't read what Ana asked.
  await until(() => zoe.getDoc(id).ydoc.getMap('responses').size === 1, 'it to reach Zoe, sealed')
  assert.deepEqual(readRequests(zoe.getDoc(id).ydoc, zoe.identity), [])
  assert.throws(() => zoe.sayOn(id, only(ana).id, 'Hello'), /This request doesn’t exist/)
  assert.throws(() => zoe.handleRequest(id, only(ana).id, { state: 'done' }), /Only the group/)

  // A question back, and its answer.
  lee.sayOn(id, only(lee).id, 'Which van?', { needsAnswer: true })
  await until(() => only(ana).state === 'waiting' && only(ana).messages[0]?.text === 'Which van?', 'Ana to be asked')
  await until(() => ana.activity.list().some((i) => i.kind === 'requestReply'), 'Ana to be told')
  ana.sayOn(id, only(ana).id, 'The red one')
  await until(() => only(lee).state === 'new' && only(lee).messages.length === 2, 'the answer')

  // Accepted into a project Ana isn't in: a task, which says how it stands.
  const project = await lee.createProject('Van')
  const task = lee.acceptRequest(id, only(lee).id, { into: project, assignee: uid(lee) })
  const ydoc = lee.workOf(project)
  assert.match(readCard(ydoc, task.card).notes, /For the van\n\nSize: Large\n\nRequested by Ana/)
  assert.deepEqual([readCard(ydoc, task.card).due, queue(lee).goesTo, only(lee).task.key], ['2027-02-01', project, 'VAN-1'])
  assert.throws(() => lee.acceptRequest(id, only(lee).id, { into: project }), /already/)
  await until(() => only(ana).state === 'accepted', 'Ana to hear it’s accepted')
  assert.ok(only(ana).task.away && !only(ana).task.title, 'that there’s a task, not what it says')
  moveCard(ydoc, task.card, readLists(ydoc)[1].id)
  await until(() => only(ana).state === 'doing', 'started')
  updateCard(ydoc, task.card, { done: true })
  await until(() => only(ana).state === 'done', 'done')
  await until(() => ana.activity.list().some((i) => i.kind === 'requestState' && i.about === 'Done'), 'Ana to be told')

  // Out of the group: someone else's to read from now on.
  maya.setInGroup(org, design, uid(lee), false)
  await until(() => queue(lee)?.handles === false, 'Lee to only ask')
  maya.removeOrgFolder(org, id)
  await until(() => !ana.engine.access(id)?.role, 'the queue to end for Ana')
  assert.equal(maya.orgs()[0].queues.length, 0)
})

test('a queue shared on its own, taken back, and closed', async (t) => {
  const { maya, tom } = await network(t, ['Maya', 'Tom'])
  const id = await maya.createQueue('Studio', { about: 'Ask us' })
  maya.ask(id, { title: 'A note to self' })
  assert.equal(only(maya).mine, true)
  await tom.join(maya.invite(id, 'respondent'))
  await until(() => queue(tom)?.asks && tom.getDoc(id).ydoc.getMap('keyGrants').has('_public'), 'Tom to have it')
  tom.ask(id, { title: 'A poster' })
  await until(() => queue(maya).requests.length === 2, 'it to arrive')
  assert.deepEqual(queue(tom).requests.map((r) => r.title), ['A poster'])
  tom.takeBack(id, only(tom).id)
  await until(() => queue(maya).requests.find((r) => r.name === 'Tom').state === 'withdrawn', 'it to be taken back')
  const list = await maya.createProject('List')
  assert.throws(() => maya.acceptRequest(id, queue(maya).requests.find((r) => r.name === 'Tom').id, { into: list }), /withdrew this request\./)
  maya.setUpQueue(id, { open: false, kinds: [{ name: 'Only this' }] })
  await until(() => !queue(tom).open, 'it to close')
  assert.throws(() => tom.ask(id, { title: 'More' }), /isn’t accepting requests/)
  assert.deepEqual(queue(tom).kinds.map((k) => k.name), ['Only this'])
  assert.deepEqual(readFields(maya.getDoc(id).ydoc), [])
})

test('a queue’s ends: files put in a folder come in, what’s taken on goes out by itself, and one can be passed on', async (t) => {
  const { maya, tom, lee } = await network(t, ['Maya', 'Tom', 'Lee'])
  const design = await maya.createQueue('Design')
  const print = await lee.createQueue('Print')
  await tom.join(maya.invite(design, 'respondent'))
  await maya.join(lee.invite(print, 'respondent'))
  const [box, out] = [await maya.createSharedFolder('Drop it here'), await maya.createSharedFolder('Work')]
  await tom.join(maya.invite(box, 'editor'))
  await maya.create('docs', 'Before it was chosen', { folderId: box })
  await sleep(20)
  maya.setUpQueue(design, { intake: box })
  const ready = (d, q) => d.queues(q)[0]?.asks && d.getDoc(q).ydoc.getMap('keyGrants').has('_public')
  await until(() => ready(tom, design) && ready(maya, print) && tom.queues(design)[0].intake === box && tom.engine.access(box)?.role === 'editor' && tom.shared.isFolder(box), 'everyone to be ready')

  // Tom's file asks for him; one from someone without the queue is asked for them.
  const file = await tom.create('docs', 'Poster for March', { folderId: box })
  const got = (d, q, title) => d.queues(q)[0].requests.find((r) => r.title === title)
  await until(() => got(maya, design, 'Poster for March'), 'the file to be a request')
  assert.deepEqual([got(maya, design, 'Poster for March').name, got(maya, design, 'Poster for March').file, got(tom, design, 'Poster for March').mine], ['Tom', file, true])
  await lee.join(maya.invite(box, 'editor'))
  await until(() => lee.engine.access(box)?.role === 'editor' && lee.shared.isFolder(box), 'Lee to have the folder')
  await lee.create('docs', 'From Lee', { folderId: box })
  await until(() => got(maya, design, 'From Lee'), 'Lee’s file')
  assert.deepEqual([got(maya, design, 'From Lee').name, got(maya, design, 'From Lee').through], ['Lee', 'Maya'])
  await sleep(1200)
  assert.equal(maya.queues(design)[0].requests.length, 2, 'once each, and not what was there before')

  // Passed on to a group Tom can't see, and followed from here.
  maya.passOn(design, got(maya, design, 'Poster for March').id, print)
  assert.throws(() => maya.passOn(design, got(maya, design, 'Poster for March').id, print), /already/)
  await until(() => got(lee, print, 'Poster for March'), 'Print to have it')
  assert.deepEqual([got(lee, print, 'Poster for March').name, got(lee, print, 'Poster for March').through], ['Tom', 'Maya'])
  await until(() => got(tom, design, 'Poster for March').state === 'passed', 'Tom to hear')
  lee.sayOn(print, got(lee, print, 'Poster for March').id, 'What size?', { needsAnswer: true })
  await until(() => got(tom, design, 'Poster for March').state === 'waiting' && got(tom, design, 'Poster for March').messages[0]?.text === 'What size?', 'the question to reach Tom')
  assert.equal(got(tom, design, 'Poster for March').messages[0].name, 'Lee')
  tom.sayOn(design, got(tom, design, 'Poster for March').id, 'A2')
  await until(() => got(lee, print, 'Poster for March').messages.some((m) => m.text === 'A2'), 'the answer to reach Lee')
  lee.handleRequest(print, got(lee, print, 'Poster for March').id, { state: 'done' })
  await until(() => got(tom, design, 'Poster for March').state === 'done', 'done')
  assert.equal(got(tom, design, 'Poster for March').messages.length, 2, 'nothing said twice')

  // Taken on by itself, into a folder that isn't a project.
  maya.setUpQueue(design, { goesTo: out, auto: true, intake: null })
  tom.ask(design, { title: 'A badge' })
  await until(() => got(tom, design, 'A badge')?.state === 'accepted', 'it to be taken on')
  const { task } = got(maya, design, 'A badge')
  assert.deepEqual([maya.files.get(task.card).type, maya.files.get(task.card).space, task.where], ['task', out, 'Work'])
})
