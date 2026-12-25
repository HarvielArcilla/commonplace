// Shared folders: everyone in the folder gets what's in it, with the
// folder's role, and loses it when they leave or it's taken out.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import createTestnet from 'hyperdht/testnet.js'
import DHT from 'hyperdht'
import { Drive } from '@commonplace/drive'
import * as Y from 'yjs'
import { docsApp, CONTENT_FIELD } from '@commonplace/docs'

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'cp-shared-'))
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
const text = (drive, docId) => docsApp.preview(drive.getDoc(docId).ydoc)
function write (drive, docId, str) {
  const ydoc = drive.getDoc(docId).ydoc
  ydoc.transact(() => {
    const frag = ydoc.getXmlFragment(CONTENT_FIELD)
    if (!frag.length) { const p = new Y.XmlElement('paragraph'); p.insert(0, [new Y.XmlText()]); frag.insert(0, [p]) }
    const t = frag.get(0).get(0)
    t.insert(t.length, str)
  }, 'local')
}
async function until (fn, ms = 40000, what = 'condition') {
  const end = Date.now() + ms
  while (Date.now() < end) { if (await fn()) return; await sleep(100) }
  throw new Error(`timed out waiting for ${what}`)
}

test('shared folders give their people the files in them, and take them back', async (t) => {
  const testnet = await createTestnet(3)
  const swarm = () => ({ dht: new DHT({ bootstrap: testnet.bootstrap, host: '127.0.0.1' }), refreshMs: 500 })
  const make = async (name) => { const d = new Drive({ dataDir: tmp(), apps: [docsApp], swarm: swarm(), lan: false }); d.setProfile({ name }); await d.start(); return d }
  const maya = await make('Maya')
  const sam = await make('Sam')
  const lee = await make('Lee')
  t.after(async () => { await maya.stop(); await sam.stop(); await lee.stop(); await testnet.destroy() })

  const folderId = await maya.createSharedFolder('Garden club')
  const planId = await maya.create('docs', 'Planting plan')
  maya.moveFile(planId, folderId)
  assert.equal(maya.describe(planId).folderId, folderId)
  assert.ok(maya.describe(planId).inSpace, 'it’s in the folder’s space now')
  assert.equal(maya.describe(planId).role, 'owner')

  await sam.join(maya.invite(folderId, 'editor'))
  await lee.join(maya.invite(folderId, 'viewer'))
  await until(() => sam.listFolders().some((f) => f.id === folderId && f.name === 'Garden club'), 40000, 'Sam to see the folder')

  // Both get the file inside, with the folder's role: nobody adds them to it.
  await until(() => sam.describe(planId)?.role === 'editor' && sam.describe(planId)?.title === 'Planting plan', 40000, 'Sam to get the plan as editor')
  await until(() => lee.describe(planId)?.role === 'viewer', 40000, 'Lee to get the plan as viewer')
  assert.equal(sam.describe(planId).folderId, folderId)
  assert.equal(maya.getDoc(planId).members.entries.length, 0, 'the file has no log of its own')

  // Sam (a folder editor) makes a file in it, and moves one of his in.
  const listId = await sam.create('docs', 'Seed list', { folderId })
  const toolsId = await sam.create('docs', 'Tools')
  sam.moveFile(toolsId, folderId)
  for (const id of [listId, toolsId]) {
    await until(() => maya.describe(id)?.role === 'owner', 40000, 'Maya to get Sam’s file (she owns the folder)')
    await until(() => lee.describe(id)?.role === 'viewer', 40000, 'Lee to get Sam’s file')
  }

  // A viewer can't put things in or take them out.
  const leesId = await lee.create('docs', 'Lee’s notes')
  assert.throws(() => lee.moveFile(leesId, folderId), /only view/)
  assert.throws(() => lee.moveFile(planId, null), /only view/)
  // Who has a file in a folder is who's in the folder.
  assert.throws(() => maya.removeMember(planId, lee.identity.userId), /shared folder/)
  assert.throws(() => maya.invite(planId, 'editor'), /invite them to the folder/)
  // A file shared with someone outside the folder doesn't go in quietly.
  const privateId = await maya.create('docs', 'Private')
  await lee.join(maya.invite(privateId, 'viewer'))
  await until(() => maya.engine.membersDetailed(privateId).some((m) => m.userId === lee.identity.userId), 40000, 'Lee in the private file')
  maya.removeMember(folderId, lee.identity.userId)
  assert.throws(() => maya.moveFile(privateId, folderId), /isn’t in this folder/)

  // Lee left the folder: he stops getting what's in it.
  await until(() => lee.describe(planId)?.role == null, 40000, 'Lee to lose the plan')
  write(maya, planId, 'after Lee')
  await sleep(1500)
  assert.ok(!lee.getDoc(planId) || !text(lee, planId).includes('after Lee'))

  // Sam leaves too: what he added stays in the folder.
  maya.removeMember(folderId, sam.identity.userId)
  await sleep(500)
  assert.equal(maya.describe(listId).role, 'owner')
  assert.equal(maya.describe(listId).folderId, folderId)

  // Taking a file out moves it to Maya's own Drive.
  maya.moveFile(planId, null)
  assert.equal(maya.describe(planId).folderId, null)
  assert.equal(maya.describe(planId).role, 'owner')
  assert.ok(!maya.shared.items(folderId).has(planId))
  assert.match(text(maya, planId), /after Lee/)
})

test('sharing one of my folders brings its subfolders and my files along', async (t) => {
  const maya = new Drive({ dataDir: tmp(), apps: [docsApp], transport: false, lan: false })
  t.after(() => maya.stop())
  await maya.start()
  const top = maya.createFolder('Projects')
  const sub = maya.createFolder('Kitchen', top)
  const a = await maya.create('docs', 'Budget', { folderId: top })
  const b = await maya.create('docs', 'Tiles', { folderId: sub })
  const shared = await maya.shareFolder(top)
  assert.equal(maya.folders.has(top), false)
  const folders = maya.listFolders()
  const kitchen = folders.find((f) => f.name === 'Kitchen')
  assert.ok(kitchen.shared)
  assert.equal(kitchen.parentId, shared)
  assert.equal(maya.describe(a).folderId, shared)
  assert.equal(maya.describe(b).folderId, kitchen.id)
  // A folder can't go into itself.
  assert.throws(() => maya.moveFile(shared, kitchen.id), /A folder can’t be moved into itself\./)
  // Personal folders don't go inside shared ones.
  const other = maya.createFolder('Other')
  assert.throws(() => maya.moveFolder(other, shared), /Share this folder first/)
})

test('a file removed from a shared folder stays removed until you ask for it back', async (t) => {
  const testnet = await createTestnet(3)
  const swarm = () => ({ dht: new DHT({ bootstrap: testnet.bootstrap, host: '127.0.0.1' }), refreshMs: 500 })
  const make = async (name) => { const d = new Drive({ dataDir: tmp(), apps: [docsApp], swarm: swarm(), lan: false }); d.setProfile({ name }); await d.start(); return d }
  const maya = await make('Maya')
  const sam = await make('Sam')
  t.after(async () => { await maya.stop(); await sam.stop(); await testnet.destroy() })
  const folderId = await maya.createSharedFolder('Recipes')
  const docId = await maya.create('docs', 'Soup')
  maya.moveFile(docId, folderId)
  await sam.join(maya.invite(folderId, 'viewer'))
  await until(() => sam.describe(docId)?.role === 'viewer', 40000, 'Sam to get the file')
  await sam.remove(docId)
  assert.equal(sam.describe(docId), null)
  sam.shared.reconcile()
  await sleep(1500)
  assert.equal(sam.describe(docId), null) // the folder doesn't bring it back
  assert.equal(sam.listFolders().find((f) => f.id === folderId).removed, 1)
  sam.restoreRemoved(folderId)
  sam.shared.reconcile()
  await until(() => sam.describe(docId)?.role === 'viewer', 40000, 'the file back after asking')
})

test('a shared folder moves into another and out again; its people follow', async (t) => {
  const testnet = await createTestnet(3)
  const swarm = () => ({ dht: new DHT({ bootstrap: testnet.bootstrap, host: '127.0.0.1' }), refreshMs: 500 })
  const make = async (name) => { const d = new Drive({ dataDir: tmp(), apps: [docsApp], swarm: swarm(), lan: false }); d.setProfile({ name }); await d.start(); return d }
  const maya = await make('Maya')
  const sam = await make('Sam')
  t.after(async () => { await maya.stop(); await sam.stop(); await testnet.destroy() })

  const club = await maya.createSharedFolder('Garden club')
  const seeds = await maya.createSharedFolder('Seeds')
  const list = await maya.create('docs', 'Seed list', { folderId: seeds })
  write(maya, list, 'Tomatoes.')
  await sam.join(maya.invite(club, 'editor'))
  await until(() => sam.listFolders().some((f) => f.id === club), 40000, 'Sam in the club')
  assert.equal(sam.describe(list), null, 'Seeds isn’t in the club yet')

  // Into the club: Sam gets the folder and what's in it.
  maya.moveFile(seeds, club)
  assert.equal(maya.listFolders().find((f) => f.id === seeds).parentId, club)
  await until(() => sam.describe(list)?.role === 'editor' && text(sam, list) === 'Tomatoes.', 40000, 'Sam to get the seed list through the club')
  assert.equal(sam.listFolders().find((f) => f.id === seeds)?.parentId, club)
  // Not into itself.
  assert.throws(() => maya.moveFile(club, seeds), /A folder can’t be moved into itself\./)

  // Out again: Sam stops getting it.
  maya.moveFile(seeds, null)
  assert.equal(maya.listFolders().find((f) => f.id === seeds).parentId, null)
  await until(() => !sam.describe(list)?.role, 40000, 'Sam to lose the seed list')
  write(maya, list, ' Beans.')
  await sleep(1500)
  assert.ok(!sam.getDoc(list) || !text(sam, list).includes('Beans'))
})

test('a file shares on its own, moves into a folder, comes out, and shares on its own again', async (t) => {
  const testnet = await createTestnet(3)
  const swarm = () => ({ dht: new DHT({ bootstrap: testnet.bootstrap, host: '127.0.0.1' }), refreshMs: 500 })
  const make = async (name) => { const d = new Drive({ dataDir: tmp(), apps: [docsApp], swarm: swarm(), lan: false }); d.setProfile({ name }); await d.start(); return d }
  const maya = await make('Maya')
  const sam = await make('Sam')
  const lee = await make('Lee')
  t.after(async () => { await maya.stop(); await sam.stop(); await lee.stop(); await testnet.destroy() })

  const note = await maya.create('docs', 'Note')
  write(maya, note, 'Hi.')
  assert.equal(maya.describe(note).role, 'owner')
  assert.equal(await sam.join(maya.invite(note, 'editor')), note)
  await until(() => sam.describe(note)?.role === 'editor' && text(sam, note) === 'Hi.', 40000, 'Sam to get the note')
  assert.ok(!sam.list().some((f) => f.type === 'share'), 'the small space never shows')
  maya.setMemberRole(note, sam.identity.userId, 'viewer')
  await until(() => sam.describe(note)?.role === 'viewer', 40000, 'Sam made a viewer')

  // Into a folder Sam isn't in: refused, he'd lose it.
  const club = await maya.createSharedFolder('Club')
  assert.throws(() => maya.moveFile(note, club), /isn’t in this folder/)
  // Into one he is in: fine, and his role is the folder's now.
  await sam.join(maya.invite(club, 'editor'))
  await until(() => maya.engine.membersDetailed(club).some((m) => m.userId === sam.identity.userId), 40000, 'Sam in the club')
  maya.moveFile(note, club)
  await until(() => sam.describe(note)?.role === 'editor', 40000, 'Sam’s role from the club')
  await until(() => !maya.list().some((f) => f.type === 'share') && ![...maya.files.values()].some((e) => e.type === 'share'), 10000, 'the small space to go')

  // Out to My Drive, then shared on its own with Lee.
  maya.moveFile(note, null)
  await lee.join(maya.invite(note, 'viewer'))
  await until(() => lee.describe(note)?.role === 'viewer' && text(lee, note).startsWith('Hi.'), 40000, 'Lee to get it')
  await until(() => !sam.describe(note)?.role, 40000, 'Sam not, since it left the club')
})
