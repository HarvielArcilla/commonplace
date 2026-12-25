// Which of two branches of an access log is kept (core/chain.js) is one order
// that everybody has: no three copies go round in a circle, so it never
// matters who met whom first. Proved for every log there can be in
// proofs/Log.lean; here the code is tried against the same rule.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { loadOrCreateIdentity, Membership } from '@commonplace/core'

const person = () => loadOrCreateIdentity(fs.mkdtempSync(path.join(os.tmpdir(), 'cp-order-')))
const copy = (m) => new Membership(m.docId, m.entries)
// Whether a computer with `a` that hears of `b` changes to it.
const yields = (a, b) => { const m = copy(a); return m.merge(b.entries) }

test('three branches never go round in a circle, though someone in one of them was demoted', () => {
  const [maya, ann, tom, kim, lee] = Array.from({ length: 5 }, person)
  const m = Membership.create(maya, crypto.randomBytes(16).toString('hex'))
  for (const p of [ann, tom, kim]) m.admit(maya, { userId: p.userId, role: 'coowner', enc: p.encPublic })
  m.admit(maya, { userId: lee.userId, role: 'editor', enc: lee.encPublic })
  // Kim, the newest co-owner, makes Ann, the oldest, a manager. From there
  // Kim goes on in one copy and Ann (as a manager now) in another, while Tom,
  // between them, changed something without having heard of any of it.
  const start = copy(m); start.setRole(kim, ann.userId, 'manager')
  const a = copy(start); a.setRole(kim, lee.userId, 'viewer')
  const b = copy(start); b.setRole(ann, lee.userId, 'commenter')
  const c = copy(m); c.setRole(tom, lee.userId, 'viewer')
  const circle = [[a, b], [b, c], [c, a]].map(([x, y]) => yields(x, y))
  assert.notDeepEqual(circle, [true, true, true])
  assert.notDeepEqual(circle, [false, false, false])
})

test('random logs: every order of hearing about them ends the same', () => {
  const people = Array.from({ length: 6 }, person)
  const roles = ['viewer', 'editor', 'manager', 'coowner']
  const pick = (list) => list[crypto.randomInt(list.length)]
  for (let round = 0; round < 30; round++) {
    const m = Membership.create(people[0], crypto.randomBytes(16).toString('hex'))
    for (const p of people.slice(1)) m.admit(people[0], { userId: p.userId, role: pick(roles), enc: p.encPublic })
    // Branches of branches, by whoever may.
    const logs = [m]
    for (let i = 0; i < 6; i++) {
      const next = copy(pick(logs))
      for (let k = 1 + crypto.randomInt(3); k > 0; k--) for (let tries = 0; tries < 20; tries++) { try { next.setRole(pick(people), pick(people).userId, pick(roles)); break } catch {} }
      logs.push(next)
    }
    const heads = new Set()
    for (let order = 0; order < 12; order++) {
      const mine = copy(m)
      for (const other of [...logs].sort(() => crypto.randomInt(3) - 1)) mine.merge(other.entries)
      heads.add(mine.head.hash)
    }
    assert.equal(heads.size, 1, `round ${round}`)
  }
})
