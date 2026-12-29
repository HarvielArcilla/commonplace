// What an organization can ask beyond who has what: signing in with the
// company's account, a record of who opened what, and keeping what's removed.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import createTestnet from 'hyperdht/testnet.js'
import DHT from 'hyperdht'
import { Drive } from '@commonplace/drive'
import { Company, cleanCompany, nonceFor } from '../packages/drive/src/company.js'
import { docsApp } from '@commonplace/docs'

const ISSUER = 'https://login.acme.test'
const DAY = 864e5
const pair = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 })
const jwk = { ...pair.publicKey.export({ format: 'jwk' }), kid: 'k1', use: 'sig' }
const b64 = (v) => Buffer.from(typeof v === 'string' ? v : JSON.stringify(v)).toString('base64url')
function note (says, { head = {}, key = pair.privateKey } = {}) {
  const body = `${b64({ alg: 'RS256', kid: 'k1', ...head })}.${b64({ iss: ISSUER, aud: 'app-1234', iat: Math.floor(Date.now() / 1000), email: 'sam@acme.test', ...says })}`
  return `${body}.${crypto.sign('RSA-SHA256', Buffer.from(body), key).toString('base64url')}`
}
const get = async (url) => {
  const said = { [`${ISSUER}/.well-known/openid-configuration`]: { issuer: ISSUER, authorization_endpoint: `${ISSUER}/ask`, token_endpoint: `${ISSUER}/token`, jwks_uri: `${ISSUER}/keys` }, [`${ISSUER}/keys`]: { keys: [jwk] } }[url]
  return { ok: Boolean(said), status: said ? 200 : 404, text: async () => JSON.stringify(said || {}) }
}

test('a note from the company is checked in every way', async () => {
  const c = new Company({ get })
  const company = cleanCompany({ issuer: `${ISSUER}/`, client: 'app-1234', domain: '@Acme.test', days: 7 })
  const who = { company, orgId: 'org1', userId: 'sam' }
  const nonce = nonceFor('org1', 'sam')
  assert.equal((await c.check(note({ nonce }), who)).email, 'sam@acme.test')
  const bad = {
    'someone else’s': note({ nonce: nonceFor('org1', 'lee') }),
    'another organization’s': note({ nonce: nonceFor('org2', 'sam') }),
    'for another app': note({ nonce, aud: 'other-app' }),
    'from another service': note({ nonce, iss: 'https://evil.test' }),
    'signed by someone else': note({ nonce }, { key: crypto.generateKeyPairSync('rsa', { modulusLength: 2048 }).privateKey }),
    'signed by nobody': `${b64({ alg: 'none' })}.${b64({ iss: ISSUER, aud: 'app-1234', nonce, iat: Date.now() / 1000 })}.`,
    'with the key as a password': note({ nonce }, { head: { alg: 'HS256' } }),
    'from the future': note({ nonce, iat: Date.now() / 1000 + 9999 }),
    'too old': note({ nonce, iat: Date.now() / 1000 - 8 * 86400 }),
    'another domain': note({ nonce, email: 'sam@acme.test.evil.test' }),
    'an unconfirmed address': note({ nonce, email_verified: false }),
    nothing: '..'
  }
  for (const [what, n] of Object.entries(bad)) await assert.rejects(c.check(n, who), Error, what)
  const changed = note({ nonce }).split('.')
  changed[1] = b64({ iss: ISSUER, aud: 'app-1234', nonce, iat: Date.now() / 1000, email: 'boss@acme.test' })
  await assert.rejects(c.check(changed.join('.'), who))
  for (const v of [{ issuer: 'http://a.test', client: 'app-1234' }, { issuer: 'nope', client: 'app-1234' }, { issuer: ISSUER, client: '<b>' }, { issuer: ISSUER, client: 'app-1234', domain: 'x y' }]) assert.throws(() => cleanCompany(v))
  await assert.rejects(new Company({ get: async () => ({ ok: true, text: async () => JSON.stringify({ issuer: 'https://other.test' }) }) }).about(ISSUER))
})

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
async function until (fn, what, ms = 40000) {
  const end = Date.now() + ms
  while (Date.now() < end) { if (await fn()) return; await sleep(100) }
  throw new Error(`timed out waiting for ${what}`)
}
const uid = (d) => d.identity.userId

async function acme (t) {
  const testnet = await createTestnet(3)
  const make = async (name) => {
    const d = new Drive({ dataDir: fs.mkdtempSync(path.join(os.tmpdir(), 'cp-care-')), apps: [docsApp], swarm: { dht: new DHT({ bootstrap: testnet.bootstrap, host: '127.0.0.1' }), refreshMs: 500 }, lan: false })
    d.setProfile({ name })
    await d.start()
    d.company.get = get
    return d
  }
  const [maya, sam] = [await make('Maya'), await make('Sam')]
  t.after(async () => { for (const d of [maya, sam]) await d.stop().catch(() => {}); await testnet.destroy() })
  const org = await maya.createOrg('Acme')
  await sam.join(maya.orgInvite(org, { ask: false }))
  await until(() => maya.orgs()[0].people.length === 2, 'Sam in the organization')
  const folder = await maya.createOrgFolder(org, 'Plans')
  maya.setOrgAccess(org, folder, 'all', 'editor')
  const file = await maya.create('docs', 'Brief', { folderId: folder })
  await until(() => sam.describe(file), 'the file at Sam’s')
  return { maya, sam, org, folder, file }
}

test('who has signed in, and what happens to someone who hasn’t', async (t) => {
  const { maya, sam, org, folder } = await acme(t)
  await assert.rejects(maya.setOrgCompany(org, { issuer: 'https://nobody.test', client: 'app-1234' }))
  assert.throws(() => sam._run(org, () => {}))
  await maya.setOrgCompany(org, { issuer: ISSUER, client: 'app-1234', domain: 'acme.test', days: 7 })
  await until(() => sam.orgs()[0].company, 'the rule at Sam’s')
  const asked = sam.orgSignedIn(org)
  assert.deepEqual([asked.asked, asked.ok, asked.signed], [true, true, false], 'a while to do it in')
  await assert.rejects(sam.proveIn(org, note({ nonce: nonceFor(org, uid(maya)) })))
  await sam.proveIn(org, note({ nonce: nonceFor(org, uid(sam)) }))
  assert.equal(sam.orgSignedIn(org).email, 'sam@acme.test')
  await until(() => maya.orgs()[0].people.find((p) => p.me === false).signIn.signed, 'an admin has it down')
  // Later, and Sam can't sign in any more: the folder goes.
  const late = Date.now() + 11 * DAY
  const admins = new Set([uid(maya)])
  assert.equal(maya._staysIn(org, uid(sam), admins, Date.now() + 9 * DAY), true, 'a few days’ grace')
  assert.equal(maya._staysIn(org, uid(sam), admins, late), false)
  assert.equal(maya._staysIn(org, uid(maya), admins, late), true, 'an admin is never shut out')
  const stays = maya._staysIn
  maya._staysIn = (o, u, a) => stays.call(maya, o, u, a, late)
  maya._tend(org)
  await until(() => sam.describe(folder)?.ended || !sam.engine.access(folder)?.role, 'the folder ended at Sam’s')
  maya._staysIn = stays
  maya._tend(org)
  await until(() => sam.engine.access(folder)?.role === 'editor', 'and is back')
})

test('who opened what, told to admins alone', async (t) => {
  const { maya, sam, org, file } = await acme(t)
  sam.markOpened(file)
  assert.equal(sam._openings, null, 'nothing is noted unless it’s asked for')
  maya.setOrgRules(org, { records: true })
  await until(() => sam.orgRules(org).records, 'the rule at Sam’s')
  sam.markOpened(file)
  sam.markOpened(file)
  await until(() => maya.orgOpened(org).length === 1, 'the record')
  assert.deepEqual(maya.orgOpened(org).map((x) => [x.byName, x.title]), [['Sam', 'Brief']])
  await until(() => { sam._sendOpened(org); return !sam._openings.waiting.length }, 'nothing left to tell')
  assert.throws(() => sam.orgOpened(org))
  // Made-up entries don't get in.
  maya._heardOpened(org, { userId: 'f'.repeat(64) }, [{ n: 9, id: file, at: Date.now() }])
  maya._heardOpened(org, { userId: uid(sam) }, [null, { n: 'x' }, { n: 5, id: '../..', at: Date.now() }, { n: 6, id: file, at: Date.now() + DAY }])
  assert.equal(maya.orgOpened(org).length, 1)
})

test('a file taken out of a folder is kept, and can be put back', async (t) => {
  const { maya, sam, org, folder, file } = await acme(t)
  maya.setOrgRules(org, { keepDays: 30 })
  await until(() => sam.engine.access(folder)?.role === 'editor', 'Sam’s an editor')
  sam.moveFile(file, null)
  await until(() => maya.orgs()[0].held.length === 1, 'it’s being kept')
  assert.equal(maya.orgs()[0].held[0].title, 'Brief')
  assert.equal(maya.list().some((f) => f.docId === file), false)
  await maya.remove(file)
  assert.equal(maya.orgHeld(org).length, 1, 'not even by hand')
  maya.putBackHeld(org, file)
  await until(() => maya.list().some((f) => f.docId === file) && !maya.orgHeld(org).length, 'it’s back')
  await until(() => sam.shared.placeOf(file) === folder, 'and in the folder at Sam’s')
  sam.moveFile(file, null)
  await until(() => maya.orgHeld(org).length === 1, 'kept again')
  maya._dropHeld(Date.now() + 31 * DAY)
  await until(() => !maya.describe(file), 'gone when its time is up')
})
