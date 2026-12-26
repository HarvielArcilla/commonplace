// What the app says, in the reader's language.
//
//   $t('Share')
//   $t('{name} invited you', { name })
//   $t('{n, plural, one {# file} other {# files}}', { n })
//
// The English text is the key, as in gettext, and messages with values are
// ICU MessageFormat, which translators and their tools know. A catalog
// (locales/es.json) says the same in another language; whatever it lacks is
// said in English. See docs/TRANSLATING.md.
//
// Where one English word is two in other languages, say which with a
// context before a bar: $t('verb|Open'). English drops the context.
//
// The language is known before anything else runs, since much of what's said
// is kept in constants: a window has it from its preload script, and Node,
// with its workers, from where start.js left it.

import { IntlMessageFormat } from 'intl-messageformat'

let messages = {}
let tag = 'en'
let region
const formats = new Map()

// tag: the catalog's language. locale: how to write dates and numbers, which
// can say more ('es-MX'); the computer's own if left out.
export function setLanguage ({ tag: to = 'en', locale: of, messages: said = {} } = {}) {
  tag = to
  region = of
  messages = said
  formats.clear()
}
export const language = () => ({ tag, locale: region, messages })
export const locale = () => region

const CONTEXT = /^[a-z][a-z ]*\|(?=\S)/
const english = (source) => source.replace(CONTEXT, '')

export function $t (source, values) {
  const text = Object.hasOwn(messages, source) ? messages[source] : null
  // (“vor 2 Std.” at the end of a sentence has its period already.)
  const said = values ? format(source, text)(values).replace(/([^\s./])\.\.(?=\s|$)/g, '$1.') : text ?? english(source)
  return tag === PSEUDO ? strange(said) : said
}

// The same with elements among the values, as what el() takes: text and
// elements, in the language's order. $parts('{who} shared {file}', { who: el(…), file })
export function $parts (source, values) {
  const text = Object.hasOwn(messages, source) ? messages[source] : null
  return format(source, text)(values, true).map((p) => (typeof p === 'string' && tag === PSEUDO ? strange(p) : p))
}

function format (source, text) {
  let f = formats.get(source)
  if (!f) formats.set(source, f = compile(text, tag) || compile(english(source), 'en') || ((_, parts) => (parts ? [english(source)] : english(source))))
  return f
}
// (A catalog's mistake costs that message its translation, nothing more.)
function compile (text, language) {
  if (text == null) return null
  try {
    // (Text, not markup: a < is a <.)
    const f = new IntlMessageFormat(text, language, undefined, { ignoreTag: true })
    return (values, parts) => (parts ? f.formatToParts(values).map((p) => p.value) : String(f.format(values)))
  } catch { return null }
}

// "a, b and c", however the language joins them.
export const listed = (items, type = 'conjunction') => new Intl.ListFormat(tag === PSEUDO ? 'en' : tag, { type }).format(items.map(String))

// 12.5, however the reader writes it, with up to `places` decimals.
export const decimal = (n, places = 1) => Number(n).toLocaleString(region, { maximumFractionDigits: places, useGrouping: false })
export const signed = (n, places = 1) => `${n > 0 ? '+' : ''}${decimal(n, places)}`

// A file's size.
export function bytes (n) {
  if (n < 1024) return $t('{n} B', { n })
  if (n < 1024 ** 2) return $t('{n} KB', { n: decimal(n / 1024, 0) })
  if (n < 1024 ** 3) return $t('{n} MB', { n: decimal(n / 1024 ** 2, n < 10 * 1024 ** 2 ? 1 : 0) })
  return $t('{n} GB', { n: decimal(n / 1024 ** 3) })
}

// A label as it's said within a sentence: "Task" in "No task". German nouns
// keep their capitals.
export const within = (s) => (tag === 'de' ? s : s.replace(/^\p{Lu}(?!\p{Lu})/u, (c) => c.toLocaleLowerCase(tag === PSEUDO ? 'en' : tag)))

// A made-up language, for finding what isn't translatable: whatever still
// reads as plain English never went through $t (scripts/words.mjs).
export const PSEUDO = 'en-XA'
const LETTERS = Object.fromEntries([...'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ'].map((c, i) => [c, [...'áƀçđéƒğĥíĵķĺɱñóƥʠŕšţúṽŵẋýžÁƁÇĐÉƑĞĤÍĴĶĹṀÑÓƤɊŔŠŢÚṼŴẊÝŽ'][i]]))
const strange = (s) => s.replace(/[a-zA-Z]/g, (c) => LETTERS[c])

// A tab is a frame in the window; a worker in Node goes by its parent's note
// of where the catalogs are (start.js).
function given () {
  if (globalThis.commonplaceWords) return globalThis.commonplaceWords
  try { if (globalThis.parent?.commonplaceWords) return globalThis.parent.commonplaceWords } catch {}
  try {
    const { tag, locale, file } = JSON.parse(globalThis.process.env.COMMONPLACE_LANGUAGE)
    return { tag, locale, messages: file ? JSON.parse(globalThis.process.getBuiltinModule('fs').readFileSync(file, 'utf8')) : {} }
  } catch { return {} }
}
setLanguage(given())
