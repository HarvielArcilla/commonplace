// Files in spaces, between computers (core/engine/spaces.js): a file has no
// log of its own; its space decides who gets it, and its keys come from the
// space's. Nested spaces open through their parent's key.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import crypto from 'node:crypto'
import { duplexPair } from 'node:stream'
import * as Y from 'yjs'
import { SyncEngine, FileStore, loadOrCreateIdentity, newDocSecret, deriveDocKeys } from '@commonplace/core'

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'cp-space-sync-'))
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
async function until (fn, ms = 10000, what = 'condition') {
  const end = Date.now() + ms
  while (Date.now() < end) { if (await fn()) return; await sleep(25) }
  throw new Error(`timed out waiting for ${what}`)
}

function computer (name) {
  const dir = tmp()
  const identity = loadOrCreateIdentity(path.join(dir, 'id'))
  identity.setName?.(name)
  const engine = new SyncEngine({ identity, store: new FileStore(path.join(dir, 'docs')) })
  return { identity, engine, name }
}

let pairs = 0
function connect (a, b) {
  const [x, y] = duplexPair()
  pairs++
  const ka = crypto.createHash('sha256').update(`sa${pairs}`).digest('hex')
  const kb = crypto.createHash('sha256').update(`sb${pairs}`).digest('hex')
  a.engine.addConnection(x, { localId: ka, remoteId: kb })
  b.engine.addConnection(y, { localId: kb, remoteId: ka })
  return () => { x.destroy(); y.destroy() }
}

const text = (c, docId) => c.engine.getDoc(docId)?.ydoc.getText('t').toString() ?? null
const write = (c, docId, s) => {
  const ydoc = c.engine.getDoc(docId).ydoc
  ydoc.transact(() => ydoc.getText('t').insert(ydoc.getText('t').length, s), 'local')
}
const fileId = () => crypto.randomBytes(16).toString('hex')

test('a file in a space: the space’s people get it, and leaving the space ends it', async (t) => {
  const ann = computer('Ann')
  const bob = computer('Bob')
  t.after(() => { ann.engine.destroy(); bob.engine.destroy() })
  const secret = newDocSecret()
  const P = deriveDocKeys(secret).docId
  ann.engine.openDoc(secret)
  ann.engine.ensureSpace(P)
  ann.engine.addMember(P, { userId: bob.identity.userId, role: 'editor', enc: bob.identity.encPublic })
  bob.engine.openDoc(secret)
  connect(ann, bob)

  const F = fileId()
  ann.engine.openSpaceFile(P, F)
  write(ann, F, 'Hello')
  bob.engine.openSpaceFile(P, F)
  await until(() => text(bob, F) === 'Hello', 10000, 'Bob to get the file through the space')
  write(bob, F, ', world')
  await until(() => text(ann, F) === 'Hello, world', 10000, 'Ann to get Bob’s edit')
  assert.equal(ann.engine.access(F).role, 'owner')
  assert.equal(bob.engine.access(F).role, 'editor')
  assert.throws(() => ann.engine.addMember(F, { userId: bob.identity.userId, role: 'viewer', enc: bob.identity.encPublic }), /its folder/)

  // Bob leaves the space: the space and the file move to a new key.
  ann.engine.removeMember(P, bob.identity.userId)
  await until(() => bob.engine.access(F).role === null, 10000, 'Bob to see he’s out')
  assert.equal(ann.engine.getDoc(F).contentEpoch, 1)
  write(ann, F, ' (after Bob)')
  await sleep(500)
  assert.equal(text(bob, F), 'Hello, world', 'nothing new reaches Bob')
})

test('a nested space opens through its parent, until the parent moves on; a limited one never does', async (t) => {
  const ann = computer('Ann')
  const bob = computer('Bob')
  const cy = computer('Cy')
  t.after(() => { for (const c of [ann, bob, cy]) c.engine.destroy() })
  const pSecret = newDocSecret()
  const P = deriveDocKeys(pSecret).docId
  ann.engine.openDoc(pSecret)
  ann.engine.ensureSpace(P)
  ann.engine.addMember(P, { userId: bob.identity.userId, role: 'editor', enc: bob.identity.encPublic })
  // A new key for the parent, so the child's key is sealed under one Bob
  // got from the log, not just the root everyone with a link knows.
  ann.engine.resetInvites(P)

  const cSecret = newDocSecret()
  const C = deriveDocKeys(cSecret).docId
  ann.engine.openDoc(cSecret)
  ann.engine.ensureSpace(C, { parent: P })
  ann.engine.addMember(C, { userId: cy.identity.userId, role: 'viewer', enc: cy.identity.encPublic })
  ann.engine.resetInvites(C) // the child's own new key, under the parent's
  const lSecret = newDocSecret()
  const L = deriveDocKeys(lSecret).docId
  ann.engine.openDoc(lSecret)
  ann.engine.ensureSpace(L, { parent: P, limited: true })

  for (const c of [bob]) { c.engine.openDoc(pSecret); c.engine.openDoc(cSecret); c.engine.openDoc(lSecret) }
  cy.engine.openDoc(cSecret)
  connect(ann, bob)
  connect(ann, cy)

  const F = fileId()
  ann.engine.openSpaceFile(C, F)
  write(ann, F, 'In the child')
  bob.engine.openSpaceFile(C, F)
  cy.engine.openSpaceFile(C, F)
  await until(() => text(bob, F) === 'In the child', 10000, 'Bob to get the child’s file through the parent')
  await until(() => text(cy, F) === 'In the child', 10000, 'Cy to get it as a member of the child')
  assert.equal(bob.engine.access(C).role, 'editor', 'Bob’s role comes from the parent')
  assert.equal(cy.engine.access(F).role, 'viewer')
  assert.equal(bob.engine.access(L).role, null, 'a limited space shuts the parent’s people out')

  // Bob leaves the parent: the child follows it to a new key, without him.
  ann.engine.removeMember(P, bob.identity.userId)
  await until(() => ann.engine.getDoc(C).members.parentKeyFor(ann.engine.getDoc(C).members.epoch)?.parentEpoch === ann.engine.getDoc(P).members.epoch, 10000, 'the child to follow the parent')
  await until(() => bob.engine.access(F).role === null, 10000, 'Bob to lose the child’s file')
  write(ann, F, ', later')
  await until(() => text(cy, F) === 'In the child, later', 10000, 'Cy to keep getting it')
  await sleep(300)
  assert.equal(text(bob, F), 'In the child')
})

test('rules by path: an editor can be held to commenting on some files', async (t) => {
  const ann = computer('Ann')
  const bob = computer('Bob')
  t.after(() => { ann.engine.destroy(); bob.engine.destroy() })
  const secret = newDocSecret()
  const P = deriveDocKeys(secret).docId
  ann.engine.openDoc(secret)
  ann.engine.ensureSpace(P)
  ann.engine.addMember(P, { userId: bob.identity.userId, role: 'editor', enc: bob.identity.encPublic })
  ann.engine.getDoc(P).members.setRule(ann.identity, 'src/**', { edit: 'nobody', comment: null })
  ann.engine.getDoc(P).members.setRule(ann.identity, 'src/**', { edit: { min: 'manager' } })
  const paths = new Map()
  for (const c of [ann, bob]) c.engine.pathOf = (space, file) => paths.get(file) || null
  bob.engine.openDoc(secret)
  connect(ann, bob)

  const code = fileId()
  const notes = fileId()
  paths.set(code, 'src/main.js')
  paths.set(notes, 'notes.md')
  for (const c of [ann, bob]) { c.engine.openSpaceFile(P, code); c.engine.openSpaceFile(P, notes) }
  write(ann, code, 'main()')
  await until(() => text(bob, code) === 'main()', 10000, 'Bob to see the code')
  assert.equal(bob.engine.access(notes).role, 'editor')
  assert.equal(bob.engine.access(code).role, 'commenter', 'only managers edit src/**')
  // Bob's edit to the code isn't taken, even if his app sends it.
  const before = text(ann, code)
  const rogue = new Y.Doc()
  Y.applyUpdate(rogue, Y.encodeStateAsUpdate(bob.engine.getDoc(code).ydoc))
  rogue.getText('t').insert(0, 'hack();')
  Y.applyUpdate(bob.engine.getDoc(code).ydoc, Y.encodeStateAsUpdate(rogue, Y.encodeStateVector(bob.engine.getDoc(code).ydoc)), 'rogue')
  await sleep(400)
  assert.equal(text(ann, code), before, 'Ann refuses it')
})
