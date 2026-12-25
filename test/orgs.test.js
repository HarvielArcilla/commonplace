// Organizations (docs/MODEL.md): groups give folders, admins co-own them,
// rules hold, and someone who leaves is out of everything, whoever's online.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import createTestnet from 'hyperdht/testnet.js'
import DHT from 'hyperdht'
import * as Y from 'yjs'
import { Drive } from '@commonplace/drive'
import { docsApp, CONTENT_FIELD } from '@commonplace/docs'

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'cp-orgs-'))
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

const people = (d, id) => Object.fromEntries((d.describe(id)?.members || []).filter((m) => !m.pending).map((m) => [m.name, m.role]))
const org = (d) => d.orgs()[0]
const uid = (d) => d.identity.userId

test('groups give folders, and taking someone out takes them back', async (t) => {
  const { drives } = await network(t, ['Maya', 'Sam', 'Lee', 'Ana', 'Zoe'])
  const { Maya: maya, Sam: sam, Lee: lee, Ana: ana, Zoe: zoe } = drives
  const id = await maya.createOrg('  Acme  Ltd ')
  assert.equal(org(maya).name, 'Acme Ltd')
  assert.equal(maya.list().length, 0, 'not a file')
  await sam.join(maya.orgInvite(id, { ask: false }))
  await lee.join(maya.orgInvite(id, { ask: false }))
  await ana.join(maya.orgInvite(id))
  await until(() => org(maya).requests.length === 1 && org(maya).people.length === 3 && org(ana).waiting, 40000, 'two in and one asking')
  maya.approveRequest(id, uid(ana))
  await until(() => org(ana).people.length === 4 && !org(ana).waiting, 40000, 'Ana to be in')
  assert.throws(() => ana.setOrgGroup(id, 'Mine'), /Only the organization/)

  // Who gets what.
  const design = maya.setOrgGroup(id, 'Design')
  maya.setInGroup(id, design, uid(lee), true)
  const brand = await maya.createOrgFolder(id, 'Brand')
  const news = await maya.createOrgFolder(id, 'News')
  const plan = await maya.create('docs', 'Plan', { folderId: brand })
  write(maya, plan, 'first')
  maya.setOrgAccess(id, brand, `g:${design}`, 'manager')
  maya.setOrgAccess(id, news, 'all', 'viewer')
  await until(() => read(lee, plan).includes('first') && lee.files.get(news)?.title === 'News' && ana.files.get(news)?.title === 'News', 40000, 'folders to arrive by themselves')
  assert.equal(lee.describe(brand).role, 'manager')
  assert.equal(ana.describe(news).role, 'viewer')
  assert.ok(!ana.files.has(brand), 'nothing for those not in the group')
  assert.equal(ana.describe(news).org.name, 'Acme Ltd')
  assert.equal(org(ana).folders.length, 1, 'nor its name')
  await until(() => people(ana, news).Lee === 'viewer', 20000, 'names of people Ana never met')

  // A second admin co-owns every folder. One folder has someone from outside.
  maya.setOrgAdmin(id, uid(sam), true)
  await zoe.join(lee.invite(brand, 'editor'))
  await until(() => sam.describe(brand)?.role === 'coowner' && sam.describe(news)?.role === 'coowner', 40000, 'Sam to have both')
  await until(() => read(zoe, plan).includes('first') && org(maya).folders.find((f) => f.id === brand).outside.length === 1, 40000, 'Zoe to have it')
  assert.throws(() => lee.setMemberRole(brand, uid(maya), 'viewer'), /not signed/)

  // Strict: nobody but admins shares, and links end.
  maya.setOrgRules(id, { outside: 'admins', linkDays: 7, copying: false, asFiles: false })
  await until(() => lee.describe(brand).role === 'editor' && !ana.describe(news).mayTake, 40000, 'the rules to hold')
  assert.throws(() => lee.invite(brand, 'viewer'), /Only the owner/)
  maya.invite(brand, 'viewer', { expiresIn: null })
  assert.ok(maya.links(brand)[0].expiresAt <= Date.now() + 7 * 864e5)

  // Lee made a folder inside, then leaves, with only Sam there to see to it.
  const inner = await lee.createSharedFolder('Drafts', brand)
  const draft = await lee.create('docs', 'Draft', { folderId: inner })
  write(lee, draft, 'by Lee')
  await until(() => read(sam, draft).includes('by Lee') && sam.describe(inner).role === 'coowner', 40000, 'Sam to co-own what Lee made')
  await maya.stop()
  delete drives.Maya
  sam.removeFromOrg(id, uid(lee))
  await until(() => !lee.files.has(brand) && !lee.files.has(plan) && !lee.files.has(news) && !lee.files.has(inner) && !lee.orgs().length, 40000, 'everything to leave Lee')
  write(sam, plan, 'second')
  write(sam, draft, 'and Sam')
  await until(() => read(zoe, plan).includes('second') && read(zoe, draft).includes('and Sam'), 40000, 'the person from outside to go on')
  assert.deepEqual([people(sam, brand), people(sam, inner).Lee], [{ Maya: 'owner', Sam: 'coowner', Zoe: 'editor' }, undefined])
  assert.equal(sam.engine.membership(inner).owner, uid(sam), 'what Lee owned has an owner')

  // The founder goes too.
  sam.removeFromOrg(id, uid(maya))
  assert.equal(sam.describe(brand).role, 'owner')
  assert.deepEqual([people(sam, brand), people(sam, news)], [{ Sam: 'owner', Zoe: 'editor' }, { Sam: 'owner', Ana: 'viewer' }])
  assert.throws(() => sam.setOrgAdmin(id, uid(sam), false), /An organization needs at least one admin\./)
  const said = sam.orgLog(id).map((e) => `${e.what} ${e.who} ${e.place}`)
  assert.ok(said.includes('removed Lee Acme Ltd') && said.includes('removed Lee Brand') && said.includes('added Ana News'))
  await until(() => org(ana).people.length === 2, 20000, 'Ana to see who’s left')
})

test('a group taken away and given back; a folder handed over and taken out again', async (t) => {
  const { drives } = await network(t, ['Maya', 'Lee'])
  const { Maya: maya, Lee: lee } = drives
  const id = await maya.createOrg('Acme')
  await lee.join(maya.orgInvite(id, { ask: false }))
  const folder = await maya.createSharedFolder('Garden')
  const doc = await maya.create('docs', 'Seeds', { folderId: folder })
  write(maya, doc, 'first')
  await until(() => org(maya).people.length === 2, 40000, 'Lee to be in')
  maya.addOrgFolder(id, folder)
  maya.setOrgAccess(id, folder, `p:${uid(lee)}`, 'editor')
  await until(() => read(lee, doc).includes('first'), 40000, 'Lee to have it')
  maya.setOrgAccess(id, folder, `p:${uid(lee)}`, null)
  await until(() => !lee.files.has(folder) && !lee.files.has(doc), 40000, 'it to go')
  maya.setOrgAccess(id, folder, 'all', 'commenter')
  await until(() => read(lee, doc).includes('first') && lee.describe(folder).role === 'commenter', 40000, 'it to come back')
  maya.removeOrgFolder(id, folder)
  await until(() => !lee.files.has(folder), 40000, 'an ordinary folder of Maya’s again')
  assert.deepEqual(people(maya, folder), { Maya: 'owner' })
  assert.ok(read(maya, doc).includes('first'))
})

test('files kept on disk go when an organization takes its folder back, but not ones changed since', async (t) => {
  const { drives } = await network(t, ['Maya'])
  const { maya } = { maya: drives.Maya }
  const root = path.join(tmp(), 'Brand')
  const id = await maya.createSharedFolder('Brand')
  const kept = await maya.create('docs', 'Kept', { folderId: id })
  const gone = await maya.create('docs', 'Gone', { folderId: id })
  for (const d of [kept, gone]) write(maya, d, 'first')
  await maya.openFolder(id, root)
  const files = [maya.diskPath(kept), maya.diskPath(gone)]
  assert.ok(files.every((f) => f && fs.existsSync(f)))
  fs.appendFileSync(files[0], '\nmy own line')
  await maya.openFolders.takeAway(id)
  assert.deepEqual(files.map((f) => fs.existsSync(f)), [true, false])
  assert.ok(!maya.listOpenFolders().some((f) => f.spaceId === id))
  // An organization's rule does the same, for its admins too.
  const org = await maya.createOrg('Acme')
  maya.addOrgFolder(org, id)
  await maya.openFolder(id, path.join(tmp(), 'Again'))
  const again = maya.diskPath(gone)
  assert.ok(fs.existsSync(again))
  maya.setOrgRules(org, { asFiles: false })
  await maya.openFolders.syncAll()
  assert.ok(!fs.existsSync(again) && !maya.diskPath(gone))
  await assert.rejects(maya.openFolder(id, path.join(tmp(), 'No')), /Sealed/)
})

test('two admins decide apart: the newer counts, and it reaches the other through a member', async (t) => {
  const { drives, make } = await network(t, ['Maya', 'Sam', 'Lee'])
  const { Maya: maya, Sam: sam, Lee: lee } = drives
  const id = await maya.createOrg('Acme')
  await sam.join(maya.orgInvite(id, { ask: false }))
  await lee.join(maya.orgInvite(id, { ask: false }))
  await until(() => org(maya).people.length === 3, 40000, 'everyone to be in')
  maya.setOrgAdmin(id, uid(sam), true)
  const group = maya.setOrgGroup(id, 'Design')
  await until(() => org(sam).admin && org(sam).groups.length === 1 && org(lee).groups.length === 1, 40000, 'Sam to be an admin')

  // Each on their own: Sam first, Maya a moment later.
  await lee.stop()
  await maya.stop()
  sam.setOrgRules(id, { linkDays: 7 })
  sam.setInGroup(id, group, uid(lee), true)
  await sam.stop()
  const maya2 = await make('Maya')
  assert.equal(org(maya2).rules.linkDays, 30)
  maya2.setOrgRules(id, { linkDays: 90 })

  // Lee meets only Maya, and then only Sam.
  const lee2 = await make('Lee')
  await until(() => org(lee2).rules.linkDays === 90, 40000, 'Lee to hear from Maya')
  await sleep(500)
  await maya2.stop()
  const sam2 = await make('Sam')
  await until(() => org(sam2).rules.linkDays === 90, 40000, 'Sam to hear it from Lee')
  await until(() => sam2.activity.list().some((i) => i.kind === 'overruled'), 20000, 'Sam to be told')
  const [told] = sam2.activity.list().filter((i) => i.kind === 'overruled')
  assert.deepEqual([told.byName, told.about, told.docId], ['Maya', 'how long links work', id])
  await until(() => org(lee2).groups[0].people.includes(uid(lee)), 40000, 'what only Sam decided to stand')
  // Told once, and it’s his to decide again.
  sam2.setOrgRules(id, { linkDays: 14 })
  const maya3 = await make('Maya')
  await until(() => org(maya3).rules.linkDays === 14, 40000, 'Maya to have Sam’s')
  await sleep(1500)
  assert.equal(maya3.activity.list().filter((i) => i.kind === 'overruled').length, 0, 'he knew of hers')
  assert.equal(sam2.activity.list().filter((i) => i.kind === 'overruled').length, 1)
})
