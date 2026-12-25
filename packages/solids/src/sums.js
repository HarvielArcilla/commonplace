// Sizes as people write them: `40`, `1/4 in`, `width / 2 + wall`. A name is
// one of the file's own values, which may be written the same way. A number
// with a unit is turned into the file's; one without is in it already.
// Angles are in degrees. No eval: it's read here, piece by piece.

import { $t } from '@commonplace/words'

export const UNITS = { mm: 1, cm: 10, m: 1000, um: 0.001, in: 25.4, ft: 304.8, '"': 25.4, "'": 304.8 }
export const UNIT_NAMES = { mm: $t('Millimeters'), cm: $t('Centimeters'), m: $t('Meters'), in: $t('Inches'), ft: $t('Feet') }
const RAD = Math.PI / 180
const CALLS = {
  sqrt: Math.sqrt, abs: Math.abs, floor: Math.floor, ceil: Math.ceil, round: (n, to = 1) => Math.round(n / to) * to,
  min: Math.min, max: Math.max, sin: (a) => Math.sin(a * RAD), cos: (a) => Math.cos(a * RAD), tan: (a) => Math.tan(a * RAD),
  asin: (n) => Math.asin(n) / RAD, acos: (n) => Math.acos(n) / RAD, atan: (n) => Math.atan(n) / RAD, atan2: (y, x) => Math.atan2(y, x) / RAD
}
const CONSTANTS = { pi: Math.PI }
export const NAME = /^[a-z_][a-z0-9_]*$/i
// Whether something can be the name of a value: not one that means something.
export const nameFits = (name) => NAME.test(name) && !Object.hasOwn(CALLS, name) && !Object.hasOwn(CONSTANTS, name) && !Object.hasOwn(UNITS, name) && name !== 'deg'

const TOKEN = /\s*(?:(\d+\.?\d*(?:e[+-]?\d+)?|\.\d+(?:e[+-]?\d+)?)|([a-z_][a-z0-9_]*)|(["'])|(.))/giy
const FRACTION = /(?<![\w.])(?:(\d+)[ -])?(\d+)\s*\/\s*(\d+)(\s*(?:(?:mm|cm|um|m|in|ft)\b|["']))/g

function tokens (text) {
  const out = []
  TOKEN.lastIndex = 0
  // (A fraction is one number, as it's written: 1/4 in, 1 1/2".)
  const s = String(text).trim().replace(FRACTION, (_, whole, a, b, u) => `(${whole ? `${whole}+` : ''}${a}/${b})${u}`)
  if (s.length > 400) throw new Error($t('This formula is too long.'))
  while (TOKEN.lastIndex < s.length) {
    const m = TOKEN.exec(s)
    if (!m) break
    out.push(m[1] != null ? { n: Number(m[1]) } : m[2] != null ? { w: m[2] } : m[3] != null ? { w: m[3] } : { c: m[4] })
  }
  return out
}

// What a size comes to, in the file's unit. value(name): what a name is.
export function work (text, { unit = 'mm', value = () => undefined } = {}) {
  if (typeof text === 'number') return text
  const list = tokens(text)
  if (!list.length) throw new Error($t('Enter a number.'))
  let [i, deep] = [0, 0]
  const at = (c) => list[i]?.c === c
  const want = (c) => { if (!at(c)) throw new Error(c === ')' ? $t('A parenthesis isn’t closed.') : $t('Expected “{c}”.', { c })); i++ }

  const sum = () => {
    if (++deep > 60) throw new Error($t('There are too many parentheses.'))
    let a = product()
    while (at('+') || at('-')) a = list[i++].c === '+' ? a + product() : a - product()
    deep--
    return a
  }
  const product = () => {
    let a = signed()
    while (at('*') || at('/') || at('×') || at('÷')) {
      const by = '*×'.includes(list[i++].c)
      const b = signed()
      if (!by && b === 0) throw new Error($t('This divides by zero.'))
      a = by ? a * b : a / b
    }
    return a
  }
  const signed = () => (at('-') ? (i++, -signed()) : at('+') ? (i++, signed()) : power())
  const power = () => {
    const a = suffixed()
    return at('^') ? (i++, a ** signed()) : a
  }
  const suffixed = () => {
    let a = one()
    for (let w; (w = list[i]?.w) && (Object.hasOwn(UNITS, w) || w === 'deg'); i++) a *= w === 'deg' ? 1 : UNITS[w] / UNITS[unit]
    return a
  }
  const one = () => {
    const t = list[i++]
    if (!t) throw new Error($t('The formula is incomplete.'))
    if (t.n != null) return t.n
    if (t.c === '(') { const a = sum(); want(')'); return a }
    if (t.w) {
      if (at('(') && Object.hasOwn(CALLS, t.w)) {
        i++
        const given = at(')') ? [] : [sum()]
        while (at(',')) { i++; given.push(sum()) }
        want(')')
        return CALLS[t.w](...given)
      }
      if (Object.hasOwn(CONSTANTS, t.w)) return CONSTANTS[t.w]
      const v = value(t.w)
      if (v == null) throw new Error($t('There’s no parameter named “{w}”.', { w: t.w }))
      return v
    }
    throw new Error($t('“{c}” isn’t valid here.', { c: t.c }))
  }

  let a = sum()
  if (i < list.length) throw new Error($t('“{c}” isn’t valid here.', { c: list[i].c ?? list[i].w ?? list[i].n }))
  if (!Number.isFinite(a)) throw new Error($t('The result isn’t a number.'))
  return Number(a.toPrecision(14)) // (25.4 mm is 1 in, not 0.9999999999999999)
}

// The names a size is worked out from.
export const namesIn = (text) => (typeof text === 'number' ? [] : [...new Set(tokens(text).map((t) => t.w).filter((w) => w && nameFits(w)))])

// Every value of a file, worked out, whatever order they're in:
// { values: { name: number }, wrong: { name: why } }.
export function workAll (list, unit = 'mm') {
  const by = new Map(list.map((p) => [p.name, p]))
  const [values, wrong, going] = [Object.create(null), Object.create(null), new Set()]
  const value = (name) => {
    if (name in values) return values[name]
    const p = by.get(name)
    if (!p) return undefined
    if (name in wrong) throw new Error($t('“{name}” can’t be calculated.', { name }))
    if (going.has(name)) throw new Error($t('“{name}” refers to itself.', { name }))
    going.add(name)
    try { return (values[name] = work(p.value, { unit, value })) } catch (err) { wrong[name] = err.message; throw err } finally { going.delete(name) }
  }
  for (const p of list) try { value(p.name) } catch {}
  return { values, wrong }
}

// A size to show: as many places as it needs, up to what a machine shop reads.
export const shown = (n, places = 3) => String(Number(Number(n).toFixed(places)))
