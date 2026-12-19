// Team drives (docs/TEAM-DRIVES.md): a server hosting a drive end to end.
// A drive is a shared folder the server owns: a space (docs/MODEL.md).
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
import { TeamServer } from '@commonplace/server'

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'cp-team-'))
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
async function until (fn, ms = 30000, what = 'condition') {
  const end = Date.now() + ms
  while (Date.now() < end) { if (await fn()) return; await sleep(100) }
  throw new Error(`timed out waiting for ${what}`)
}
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

test('a server hosts a team drive: people get in, and files stay when their owner leaves', async (t) => {
  const testnet = await createTestnet(3)
  const swarm = () => ({ dht: new DHT({ bootstrap: testnet.bootstrap, host: '127.0.0.1' }), refreshMs: 500 })
  const make = (name) => { const d = new Drive({ dataDir: tmp(), apps: [docsApp], swarm: swarm(), lan: false }); d.setProfile({ name }); return d }
  const server = new TeamServer({ dir: tmp(), name: 'Acme server', swarm: swarm(), lan: false })
  const alice = make('Alice')
  const bob = make('Bob')
  t.after(async () => { for (const d of [alice, bob]) await d.stop().catch(() => {}); await server.stop().catch(() => {}); await testnet.destroy() })
  const { serverId, adminLink } = await server.start()
  for (const d of [alice, bob]) await d.start()
  assert.ok(adminLink, 'a new server offers an admin link')

  // Alice becomes its admin, and asks it for a team drive.
  await alice.join(adminLink)
  await until(() => alice.servers().length === 1 && alice.engine.access(serverId)?.role === 'manager', 20000, 'Alice to become an admin')
  const driveId = await alice.createTeamDrive(serverId, 'Acme design')
  await until(() => alice.teamDrives().some((d) => d.id === driveId && d.admin), 20000, 'Alice to be in the drive')
  assert.equal(alice.teamDrives()[0].host, server.me)

  // A file made in the drive is in its space: the server has it.
  const docId = await alice.create('docs', 'Brief', { folderId: driveId })
  write(alice, docId, 'Plan.')
  assert.ok(alice.describe(docId).inSpace)
  assert.equal(alice.driveOfFile(docId)?.id, driveId)
  assert.equal(alice.describe(docId).role, 'manager', 'her role in the drive')
  await until(() => server.drive.getDoc(docId) && text(server.drive, docId) === 'Plan.', 20000, 'the server to have the file')

  // Moving a file out puts it in her own Drive.
  const noteId = await alice.create('docs', 'Notes', { folderId: driveId })
  alice.moveFile(noteId, null)
  assert.equal(alice.driveOfFile(noteId), null)
  assert.equal(alice.describe(noteId).role, 'owner')

  // Someone else's file is only in the drive for her.
  const other = make('Olive')
  await other.start()
  t.after(() => other.stop().catch(() => {}))
  const theirs = await other.create('docs', 'Theirs')
  await alice.join(other.invite(theirs, 'editor'))
  await until(() => alice.engine.access(theirs)?.role === 'editor', 20000, 'Alice to get Olive’s file')
  assert.match(alice.moveFile(theirs, driveId).message || '', /Only Olive/)

  // Alice invites Bob to the drive and goes away: the server lets him in.
  const link = alice.invite(driveId, 'editor')
  await alice.stop()
  await bob.join(link)
  await until(() => bob.getDoc(docId) && text(bob, docId) === 'Plan.', 30000, 'Bob to get the file from the server')

  // Alice leaves the drive: her file stays in it, for Bob.
  server.drive.engine.removeMember(driveId, alice.identity.userId)
  await sleep(1000)
  assert.equal(bob.describe(docId).role, 'editor')
  write(bob, docId, ' Still here.')
  await until(() => text(server.drive, docId) === 'Plan. Still here.', 20000, 'the server to keep getting it')
})
