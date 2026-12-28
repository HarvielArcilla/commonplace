// The documentation site (site/build.mjs): it builds, and every link in it
// goes somewhere.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { build } from '../site/build.mjs'
import { APPS, GUIDES } from '../site/pages.mjs'

test('every page is there, with its words, and no link or picture is broken', () => {
  const files = build() // (a link in docs/ to what isn't there throws)
  const ids = (html) => new Set([...html.matchAll(/ id="([^"]+)"/g)].map((m) => m[1]))
  for (const [name, html] of files) {
    if (typeof html !== 'string') { assert.ok(fs.existsSync(new URL(`../${html.from}`, import.meta.url)), html.from); continue }
    for (const [, to] of html.matchAll(/ (?:href|src)="([^"]+)"/g)) {
      if (/^https:/.test(to)) continue
      const [file, at] = to.split('#')
      const goes = file ? path.posix.join(path.posix.dirname(name), file) : name
      assert.ok(files.has(goes), `${name}: ${to}`)
      if (at) assert.ok(ids(files.get(goes)).has(at), `${name}: ${to}`)
    }
    assert.ok(!/<script(?! src="(\.\.\/)?site\.js")/.test(html), name)
    assert.ok(html.length > 4000, name)
  }
})

test('every document on the site is listed for reading on GitHub too, and none is left out', () => {
  const index = fs.readFileSync(new URL('../docs/README.md', import.meta.url), 'utf8')
  for (const p of [...APPS, ...GUIDES]) assert.ok(index.includes(`[${p.name}](${p.doc.replace('docs/', '')})`), p.doc)
  for (const dir of ['apps', 'guide']) for (const f of fs.readdirSync(new URL(`../docs/${dir}`, import.meta.url))) assert.ok([...APPS, ...GUIDES].some((p) => p.doc === `docs/${dir}/${f}`), f)
})
