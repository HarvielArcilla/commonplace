// Asking a group for work: in an organization, and shared on its own.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import createTestnet from 'hyperdht/testnet.js'
import DHT from 'hyperdht'
import { Drive } from '@commonplace/drive'
import { tasksApp, taskApp } from '@commonplace/tasks'
import { projectsApp } from '@commonplace/projects'
import { requestsApp } from '@commonplace/requests'
import { readRequests } from '@commonplace/requests/read'
import { readCard, readLists, moveCard, updateCard } from '@commonplace/tasks/model'
import { readFields } from '@commonplace/tasks/fields'

const APPS = [tasksApp, taskApp, projectsApp, requestsApp]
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
  assert.throws(() => ana.ask(id, { title: ' ' }), /few words/)
  assert.throws(() => ana.ask(id, { title: 'A logo' }), /“Size” needs/)
  ana.ask(id, { title: 'A logo', details: 'For the van', kind: queue(ana).kinds[0].id, need: '2027-02-01', answers: { [queue(ana).fields[0].id]: 'Large' } })
  assert.deepEqual([only(ana).title, only(ana).state], ['A logo', 'new'], 'she sees her own at once')
  await until(() => only(lee), 'Lee to have it')
  assert.deepEqual([only(lee).name, only(lee).kind, only(lee).answers[0].value, only(lee).need], ['Ana', 'Something new', 'Large', '2027-02-01'])
  await until(() => lee.activity.list().some((i) => i.kind === 'request' && i.text === 'A logo'), 'Lee to be told')

  // Zoe has the queue, and can't read what Ana asked.
  await until(() => zoe.getDoc(id).ydoc.getMap('responses').size === 1, 'it to reach Zoe, sealed')
  assert.deepEqual(readRequests(zoe.getDoc(id).ydoc, zoe.identity), [])
  assert.throws(() => zoe.sayOn(id, only(ana).id, 'Hello'), /isn’t here/)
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
  assert.match(readCard(ydoc, task.card).notes, /For the van\n\nSize: Large\n\nAsked for by Ana/)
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
  const list = await maya.create('tasks', 'List')
  assert.throws(() => maya.acceptRequest(id, queue(maya).requests.find((r) => r.name === 'Tom').id, { into: list }), /took this back/)
  maya.setUpQueue(id, { open: false, kinds: [{ name: 'Only this' }] })
  await until(() => !queue(tom).open, 'it to close')
  assert.throws(() => tom.ask(id, { title: 'More' }), /isn’t taking/)
  assert.deepEqual(queue(tom).kinds.map((k) => k.name), ['Only this'])
  assert.deepEqual(readFields(maya.getDoc(id).ydoc), [])
})
