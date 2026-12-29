// commonForms: respondents add sealed answers and nothing else; only people
// who can edit open them; answers wait on a relay when nobody who can edit
// is online.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import createTestnet from 'hyperdht/testnet.js'
import DHT from 'hyperdht'
import * as Y from 'yjs'
import { Drive } from '@commonplace/drive'
import { RelayServer } from '@commonplace/server/relay'
import { formsApp } from '@commonplace/forms'
import { answersIn, readQuestions, addQuestion, updateQuestion, missingAnswers, KEY_GRANTS, PUBLIC_KEY } from '@commonplace/forms/model'
import { answerText, responsesCsv } from '@commonplace/forms/convert'
import { pagesIn, shown, wrong } from '@commonplace/forms/flow'
import { isResponseUpdate, responseUpdate } from '@commonplace/core'
import { formServices } from '../apps/desktop/src/forms.js'

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'cp-forms-'))
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
async function until (fn, ms = 20000, what = 'condition') {
  const end = Date.now() + ms
  while (Date.now() < end) { if (await fn()) return; await sleep(100) }
  throw new Error(`timed out waiting for ${what}`)
}

test('only brand-new answers under your own name pass as a response', () => {
  const me = 'a'.repeat(64)
  const other = 'b'.repeat(64)
  assert.equal(isResponseUpdate(responseUpdate(me, { v: 1, box: 'x' }), me), true)
  assert.equal(isResponseUpdate(responseUpdate(other, { v: 1, box: 'x' }), me), false) // someone else's name
  // Anything else: another root, a nested type, a change to an existing entry, a delete.
  const d = new Y.Doc()
  d.getMap('meta').set('title', 'Hacked')
  assert.equal(isResponseUpdate(Y.encodeStateAsUpdate(d), me), false)
  const n = new Y.Doc()
  n.getMap('responses').set(`${me}.0123456789abcdef`, new Y.Map())
  assert.equal(isResponseUpdate(Y.encodeStateAsUpdate(n), me), false)
  const base = new Y.Doc()
  base.getMap('responses').set(`${me}.0123456789abcdef`, { v: 1 })
  const sv = Y.encodeStateVector(base)
  base.getMap('responses').set(`${me}.0123456789abcdef`, { v: 2 })
  assert.equal(isResponseUpdate(Y.encodeStateAsUpdate(base, sv), me), false)
})

test('respondents answer, editors read, and nobody else can', async (t) => {
  const testnet = await createTestnet(3)
  const swarm = () => ({ dht: new DHT({ bootstrap: testnet.bootstrap, host: '127.0.0.1' }), refreshMs: 500 })
  const make = async (name) => {
    const d = new Drive({ dataDir: tmp(), apps: [formsApp], swarm: swarm(), lan: false })
    d.setProfile({ name })
    await d.start()
    return d
  }
  const owner = await make('Maya')
  const sam = await make('Sam')
  const ana = await make('Ana')
  t.after(async () => { for (const d of [owner, sam, ana]) await d.stop(); await testnet.destroy() })
  const forms = { owner: formServices(owner), sam: formServices(sam), ana: formServices(ana) }
  forms.owner.watch()

  const docId = await owner.create('form', 'Potluck')
  const ydoc = owner.getDoc(docId).ydoc
  const dish = addQuestion(ydoc, { type: 'choice', title: 'What will you bring?' })
  updateQuestion(ydoc, dish, { options: ['Salad', 'Bread', 'Dessert'], required: true })
  forms.owner.setup(docId)
  assert.deepEqual(forms.owner.responses(docId), [])

  const link = owner.invite(docId, 'respondent')
  await sam.join(link)
  await ana.join(link)
  await until(() => sam.describe(docId)?.role === 'respondent' && ana.describe(docId)?.role === 'respondent', 30000, 'both admitted as respondents')
  // (Each respondent needs the questions and the form's public key before
  // they can answer; they arrive separately, and not always in order.)
  const ready = (d) => readQuestions(d.getDoc(docId).ydoc).length === 2 && !!d.getDoc(docId).ydoc.getMap(KEY_GRANTS).get(PUBLIC_KEY)
  await until(() => ready(sam) && ready(ana), 30000, 'sam and ana to get the form')

  // A respondent can't change the form.
  sam.getDoc(docId).ydoc.getMap('meta').set('title', 'Sam’s form')
  const [name] = readQuestions(sam.getDoc(docId).ydoc)
  assert.deepEqual(missingAnswers(readQuestions(sam.getDoc(docId).ydoc), {}), [dish])
  forms.sam.submit(docId, { [name.id]: 'Sam', [dish]: 'Bread' })
  forms.ana.submit(docId, { [dish]: 'Dessert' })

  await until(() => forms.owner.responses(docId).length === 2, 30000, 'both answers to reach the owner')
  const got = forms.owner.responses(docId)
  assert.deepEqual(got.map((r) => r.answers[dish]).sort(), ['Bread', 'Dessert'])
  assert.equal(got.find((r) => r.answers[dish] === 'Bread').name, 'Sam')
  assert.equal(ydoc.getMap('meta').get('title'), 'Potluck')
  // Respondents get each other's entries, sealed, and can't open them.
  await until(() => ana.getDoc(docId).ydoc.getMap('responses').size === 2, 30000, 'ana to receive both sealed entries')
  assert.equal(forms.ana.responses(docId), null)
  const csv = forms.owner.csv(docId)
  assert.match(csv, /What will you bring\?/)
  assert.match(csv, /Bread/)
  assert.equal(responsesCsv([], []).trim(), 'Submitted,Name')

  // Making someone an editor gives them the key; they read the earlier answers.
  owner.setMemberRole(docId, sam.me().userId, 'editor')
  await until(() => sam.describe(docId)?.role === 'editor', 30000, 'sam to become an editor')
  await until(() => forms.sam.responses(docId)?.length === 2, 30000, 'sam to open the answers')
})

test('answers wait on a relay until someone who can edit comes online', async (t) => {
  const testnet = await createTestnet(3)
  const swarm = () => ({ dht: new DHT({ bootstrap: testnet.bootstrap, host: '127.0.0.1' }), refreshMs: 500 })
  const relay = new RelayServer({ dir: tmp(), swarm: { dht: new DHT({ bootstrap: testnet.bootstrap, host: '127.0.0.1' }) } })
  await relay.start()
  const ownerDir = tmp()
  const opts = { apps: [formsApp], lan: false }
  let owner = new Drive({ dataDir: ownerDir, swarm: swarm(), ...opts })
  const sam = new Drive({ dataDir: tmp(), swarm: swarm(), ...opts })
  t.after(async () => { await owner.stop(); await sam.stop(); await relay.stop(); await testnet.destroy() })
  owner.setProfile({ name: 'Maya' })
  sam.setProfile({ name: 'Sam' })
  await owner.start()
  await sam.start()
  owner.addAlwaysOn({ key: relay.key, token: 'none', name: 'Relay' })
  const docId = await owner.create('form', 'Survey')
  formServices(owner).setup(docId)
  const link = owner.invite(docId, 'respondent')
  await sam.join(link)
  await until(() => sam.describe(docId)?.role === 'respondent' && readQuestions(sam.getDoc(docId).ydoc).length, 30000, 'sam admitted with the questions')
  await until(() => owner.describe(docId).kept[0]?.online && sam.describe(docId).kept[0]?.online, 30000, 'both on the relay')
  await owner.stop()

  // Sam answers while Maya is offline; the answer waits on the relay.
  const [q] = readQuestions(sam.getDoc(docId).ydoc)
  formServices(sam).submit(docId, { [q.id]: 'Sam from the relay' })
  await sleep(1500)
  await sam.stop()

  owner = new Drive({ dataDir: ownerDir, swarm: swarm(), ...opts })
  await owner.start()
  await until(() => formServices(owner).responses(docId)?.length === 1, 30000, 'the answer to arrive from the relay')
  assert.equal(formServices(owner).responses(docId)[0].answers[q.id], 'Sam from the relay')
})

const Q = (id, type, more = {}) => ({ id, type, title: id, ...more })
test('what’s asked goes by what was answered', () => {
  const list = [
    Q('eat', 'choice', { options: ['Yes', 'No'], required: true }),
    Q('what', 'checkboxes', { options: ['Fish', 'Nuts'], only: { q: 'eat', has: ['Yes'] } }),
    Q('nuts', 'short', { required: true, only: { q: 'what', has: ['Nuts'] } }),
    Q('p2', 'page', { only: { q: 'eat', has: ['No'] } }),
    Q('why', 'long', { required: true }),
    Q('gone', 'short', { only: { q: 'removed', has: ['x'] } })
  ]
  const on = (a) => [...shown(list, a)].join()
  assert.equal(on({}), 'eat')
  assert.equal(on({ eat: 'Yes', what: ['Nuts'] }), 'eat,what,nuts')
  assert.equal(on({ eat: 'No', what: ['Nuts'] }), 'eat,p2,why,gone', 'what depends on something that isn’t asked isn’t either')
  assert.deepEqual(pagesIn(list).map((p) => p.questions.length), [3, 2])
  assert.deepEqual(answersIn(list.map((q) => ({ ...q, only: q.only })), { eat: 'Yes', what: ['Fish'], why: 'x', nuts: 'x' }), { eat: 'Yes', what: ['Fish'] })
  assert.equal(answersIn(list, { eat: 'No' }), null)
  // Round in a circle, or on itself: it just isn't asked.
  assert.equal(shown([Q('a', 'choice', { only: { q: 'b', has: ['x'] } }), Q('b', 'choice', { only: { q: 'a', has: ['x'] } })], { a: 'x', b: 'x' }).size, 0)
})

test('each kind of question takes only its own kind of answer', () => {
  const list = [Q('n', 'number', { min: 2, max: 9 }), Q('e', 'email'), Q('r', 'rating', { high: 5 }), Q('g', 'grid', { rows: ['A', 'B'], options: ['1', '2'] }), Q('k', 'ranking', { options: ['x', 'y'] }), Q('t', 'time'), Q('f', 'file', { required: true })]
  const sent = { n: 4, e: ' a@b.co ', r: 5, g: { A: '1', B: '3', C: '1', __proto__: 'x' }, k: ['y', 'x'], t: '09:30', f: [{ invite: 'x' }] }
  assert.deepEqual(answersIn(list, sent), { n: 4, e: 'a@b.co', r: 5, g: { A: '1' }, k: ['y', 'x'], t: '09:30' })
  assert.equal(answersIn(list, { n: 1 }), null)
  assert.equal(answersIn(list, { e: 'nobody' }), null)
  assert.deepEqual(answersIn(list, { n: '4', r: 6, g: [], k: ['x', 'x'], t: '25:00' }), {})
  assert.deepEqual([wrong({ type: 'grid', rows: ['A', 'B'], required: true }, { A: '1' }), wrong({ type: 'number' }, 'x'), wrong({ type: 'number', max: 3 }, 4)], ['missing', 'number', 'high'])
  assert.equal(answerText({ A: '1', B: '2' }), 'A: 1, B: 2')
  assert.equal(answerText([{ name: 'cv.pdf', size: 1 }, { name: 'b.pdf' }]), 'cv.pdf, b.pdf')
})

test('a choice that’s renamed is renamed where something depends on it', () => {
  const d = new Y.Doc()
  const a = addQuestion(d, { type: 'choice' })
  const b = addQuestion(d, { type: 'short' })
  updateQuestion(d, a, { options: ['Yes', 'No'] })
  updateQuestion(d, b, { only: { q: a, has: ['Yes'] } })
  updateQuestion(d, a, { options: ['Of course', 'No'] })
  assert.deepEqual(readQuestions(d)[1].only.has, ['Of course'])
  updateQuestion(d, b, { only: undefined })
  assert.equal('only' in readQuestions(d)[1], false)
})
