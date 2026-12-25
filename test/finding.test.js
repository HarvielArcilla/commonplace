// Who can look up whom (core/src/engine/finding.js): someone taken out can't
// see who's online with a file any more, and whoever was away when it
// happened still finds the others.
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import createTestnet from 'hyperdht/testnet.js'
import DHT from 'hyperdht'
import { Drive } from '@commonplace/drive'
import { docsApp } from '@commonplace/docs'
import { postRing } from '../packages/core/src/engine/finding.js'

async function until (fn, what, ms = 40000) {
  const end = Date.now() + ms
  while (Date.now() < end) { if (await fn()) return; await new Promise((resolve) => setTimeout(resolve, 100)) }
  throw new Error(`timed out waiting for ${what}`)
}

async function people (t, names) {
  const testnet = await createTestnet(3)
  const on = {}
  const dirs = {}
  const start = async (name) => {
    dirs[name] ||= fs.mkdtempSync(path.join(os.tmpdir(), 'cp-finding-'))
    on[name] = new Drive({ dataDir: dirs[name], apps: [docsApp], lan: false, swarm: { dht: new DHT({ bootstrap: testnet.bootstrap, host: '127.0.0.1' }), refreshMs: 700 } })
    on[name].setProfile({ name })
    on[name].engine.partMs = 500
    await on[name].start()
    return on[name]
  }
  const stop = async (name) => { const d = on[name]; delete on[name]; await d.stop() }
  for (const n of names) await start(n)
  t.after(async () => { for (const d of Object.values(on)) await d.stop().catch(() => {}); await testnet.destroy(); for (const d of Object.values(dirs)) fs.rmSync(d, { recursive: true, force: true }) })
  return { on, start, stop }
}

const title = (d, id) => d.getDoc(id)?.ydoc.getMap('meta').get('title')
const topics = (d, id) => { const space = d.getDoc(id).space || id; return [...d._joined.get(space)] }
const members = (d, id) => d.describe(id)?.members.length

test('someone taken out can’t look up who’s there, and whoever was away still finds the others', { timeout: 150000 }, async (t) => {
  const { on, start, stop } = await people(t, ['ann', 'bob', 'cy', 'dee'])
  const id = await on.ann.create('docs', 'Plan')
  const space = () => on.ann.getDoc(id).space
  const link = on.ann.invite(id, 'editor')
  for (const n of ['bob', 'cy', 'dee']) await on[n].join(link)
  await until(() => members(on.ann, id) === 4, 'everyone to be in')
  await until(() => ['bob', 'cy', 'dee'].every((n) => title(on[n], id) === 'Plan'), 'everyone to have it')
  const known = topics(on.bob, id)
  const cyId = on.cy.identity.userId
  const bobId = on.bob.identity.userId

  // Cy goes away. Bob is taken out.
  await stop('cy')
  await on.ann.removeMember(id, bobId)
  await until(() => members(on.dee, id) === 3, 'dee to know')
  for (const n of ['ann', 'dee']) assert.ok(!topics(on[n], id).some((x) => known.includes(x)), `${n} left the topics bob knows`)
  // ...and what Ann waits for Cy under is nothing Bob can work out.
  const waiting = on.ann.engine.postTopics(space()).map((x) => x.toString('hex'))
  assert.equal(waiting.length, 1)
  const bobs = [...on.bob.engine.seekTopics(space()), ...on.bob.engine._between(on.bob.getDoc(space()), on.bob.getDoc(space()).members.detailed().find((m) => m.userId === cyId))].map((x) => x.toString('hex'))
  assert.ok(!waiting.some((x) => bobs.includes(x)))
  // Bob's line to them is closed, and isn't opened again.
  const bobKey = on.bob.transport.swarm.keyPair.publicKey.toString('hex')
  await until(() => ![...on.ann.engine.connections, ...on.dee.engine.connections].some((c) => c.remoteId === bobKey), 'bob to be let go of')
  assert.equal(on.ann.transport.mayMeet(bobKey), false)

  // Changed while Cy was away, by those with the new key.
  await on.ann.rename(id, 'Plan B')
  await until(() => title(on.dee, id) === 'Plan B', 'dee to have the change')
  // Cy comes back, knowing only the old topic. (Bob isn't there to tell him.)
  await stop('bob')
  await start('cy')
  assert.ok(topics(on.cy, id).every((x) => known.includes(x)))
  await until(() => title(on.cy, id) === 'Plan B', 'cy to catch up', 60000)
  assert.ok(!topics(on.cy, id).some((x) => known.includes(x)))
  // Seen with the new key, he isn't waited for any more.
  await until(() => !on.ann.engine.postTopics(space()).length, 'nobody left to wait for')

  // Someone new, by a link made since.
  await start('eve')
  const again = on.ann.invite(id, 'viewer')
  await on.eve.join(again)
  await until(() => title(on.eve, id) === 'Plan B', 'eve to be in')
  // Let back in, someone's computer is met again.
  on.ann.transport.letBack(bobId)
  assert.equal(on.ann.transport.mayMeet(bobKey), true)
})

test('who waits for someone is the same wherever it’s worked out, and nobody waits for many', () => {
  const all = Array.from({ length: 30 }, (_, i) => ({ userId: `u${i}`, role: i === 0 ? 'owner' : i < 3 ? 'manager' : 'editor', enc: i === 7 ? null : 'x' }))
  const who = (list, id = 'u9') => postRing(list)(id).map((m) => m.userId)
  const posts = who(all)
  assert.deepEqual(who([...all].reverse()), posts)
  assert.equal(posts.length, 6)
  assert.ok(['u0', 'u1', 'u2'].every((u) => posts.includes(u)))
  assert.ok(!posts.includes('u7') && !posts.includes('u9'))
  // Someone who isn't one of them leaves: no change.
  const other = all.find((m) => !posts.includes(m.userId) && m.userId !== 'u9').userId
  assert.deepEqual(who(all.filter((m) => m.userId !== other)), posts)
  // Alone, or nearly.
  assert.deepEqual(who(all.slice(0, 1), 'u0'), [])
  assert.deepEqual(who(all.slice(0, 2), 'u0'), ['u1'])

  // (Finding.lean: k before you in the ring, whatever its size.)
  const many = Array.from({ length: 2000 }, (_, i) => ({ userId: `p${i}`, role: 'editor', enc: 'x' }))
  const load = new Map()
  const start = Date.now()
  const ring = postRing(many)
  for (const m of many) for (const p of ring(m.userId)) load.set(p.userId, (load.get(p.userId) || 0) + 1)
  assert.deepEqual(new Set(load.values()), new Set([3]))
  assert.ok(Date.now() - start < 1000)
})
