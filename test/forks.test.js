// Two people change who has access without having seen each other's change
// (core/chain.js): every computer ends with the same answer, whatever order
// it hears in, and nobody who was taken out can undo it.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { loadOrCreateIdentity, Membership } from '@commonplace/core'

const person = () => loadOrCreateIdentity(fs.mkdtempSync(path.join(os.tmpdir(), 'cp-forks-')))
const key = () => crypto.randomBytes(32)
const copy = (m) => new Membership(m.docId, m.entries)

function world () {
  const [maya, sam, xan, lee, mo] = [person(), person(), person(), person(), person()]
  const m = Membership.create(maya, crypto.randomBytes(16).toString('hex'))
  for (const [p, role] of [[sam, 'coowner'], [xan, 'coowner'], [lee, 'editor'], [mo, 'manager']]) m.admit(maya, { userId: p.userId, role, enc: p.encPublic })
  return { maya, sam, xan, lee, mo, m }
}
const agree = (...logs) => {
  // Every order of hearing about every copy ends the same.
  const heads = new Set()
  const orders = (xs) => (xs.length < 2 ? [xs] : xs.flatMap((x, i) => orders([...xs.slice(0, i), ...xs.slice(i + 1)]).map((r) => [x, ...r])))
  for (const order of orders(logs)) {
    const a = copy(order[0])
    for (const other of order.slice(1)) a.merge(other.entries)
    heads.add(a.head.hash)
  }
  assert.equal(heads.size, 1, 'one answer in every order')
  const a = copy(logs[0])
  for (const l of logs) a.merge(l.entries)
  return a
}

test('someone taken out can’t undo it, from wherever they start again', () => {
  for (let n = 0; n < 25; n++) {
    const { maya, sam, xan, lee, mo, m } = world()
    const early = copy(m)
    m.admit(mo, { userId: person().userId, role: 'viewer', enc: lee.encPublic }) // (signed by a manager)
    const late = copy(m)
    m.remove(maya, xan.userId, key())
    for (const from of [early, late]) {
      const his = copy(from)
      his.transfer(xan, xan.userId)
      his.remove(xan, [maya.userId, sam.userId], key())
      for (let i = 0; i < n % 4; i++) his.setRole(xan, lee.userId, i % 2 ? 'editor' : 'viewer')
      const end = agree(m, his)
      assert.deepEqual([end.owner, end.member(xan.userId)], [maya.userId, null])
    }
  }
})

test('two admins take each other out: the longer-standing one stays', () => {
  const { maya, sam, xan, m } = world()
  const a = copy(m); a.remove(sam, xan.userId, key())
  const b = copy(m); b.remove(xan, sam.userId, key())
  const end = agree(a, b)
  assert.ok(end.member(sam.userId) && !end.member(xan.userId) && end.member(maya.userId))
})

test('three admins each take the next one out: every computer still agrees', () => {
  const { maya, sam, xan, lee, m } = world()
  const a = copy(m); a.remove(maya, sam.userId, key())
  const b = copy(m); b.setRole(sam, lee.userId, 'viewer'); b.remove(sam, xan.userId, key())
  const c = copy(m); c.transfer(xan, xan.userId); c.remove(xan, maya.userId, key())
  const d = copy(b); d.setRole(maya, lee.userId, 'commenter')
  assert.equal(agree(a, b, c, d).owner, maya.userId)
})

test('standing starts over for someone who stopped being an admin', () => {
  const { maya, sam, xan, m } = world()
  m.setRole(maya, sam.userId, 'editor')
  m.setRole(maya, sam.userId, 'coowner')
  const a = copy(m); a.remove(sam, xan.userId, key())
  const b = copy(m); b.remove(xan, sam.userId, key())
  assert.ok(agree(a, b).member(xan.userId))
})
