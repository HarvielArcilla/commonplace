// Spaces (core/members.js, core/spaces.js): roles and keys across nested
// spaces, groups, limited spaces and rules by path.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import crypto from 'node:crypto'
import { Membership, Spaces, fileSecret, sealUnderParent, globMatch, loadOrCreateIdentity } from '@commonplace/core'

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'cp-spaces-'))
const person = () => loadOrCreateIdentity(tmp())
const id = () => crypto.randomBytes(16).toString('hex')
const secret = () => crypto.randomBytes(32)
// A little world: Ann owns everything; Bob is in the parent; Cy only in the
// child; Dee in none of it.
function world () {
  const [ann, bob, cy, dee] = [person(), person(), person(), person()]
  const logs = new Map()
  const spaces = new Spaces({ log: (s) => logs.get(s) || null })
  const P = id()
  const pRoot = secret()
  logs.set(P, Membership.create(ann, P))
  logs.get(P).admit(ann, { userId: bob.userId, role: 'editor', enc: bob.encPublic })
  const C = id()
  const cRoot = secret()
  logs.set(C, Membership.create(ann, C, { parent: P, parentKey: { epoch: 0, sealed: sealUnderParent(pRoot, cRoot) } }))
  logs.get(C).admit(ann, { userId: cy.userId, role: 'viewer', enc: cy.encPublic })
  const L = id()
  logs.set(L, Membership.create(ann, L, { parent: P, limited: true }))
  return { ann, bob, cy, dee, logs, spaces, P, C, L, pRoot, cRoot }
}

test('roles: the highest along the path, until a limited space', () => {
  const { ann, bob, cy, spaces, logs, P, C, L } = world()
  assert.equal(spaces.roleOf(C, bob.userId), 'editor', 'Bob has the child through the parent')
  assert.equal(spaces.roleOf(C, cy.userId), 'viewer')
  assert.equal(spaces.roleOf(P, cy.userId), null, 'the child gives nothing above it')
  assert.equal(spaces.roleOf(L, bob.userId), null, 'a limited space shuts the parent’s people out')
  assert.equal(spaces.roleOf(L, ann.userId), 'owner')
  // A higher role below wins; a lower one doesn't take anything away.
  logs.get(C).admit(ann, { userId: bob.userId, role: 'viewer', enc: bob.encPublic })
  assert.equal(spaces.roleOf(C, bob.userId), 'editor')
  assert.deepEqual(spaces.sources(C, bob.userId).map((s) => [s.space, s.role]), [[C, 'viewer'], [P, 'editor']])
  logs.get(P).setRole(ann, bob.userId, 'viewer')
  logs.get(C).setRole(ann, bob.userId, 'editor')
  assert.equal(spaces.roleOf(C, bob.userId), 'editor')
  assert.equal(spaces.roleOf(P, bob.userId), 'viewer')
})

test('co-owners have the owner’s powers, managers don’t', () => {
  const { ann, bob, cy, dee, logs, P } = world()
  const log = logs.get(P)
  log.admit(ann, { userId: cy.userId, role: 'manager', enc: cy.encPublic })
  assert.throws(() => log.setRole(cy, bob.userId, 'coowner'), /not signed/)
  assert.throws(() => log.createInvite(ann, 'coowner'), /A link can’t/)
  log.setRole(ann, bob.userId, 'coowner')
  assert.ok(log.owns(bob.userId) && !log.owns(cy.userId))
  assert.throws(() => log.remove(cy, bob.userId, secret()), /not signed/, 'a manager can’t take a co-owner out')
  assert.throws(() => log.remove(bob, ann.userId, secret()), /cannot be removed/, 'the owner first hands it on')
  // The owner is gone: Bob takes over, and takes them out.
  log.transfer(bob, bob.userId)
  log.remove(bob, [ann.userId, cy.userId], secret())
  log.admit(bob, { userId: dee.userId, role: 'editor', enc: dee.encPublic, org: P })
  assert.deepEqual(log.detailed().map((m) => [m.userId, m.role, m.org]), [[bob.userId, 'owner', null], [dee.userId, 'editor', P]])
  assert.equal(log.epoch, 1, 'one new key for both')
  assert.throws(() => log.setRole(ann, dee.userId, 'viewer'), /Only the owner/)
  // Another copy checks out the same.
  assert.deepEqual(new Membership(P, log.entries).detailed(), log.detailed())
})

test('keys: a nested space opens with its parent’s key, until the parent moves on', () => {
  const { ann, bob, cy, spaces, logs, P, C, L, pRoot, cRoot } = world()
  // What each person already holds: the roots they were given.
  const holds = (who) => (s, e) => (e === 0 && s === P && who !== cy ? pRoot : e === 0 && s === C && who === cy ? cRoot : null)
  assert.ok(spaces.secretFor(C, 0, bob, holds(bob)).equals(cRoot), 'Bob opens the child through the parent')

  // New keys: the parent's (sealed to Bob), then the child's under it.
  const p1 = secret()
  logs.get(P).rotate(ann, p1)
  const c1 = secret()
  logs.get(C).rotate(ann, c1, { parentKey: { epoch: 1, sealed: sealUnderParent(p1, c1) } })
  assert.ok(spaces.secretFor(C, 1, bob, holds(bob)).equals(c1))
  assert.ok(spaces.secretFor(C, 1, cy, holds(cy)).equals(c1), 'Cy has it sealed to her')

  // Bob leaves the parent: the parent and the child move on without him.
  const p2 = secret()
  logs.get(P).remove(ann, bob.userId, p2)
  const c2 = secret()
  logs.get(C).rotate(ann, c2, { parentKey: { epoch: 2, sealed: sealUnderParent(p2, c2) } })
  assert.equal(spaces.secretFor(C, 2, bob, holds(bob)), null)
  assert.ok(spaces.secretFor(C, 2, cy, holds(cy)).equals(c2))
  // A limited space never takes a parent key.
  assert.equal(logs.get(L).parentKeyFor(0), null)
  assert.equal(spaces.secretFor(L, 0, bob, holds(bob)), null)
})

test('file keys come from the space’s, one per file and epoch', () => {
  const s0 = secret()
  const s1 = secret()
  const f = id()
  const g = id()
  assert.ok(fileSecret(s0, f).equals(fileSecret(s0, f)))
  assert.ok(!fileSecret(s0, f).equals(fileSecret(s0, g)))
  assert.ok(!fileSecret(s0, f).equals(fileSecret(s1, f)))
  assert.equal(fileSecret(s0, f).length, 32)
})

test('rules by path narrow what roles allow', () => {
  const { ann, bob, cy, dee, spaces, logs, P, C } = world()
  const log = logs.get(P)
  log.admit(ann, { userId: dee.userId, role: 'manager', enc: dee.encPublic })
  log.setRule(ann, 'src/**', { edit: { min: 'manager' } })
  log.setRule(ann, '*.lock', { edit: 'nobody' })
  log.setRule(ann, '.github/**', { edit: { min: 'manager' } })
  assert.equal(spaces.may(P, bob.userId, 'README.md'), true)
  assert.equal(spaces.may(P, bob.userId, 'src/app/main.js'), false, 'Bob is only an editor')
  assert.equal(spaces.may(P, dee.userId, 'src/app/main.js'), true)
  assert.equal(spaces.may(P, ann.userId, 'src/app/main.js'), true, 'and so may the owner')
  assert.equal(spaces.may(P, ann.userId, 'pkg/package.lock'), false, 'nobody means nobody')
  assert.equal(spaces.may(P, bob.userId, '.github/ci.yml'), false)
  assert.equal(spaces.may(P, bob.userId, 'src/app/main.js', 'comment'), true, 'rules for editing leave comments alone')
  assert.equal(spaces.may(C, cy.userId, 'notes.md'), false, 'a viewer never edits')
  // Clearing a rule.
  log.setRule(ann, 'src/**', {})
  assert.equal(spaces.may(P, bob.userId, 'src/app/main.js'), true)
})

test('globs', () => {
  assert.ok(globMatch('*.md', 'docs/guide/intro.md'))
  assert.ok(!globMatch('*.md', 'docs/guide/intro.mdx'))
  assert.ok(globMatch('src/**', 'src/a/b/c.js'))
  assert.ok(globMatch('src/**/*.test.js', 'src/a/x.test.js'))
  assert.ok(globMatch('src/**/*.test.js', 'src/x.test.js'))
  assert.ok(!globMatch('src/*.js', 'src/a/x.js'))
  assert.ok(globMatch('a?c.txt', 'abc.txt'))
})

test('the log keeps a space’s shape honest', () => {
  const { ann, bob, logs, P, C } = world()
  assert.throws(() => logs.get(P).setLimited(ann, true, secret()), /nested/)
  logs.get(C).setLimited(ann, true, secret())
  assert.equal(logs.get(C).limited, true)
  assert.equal(logs.get(C).epoch, 1, 'limiting moves the space to a new key')
  assert.throws(() => logs.get(P).setRule(ann, '', { edit: 'nobody' }))
  logs.get(P).setOpen(ann, 'allowed')
  logs.get(P).setSession(ann, { live: true, start: 'editor', join: 'commenter' })
  logs.get(P).setHost(ann, bob.userId, { keep: 'all', keys: false })
  const copy = new Membership(P, logs.get(P).entries)
  assert.equal(copy.open, 'allowed')
  assert.deepEqual(copy.session, { live: true, start: 'editor', join: 'commenter' })
  assert.deepEqual(copy.hosts(), [{ userId: bob.userId, keep: 'all', keys: false }])
  // A storage-only computer gets no new keys.
  copy.rotate(ann, secret())
  assert.equal(copy.sealedKeyFor(bob.userId, copy.epoch), null)
})

test('nesting is capped, and loops are cut', () => {
  const ann = person()
  const logs = new Map()
  const ids = Array.from({ length: 12 }, id)
  ids.forEach((s, i) => logs.set(s, Membership.create(ann, s, i ? { parent: ids[i - 1] } : {})))
  const spaces = new Spaces({ log: (s) => logs.get(s) })
  assert.equal(spaces.path(ids[11]).length, 8)
  // Two spaces that name each other as parent.
  const [a, b] = [id(), id()]
  logs.set(a, Membership.create(ann, a, { parent: b }))
  logs.set(b, Membership.create(ann, b, { parent: a }))
  assert.equal(spaces.path(a).length, 2)
})
