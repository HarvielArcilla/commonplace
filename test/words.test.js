// What the app says: messages, catalogs, and a page's own text.

import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { $parts, $t, listed, setLanguage, within } from '@commonplace/words'
import { choose, LANGUAGES } from '@commonplace/words/start'
import { extract, faultIn, valuesIn } from '@commonplace/words/extract'

const root = path.resolve(import.meta.dirname, '..')

test('English is what’s written, and a catalog says it in another language', (t) => {
  t.after(() => setLanguage())
  const n = '{n, plural, one {# file} other {# files}}'
  assert.equal($t(n, { n: 1 }), '1 file')
  assert.equal($t(n, { n: 1200 }), '1,200 files')
  assert.equal($t('verb|Open'), 'Open', 'a context isn’t shown')
  assert.equal(within('Task'), 'task')
  setLanguage({ tag: 'es', messages: { [n]: '{n, plural, one {# archivo} other {# archivos}}', Share: 'Compartir', 'By {name}': 'Por {nombre', 'verb|Open': 'Abrir' } })
  assert.equal($t(n, { n: 2 }), '2 archivos')
  assert.equal($t('Share'), 'Compartir')
  assert.equal($t('verb|Open'), 'Abrir')
  assert.equal($t('Not translated'), 'Not translated')
  assert.equal($t('By {name}', { name: 'Ana' }), 'By Ana', 'a broken translation falls back to English')
  assert.equal(listed(['a', 'b', 'c']), 'a, b y c')
  setLanguage({ tag: 'de', messages: { '{who} shared {what}': '{what} wurde von {who} geteilt' } })
  const [who, what] = [{ el: 1 }, { el: 2 }]
  assert.deepEqual($parts('{who} shared {what}', { who, what }), [what, ' wurde von ', who, ' geteilt'], 'elements go where the language puts them')
  assert.equal(within('Aufgabe'), 'Aufgabe', 'German nouns keep their capitals')
})

test('the language: the one chosen, or the computer’s, with its region', () => {
  assert.deepEqual(choose(null, ['es-MX', 'en-US']), { tag: 'es', locale: 'es-MX' })
  assert.deepEqual(choose('fr', ['en-US']), { tag: 'fr', locale: 'fr' })
  assert.deepEqual(choose(null, ['ja-JP']), { tag: 'en', locale: 'en' })
  assert.deepEqual(choose('nonsense', ['de_AT']), { tag: 'de', locale: 'de-AT' })
})

test('every message is written so it can be translated, and every translation fits', () => {
  const { found, wrong } = extract(root)
  assert.deepEqual(wrong, [])
  const en = JSON.parse(fs.readFileSync(path.join(root, 'packages/words/locales/en.json')))
  assert.deepEqual(Object.keys(en).filter((m) => !found.has(m)).concat([...found.keys()].filter((m) => !(m in en))), [], 'out of date: npm run words')
  for (const tag of Object.keys(LANGUAGES)) {
    if (tag === 'en') continue
    for (const [message, said] of Object.entries(JSON.parse(fs.readFileSync(path.join(root, `packages/words/locales/${tag}.json`))))) {
      assert.ok(found.has(message), `${tag}: “${message}” isn’t said any more: npm run words`)
      const fault = faultIn(message, said, tag, valuesIn(found, message))
      assert.equal(fault, null, `${tag}: “${message}” → “${said}”: ${fault}`)
    }
  }
})

test('a sentence that ends in an abbreviation has one period', () => {
  assert.equal($t('Shared {ago}.', { ago: 'vor 2 Std.' }), 'Shared vor 2 Std.')
  assert.equal($t('Look in {where}', { where: '../notes' }), 'Look in ../notes')
  assert.equal($t('music|Key'), 'Key')
})

test('what a translation can get wrong is caught', () => {
  assert.match(faultIn('By {name}', 'Por {nombre}', 'es', true), /isn’t given/)
  assert.match(faultIn('By {name}', 'Por', 'es', true), /leaves out/)
  assert.match(faultIn('{n, plural, one {# a} other {# b}}', '{n, plural, other {# b}}', 'es', true), /plural lacks/)
  assert.match(faultIn('One <1>x</1>', 'Uno', 'es', false), /tags/)
  assert.equal(faultIn('{n, plural, one {# a} other {# b}} by {who}', 'von {who}: {n, plural, one {# a} other {# b}}', 'de', true), null)
})
