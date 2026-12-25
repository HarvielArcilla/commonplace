// The window's tabs: what opens where, and what shows when one closes.
import test from 'node:test'
import assert from 'node:assert/strict'
import { start, open, close, next, split, join, put, move, from, shown, focused, sideOf, along } from '../apps/desktop/renderer/tab-layout.js'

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

test('two side by side: each side has tabs of its own', () => {
  let at = open(after('a'), 'b', 'beside')
  assert.deepEqual([at.left, at.right, focused(at)], ['a', 'b', 'b'])
  assert.deepEqual([along(at, 'left'), along(at, 'right')], [['drive', 'a'], ['b']])
  at = open(at, 'c')
  assert.deepEqual([shown(at), along(at, 'right')], [['a', 'c'], ['b', 'c']], 'a new one opens on the side in front')
  at = open(at, 'drive')
  assert.deepEqual([shown(at), at.focus], [['drive', 'c'], 'left'], 'a click on a tab shows it on the side it’s on')
  at = open(at, 'b')
  assert.deepEqual([shown(at), at.focus], [['drive', 'b'], 'right'])
  at = open(at, 'a')
  assert.deepEqual([shown(at), at.focus], [['a', 'b'], 'left'], 'on the left too')
  at = open(open(at, 'drive'), 'd')
  assert.deepEqual([shown(at), sideOf(at, 'd')], [['drive', 'd'], 'right'], 'the Drive stays to open the next from')

  at = put(at, 'd', 'left')
  assert.deepEqual([shown(at), along(at, 'right')], [['d', 'b'], ['b', 'c']], 'moved across: what was before it is there instead')
  at = close(close(at, 'b'), 'c')
  assert.deepEqual([shown(at), at.over], [['d'], []], 'the last one off a side leaves the window to the other')
  assert.deepEqual(shown(join(open(at, 'a', 'beside'))), ['a'])

  assert.deepEqual([shown(split(after('a'))), focused(split(after('a')))], [['drive', 'a'], 'a'])
  assert.deepEqual(shown(split(open(after('a'), 'drive'))), ['drive', 'a'])
  assert.deepEqual(shown(split(start())), ['drive'], 'nothing to put beside it')
  assert.deepEqual(shown(put(after('a'), 'a', 'left')), ['a', 'drive'])
})

test('whatever is done, each side shows one of its own tabs', () => {
  let seed = 7
  const pick = (n) => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed % n }
  const keys = ['drive', 'a', 'b', 'c', 'd', 'e']
  let at = start()
  for (let i = 0; i < 20000; i++) {
    const key = keys[pick(6)]
    const there = key === 'drive' || at.order.includes(key)
    const side = ['left', 'right'][pick(2)]
    const did = pick(8)
    if (did < 3) at = open(at, key, [null, 'behind', 'beside'][did])
    else if (did === 3) at = close(at, key === 'drive' ? 'a' : key)
    else if (did === 4) at = pick(2) ? split(at) : join(at)
    else if (did === 5 && there) at = put(at, key, side)
    else if (did === 6 && there && at.right) at = move(at, key, [null, ...at.order][pick(at.order.length + 1)], side)
    else if (did === 7) at = from(JSON.parse(JSON.stringify(at)), at.order)
    assert.ok(along(at, 'left').includes(at.left), JSON.stringify(at))
    assert.ok(at.right ? along(at, 'right').includes(at.right) : !at.over.length && at.focus === 'left', JSON.stringify(at))
    assert.equal(new Set(at.order).size, at.order.length)
    assert.ok(at.over.every((k) => k === 'drive' || at.order.includes(k)), JSON.stringify(at))
  }
})

test('order: moving, going round, and what comes back next time', () => {
  const at = after('a', 'b', 'c')
  assert.deepEqual([move(at, 'c', 'a').order, move(at, 'a', null).order, move(at, 'drive', 'a').order], [['c', 'a', 'b'], ['b', 'c', 'a'], ['a', 'b', 'c']])
  assert.deepEqual([next(at, 1), next(at, -1)], ['drive', 'b'])
  assert.deepEqual(shown(from({ left: 'a', right: 'gone', focus: 'right', ratio: 9 }, ['a', 'b'])), ['a'])
  const back = from({ left: 'gone', right: 'b', focus: 'right', ratio: 9 }, ['a', 'b'])
  assert.deepEqual([shown(back), focused(back), back.ratio], [['b'], 'b', 0.8])
})
