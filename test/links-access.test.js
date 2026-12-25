// Links: listed, stopped one at a time, and with passwords. Who's who, what
// viewers may take, the record of who had access, and the identity on disk.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import crypto from 'node:crypto'
import createTestnet from 'hyperdht/testnet.js'
import DHT from 'hyperdht'
import * as Y from 'yjs'
import { loadOrCreateIdentity, encodeInvite, parseInvite } from '@commonplace/core'
import { Drive, Policy, POLICY_LEVELS, levelOf } from '@commonplace/drive'
import { docsApp, CONTENT_FIELD } from '@commonplace/docs'

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'cp-links-'))
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
async function until (fn, ms = 40000, what = 'condition') {
  const end = Date.now() + ms
  while (Date.now() < end) { if (await fn()) return; await sleep(100) }
  throw new Error(`timed out waiting for ${what}`)
}
const write = (drive, docId, text) => {
  const ydoc = drive.getDoc(docId).ydoc
  ydoc.transact(() => {
    const p = new Y.XmlElement('paragraph')
    p.insert(0, [new Y.XmlText(text)])
    ydoc.getXmlFragment(CONTENT_FIELD).push([p])
  }, 'renderer')
}
const read = (drive, docId) => {
  const doc = drive.getDoc(docId)
  return doc ? doc.ydoc.getXmlFragment(CONTENT_FIELD).toString() : ''
}

test('someone comes back with a new identity, and takes their old place', async (t) => {
  const { drives } = await network(t, ['Maya', 'Sam', 'Sam again', 'Eve'])
  const { Maya: maya, Sam: sam, 'Sam again': again, Eve: eve } = drives
  const plan = await maya.create('docs', 'Plan')
  const notes = await maya.create('docs', 'Notes')
  const his = await sam.create('docs', 'His own')
  for (const id of [plan, notes]) write(maya, id, 'first')
  await sam.join(maya.invite(plan, 'editor'))
  await sam.join(maya.invite(notes, 'commenter'))
  await maya.join(sam.invite(his, 'editor'))
  await until(() => read(sam, plan).includes('first') && read(sam, notes).includes('first') && maya.describe(his)?.members?.length === 2, 40000, 'Sam to have both')
  const [was, now] = [sam.identity.userId, again.identity.userId]
  assert.throws(() => maya.swapPerson(was, now), /Their new identity needs access to one/)

  // He asks to come in with a link to one of them. The rest come with the swap.
  await again.join(maya.invite(plan, 'viewer', { ask: true }))
  await until(() => maya.describe(plan).requests?.length === 1, 40000, 'the new one to ask')
  const r = maya.swapPerson(was, now, 'Sam')
  assert.deepEqual([r.done.sort(), r.left, r.links.length], [['Notes', 'Plan'], ['His own'], 1])
  assert.equal(maya.checked()[now].name, 'Sam')
  await until(() => read(again, plan).includes('first'), 40000, 'the new one to be in where he asked')
  assert.equal(again.describe(plan).role, 'editor', 'the role he had, not the link’s')
  await eve.join(r.links[0])
  await again.joinAll(`Here you are:\n${r.links.join('\n')}`)
  await until(() => read(again, notes).includes('first'), 40000, 'the new one to have the other')
  assert.equal(again.describe(notes).role, 'commenter')
  write(maya, plan, 'second')
  await until(() => read(again, plan).includes('second'), 40000, 'changes to reach the new one')
  await sleep(1500)
  assert.ok(!read(sam, plan).includes('second'), 'and not the old one')
  assert.equal(read(eve, notes), '', 'the link lets nobody else in')
  for (const id of [plan, notes]) assert.deepEqual(maya.describe(id).members.map((m) => m.userId).sort(), [maya.identity.userId, now].sort())
})

test('levels of safety set the limits and nothing else', () => {
  const p = new Policy(tmp())
  assert.equal(levelOf(p.all()), 'balanced')
  for (const id of Object.keys(POLICY_LEVELS)) { p.set({ trashDays: 7, ...POLICY_LEVELS[id].values }); assert.equal(levelOf(p.all()), id); assert.equal(p.get('trashDays'), 7) }
  p.set({ autoBytes: 12345 })
  assert.equal(levelOf(p.all()), null)
})

async function network (t, names, opts = {}) {
  const testnet = await createTestnet(3)
  const swarm = () => ({ dht: new DHT({ bootstrap: testnet.bootstrap, host: '127.0.0.1' }), refreshMs: 500 })
  const dirs = {}
  const drives = {}
  const make = async (name) => {
    dirs[name] = dirs[name] || tmp()
    const d = new Drive({ dataDir: dirs[name], apps: [docsApp], swarm: swarm(), lan: false, guestGraceMs: 1500, ...opts })
    d.setProfile({ name })
    await d.start()
    drives[name] = d
    return d
  }
  for (const n of names) await make(n)
  t.after(async () => { for (const d of Object.values(drives)) await d.stop().catch(() => {}); await testnet.destroy() })
  return { drives, make }
}

test('a password on a link: nothing without it', () => {
  const secret = crypto.randomBytes(32)
  const token = { d: 'x'.repeat(32), r: 'viewer', n: 'Maya' }
  const link = encodeInvite(secret, token, { password: 'correct horse' })
  assert.ok(!link.includes(secret.toString('base64url')))
  assert.deepEqual(parseInvite(link), { locked: true })
  assert.deepEqual(parseInvite(link, 'wrong horse'), { locked: true })
  assert.deepEqual(parseInvite(`Here: ${link} see you`, 'correct horse'), { secret, token })
  assert.throws(() => encodeInvite(secret, token, { password: 'short' }), /at least 8/)
  assert.deepEqual(parseInvite(encodeInvite(secret, token)), { secret, token })
})

test('the identity on disk is sealed with the storage key', () => {
  const dir = tmp()
  const file = path.join(dir, 'identity.json')
  const plain = loadOrCreateIdentity(dir) // as before there was a key
  assert.ok(fs.readFileSync(file, 'utf8').includes(plain.userId))
  const key = crypto.randomBytes(32)
  const sealed = loadOrCreateIdentity(dir, key)
  sealed.update({ name: 'Maya' })
  const text = fs.readFileSync(file, 'utf8')
  assert.ok(!text.includes(plain.userId) && !text.includes('Maya'))
  assert.equal(loadOrCreateIdentity(dir, key).name, 'Maya')
  assert.equal(loadOrCreateIdentity(dir, key).userId, plain.userId)
  for (const k of [null, crypto.randomBytes(32)]) assert.throws(() => loadOrCreateIdentity(dir, k), /couldn’t be opened/)
  assert.equal(fs.readFileSync(file, 'utf8'), text, 'never written over')
})

test('one link stopped: the others work, and everyone in stays in', async (t) => {
  const { drives } = await network(t, ['Maya', 'Sam', 'Lee', 'Ana'])
  const { Maya: maya, Sam: sam, Lee: lee, Ana: ana } = drives
  const docId = await maya.create('docs', 'Plan')
  write(maya, docId, 'first')
  const one = maya.invite(docId, 'editor', { note: 'The team' })
  const two = maya.invite(docId, 'viewer', { note: 'The client', password: 'lavender fields' })
  await sam.join(one)
  await until(() => read(sam, docId).includes('first'), 40000, 'Sam to get it')
  await until(() => maya.links(docId).find((l) => l.note === 'The team').people.length === 1, 20000, 'the link to say who came')
  assert.deepEqual(maya.links(docId).map((l) => [l.note, l.role, l.locked, l.problem, l.people]).sort(), [['The client', 'viewer', true, null, []], ['The team', 'editor', false, null, ['Sam']]])
  assert.equal(maya.linkText(maya.links(docId).find((l) => l.note === 'The client').id), two)
  assert.deepEqual(sam.links(docId), [], 'only the ones I made')

  maya.stopLink(docId, maya.links(docId).find((l) => l.note === 'The team').id)
  assert.equal(maya.links(docId).find((l) => l.note === 'The team').problem, 'revoked')
  await lee.join(one)
  await assert.rejects(ana.join(two), /This link requires a password\. Ask the/)
  await assert.rejects(ana.join(two, { password: 'lavender' }), /Incorrect link password\./)
  await ana.join(two, { password: 'lavender fields' })
  await until(() => read(ana, docId).includes('first'), 40000, 'Ana, with the other link')
  assert.equal(ana.describe(docId).role, 'viewer')
  write(maya, docId, 'second')
  await until(() => read(sam, docId).includes('second') && read(ana, docId).includes('second'), 40000, 'those in to get changes on the new key')
  await sleep(1500)
  assert.equal(read(lee, docId), '', 'nothing for the stopped link')
  await until(() => lee.describe(docId).access.inviteProblem === 'revoked', 20000, 'Lee to be told')

  // What happened, in order, the same for everyone who has the file.
  const said = (d) => d.accessLog(docId).reverse().map((e) => [e.what, e.who])
  assert.deepEqual(said(maya).slice(0, 4), [['made', null], ['added', 'Sam'], ['stopped-link', null], ['added', 'Ana']])
  assert.equal(maya.accessLog(docId).at(-2).link, 'The team')
  await until(() => said(sam).length === said(maya).length, 20000, 'Sam to have the record too')
})

test('viewers who may not take the contents; and guests', async (t) => {
  const { drives } = await network(t, ['Maya', 'Sam', 'Lee', 'Ana'])
  const { Maya: maya, Sam: sam, Lee: lee, Ana: ana } = drives
  const docId = await maya.create('docs', 'Plan')
  write(maya, docId, 'first')
  await sam.join(maya.invite(docId, 'viewer'))
  await lee.join(maya.invite(docId, 'editor'))
  await until(() => read(sam, docId).includes('first') && read(lee, docId).includes('first'), 40000, 'both to get it')
  assert.ok(sam.describe(docId).mayTake)
  maya.setTakeAllowed(docId, false)
  await until(() => !sam.describe(docId).mayTake, 20000, 'Sam to be held to it')
  assert.ok(lee.describe(docId).mayTake && maya.describe(docId).mayTake, 'not editors')
  assert.equal(lee.describe(docId).takeAllowed, false)
  await assert.rejects(sam.copy(docId), /turned off copying/)
  assert.throws(() => sam.setTakeAllowed(docId, true), /Only the owner/)
  // A guest invited after.
  const guestId = await ana.join(maya.invite(docId, 'viewer', { access: 'online' }))
  await until(() => read(ana, guestId).includes('first'), 40000, 'the guest to get it')
  assert.equal(ana.describe(guestId).mayTake, false)
  maya.setTakeAllowed(docId, true)
  await until(() => sam.describe(docId).mayTake && ana.describe(guestId).mayTake, 20000, 'both to be let')
  // In a shared folder it's the folder's to say.
  const folderId = await maya.createSharedFolder('Garden')
  const inside = await maya.create('docs', 'Seeds', { folderId })
  assert.ok(maya.describe(inside).takeAllowed)
  maya.setTakeAllowed(folderId, false)
  assert.equal(maya.describe(inside).takeAllowed, false)
  assert.throws(() => maya.setTakeAllowed(inside, true), /shared folder/)

  // Checking who's who: the same number for both, and nobody else's.
  const number = maya.checkNumber(sam.me().userId)
  assert.match(number, /^(\d{5} ){7}\d{5}$/)
  assert.equal(sam.checkNumber(maya.me().userId), number)
  assert.notEqual(maya.checkNumber(lee.me().userId), number)
  maya.setChecked(sam.me().userId, 'Sam')
  assert.equal(maya.checked()[sam.me().userId].name, 'Sam')
  maya.setChecked(sam.me().userId, null)
  assert.deepEqual(maya.checked(), {})
})
