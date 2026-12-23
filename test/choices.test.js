// Of two decisions about one thing, the newer counts (choices.js).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import * as Y from 'yjs'
import { choices, choose, outdated, forget, nextAt, CLOCK_SLACK } from '../packages/drive/src/choices.js'

const pair = () => {
  const a = new Y.Doc(); const b = new Y.Doc()
  const meet = () => { Y.applyUpdate(a, Y.encodeStateAsUpdate(b)); Y.applyUpdate(b, Y.encodeStateAsUpdate(a)) }
  return { a: a.getMap('m'), b: b.getMap('m'), meet }
}
const now = (m, t) => Object.fromEntries([...choices(m, t)].map(([k, c]) => [k, c.v]))

test('made apart, the newer decision counts, whichever computer it came from', () => {
  for (const [first, second] of [['a', 'b'], ['b', 'a']]) {
    const p = pair()
    choose(p[first], 'days', 7, first, 1000)
    choose(p[second], 'days', 30, second, 2000)
    p.meet()
    assert.deepEqual(now(p.a, 3000), { days: 30 })
    assert.deepEqual(now(p.b, 3000), { days: 30 })
    const [lost] = outdated(p[first], first, 3000)
    assert.equal(lost.mine.v, 7)
    assert.equal(lost.theirs.by, second)
    assert.deepEqual(outdated(p[second], second, 3000), [], 'only the one who lost is told')
    forget(p[first], 'days', first)
    p.meet()
    assert.deepEqual(outdated(p[first], first, 3000), [])
    assert.equal(p.b.size, 1)
  }
})

test('a decision made knowing of another comes after it, even by a slow clock', () => {
  const { a, b, meet } = pair()
  choose(a, 'x', 'first', 'a', 50000)
  meet()
  choose(b, 'x', 'second', 'b', 10000 + 50000 - CLOCK_SLACK / 2)
  meet()
  assert.deepEqual(now(a, 60000), { x: 'second' })
  assert.deepEqual(outdated(a, 'a', 60000), [], 'nobody lost anything')
  choose(a, 'x', null, 'a', 70000)
  meet()
  assert.deepEqual(now(b, 80000), {}, 'taken back')
})

test('a time still to come waits until it has', () => {
  const { a, b, meet } = pair()
  const ahead = 1e6 + CLOCK_SLACK * 4
  choose(a, 'x', 'from the future', 'a', ahead)
  choose(b, 'x', 'now', 'b', 1e6)
  meet()
  assert.deepEqual(now(b, 1e6), { x: 'now' })
  assert.equal(nextAt(b, 1e6), ahead - CLOCK_SLACK)
  assert.deepEqual(now(b, ahead), { x: 'from the future' })
  // Whoever sees it and decides again settles it.
  choose(b, 'x', 'settled', 'b', 1e6 + 1)
  meet()
  assert.deepEqual(now(a, ahead + 1), { x: 'settled' })
})
