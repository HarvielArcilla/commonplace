// The window's tabs: what opens where, and what shows when one closes.
import test from 'node:test'
import assert from 'node:assert/strict'
import { start, open, close, next, split, join, put, move, from, shown, focused } from '../apps/desktop/renderer/tab-layout.js'

const after = (...keys) => keys.reduce((at, k) => open(at, k), start())

test('a file opens beside the one it came from, and an open one is only shown', () => {
  let at = after('a', 'b')
  at = open(at, 'a')
  at = open(at, 'c')
  assert.deepEqual([at.order, shown(at)], [['a', 'c', 'b'], ['c']])
  assert.deepEqual([open(at, 'b').order, focused(open(at, 'b'))], [['a', 'c', 'b'], 'b'])
  const behind = open(at, 'd', 'behind')
  assert.deepEqual([behind.order, shown(behind)], [['a', 'c', 'd', 'b'], ['c']])
})

test('closing goes back to what was shown before, then the Drive', () => {
  let at = after('a', 'b', 'c')
  at = open(at, 'a')
  at = close(at, 'a')
  assert.equal(focused(at), 'c')
  at = close(at, 'b')
  assert.equal(focused(at), 'c', 'one that isn’t shown changes nothing')
  assert.deepEqual([shown(close(at, 'c')), close(at, 'c').order], [['drive'], []])
})

test('two side by side: beside, from the Drive, closing one, and changing places', () => {
  let at = open(after('a'), 'b', 'beside')
  assert.deepEqual([at.left, at.right, focused(at)], ['a', 'b', 'b'])
  assert.deepEqual(shown(open(at, 'a')), ['a', 'b'], 'a click on the one that’s shown only goes to it')
  assert.deepEqual(shown(open(at, 'c')), ['a', 'c'], 'the next takes the place of the one in front')
  at = put(at, 'a', 'right')
  assert.deepEqual([at.left, at.right, focused(at)], ['b', 'a', 'a'])
  assert.deepEqual([shown(close(at, 'a')), shown(join(at))], [['b'], ['a']])

  at = split(after('a'))
  assert.deepEqual([shown(at), focused(at)], [['drive', 'a'], 'a'])
  at = open({ ...at, focus: 'left' }, 'b')
  assert.deepEqual([shown(at), focused(at)], [['drive', 'b'], 'b'], 'the Drive stays to open the next from')
  assert.deepEqual(shown(split(start())), ['drive'], 'nothing to put beside it')
  assert.equal(put(after('a'), 'a', 'right').right, null)
})

test('order: moving, going round, and what comes back next time', () => {
  const at = after('a', 'b', 'c')
  assert.deepEqual([move(at, 'c', 'a').order, move(at, 'a', null).order, move(at, 'drive', 'a').order], [['c', 'a', 'b'], ['b', 'c', 'a'], ['a', 'b', 'c']])
  assert.deepEqual([next(at, 1), next(at, -1)], ['drive', 'b'])
  assert.deepEqual(shown(from({ left: 'a', right: 'gone', focus: 'right', ratio: 9 }, ['a', 'b'])), ['a'])
  const back = from({ left: 'gone', right: 'b', focus: 'right', ratio: 9 }, ['a', 'b'])
  assert.deepEqual([shown(back), focused(back), back.ratio], [['b'], 'b', 0.8])
})
