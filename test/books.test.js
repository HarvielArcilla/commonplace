// commonBooks (apps/desktop/renderer/books): the parts that work things out.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { layoutFor, deskFor, sameLayout } from '../apps/desktop/renderer/books/layout.js'
import { keyTurns, zoneAt, ZONES } from '../apps/desktop/renderer/books/turn-input.js'
import { countWords, findIn, plain, sentences } from '../apps/desktop/renderer/books/book-text.js'
import { DEFAULTS, understood } from '../apps/desktop/renderer/books/settings.js'
import { GROUPS, fromPresetsFile, nowUsing, patchOf, presetsFile } from '../apps/desktop/renderer/books/presets.js'
import { THEMES, isDark, themeOf } from '../apps/desktop/renderer/books/themes.js'
import { Motion } from '../apps/desktop/renderer/books/turn-motion.js'
import { readingSummary, paceOf } from '@commonplace/drive/reading'
import { faceNamed } from '@commonplace/type'

test('a page is as wide as its lines should be, and two show only when both fit', () => {
  const wide = layoutFor(DEFAULTS, 1400, 800)
  assert.equal(wide.cols, 2)
  assert.equal(layoutFor(DEFAULTS, 800, 800).cols, 1)
  assert.equal(layoutFor({ ...DEFAULTS, spread: 'none' }, 1400, 800).cols, 1)
  for (const W of [300, 501, 777, 1024, 1920, 3840]) {
    for (const flow of ['paginated', 'scrolled', 'continuous']) {
      const L = layoutFor({ ...DEFAULTS, flow }, W, 700)
      assert.ok(L.width <= W + 1 && L.padX >= 0, `${flow} at ${W}`)
      assert.equal(L.width % 2, 0, 'an even width, so two pages are the same')
    }
  }
  assert.ok(sameLayout(wide, layoutFor(DEFAULTS, 1400, 800)))
  assert.deepEqual(deskFor({ deskX: 0, deskY: 0, pageRadius: 20 }, 1000, 800), { x: 0, y: 0, radius: 0 }, 'no desk, no rounded corners')
  assert.deepEqual(deskFor({ deskX: 90, deskY: 5, pageRadius: 8 }, 1000, 800), { x: 250, y: 40, radius: 8 })
})

test('clicks and keys turn pages the way they look', () => {
  for (const { id } of ZONES) for (let x = 0.05; x < 1; x += 0.1) for (let y = 0.05; y < 1; y += 0.1) assert.ok(['prev', 'next', 'menu'].includes(zoneAt(id, x, y)))
  assert.equal(zoneAt('thirds', 0.1, 0.5), 'prev')
  assert.equal(zoneAt('off', 0.9, 0.5), 'menu')
  const ltr = (d) => d
  const rtl = (d) => -d
  assert.equal(keyTurns({ key: 'ArrowRight' }, DEFAULTS, ltr), 1)
  assert.equal(keyTurns({ key: 'ArrowRight' }, DEFAULTS, rtl), -1, 'in a book read right to left, right is back')
  assert.equal(keyTurns({ key: ' ', shiftKey: true }, DEFAULTS, ltr), -1)
  assert.equal(keyTurns({ key: 'j' }, DEFAULTS, ltr), 0)
  assert.equal(keyTurns({ key: 'j' }, { ...DEFAULTS, keyVim: true }, ltr), 1)
  assert.equal(keyTurns({ key: 'ArrowDown' }, { ...DEFAULTS, flow: 'scrolled' }, ltr), 0, 'scrolls instead')
})

test('finding words, whichever way they’re typed', () => {
  const text = 'The Café was  full.\nNobody at the CAFE’S door.'
  assert.equal(plain(text).length, text.length)
  assert.deepEqual(findIn(text, 'cafe').map(([a, b]) => text.slice(a, b)), ['Café', 'CAFE'])
  assert.deepEqual(findIn(text, 'was full').map(([a, b]) => text.slice(a, b)), ['was  full'])
  assert.deepEqual(findIn(text, 'full. nobody').map(([a, b]) => text.slice(a, b)), ['full.\nNobody'])
  assert.deepEqual(findIn(text, "cafe's").length, 1)
  assert.deepEqual(findIn(text, '   '), [])
  assert.equal(findIn('a '.repeat(5000), 'a', 10).length, 10)
  assert.equal(countWords('Don’t count: one-off, 3 times.'), 5)
})

test('sentences for a voice are short, and cover everything', () => {
  const text = `Short one. ${'and on it went, '.repeat(60)}until it stopped. Last!`
  const all = sentences(text)
  assert.ok(all.every((s) => s.text.length <= 280))
  for (const s of all) assert.equal(text.slice(s.at, s.at + s.text.length), s.text)
  assert.equal(all.map((s) => s.text).join('').replace(/\s/g, ''), text.replace(/\s/g, ''))
  assert.ok(sentences('x'.repeat(1000)).length >= 4, 'even with nowhere to pause')
})

test('ways of reading: each sets its own group, and travels in a file', () => {
  for (const [group, { builtins, keys }] of Object.entries(GROUPS)) {
    assert.ok(keys.every((k) => k in DEFAULTS), group)
    for (const p of builtins) {
      assert.deepEqual(Object.keys(p.values).filter((k) => !keys.includes(k)), [], `${group}: ${p.name}`)
      assert.deepEqual(understood(p.values), p.values, `${group}: ${p.name}`)
      if (p.values.font) assert.ok(faceNamed(p.values.font), `${p.values.font} comes with the app`)
      assert.equal(nowUsing(group, { ...DEFAULTS, ...patchOf(group, p) })?.name, p.name)
    }
    assert.ok(nowUsing(group, DEFAULTS), `how it comes is one of the ${group} ones`)
  }
  const mine = { ...DEFAULTS, ownText: [{ id: 'a', name: 'Mine', values: { fontSize: 25 } }] }
  assert.deepEqual(fromPresetsFile(presetsFile(mine)).ownText.map((p) => [p.name, p.values]), [['Mine', { fontSize: 25 }]])
  assert.equal(fromPresetsFile('{"hello":1}'), null)
  assert.equal(fromPresetsFile('not json'), null)
  const odd = fromPresetsFile(JSON.stringify({ format: 'commonbooks-presets', text: [{ name: 'x', values: { fontSize: 'red; }', nothing: 1 } }, null, 7], colors: 'no' }))
  assert.deepEqual(odd, { ownText: [], ownColors: [], ownPages: [] }, 'only what’s understood')
})

test('colors: a theme’s, yours over them, and others while the app is dark', () => {
  assert.equal(themeOf({ ...DEFAULTS, customColors: { bg: '#101010', fg: 'url(x)' } }).fg, THEMES[0].fg, 'only colors')
  assert.ok(isDark(themeOf({ ...DEFAULTS, customColors: { bg: '#101010' } })))
  assert.equal(themeOf({ ...DEFAULTS, darkTheme: 'night' }, true).id, 'night')
  assert.equal(themeOf({ ...DEFAULTS, theme: 'forest', darkTheme: 'night' }, true).id, 'forest', 'one that’s dark already stays')
})

test('turns asked for close together go at one pace', () => {
  const m = new Motion()
  assert.equal(m.chain(), 1, 'nothing moving: an ordinary turn')
  assert.equal(m.paced(200, 800), 800)
  m.pace = 0
  assert.equal(m.paced(200, 800), 200)
  m.pace = 0.5
  assert.equal(Math.round(m.paced(200, 800)), 400)
  m.pace = 1
  let last = -1
  for (const done of [0, 0.25, 0.5, 0.75]) {
    m.motion = true
    m.clock = { start: performance.now() - done * m.paced(200, 800), dur: 800, rushAt: null }
    const pace = m.chain()
    assert.ok(pace > last, 'the later it’s asked for, the nearer the ordinary')
    assert.ok(m.remaining() <= 800 * (1 - done) + 1, 'and never slower than it was going')
    last = pace
  }
})

test('time spent reading, added up', () => {
  const row = (day, id, seconds, more = {}) => ({ day, id, title: id, seconds, pages: 4, words: 0, hours: { 9: seconds }, ...more })
  const now = new Date(2026, 11, 25, 12)
  const rows = [row('2026-12-21', 'a', 600), row('2026-12-23', 'a', 600), row('2026-12-24', 'b', 300), row('2026-12-24', 'b', 300), row('2026-12-10', 'a', 30)]
  const r = readingSummary(rows, now)
  assert.equal(r.all.seconds, 1830)
  assert.equal(r.streak, 2, 'today not read yet doesn’t end it')
  assert.equal(r.best, 2)
  assert.deepEqual(r.books.map((b) => [b.id, b.days, b.last]), [['a', 3, '2026-12-23'], ['b', 1, '2026-12-24']])
  assert.equal(r.hours[9], 1830)
  assert.equal(r.pace, null, 'too little to tell')
  assert.equal(paceOf([row('2026-12-24', 'a', 600, { words: 2500 })]), 250)
  assert.equal(readingSummary([], now).streak, 0)
})
