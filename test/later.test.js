// What a computer writes down of who has a file: at once when there's
// something nobody else has, and once, a little later, when somebody does.
import test from 'node:test'
import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { Duplex } from 'node:stream'
import { SyncEngine, FileStore, loadOrCreateIdentity, newDocSecret, deriveDocKeys } from '@commonplace/core'

function computer (t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cp-later-'))
  const engine = new SyncEngine({ identity: loadOrCreateIdentity(path.join(dir, 'id')), store: new FileStore(path.join(dir, 'docs')) })
  t.after(() => { engine.destroy(); fs.rmSync(dir, { recursive: true, force: true }) })
  return engine
}
function connect (a, b) {
  const ends = [0, 1].map(() => new Duplex({ read () {}, write (chunk, _enc, done) { this.other.push(chunk); done() }, final (done) { this.other.push(null); done() } }))
  ;[ends[0].other, ends[1].other] = [ends[1], ends[0]]
  const [ka, kb] = [0, 1].map(() => crypto.randomBytes(32).toString('hex'))
  a.addConnection(ends[0], { localId: ka, remoteId: kb })
  b.addConnection(ends[1], { localId: kb, remoteId: ka })
}
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

test('typing with someone writes little, and the disk never says more was sent than was', async (t) => {
  const [ann, bob] = [computer(t), computer(t)]
  const secret = newDocSecret()
  const at = deriveDocKeys(secret).docId
  ann.openDoc(secret)
  ann.ensureSpace(at)
  ann.addMember(at, { userId: bob.identity.userId, role: 'editor', enc: bob.identity.encPublic })
  const doc = ann.getDoc(at)
  const disk = () => ann.store.readState(at)
  ann.registerLocalClient(at, doc.ydoc.clientID)
  const type = (s) => doc.ydoc.transact(() => doc.ydoc.getText('t').insert(0, s), 'renderer')
  type('Alone.')
  assert.equal(disk().unsent, true, 'on the disk at once')

  bob.openDoc(secret)
  connect(ann, bob)
  let writes = 0
  const write = ann.store.writeState
  ann.store.writeState = function (...a) { writes++; return write.apply(this, a) }
  for (let i = 0; i < 60; i++) {
    type('x')
    // (If the power went now...)
    if (doc.state.unsent) assert.equal(disk().unsent, true)
    await sleep(25)
  }
  assert.ok(writes <= 6, `${writes} writes for 60 letters`)
  for (let i = 0; i < 80 && (disk().unsent || disk().unbased); i++) await sleep(50)
  assert.deepEqual([doc.state.unsent, disk().unsent, disk().unbased], [false, false, false], 'and then it says so')
  assert.equal(bob.getDoc(at).ydoc.getText('t').toString(), doc.ydoc.getText('t').toString())

  // Closed a moment after: what was still to be written is.
  type('y')
  for (let i = 0; i < 40 && doc.state.unsent; i++) await sleep(20)
  assert.equal(disk().unsent, true)
  ann.closeDoc(at)
  assert.equal(disk().unsent, false)
})
