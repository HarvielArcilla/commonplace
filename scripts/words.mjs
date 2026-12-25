// The app's messages and their translations (docs/TRANSLATING.md).
//
//   npm run words            brings the catalogs up to date with the source
//   npm run words -- check   says what's wrong, and changes nothing
//   npm run words -- lacks es    lists what Spanish still lacks
//
// locales/en.json is the template translation tools read. A message that's no
// longer in the source leaves the catalogs; a new one is left out of them,
// and said in English, until it's translated.

import fs from 'node:fs'
import path from 'node:path'
import { extract, faultIn, valuesIn } from '@commonplace/words/extract'
import { LANGUAGES } from '@commonplace/words/start'

const root = path.resolve(import.meta.dirname, '..')
const at = (tag) => path.join(root, 'packages/words/locales', `${tag}.json`)
const read = (tag) => { try { return JSON.parse(fs.readFileSync(at(tag), 'utf8')) } catch { return {} } }
const write = (tag, messages) => fs.writeFileSync(at(tag), `${JSON.stringify(messages, null, 2)}\n`)

const [what = 'update', only] = process.argv.slice(2)
const { found, wrong } = extract(root)
const sources = [...found.keys()].sort((a, b) => (a < b ? -1 : 1))
const mistakes = [...wrong]

const template = Object.fromEntries(sources.map((s) => [s, s.replace(/^[a-z][a-z ]*\|(?=\S)/, '')]))
if (what === 'update') write('en', template)
else if (what === 'check' && JSON.stringify(read('en')) !== JSON.stringify(template)) mistakes.push('locales/en.json isn’t up to date: npm run words')

for (const tag of Object.keys(LANGUAGES).filter((t) => t !== 'en' && (!only || t === only))) {
  const have = read(tag)
  const kept = {}
  for (const s of sources) {
    if (!Object.hasOwn(have, s)) continue
    kept[s] = have[s]
    const fault = faultIn(s, have[s], tag, valuesIn(found, s))
    if (fault) mistakes.push(`${tag}: “${s}” → “${have[s]}”: ${fault}`)
  }
  const lacks = sources.filter((s) => !Object.hasOwn(have, s))
  if (what === 'lacks') console.log(lacks.join('\n'))
  else console.log(`${tag}  ${Object.keys(kept).length} of ${sources.length} messages${lacks.length ? `, ${lacks.length} to translate` : ''}`)
  if (what === 'update') write(tag, kept)
}
if (mistakes.length) { console.error(`\n${mistakes.join('\n')}`); process.exit(1) }
