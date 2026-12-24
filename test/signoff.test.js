// Asking people to approve a file or read it: anyone who can comment can
// answer, only for themselves, and it shows when the file's changed since.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import createTestnet from 'hyperdht/testnet.js'
import DHT from 'hyperdht'
import * as Y from 'yjs'
import { Drive } from '@commonplace/drive'
import { docsApps, CONTENT_FIELD } from '@commonplace/docs'
import { isCommentUpdate } from '@commonplace/core/threads'
import { addAsk, setAnswer, readSignoff } from '@commonplace/core/signoff'
import { linkServices } from '../apps/desktop/src/links.js'

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'cp-signoff-'))
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
async function until (fn, what, ms = 20000) {
  const end = Date.now() + ms
  while (Date.now() < end) { if (await fn()) return; await sleep(100) }
  throw new Error(`timed out waiting for ${what}`)
}
const user = (n) => String(n).repeat(64)
const type = (ydoc, s) => { const p = new Y.XmlElement('paragraph'); const t = new Y.XmlText(); t.insert(0, s); p.insert(0, [t]); ydoc.getXmlFragment(CONTENT_FIELD).insert(0, [p]) }
const change = (base, fn) => { const copy = new Y.Doc(); Y.applyUpdate(copy, Y.encodeStateAsUpdate(base)); const at = Y.encodeStateVector(copy); fn(copy); return Y.encodeStateAsUpdate(copy, at) }

test('someone who can comment may answer for themselves and nobody else', () => {
  const doc = new Y.Doc()
  addAsk(doc, { id: 'abcd', kind: 'approve', by: user(1) })
  const answers = (who) => change(doc, (d) => setAnswer(d, 'abcd', who, { yes: true, at: 1, sig: '' }))
  assert.ok(isCommentUpdate(doc, answers(user(2)), user(2)))
  assert.ok(!isCommentUpdate(doc, answers(user(3)), user(2)), 'for someone else')
  assert.ok(!isCommentUpdate(doc, answers(user(2))), 'from nobody in particular')
  assert.ok(!isCommentUpdate(doc, change(doc, (d) => addAsk(d, { id: 'zzzz', kind: 'read', by: user(2) })), user(2)), 'asking')
  // One that isn't signed by whoever it says is as good as not there.
  setAnswer(doc, 'abcd', user(2), { yes: true, at: 1, sig: 'x' })
  assert.deepEqual(readSignoff(doc, 'f', () => false)[0].answers, [])
})

test('asking, answering, and changing it afterwards', async (t) => {
  const testnet = await createTestnet(3)
  const make = (name) => { const d = new Drive({ dataDir: tmp(), apps: docsApps, swarm: { dht: new DHT({ bootstrap: testnet.bootstrap, host: '127.0.0.1' }), refreshMs: 500 }, lan: false }); d.setProfile({ name }); return d }
  const [ada, sam] = [make('Ada'), make('Sam')]
  t.after(async () => { await ada.stop(); await sam.stop(); await testnet.destroy() })
  await ada.start()
  await sam.start()

  const folder = await ada.createSharedFolder('Team')
  const docId = await ada.create('markdown', 'Prices', { folderId: folder })
  type(ada.getDoc(docId).ydoc, 'Ten each.')
  await sam.join(ada.invite(folder, 'commenter'))
  await until(() => sam.glance(docId).preview === 'Ten each.', 'Sam to have it')

  const ask = ada.askSignoff(docId, { kind: 'approve', due: '2027-01-08', note: 'By Friday?' })
  await until(() => sam.waitingForMe().length === 1, 'the ask to arrive')
  assert.deepEqual(sam.waitingForMe().map((w) => [w.title, w.byName, w.due, w.note]), [['Prices', 'Ada', '2027-01-08', 'By Friday?']])
  await until(() => sam.activity.list().some((i) => i.kind === 'askApprove'), 'Sam to be told')
  assert.throws(() => sam.askSignoff(docId, { kind: 'read' }), /can edit/)
  assert.equal(ada.describe(docId).signoff.approve.state, 'waiting')

  sam.answerSignoff(docId, ask, { yes: false, note: 'Too low.' })
  assert.equal(sam.waitingForMe().length, 0)
  await until(() => ada.describe(docId).signoff.approve.state === 'changes', 'the answer to arrive')
  await until(() => ada.activity.list().some((i) => i.kind === 'notYet' && i.text === 'Too low.'), 'Ada to be told')

  sam.answerSignoff(docId, ask, { yes: true })
  await until(() => ada.describe(docId).signoff.approve.state === 'done', 'it to be approved')
  const said = () => ada.signoff(docId).asks[0].people.find((p) => p.name === 'Sam').answer
  assert.equal(said().since, false)
  type(ada.getDoc(docId).ydoc, 'Twelve each.')
  assert.equal(said().since, true, 'it says the page changed since')
  const again = ada.askAgain(docId, ask)
  await until(() => sam.waitingForMe()[0]?.id === again, 'to be asked again')

  // A folder's home page, its updates, and one more in a list of pages.
  const home = await ada.makeHome(folder)
  const links = linkServices(ada)
  const update = await links.newPage(home, 'Week 1', { props: { kind: 'update' } })
  assert.match(ada.describe(update).preview, /What happened/)
  const front = links.front(folder)
  assert.deepEqual([front.docId, front.updates.map((u) => u.title)], [home, ['Week 1']])
  ada.askSignoff(update, { kind: 'approve' })
  assert.deepEqual(links.wikiQuery(home, { where: 'approval = waiting', sort: 'title' }).map((p) => p.title), ['Prices', 'Week 1'])
  await until(() => sam.listFolders().find((f) => f.id === folder)?.home === home, 'Sam to have the home page')
})
