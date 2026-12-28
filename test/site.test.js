// The documentation site (site/build.mjs): it builds, and every link in it
// goes somewhere.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { build } from '../site/build.mjs'
import { FUNCTION_NAMES } from '../packages/sheets/src/formula.js'
import { helpOf } from '../packages/sheets/src/function-help.js'
import { SECTIONS } from '../site/pages.mjs'
import { pages } from '../scripts/docs.mjs'

const PAGES = SECTIONS.flatMap((s) => s.shelves.flatMap(([, list]) => list))
const read = (file) => fs.readFileSync(new URL(`../${file}`, import.meta.url), 'utf8')

test('every page is there, with its words, and no link or picture is broken', () => {
  const files = build() // (a link in docs/ to what isn't there throws)
  const ids = (html) => new Set([...html.matchAll(/ id="([^"]+)"/g)].map((m) => m[1]))
  for (const [name, html] of files) {
    if (typeof html !== 'string') { assert.ok(fs.existsSync(new URL(`../${html.from}`, import.meta.url)), html.from); continue }
    if (name.endsWith('.html')) for (const [, to] of html.matchAll(/ (?:href|src)="([^"]+)"/g)) {
      if (/^https:/.test(to)) continue
      const [file, at] = to.split('#')
      const goes = file ? path.posix.join(path.posix.dirname(name), file) : name
      assert.ok(files.has(goes), `${name}: ${to}`)
      if (at) assert.ok(ids(files.get(goes)).has(at), `${name}: ${to}`)
    }
    if (!name.endsWith('.html')) { assert.ok(html.length > 400, name); continue }
    if (name === 'open/index.html') continue // (browser links' own page, which has little to say)
    assert.ok(!/<script(?! src="(\.\.\/)?site\.js")/.test(html), name)
    assert.ok(html.length > 4000, name)
  }
})

test('every document is on the site', () => {
  for (const dir of ['apps', 'guide', 'reference', 'developers']) for (const f of fs.readdirSync(new URL(`../docs/${dir}`, import.meta.url))) assert.ok(PAGES.some((p) => p.doc === `docs/${dir}/${f}`), f)
})

test('what the documentation takes from the code is up to date (npm run docs)', () => {
  for (const [file, was, now] of pages()) assert.equal(was, now, file)
})

test('the labels the documentation names are in the app', () => {
  const app = `${Object.keys(JSON.parse(read('packages/words/locales/en.json'))).join('\n')}\n${read('apps/desktop/renderer/index.html').replace(/<[^>]+>/g, ' ')}`.toLowerCase()
  for (const p of PAGES.filter((x) => x.path.startsWith('apps/'))) {
    for (const [, bold] of read(p.doc).matchAll(/\*\*([^*]+)\*\*/g)) {
      for (const part of bold.split(/\s*→\s*/)) {
        const label = part.replace(/[:.,…]+$/, '').trim().toLowerCase()
        assert.ok(!label || label === '•••' || app.includes(label), `${p.doc}: “${part}”`)
      }
    }
  }
})

test('every function is in the formula reference, as the app describes it', () => {
  const page = read('docs/reference/formulas.md')
  for (const name of FUNCTION_NAMES) {
    const { takes } = helpOf(name)
    assert.ok(page.includes(takes == null ? `\`${name}(` : `\`${name}(${takes})\``), name)
  }
  assert.ok(page.includes(`supports ${FUNCTION_NAMES.length} functions`))
})

test('the README lists every package', () => {
  for (const name of fs.readdirSync(new URL('../packages', import.meta.url))) assert.ok(read('README.md').includes(`\npackages/${name} `), name)
})
