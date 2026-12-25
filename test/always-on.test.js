// Always-on computers (packages/server): setting one up by a code, having it
// keep a folder sealed or in full, and moving between the two without a gap.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import * as Y from 'yjs'
import createTestnet from 'hyperdht/testnet.js'
import DHT from 'hyperdht'
import { Backups, Drive, findInSafe, newRecoveryKey, restoreBackup } from '@commonplace/drive'
import { docsApp, CONTENT_FIELD } from '@commonplace/docs'
import { AlwaysOn } from '@commonplace/server'

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'cp-on-'))
async function until (fn, ms = 30000, what = 'condition') {
  const end = Date.now() + ms
  while (Date.now() < end) { if (await fn()) return; await new Promise((resolve) => setTimeout(resolve, 100)) }
  throw new Error(`timed out waiting for ${what}`)
}
const text = (drive, docId) => (drive.getDoc(docId) ? docsApp.preview(drive.getDoc(docId).ydoc) : '')
function write (drive, docId, str) {
  const ydoc = drive.getDoc(docId).ydoc
  ydoc.transact(() => {
    const frag = ydoc.getXmlFragment(CONTENT_FIELD)
    if (!frag.length) { const p = new Y.XmlElement('paragraph'); p.insert(0, [new Y.XmlText()]); frag.insert(0, [p]) }
    const t = frag.get(0).get(0)
    t.insert(t.length, str)
  }, 'renderer')
}
const allBytes = (dir) => fs.readdirSync(dir, { recursive: true }).map((f) => path.join(dir, f)).filter((f) => fs.statSync(f).isFile()).map((f) => fs.readFileSync(f).toString('latin1')).join('')

async function setUp (t) {
  const testnet = await createTestnet(3)
  const net = () => ({ dht: new DHT({ bootstrap: testnet.bootstrap, host: '127.0.0.1' }) })
  const all = []
  t.after(async () => { for (const x of all) await x.stop().catch(() => {}); await testnet.destroy() })
  const person = async (name, dataDir = tmp()) => { const d = new Drive({ dataDir, apps: [docsApp], swarm: { ...net(), refreshMs: 500 }, lan: false }); all.push(d); d.on('error', () => {}); d.setProfile({ name }); await d.start(); return d }
  const box = async (more = {}) => { const b = new AlwaysOn({ dir: tmp(), name: 'office-pi', reads: true, swarm: net, lan: false, apps: [docsApp], ...more }); all.push(b); await b.start(); return b }
  const pair = async (drive, b, code = b.showCode()) => { const seen = []; const key = await drive.pairAlwaysOn(code, { swarm: net, lan: false, confirm: async (them, words) => { await until(() => b.code?.met, 5000, 'the words there'); seen.push(them, words, b.code.met.words); return true } }); return { key, seen } }
  return { net, person, box, pair }
}

test('set up by a code: both show the same words, and only then does anyone get anything', async (t) => {
  const { person, box, pair, net } = await setUp(t)
  const pi = await box()
  const alice = await person('Alice')
  const code = pi.showCode()
  assert.match(code, /^\w{4}-\w{4}-\w{4}$/)
  const { key, seen } = await pair(alice, pi, code)
  assert.equal(key, pi.relay.key)
  assert.deepEqual(seen[0], { name: 'office-pi', reads: true })
  assert.deepEqual(seen[1], seen[2], 'the same words on both')
  await until(() => alice.alwaysOn()[0]?.said, 20000, 'it to say how it is')
  const [mine] = alice.alwaysOn()
  assert.ok(mine.online && mine.reads && mine.forNew)
  assert.deepEqual(mine.said.people.map((p) => [p.name, p.me]), [['Alice', true]])
  assert.ok(!fs.readFileSync(pi.file, 'utf8').includes(alice.mineMap.get(key).token), 'tokens are kept hashed')

  // Someone who read the code later gets nothing, and someone who guesses at
  // a token neither.
  const mallory = await person('Mallory')
  await assert.rejects(mallory.pairAlwaysOn(code, { swarm: net, lan: false, expiresIn: 4000, confirm: async () => true }), /already used|was found/)
  mallory.addAlwaysOn({ key, token: 'guess', name: 'office-pi' })
  await until(() => mallory.alwaysOn()[0].said?.problem, 20000, 'the refusal')
  assert.match(mallory.alwaysOn()[0].said.problem, /This computer no longer recognizes you\. Pair/)
  // A no on either side leaves nothing behind.
  await assert.rejects(alice.pairAlwaysOn(pi.showCode(), { swarm: net, lan: false, confirm: async () => false }), /Stopped, because the words didn’t match\./)
  assert.equal(pi.saved.people.length, 1)
  // Its name and limit can be changed from afar, and a code asked for.
  await alice.askAlwaysOn(key, 'set', { name: 'Attic', limitGB: 7 })
  assert.equal(alice.alwaysOn()[0].name, 'Attic')
  assert.equal(pi.relay.quotaBytes, 7 * 1024 ** 3)
  const { code: another } = await alice.askAlwaysOn(key, 'code')
  const bob = await person('Bob')
  await pair(bob, pi, another)
  assert.equal(pi.saved.people.length, 2)
})

test('a folder goes from sealed to a full copy, to sealed again, to none, and is never missing', async (t) => {
  const { person, box, pair } = await setUp(t)
  const pi = await box()
  const aliceDir = tmp()
  let alice = await person('Alice', aliceDir)
  const { key } = await pair(alice, pi)
  const folder = await alice.createSharedFolder('Harbour')
  const doc = await alice.create('docs', 'Plan', { folderId: folder })
  write(alice, doc, 'Heron count: 14.')
  const photo = path.join(tmp(), 'photo.bin')
  fs.writeFileSync(photo, Buffer.alloc(700000, 'quay-photo '))
  const upload = await alice.upload(photo, { folderId: folder })
  const how = () => alice.keptBy(folder).map((k) => `${k.how}${k.still ? ` (${k.still} still)` : ''}`)
  assert.deepEqual(how(), ['sealed'])
  assert.equal(alice.describe(doc).kept[0].from, folder, 'a file in it is kept as it is')
  await until(() => alice.sealedOn(doc, key) && alice.sealedOn(upload, key), 30000, 'sealed copies')
  assert.ok(!allBytes(pi.dir).includes('Heron') && !allBytes(pi.dir).includes('quay-photo'), 'which it can’t read')
  const sealedBytes = pi.relay.usedBytes
  assert.ok(sealedBytes > 700000)

  // In full: a member, with everything, and the sealed copies gone.
  alice.setKept(folder, key, 'full')
  assert.deepEqual(how(), ['full (sealed still)'])
  await until(() => how()[0] === 'full', 60000, 'the full copy')
  assert.equal(text(pi.drive, doc), 'Heron count: 14.')
  assert.ok(pi.drive.uploads.status(upload).ready)
  await until(() => pi.relay.usedBytes < sealedBytes - 700000, 10000, 'the sealed copies to go')
  assert.equal(alice.engine.membership(folder).member(pi.drive.identity.userId).role, 'manager')

  // Alice goes, having sent Bob a link: the server lets him in, by itself.
  const link = alice.invite(folder, 'editor')
  await alice.stop()
  const bob = await person('Bob')
  await bob.join(link)
  await until(() => text(bob, doc) === 'Heron count: 14.', 40000, 'Bob to get it from the server')
  await until(() => pi.drive.engine.membership(folder).member(bob.identity.userId), 20000, 'Bob to be let in')
  write(bob, doc, ' Bob saw two.')
  await until(() => text(pi.drive, doc).endsWith('two.'), 20000, 'the server to have it')
  await bob.stop()
  alice = await person('Alice', aliceDir)
  await until(() => text(alice, doc).endsWith('two.'), 40000, 'Alice to get what Bob wrote')

  // Back to sealed: its readable copy goes once the sealed one is whole.
  const server = pi.drive.identity.userId
  alice.setKept(folder, key, 'sealed')
  assert.deepEqual(how(), ['sealed (full still)'])
  assert.ok(alice.engine.membership(folder).member(server))
  await until(() => how()[0] === 'sealed', 60000, 'the sealed copy')
  assert.ok(!alice.engine.membership(folder).member(server), 'it’s out of the folder')
  await until(() => !pi.drive.files.has(folder) && !pi.drive.files.has(doc) && !Object.keys(pi.saved.keeps).length, 30000, 'its copy to go')
  write(alice, doc, ' And then?')
  await until(() => alice.sealedOn(doc, key) && alice.sealedOn(folder, key) && alice.sealedOn(upload, key), 30000, 'the relay to have it all, under the new key')

  // None: the space is given back.
  alice.setKept(folder, key, null)
  assert.deepEqual(how(), [])
  await until(() => pi.relay.usedBytes < 100000, 10000, 'the space back')
})

test('changes made while it’s off are carried out when it’s back', async (t) => {
  const { person, box, pair } = await setUp(t)
  const dir = tmp()
  let pi = await box({ dir })
  const alice = await person('Alice')
  const { key } = await pair(alice, pi)
  alice.setForNew(key, false)
  const folder = await alice.createSharedFolder('Harbour')
  const doc = await alice.create('docs', 'Plan', { folderId: folder })
  write(alice, doc, 'One.')
  assert.deepEqual(alice.keptBy(folder), [])
  await pi.stop()
  await until(() => !alice.alwaysOn()[0].online, 20000, 'it to be off')
  alice.setKept(folder, key, 'full')
  pi = await box({ dir })
  await until(() => text(pi.drive, doc) === 'One.', 60000, 'it to have the folder')
  await until(() => alice.keptBy(folder)[0].online, 20000, 'it to show as there')
  await pi.stop()
  alice.setKept(folder, key, null)
  pi = await box({ dir })
  await until(() => !pi.drive.files.has(folder) && !Object.keys(pi.saved.keeps).length, 60000, 'its copy to go')
})

test('only sealed copies where that’s all it’s for, and a file of its own', async (t) => {
  const { person, box, pair } = await setUp(t)
  const pi = await box({ reads: false })
  const alice = await person('Alice')
  const { key } = await pair(alice, pi)
  const folder = await alice.createSharedFolder('Harbour')
  assert.throws(() => alice.setKept(folder, key, 'full'), /can only be a relay/)
  await until(() => alice.alwaysOn()[0].said, 20000, 'its first word')
  await pi.set({ reads: true })
  await until(async () => { await alice.askAlwaysOn(key, 'status'); return alice.alwaysOn()[0].reads }, 20000, 'word that it can')
  const mine = await alice.create('docs', 'Mine')
  write(alice, mine, 'Alone.')
  assert.throws(() => alice.setKept(mine, key, 'full'), /Share this first\. Until then, a relay/)
  const link = alice.invite(mine, 'viewer')
  alice.setKept(mine, key, 'full')
  await until(() => alice.keptBy(mine)[0].how === 'full' && !alice.keptBy(mine)[0].still, 60000, 'the full copy of one file')
  await alice.stop()
  const bob = await person('Bob')
  await bob.join(link)
  await until(() => text(bob, mine) === 'Alone.', 40000, 'Bob to get it from the server')
})

test('meeting nobody but always-on computers works with a full copy too', async (t) => {
  const { person, box, pair } = await setUp(t)
  const pi = await box()
  const alice = await person('Alice')
  const bob = await person('Bob')
  const { key } = await pair(alice, pi)
  const folder = await alice.createSharedFolder('Harbour')
  const doc = await alice.create('docs', 'Plan', { folderId: folder })
  write(alice, doc, 'One.')
  await bob.join(alice.invite(folder, 'editor'))
  await until(() => text(bob, doc) === 'One.', 40000, 'Bob to have it')
  alice.setKept(folder, key, 'full')
  await until(() => alice.keptBy(folder)[0].how === 'full' && !alice.keptBy(folder)[0].still && bob.keptBy(folder)[0]?.how === 'full', 60000, 'the full copy')
  await alice.setNetwork({ relaysOnly: true })
  const known = new Set([pi.relay.key, pi.drive.transport.swarm.keyPair.publicKey.toString('hex')])
  await until(() => alice.keptBy(folder)[0].online, 30000, 'Alice to meet the server')
  write(bob, doc, ' Two.')
  await until(() => text(alice, doc) === 'One. Two.', 30000, 'Bob’s words by way of the server')
  for (const s of alice.transport.swarm.connections) assert.ok(known.has(s.remotePublicKey.toString('hex')), 'nobody else sees where Alice is')
})

test('an organization’s own computer does an admin’s work while the admins are away', async (t) => {
  const { person, box, pair } = await setUp(t)
  const pi = await box()
  const alice = await person('Alice')
  const bob = await person('Bob')
  const { key } = await pair(alice, pi)
  const org = await alice.createOrg('Quay')
  const folder = await alice.createOrgFolder(org, 'Everyone')
  alice.setOrgAccess(org, folder, 'all', 'editor')
  const doc = await alice.create('docs', 'Welcome', { folderId: folder })
  write(alice, doc, 'Hello.')
  alice.setKept(org, key, 'full')
  await until(() => text(pi.drive, doc) === 'Hello.' && pi.drive.engine.access(folder)?.owns, 60000, 'the server to have the organization’s folder')
  await until(() => !alice.keptBy(org)[0].still, 20000, 'it settled')
  const link = alice.orgInvite(org, { ask: false })
  await alice.stop()
  await bob.join(link)
  await until(() => text(bob, doc) === 'Hello.', 60000, 'Bob to be given the folder with no person who’s an admin there')
})

// The promise the introduction makes (screen "If your computer breaks").
test('a computer that broke: the recovery key alone brings everything back from an always-on computer', async (t) => {
  const { net, person, box, pair } = await setUp(t)
  const pi = await box({ reads: false })
  const oldDir = tmp()
  const alice = await person('Alice', oldDir)
  const bob = await person('Bob')
  const { key } = await pair(alice, pi)
  await until(() => alice.alwaysOn()[0].online, 20000, 'it to be there')
  const folder = alice.createFolder('Letters')
  const mine = await alice.create('docs', 'Dear Ada', { folderId: folder })
  write(alice, mine, 'Only on my laptop')
  const bytes = crypto.randomBytes(600 * 1024)
  const photo = path.join(tmp(), 'photo.jpg')
  fs.writeFileSync(photo, bytes)
  const upload = await alice.upload(photo)
  const team = await alice.createSharedFolder('Team')
  const plan = await alice.create('docs', 'Plan', { folderId: team })
  write(alice, plan, 'Ship it')
  await bob.join(alice.invite(team))
  await until(() => text(bob, plan) === 'Ship it', 30000, 'Bob to have the plan')

  const backups = new Backups({ drive: alice, dataDir: oldDir })
  const { recoveryKey } = backups.create()
  await until(() => backups.status().safes[0]?.at, 20000, 'the way back in to be left there')
  const keptAll = () => [mine, upload, team, plan].every((id) => alice.sealedOn(id, key))
  await until(keptAll, 30000, 'it to have every file')
  // It holds nothing it can read, and not the key.
  const disk = allBytes(pi.dir)
  for (const secret of ['Dear Ada', 'Only on my laptop', recoveryKey, recoveryKey.replace(/-/g, '')]) assert.ok(!disk.includes(secret))

  const { userId } = alice.me()
  backups.destroy()
  await alice.stop()
  await bob.stop() // nobody else is about either
  fs.rmSync(oldDir, { recursive: true })

  // Another key finds nothing.
  assert.equal(await findInSafe(newRecoveryKey(), { swarm: net(), ms: 3000 }), null)
  // (Typed as people type.)
  const found = await findInSafe(recoveryKey.toLowerCase().replace(/-/g, ' '), { swarm: net() })
  assert.ok(found)
  const newDir = tmp()
  const { count } = await restoreBackup({ payload: found.payload, dataDir: newDir, recoveryKey })
  assert.equal(count, 3)
  const back = await person('', newDir)
  assert.equal(back.me().userId, userId)
  await until(() => text(back, mine) === 'Only on my laptop', 30000, 'the letter')
  await until(() => text(back, plan) === 'Ship it', 30000, 'the plan')
  assert.equal(back.describe(mine).folderId, folder)
  assert.equal(back.describe(plan).role, 'owner')
  await until(() => { if (!back.describe(upload).upload?.ready) back.approveDownload(upload); return back.describe(upload).upload?.ready }, 30000, 'the photo')
  assert.deepEqual(back.uploads.read(upload), bytes)

  // And it goes on: the same key works for the new computer too.
  const again = new Backups({ drive: back, dataDir: newDir })
  again.adoptKey(recoveryKey)
  write(back, mine, ', and back')
  await again.leave()
  await until(() => again.status().safes[0]?.at, 20000, 'it to be left again')
  // Turned off, nothing's left to find.
  again.stop()
  again.destroy()
  await until(() => !pi.saved.people.some((p) => p.safe), 10000, 'it to go')
})
