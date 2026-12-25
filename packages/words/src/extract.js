// Every message in the source, and what's wrong with a catalog. For
// scripts/words.mjs and test/words.test.js; not part of the app.

import fs from 'node:fs'
import path from 'node:path'
import * as acorn from 'acorn'
import { parseDocument } from 'htmlparser2'
import { parse, TYPE } from '@formatjs/icu-messageformat-parser'
import { SAID, sentences } from './page.js'

const PLACES = ['apps/desktop/src', 'apps/desktop/renderer', 'packages']
const NOT = /node_modules|\/dist\/|\.bundle\.js$|^packages\/words\/|\/(test|locales|speech|ocr|pdf)\//

export function sources (root) {
  const out = []
  const walk = (dir) => { for (const e of fs.readdirSync(path.join(root, dir), { withFileTypes: true })) { const f = `${dir}/${e.name}`; if (NOT.test(`${f}${e.isDirectory() ? '/' : ''}`)) continue; if (e.isDirectory()) walk(f); else if (/\.(js|html)$/.test(e.name)) out.push(f) } }
  for (const p of PLACES) walk(p)
  return out.sort()
}

// message → { at: ['file:line'], valued }
export function extract (root) {
  const found = new Map() // (at: where, valued: said with values)
  const wrong = []
  const say = (message, at, valued = false) => { if (!found.has(message)) found.set(message, { at: [], valued: false }); const m = found.get(message); m.at.push(at); if (valued) m.valued = true }
  for (const file of sources(root)) {
    const src = fs.readFileSync(path.join(root, file), 'utf8')
    if (file.endsWith('.html')) { for (const m of inPage(src)) say(m, file); continue }
    if (!/\$(t|parts)\(/.test(src)) continue
    const walk = (n) => {
      if (n.type === 'CallExpression' && ['$t', '$parts'].includes(n.callee.name)) {
        const [a, values] = n.arguments
        const at = `${file}:${n.loc.start.line}`
        // (Something said in English elsewhere, in a worker say, can be put
        // in the reader's language where it arrives: $t(err.message).)
        if (a.type === 'Literal') {
          say(a.value, at, Boolean(values))
          const given = values?.type === 'ObjectExpression' && values.properties.every((p) => p.type === 'Property') ? values.properties.map((p) => p.key.name || p.key.value) : values ? null : []
          if (given) { const needs = values ? argumentsOf(a.value) : new Map(); if (!needs) wrong.push(`${at}: “${a.value}” isn’t a valid ICU message`); else { for (const k of needs.keys()) if (!given.includes(k)) wrong.push(`${at}: {${k}} isn’t given`); for (const k of given) if (!needs.has(k)) wrong.push(`${at}: ${k} is given, but not used`) } }
        } else if (a.type === 'TemplateLiteral' || a.type === 'BinaryExpression') wrong.push(`${at}: $t needs its message written out, with {names} for what varies`)
      }
      for (const k in n) { if (k === 'loc') continue; const v = n[k]; if (Array.isArray(v)) v.forEach((x) => x?.type && walk(x)); else if (v?.type) walk(v) }
    }
    walk(acorn.parse(src, { ecmaVersion: 'latest', sourceType: 'module', allowHashBang: true, locations: true }))
  }
  return { found, wrong }
}

function inPage (html) {
  const doc = parseDocument(html)
  const all = (e) => (e.type === 'text' ? e.data : (e.children || []).map(all).join(''))
  const dom = { kids: (e) => e.children || [], text: (n) => (n.type === 'text' ? n.data : null), name: (n) => (n.type === 'tag' || n.type === 'root' ? n.name || 'root' : ''), all }
  const body = find(doc, 'body')
  const out = sentences(body || doc, dom).map((s) => s.said)
  const walk = (e) => { for (const a of SAID) if (/[A-Za-z]{2}/.test(e.attribs?.[a] || '')) out.push(e.attribs[a]); (e.children || []).forEach(walk) }
  walk(body || doc)
  const title = find(doc, 'title')
  return title ? [...out, all(title)] : out
}
const find = (e, name) => (e.name === name ? e : (e.children || []).reduce((got, c) => got || find(c, name), null))

// ---- a catalog's messages ----------------------------------------------------------------

// name → 'plain', or the names a select chooses between; null if it can't be read.
export function argumentsOf (message) {
  const out = new Map()
  const walk = (parts) => { for (const p of parts) { if (p.type === TYPE.literal || p.type === TYPE.pound) continue; const select = p.type === TYPE.select ? Object.keys(p.options).sort().join() : 'plain'; if (!out.has(p.value) || select !== 'plain') out.set(p.value, select); if (p.options) for (const o of Object.values(p.options)) walk(o.value) } }
  try { walk(parse(message, { ignoreTag: true })) } catch { return null }
  return out
}
export const valuesIn = (found, message) => Boolean(found.get(message)?.valued)
const tagsOf = (s) => (s.match(/<\/?\d+\/?>/g) || []).sort().join()

// What's wrong with one translation, or null. valued: it's said with values.
export function faultIn (source, said, language, valued) {
  if (typeof said !== 'string' || !said.trim()) return 'it’s empty'
  if (tagsOf(source) !== tagsOf(said)) return 'its numbered tags differ'
  if (/^\s/.test(source) !== /^\s/.test(said) || /\s$/.test(source) !== /\s$/.test(said)) return 'the spaces at its ends differ'
  if (!valued) return null
  const [a, b] = [argumentsOf(source), argumentsOf(said)]
  if (!b) return 'it isn’t a valid ICU message'
  for (const [k, how] of b) if (!a.has(k)) return `it uses {${k}}, which isn’t given`; else if (how !== 'plain' && how !== a.get(k)) return `{${k}} has other choices`
  for (const k of a.keys()) if (!b.has(k)) return `it leaves out {${k}}`
  const needs = new Set(new Intl.PluralRules(language).resolvedOptions().pluralCategories.filter((c) => c !== 'many'))
  let lacks = null
  const walk = (parts) => { for (const p of parts) { if (p.type === TYPE.plural && p.pluralType === 'cardinal') for (const c of needs) if (!p.options[c]) lacks = c; if (p.options) for (const o of Object.values(p.options)) walk(o.value) } }
  walk(parse(said, { ignoreTag: true }))
  return lacks ? `a plural lacks “${lacks}”` : null
}
