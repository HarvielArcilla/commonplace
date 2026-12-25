// commonSheets formulas: tokenizer, parser and evaluator.
//
// People type formulas with A1 references (=SUM(A1:B3), ='Q1 numbers'!C4).
// They're stored with references to row and column *ids* instead, written
// {rowId:colId} or {sheetId!rowId:colId}, with $ before an id for absolute
// references. Ids don't change when someone inserts or deletes a row on
// another computer at the same time, so a formula keeps pointing at the
// same cells however the edits merge. toStored/toDisplay convert between
// the two.

import { moreFunctions, EACH_MORE } from './functions.js'

export const ERR = {
  div0: '#DIV/0!',
  value: '#VALUE!',
  ref: '#REF!',
  name: '#NAME?',
  na: '#N/A',
  num: '#NUM!',
  cycle: '#CYCLE!',
  parse: '#ERROR!',
  spill: '#SPILL!'
}

export class FormulaError {
  constructor (code) { this.code = code }
  toString () { return this.code }
}
export const fail = (code) => new FormulaError(code)
export const isError = (v) => v instanceof FormulaError

// ---- A1 names ----------------------------------------------------------------

export function colName (i) {
  let s = ''
  for (let n = i + 1; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s
  return s
}

export function colIndex (name) {
  let n = 0
  for (const ch of name.toUpperCase()) n = n * 26 + (ch.charCodeAt(0) - 64)
  return n - 1
}

// 'B12' -> { r: 11, c: 1 }
export function parseA1 (text) {
  const m = /^\$?([A-Za-z]{1,3})\$?(\d{1,7})$/.exec(text)
  return m ? { r: Number(m[2]) - 1, c: colIndex(m[1]) } : null
}

export const a1 = (r, c) => `${colName(c)}${r + 1}`

export const quoteSheet = (name) => (/^[A-Za-z_][A-Za-z0-9_]*$/.test(name) ? name : `'${name.replace(/'/g, "''")}'`)

// ---- tokenizer -----------------------------------------------------------------

const A1_REF = /^(?:('(?:[^']|'')+'|[A-Za-z_][A-Za-z0-9_.]*)!)?(\$?)([A-Za-z]{1,3})(\$?)(\d{1,7})(?![A-Za-z0-9_(])/
// Whole columns (A:C) and whole rows (2:5): stored like a cell's reference,
// with * for the side that doesn't matter.
const LINES = /^(?:('(?:[^']|'')+'|[A-Za-z_][A-Za-z0-9_.]*)!)?(?:(\$?)([A-Za-z]{1,3}):(\$?)([A-Za-z]{1,3})|(\$?)(\d{1,7}):(\$?)(\d{1,7}))(?![A-Za-z0-9_.(])/
const STORED_REF = /^\{(?:([a-z0-9]+)!)?(\$?)([a-z0-9]+|\*):(\$?)([a-z0-9]+|\*)\}/
const ERROR_NAME = /^(?:(?:'(?:[^']|'')+'|[A-Za-z_][A-Za-z0-9_.]*)!(?=#REF!))?#(?:N\/A|DIV\/0!|VALUE!|REF!|NAME\?|NUM!|NULL!|SPILL!|CALC!)/
const NUMBER = /^(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?/
const NAME = /^[A-Za-z_][A-Za-z0-9_.]*/

// Part of an Excel table: Costs[Total], Costs[[#This Row],[Qty]], [@Price].
const TABLE = /^([A-Za-z_\\\u00c0-\uffff][\w.\u00c0-\uffff]*)?\[(?:[^[\]']|'.|\[(?:[^[\]']|'.)*\])*\]/

function tokenize (src) {
  const out = []
  let i = 0
  while (i < src.length) {
    const rest = src.slice(i)
    const ch = src[i]
    if (/\s/.test(ch)) { i++; continue }
    let m
    if ((m = TABLE.exec(rest))) {
      out.push({ t: 'table', table: (m[1] || '').toUpperCase(), part: m[0].slice((m[1] || '').length + 1, -1), text: m[0] })
      i += m[0].length
    } else if ((m = STORED_REF.exec(rest))) {
      out.push({ t: 'ref', stored: true, sheet: m[1] || null, absR: Boolean(m[2]), row: m[3], absC: Boolean(m[4]), col: m[5], text: m[0] })
      i += m[0].length
    } else if ((m = ERROR_NAME.exec(rest))) {
      out.push({ t: 'error', v: m[0].slice(m[0].lastIndexOf('#')), text: m[0] })
      i += m[0].length
    } else if ((m = LINES.exec(rest))) {
      const sheet = m[1] ? (m[1].startsWith("'") ? m[1].slice(1, -1).replace(/''/g, "'") : m[1]) : null
      const end = (abs, name) => (m[3] ? { r: null, c: colIndex(name), absR: false, absC: Boolean(abs) } : { r: Number(name) - 1, c: null, absR: Boolean(abs), absC: false })
      const [a, b] = m[3] ? [end(m[2], m[3]), end(m[4], m[5])] : [end(m[6], m[7]), end(m[8], m[9])]
      const text = m[0].slice(m[1] ? m[1].length + 1 : 0).split(':')
      out.push({ t: 'ref', stored: false, sheet, ...a, text: `${m[1] ? `${m[1]}!` : ''}${text[0]}` }, { t: 'op', v: ':', text: ':' }, { t: 'ref', stored: false, sheet: null, ...b, text: text[1] })
      i += m[0].length
    } else if ((m = A1_REF.exec(rest))) {
      const sheet = m[1] ? (m[1].startsWith("'") ? m[1].slice(1, -1).replace(/''/g, "'") : m[1]) : null
      out.push({ t: 'ref', stored: false, sheet, absC: Boolean(m[2]), c: colIndex(m[3]), absR: Boolean(m[4]), r: Number(m[5]) - 1, text: m[0] })
      i += m[0].length
    } else if ((m = NUMBER.exec(rest))) {
      out.push({ t: 'num', v: Number(m[0]), text: m[0] })
      i += m[0].length
    } else if (ch === '"') {
      let j = i + 1
      let v = ''
      for (;;) {
        if (j >= src.length) throw new Error('unterminated string')
        if (src[j] === '"') { if (src[j + 1] === '"') { v += '"'; j += 2; continue } break }
        v += src[j++]
      }
      out.push({ t: 'str', v, text: src.slice(i, j + 1) })
      i = j + 1
    } else if ((m = NAME.exec(rest))) {
      out.push({ t: 'name', v: m[0].toUpperCase(), text: m[0] })
      i += m[0].length
    } else if (/^(<=|>=|<>)/.test(rest)) {
      out.push({ t: 'op', v: rest.slice(0, 2), text: rest.slice(0, 2) })
      i += 2
    } else if ('+-*/^&=<>%(),:{};@'.includes(ch)) {
      out.push({ t: 'op', v: ch, text: ch })
      i++
    } else {
      throw new Error(`unexpected "${ch}"`)
    }
  }
  return out
}

// ---- storage form --------------------------------------------------------------

// ctx: { rows: [rowId], cols: [colId], sheetId, sheets: [{ id, name, rows, cols }] }
const sheetByName = (ctx, name) => ctx.sheets.find((s) => s.name.toLowerCase() === String(name).toLowerCase())
const sheetById = (ctx, id) => (id ? ctx.sheets.find((s) => s.id === id) : ctx.sheets.find((s) => s.id === ctx.sheetId))

// "=SUM(A1:A3)" as typed -> "=SUM({r1:c1}:{r3:c1})" to store. Text that
// isn't a formula is stored as typed. (Spaces between parts of a formula
// aren't kept.)
export function toStored (input, ctx) {
  if (typeof input !== 'string' || !input.startsWith('=')) return input
  let tokens
  try { tokens = tokenize(input.slice(1)) } catch { return input }
  // In Sheet2!A1:A3 the sheet belongs to both ends of the range.
  tokens.forEach((tok, i) => {
    const a = tokens[i - 2]
    if (tok.t === 'ref' && !tok.stored && !tok.sheet && a?.t === 'ref' && a.sheet && tokens[i - 1].v === ':') tok.sheet = a.sheet
  })
  return '=' + tokens.map((tok) => {
    if (tok.t !== 'ref' || tok.stored) return tok.text
    const sheet = tok.sheet ? sheetByName(ctx, tok.sheet) : sheetById(ctx)
    if (!sheet) return '#REF!'
    const row = tok.r == null ? '*' : sheet.rows[tok.r]
    const col = tok.c == null ? '*' : sheet.cols[tok.c]
    // (Past the edge of the grid, where there's nothing yet: left as typed.)
    if (!row || !col) return tok.sheet && !tok.text.includes('!') ? `${quoteSheet(tok.sheet)}!${tok.text}` : tok.text
    return `{${tok.sheet ? `${sheet.id}!` : ''}${tok.absR ? '$' : ''}${row}:${tok.absC ? '$' : ''}${col}}`
  }).join('')
}

const indexes = new WeakMap()
function indexesOf (sheet) {
  let ix = indexes.get(sheet)
  if (!ix) indexes.set(sheet, ix = { rows: new Map(sheet.rows.map((id, i) => [id, i])), cols: new Map(sheet.cols.map((id, i) => [id, i])) })
  return ix
}

// "=SUM({r1:c1}:{r3:c1})" -> "=SUM(A1:A3)" for showing and editing.
export function toDisplay (stored, ctx) {
  if (typeof stored !== 'string' || !stored.startsWith('=')) return stored ?? ''
  let prev = null // the sheet of a reference just before a ':'
  return '=' + stored.slice(1).replace(new RegExp(STORED_REF.source.slice(1) + '(:?)', 'g'), (_m, sheetId, absR, row, absC, col, colon) => {
    const sameAsStart = sheetId && prev === sheetId
    prev = colon ? sheetId : null
    const sheet = sheetById(ctx, sheetId)
    const ix = sheet && indexesOf(sheet)
    const r = row === '*' ? null : ix?.rows.get(row) ?? -1
    const c = col === '*' ? null : ix?.cols.get(col) ?? -1
    if (!sheet || (r !== null && r < 0) || (c !== null && c < 0)) return '#REF!' + colon
    return `${sheetId && !sameAsStart ? `${quoteSheet(sheet.name)}!` : ''}${c === null ? '' : `${absC ? '$' : ''}${colName(c)}`}${r === null ? '' : `${absR ? '$' : ''}${r + 1}`}${colon}`
  })
}

// Moves a formula's relative references by (dr, dc), as copying it from one
// cell to another does. Works on the A1 form.
export const shiftFormula = (display, dr, dc) => moveRefs(display, (tok) => [tok.r + dr, tok.c + dc])
// The same when rows become columns: from is where it was, to where it goes.
export const turnFormula = (display, from, to) => moveRefs(display, (tok) => [to[0] + tok.c - from[1], to[1] + tok.r - from[0]], true)

function moveRefs (display, place, turned = false) {
  if (typeof display !== 'string' || !display.startsWith('=')) return display
  let tokens
  try { tokens = tokenize(display.slice(1)) } catch { return display }
  return '=' + tokens.map((tok) => {
    if (tok.t !== 'ref' || tok.stored) return tok.text
    // (Whole rows and columns have no other half to turn into.)
    const [row, col] = turned && (tok.r == null || tok.c == null) ? [tok.r, tok.c] : place(tok)
    const r = tok.absR || tok.r == null ? tok.r : row
    const c = tok.absC || tok.c == null ? tok.c : col
    if ((r !== null && r < 0) || (c !== null && c < 0)) return '#REF!'
    return `${tok.sheet ? `${quoteSheet(tok.sheet)}!` : ''}${c === null ? '' : `${tok.absC ? '$' : ''}${colName(c)}`}${r === null ? '' : `${tok.absR ? '$' : ''}${r + 1}`}`
  }).join('')
}

// ---- parser ----------------------------------------------------------------------

// Precedence, loosest first: comparison, &, + -, * /, ^, unary, %.
function parse (tokens) {
  let i = 0
  const peek = () => tokens[i]
  const isOp = (v) => peek()?.t === 'op' && peek().v === v
  const take = () => tokens[i++]
  const expect = (v) => { if (!isOp(v)) throw new Error(`expected ${v}`); i++ }

  const binary = (next, ops) => () => {
    let left = next()
    while (peek()?.t === 'op' && ops.includes(peek().v)) {
      const op = take().v
      left = { k: 'bin', op, a: left, b: next() }
    }
    return left
  }
  const primary = () => {
    const tok = take()
    if (!tok) throw new Error('unexpected end')
    if (tok.t === 'num') return { k: 'val', v: tok.v }
    if (tok.t === 'str') return { k: 'val', v: tok.v }
    if (tok.t === 'table') return { k: 'table', name: tok.table, part: tok.part }
    if (tok.t === 'error') return { k: 'err', code: tok.v }
    if (tok.t === 'ref') {
      const ref = { k: 'ref', tok }
      if (isOp(':') && tokens[i + 1]?.t === 'ref') { i++; return { k: 'range', a: tok, b: take() } }
      return ref
    }
    if (tok.t === 'name') {
      if (isOp('(')) {
        i++
        const args = []
        if (!isOp(')')) {
          for (;;) {
            args.push(isOp(',') || isOp(')') ? { k: 'val', v: null } : comparison())
            if (isOp(',')) { i++; continue }
            break
          }
        }
        expect(')')
        return { k: 'call', name: tok.v, args }
      }
      if (tok.v === 'TRUE' || tok.v === 'FALSE') return { k: 'val', v: tok.v === 'TRUE' }
      return { k: 'name', v: tok.v }
    }
    if (tok.t === 'op' && tok.v === '(') { const e = comparison(); expect(')'); return e }
    // (A minus sign binds tighter than ^, as in other spreadsheets: -2^2 is 4.)
    if (tok.t === 'op' && (tok.v === '-' || tok.v === '+')) return { k: 'neg', sign: tok.v, a: percent() }
    if (tok.t === 'op' && tok.v === '@') return percent()
    // A list written out: {1,2;3,4}.
    if (tok.t === 'op' && tok.v === '{') {
      const rows = [[]]
      for (;;) {
        const minus = isOp('-') && take()
        const x = take()
        if (!x || !['num', 'str', 'name', 'error'].includes(x.t)) throw new Error('bad list')
        rows.at(-1).push(x.t === 'name' ? x.v === 'TRUE' : x.t === 'error' ? new FormulaError(x.v) : minus ? -x.v : x.v)
        const next = take()
        if (next?.v === '}') return { k: 'val', v: { range: rows } }
        if (next?.v === ';') rows.push([])
        else if (next?.v !== ',') throw new Error('bad list')
      }
    }
    throw new Error(`unexpected ${tok.text}`)
  }
  const percent = () => {
    let e = primary()
    // (A place worked out: A1:INDEX(A:A, 9).)
    if (isOp(':')) { i++; e = { k: 'range', from: e, to: primary() } }
    while (isOp('%')) { i++; e = { k: 'pct', a: e } }
    return e
  }
  const power = binary(percent, ['^'])
  const product = binary(power, ['*', '/'])
  const sum = binary(product, ['+', '-'])
  const concat = binary(sum, ['&'])
  const comparison = binary(concat, ['=', '<>', '<', '>', '<=', '>='])
  const tree = comparison()
  if (i < tokens.length) throw new Error(`unexpected ${tokens[i].text}`)
  return tree
}

const parsed = new Map()
function compile (stored) {
  if (parsed.has(stored)) return parsed.get(stored)
  let tree
  try { tree = parse(tokenize(stored.slice(1))) } catch { tree = { k: 'err', code: ERR.parse } }
  if (parsed.size > 5000) parsed.clear()
  parsed.set(stored, tree)
  return tree
}

// Whether a formula is one that can be read.
export function parses (stored) {
  return compile(stored).code !== ERR.parse
}

// ---- values ------------------------------------------------------------------------

// What a cell holds before any formula runs: a number, true/false, text,
// or empty.
// A leading apostrophe keeps text as text ('=not a formula, '00123).
export function literal (input) {
  if (input == null || input === '') return null
  if (String(input).startsWith("'")) return String(input).slice(1)
  const s = String(input).trim()
  if (/^[+-]?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?$/.test(s)) return Number(s)
  if (/^[+-]?\d{1,3}(,\d{3})+(\.\d+)?$/.test(s)) return Number(s.replace(/,/g, ''))
  if (/^[+-]?(\d+\.?\d*|\.\d+)%$/.test(s)) return Number(s.slice(0, -1)) / 100
  if (/^\$[+-]?\d[\d,]*(\.\d+)?$/.test(s)) return Number(s.slice(1).replace(/,/g, ''))
  if (/^(true|false)$/i.test(s)) return s.toLowerCase() === 'true'
  if (s[0] === '#' && ERROR_NAME.exec(s)?.[0] === s) return fail(s)
  return String(input)
}

export const num = (v) => {
  if (isError(v)) return v
  if (v == null || v === '') return 0
  if (typeof v === 'number') return v
  if (typeof v === 'boolean') return v ? 1 : 0
  const n = literal(v)
  return typeof n === 'number' ? n : fail(ERR.value)
}
export const str = (v) => (isError(v) ? v : v == null ? '' : typeof v === 'boolean' ? (v ? 'TRUE' : 'FALSE') : typeof v === 'number' ? formatGeneral(v) : String(v))
export const bool = (v) => (isError(v) ? v : typeof v === 'string' ? (/^true$/i.test(v) ? true : /^false$/i.test(v) ? false : fail(ERR.value)) : Boolean(num(v)))

export function formatGeneral (n) {
  if (!Number.isFinite(n)) return ERR.num
  if (Number.isInteger(n) && Math.abs(n) < 1e15) return String(n)
  const r = Number(n.toPrecision(12))
  return Math.abs(r) >= 1e15 || (Math.abs(r) < 1e-9 && r !== 0) ? r.toExponential(6).replace(/\.?0+e/, 'e') : String(r)
}

// Flattens arguments (single values and ranges) into a list.
export const flat = (args) => args.flatMap((a) => (a?.range ? a.range.flat() : [a]))
export const numbers = (args) => {
  const out = []
  for (const a of args) {
    if (a?.range) { for (const v of a.range.flat()) { if (isError(v)) return v; if (typeof v === 'number') out.push(v) } } else {
      const n = num(a)
      if (isError(n)) return n
      out.push(n)
    }
  }
  return out
}

export function criterion (crit) {
  if (crit == null) crit = 0
  if (typeof crit === 'number') return (v) => v === crit
  const m = /^(<=|>=|<>|<|>|=)?(.*)$/.exec(str(crit))
  const op = m[1] || '='
  const target = literal(m[2])
  // (* is any letters and ? any one; ~ before either means itself.)
  if (typeof target === 'string' && (op === '=' || op === '<>') && /[*?~]/.test(target)) {
    const like = wildcard(target)
    return (v) => (typeof v === 'string' && like.test(v)) === (op === '=')
  }
  return (v) => {
    const a = typeof target === 'number' ? (typeof v === 'number' ? v : literal(v)) : str(v).toLowerCase()
    const b = typeof target === 'number' ? target : str(target).toLowerCase()
    if (typeof target === 'number' && typeof a !== 'number') return op === '<>'
    // (More or less than some text: only text is.)
    if (typeof target === 'string' && op !== '=' && op !== '<>' && typeof v !== 'string') return false
    switch (op) {
      case '=': return a === b
      case '<>': return a !== b
      case '<': return a < b
      case '>': return a > b
      case '<=': return a <= b
      case '>=': return a >= b
    }
    return false
  }
}

// Text to look for with * and ? in it. test(s): all of s is that; find(s):
// where the first of it starts, or -1. (By hand rather than as a regular
// expression, which can take longer than anyone would wait for a pattern
// with many stars.)
export function wildcard (pattern) {
  const runs = [[]] // what's between the stars; null is any one character
  const p = String(pattern).toLowerCase()
  for (let i = 0; i < p.length; i++) {
    if (p[i] === '~' && '*?~'.includes(p[i + 1] || ' ')) runs.at(-1).push(p[++i])
    else if (p[i] === '*') runs.push([])
    else runs.at(-1).push(p[i] === '?' ? null : p[i])
  }
  const here = (run, s, at) => run.every((c, k) => at + k < s.length && (c === null || c === s[at + k]))
  const next = (run, s, from) => { for (let at = from; at + run.length <= s.length; at++) if (here(run, s, at)) return at; return -1 }
  // The places of the runs from the kth on, each as early as it can be.
  const rest = (s, from, upTo) => { let at = from; for (const run of runs.slice(1, upTo)) { const hit = next(run, s, at); if (hit < 0) return -1; at = hit + run.length } return at }
  return {
    test (text) {
      const s = String(text).toLowerCase()
      const [first, last] = [runs[0], runs.at(-1)]
      if (runs.length === 1) return s.length === first.length && here(first, s, 0)
      if (!here(first, s, 0)) return false
      const at = rest(s, first.length, -1)
      return at >= 0 && at + last.length <= s.length && here(last, s, s.length - last.length)
    },
    find (text) {
      const s = String(text).toLowerCase()
      const at = next(runs[0], s, 0)
      return at >= 0 && rest(s, at + runs[0].length) >= 0 ? at : -1
    }
  }
}

// The *IFS functions: values of `target` where every (range, criterion)
// pair matches. count: count matching cells rather than numbers.
function ifs (target, pairs, finish, count = false) {
  if (!target?.range || !pairs.length || pairs.length % 2) return fail(ERR.value)
  const vals = target.range.flat()
  const tests = []
  for (let i = 0; i < pairs.length; i += 2) {
    const range = pairs[i]?.range?.flat()
    if (!range || range.length !== vals.length) return fail(ERR.value)
    tests.push([range, criterion(pairs[i + 1])])
  }
  const picked = vals.filter((v, i) => tests.every(([range, test]) => test(range[i])) && (count || typeof v === 'number'))
  return finish(picked)
}

const round = (n, d, mode) => {
  const f = 10 ** d
  const x = n * f
  const r = mode === 'up' ? Math.sign(x) * Math.ceil(Math.abs(x) - 1e-9) : mode === 'down' ? Math.trunc(x) : Math.sign(x) * Math.round(Math.abs(x) + 1e-9)
  return r / f
}

// Functions get evaluated arguments (ranges as { range: [[...]] }), except
// IF and IFERROR, which evaluate lazily.
const FUNCTIONS = {
  SUM: (args) => { const n = numbers(args); return isError(n) ? n : n.reduce((a, b) => a + b, 0) },
  PRODUCT: (args) => { const n = numbers(args); return isError(n) ? n : n.reduce((a, b) => a * b, 1) },
  AVERAGE: (args) => { const n = numbers(args); return isError(n) ? n : n.length ? n.reduce((a, b) => a + b, 0) / n.length : fail(ERR.div0) },
  MIN: (args) => { const n = numbers(args); return isError(n) ? n : n.length ? Math.min(...n) : 0 },
  MAX: (args) => { const n = numbers(args); return isError(n) ? n : n.length ? Math.max(...n) : 0 },
  MEDIAN: (args) => {
    const n = numbers(args)
    if (isError(n)) return n
    if (!n.length) return fail(ERR.num)
    const s = [...n].sort((a, b) => a - b)
    const m = Math.floor(s.length / 2)
    return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2
  },
  // (Numbers written out as text or true count when given as they are, not in cells.)
  COUNT: (args) => args.reduce((n, a) => n + (a?.range ? a.range.flat().filter((v) => typeof v === 'number').length : !isError(a) && a != null && !isError(num(a)) ? 1 : 0), 0),
  COUNTA: (args) => flat(args).filter((v) => v != null && v !== '').length,
  COUNTBLANK: (args) => flat(args).filter((v) => v == null || v === '').length,
  ABS: ([a]) => { const n = num(a); return isError(n) ? n : Math.abs(n) },
  SQRT: ([a]) => { const n = num(a); return isError(n) ? n : n < 0 ? fail(ERR.num) : Math.sqrt(n) },
  POWER: ([a, b]) => { const x = num(a); const y = num(b); return isError(x) ? x : isError(y) ? y : x ** y },
  MOD: ([a, b]) => { const x = num(a); const y = num(b); if (isError(x)) return x; if (isError(y)) return y; return y === 0 ? fail(ERR.div0) : x - y * Math.floor(x / y) },
  INT: ([a]) => { const n = num(a); return isError(n) ? n : Math.floor(n) },
  ROUND: ([a, d]) => { const n = num(a); const k = num(d ?? 0); return isError(n) ? n : isError(k) ? k : round(n, k) },
  ROUNDUP: ([a, d]) => { const n = num(a); const k = num(d ?? 0); return isError(n) ? n : isError(k) ? k : round(n, k, 'up') },
  ROUNDDOWN: ([a, d]) => { const n = num(a); const k = num(d ?? 0); return isError(n) ? n : isError(k) ? k : round(n, k, 'down') },
  PI: () => Math.PI,
  AND: (args) => { const v = flat(args).filter((x) => x != null).map(bool); return v.find(isError) || (v.length ? v.every(Boolean) : fail(ERR.value)) },
  OR: (args) => { const v = flat(args).filter((x) => x != null).map(bool); return v.find(isError) || (v.length ? v.some(Boolean) : fail(ERR.value)) },
  NOT: ([a]) => { const b = bool(a); return isError(b) ? b : !b },
  CONCAT: (args) => { const v = flat(args).map(str); return v.find(isError) || v.join('') },
  CONCATENATE: (args) => FUNCTIONS.CONCAT(args),
  LEN: ([a]) => { const s = str(a); return isError(s) ? s : s.length },
  UPPER: ([a]) => { const s = str(a); return isError(s) ? s : s.toUpperCase() },
  LOWER: ([a]) => { const s = str(a); return isError(s) ? s : s.toLowerCase() },
  TRIM: ([a]) => { const s = str(a); return isError(s) ? s : s.trim().replace(/\s+/g, ' ') },
  LEFT: ([a, n]) => { const s = str(a); const k = num(n ?? 1); return isError(s) ? s : isError(k) ? k : s.slice(0, k) },
  RIGHT: ([a, n]) => { const s = str(a); const k = num(n ?? 1); return isError(s) ? s : isError(k) ? k : k ? s.slice(-k) : '' },
  MID: ([a, start, n]) => { const s = str(a); const b = num(start); const k = num(n); return isError(s) ? s : isError(b) ? b : isError(k) ? k : s.slice(b - 1, b - 1 + k) },
  TODAY: () => { const d = new Date(); return serialDate(new Date(d.getFullYear(), d.getMonth(), d.getDate())) },
  NOW: () => serialDate(new Date()),
  ISBLANK: ([a]) => a == null || a === '',
  ISNUMBER: ([a]) => typeof a === 'number',
  ISTEXT: ([a]) => typeof a === 'string' && a !== '',
  ISERROR: ([a]) => isError(a),
  SUMIF: ([range, crit, sumRange]) => {
    if (!range?.range) return fail(ERR.value)
    const test = criterion(crit)
    const vals = range.range.flat()
    const sums = sumRange?.range ? sumRange.range.flat() : vals
    let total = 0
    vals.forEach((v, i) => { if (test(v) && typeof sums[i] === 'number') total += sums[i] })
    return total
  },
  SUMIFS: ([sumRange, ...pairs]) => ifs(sumRange, pairs, (v) => v.reduce((a, b) => a + b, 0)),
  COUNTIFS: (pairs) => ifs(pairs[0], pairs, (v) => v.length, true),
  AVERAGEIFS: ([avgRange, ...pairs]) => ifs(avgRange, pairs, (v) => (v.length ? v.reduce((a, b) => a + b, 0) / v.length : fail(ERR.div0))),
  MINIFS: ([range, ...pairs]) => ifs(range, pairs, (v) => (v.length ? Math.min(...v) : 0)),
  MAXIFS: ([range, ...pairs]) => ifs(range, pairs, (v) => (v.length ? Math.max(...v) : 0)),
  COUNTIF: ([range, crit]) => (range?.range ? range.range.flat().filter(criterion(crit)).length : fail(ERR.value)),
  AVERAGEIF: ([range, crit, avgRange]) => {
    if (!range?.range) return fail(ERR.value)
    const test = criterion(crit)
    const vals = range.range.flat()
    const src = avgRange?.range ? avgRange.range.flat() : vals
    const picked = vals.map((v, i) => (test(v) ? src[i] : null)).filter((v) => typeof v === 'number')
    return picked.length ? picked.reduce((a, b) => a + b, 0) / picked.length : fail(ERR.div0)
  }
}

// Days since 1899-12-30, like other spreadsheets.
export function serialDate (date) {
  return (date.getTime() - date.getTimezoneOffset() * 60000) / 86400000 + 25569
}
export function dateFromSerial (n) {
  const d = new Date(Math.round((n - 25569) * 86400000))
  return new Date(d.getTime() + d.getTimezoneOffset() * 60000)
}


// ---- evaluation ------------------------------------------------------------------------

// A workbook: getCell(sheetId, r, c) -> stored input; ctx as for toStored.
// Returns evaluate(sheetId, r, c) -> value, memoized for this snapshot.
// names: the workbook's own names for things (upper case -> stored
// formula). getLast: what a formula came to when the file was last saved
// by a program that knows it, for one this can't work out. getSpillers: the
// places on a sheet whose formulas may fill the cells beside them (see
// maySpill), as [[r, c]].
export function evaluator ({ ctx, getCell, getLast = null, getHidden = null, getSpillers = null, names = null, tables = null }) {
  const memo = new Map()
  const borrowed = new Set() // cells showing such an answer
  const visiting = new Set()
  const looped = new Set() // cells that were asked for while being worked out
  const indexOf = new Map(ctx.sheets.map((s) => [s.id, { rows: new Map(s.rows.map((id, i) => [id, i])), cols: new Map(s.cols.map((id, i) => [id, i])) }]))

  const resolve = (tok, here) => {
    const sheetId = tok.stored ? (tok.sheet || here) : (tok.sheet ? sheetByName(ctx, tok.sheet)?.id : here)
    const ix = indexOf.get(sheetId)
    if (!ix) return null
    const r = tok.stored ? (tok.row === '*' ? null : ix.rows.get(tok.row)) : tok.r
    const c = tok.stored ? (tok.col === '*' ? null : ix.cols.get(tok.col)) : tok.c
    return r === undefined || c === undefined ? null : { sheetId, r, c }
  }

  const evaluate = (sheetId, r, c) => {
    const key = `${sheetId}|${r}|${c}`
    if (memo.has(key)) return memo.get(key)
    if (visiting.has(key)) { looped.add(key); return fail(ERR.cycle) }
    const input = getCell(sheetId, r, c)
    if (input == null || input === '') return spilledAt(sheetId, r, c) ?? null
    let value
    if (typeof input === 'string' && input.startsWith('=') && input.length > 1) {
      visiting.add(key)
      // (Something missing where it's needed is #VALUE!, never a crash.)
      try { value = run(compile(input), sheetId, { sheetId, r, c }) } catch { value = fail(ERR.value) } finally { visiting.delete(key) }
      if (value?.range) value = getSpillers && maySpill(input) ? looped.has(key) ? fail(ERR.cycle) : spill(sheetId, r, c, value.range) : value.range[0]?.[0] ?? null
    } else {
      value = literal(input)
    }
    if (value?.lambda) value = fail('#CALC!')
    if (typeof value === 'number' && !Number.isFinite(value)) value = fail(ERR.num)
    if (isError(value) && getLast && (value.code === ERR.name || value.code === ERR.parse)) {
      const last = getLast(sheetId, r, c)
      if (last !== undefined) { value = last; borrowed.add(key) }
    }
    memo.set(key, value)
    return value
  }

  // An answer that's a list or a table fills the empty cells to the right
  // and below. If anything's in the way, it's #SPILL!.
  const spills = new Map() // sheetId -> { from: [[r, c]], cells: 'r|c' -> [value, r, c of the formula] }
  const spillsOf = (sheetId) => {
    if (!spills.has(sheetId)) spills.set(sheetId, { from: getSpillers?.(sheetId) || [], cells: new Map() })
    return spills.get(sheetId)
  }
  const spill = (sheetId, r, c, rows) => {
    const { cells } = spillsOf(sheetId)
    const ix = indexOf.get(sheetId)
    const wide = rows[0]?.length || 0
    // (Past the end of the sheet there's nowhere to show it; it's cut there.)
    const list = []
    for (let i = 0; i < rows.length && r + i < ix.rows.size; i++) {
      for (let j = 0; j < wide && c + j < ix.cols.size; j++) {
        if (!i && !j) continue
        const there = getCell(sheetId, r + i, c + j)
        if ((there != null && there !== '') || cells.has(`${r + i}|${c + j}`)) return fail(ERR.spill)
        list.push([`${r + i}|${c + j}`, [rows[i][j] ?? 0, r, c]])
      }
    }
    for (const [key, x] of list) cells.set(key, x)
    return rows[0]?.[0] ?? null
  }
  // What a formula elsewhere put in an empty cell.
  const spilledAt = (sheetId, r, c) => {
    if (!getSpillers) return null
    const s = spillsOf(sheetId)
    for (const [r0, c0] of s.from) if (r0 <= r && c0 <= c && !visiting.has(`${sheetId}|${r0}|${c0}`)) evaluate(sheetId, r0, c0)
    return s.cells.get(`${r}|${c}`)?.[0] ?? null
  }

  // Where a reference (or a name for one) points, for the functions that
  // are about places rather than what's in them.
  const placeOf = (node, here, at = null) => {
    if (node?.k === 'name' && names?.has(node.v) && !visiting.has(node.v)) { visiting.add(node.v); try { return placeOf(compile(names.get(node.v)), here) } finally { visiting.delete(node.v) } }
    if (node?.k === 'ref') { const at = resolve(node.tok, here); return at && { sheetId: at.sheetId, r0: at.r, c0: at.c, r1: at.r, c1: at.c } }
    if (node?.k === 'call') return placeFrom(node, here)
    if (node?.k === 'table') return placeInTable(node, here, at)
    if (node?.k !== 'range') return null
    if (node.from) {
      const [p, q] = [placeOf(node.from, here), placeOf(node.to, here)]
      return p && q && p.sheetId === q.sheetId ? { sheetId: p.sheetId, r0: Math.min(p.r0, q.r0), c0: Math.min(p.c0, q.c0), r1: Math.max(p.r1, q.r1), c1: Math.max(p.c1, q.c1) } : null
    }
    const a = resolve(node.a, here)
    const b = resolve({ ...node.b, sheet: node.b.sheet || node.a.sheet }, here)
    if (!a || !b || a.sheetId !== b.sheetId) return null
    const ix = indexOf.get(a.sheetId)
    // (No further than the grid goes: there's nothing past it.)
    const [r0, r1] = a.r == null ? [0, ix.rows.size - 1] : [Math.min(a.r, b.r), Math.max(a.r, b.r)]
    const [c0, c1] = a.c == null ? [0, ix.cols.size - 1] : [Math.min(a.c, b.c), Math.max(a.c, b.c)]
    return { sheetId: a.sheetId, r0, c0, r1, c1 }
  }
  // Part of a table. tables: NAME -> { sheetId, r0, c0, r1, c1, headed,
  // totals }, as they are now; its columns go by their headings.
  const placeInTable = (node, here, cell) => {
    const t = node.name ? tables?.get(node.name) : cell && [...(tables?.values() || [])].find((x) => x.sheetId === cell.sheetId && cell.r >= x.r0 && cell.r <= x.r1 && cell.c >= x.c0 && cell.c <= x.c1)
    if (!t) return null
    const own = (s) => s.replace(/'(.)/g, '$1').trim().toLowerCase()
    const column = (s) => { for (let c = t.c0; c <= t.c1; c++) if (String(evaluate(t.sheetId, t.r0, c) ?? '').trim().toLowerCase() === own(s)) return c; return NaN }
    let part = node.part.trim()
    let [r0, r1] = [t.r0 + (t.headed ? 1 : 0), t.r1 - (t.totals ? 1 : 0)]
    let [c0, c1] = [t.c0, t.c1]
    const row = () => { if (!cell || cell.r < r0 || cell.r > r1) { r0 = NaN; return } r0 = r1 = cell.r }
    if (part.startsWith('@')) { row(); part = part.slice(1).trim() }
    const list = part.startsWith('[') ? [...part.matchAll(/\[((?:[^[\]']|'.)*)\]/g)].map((m) => m[1]) : part ? [part] : []
    const cols = []
    let all = null
    for (const p of list) {
      const k = p.trim().toLowerCase()
      if (k === '#this row') row()
      else if (k === '#all') all = [t.r0, t.r1]
      else if (k === '#headers') all = [Math.min(t.r0, all?.[0] ?? t.r0), t.r0]
      else if (k === '#totals') all = t.totals ? [Math.min(t.r1, all?.[0] ?? t.r1), t.r1] : [NaN, NaN]
      else if (k === '#data') all = [Math.min(r0, all?.[0] ?? r0), r1]
      else cols.push(column(p))
    }
    if (all) [r0, r1] = all
    if (cols.length) { c0 = Math.min(...cols); c1 = Math.max(...cols) }
    return [r0, r1, c0, c1].every(Number.isFinite) && r1 >= r0 ? { sheetId: t.sheetId, r0, c0, r1, c1 } : null
  }

  // The place a function points at: OFFSET, INDIRECT, INDEX, CHOOSE.
  const placeFrom = (node, here) => {
    const n = (i, otherwise) => { const v = node.args[i] ? num(single(run(node.args[i], here, here0, true))) : otherwise; return isError(v) ? NaN : Math.trunc(v) }
    const ok = (p) => (p && [p.r0, p.c0, p.r1, p.c1].every(Number.isFinite) && p.r0 >= 0 && p.c0 >= 0 && p.r1 >= p.r0 && p.c1 >= p.c0 ? p : null)
    switch (node.name.replace(/^(_XLFN\.|_XLWS\.)+/, '')) {
      case 'INDIRECT': {
        const s = str(single(run(node.args[0], here, here0, true)))
        if (isError(s)) return null
        try { return placeOf(parse(tokenize(s)), here) } catch { return null }
      }
      case 'OFFSET': {
        const p = placeOf(node.args[0], here)
        if (!p) return null
        const r0 = p.r0 + n(1, 0)
        const c0 = p.c0 + n(2, 0)
        return ok({ sheetId: p.sheetId, r0, c0, r1: r0 + (n(3, 0) || p.r1 - p.r0 + 1) - 1, c1: c0 + (n(4, 0) || p.c1 - p.c0 + 1) - 1 })
      }
      case 'INDEX': {
        const p = placeOf(node.args[0], here)
        if (!p) return null
        let r = n(1, 0)
        let c = n(2, 0)
        if (!node.args[2] && p.r0 === p.r1) { c = r; r = 1 }
        if (r > p.r1 - p.r0 + 1 || c > p.c1 - p.c0 + 1) return null
        return ok({ sheetId: p.sheetId, r0: r ? p.r0 + r - 1 : p.r0, r1: r ? p.r0 + r - 1 : p.r1, c0: c ? p.c0 + c - 1 : p.c0, c1: c ? p.c0 + c - 1 : p.c1 })
      }
      case 'CHOOSE': return placeOf(node.args[n(0, NaN)], here)
      case 'IF': { const t = bool(single(run(node.args[0], here, here0, true))); return isError(t) ? null : placeOf(node.args[t ? 1 : 2], here) }
    }
    return null
  }
  const here0 = { r: 0, c: 0 }

  // What LET and LAMBDA name, innermost first.
  let scope = null
  const within = (up, names, values) => Object.assign(new Map(names.map((n, i) => [n, values[i] ?? null])), { up })

  // A range where one value is wanted: the one in line with the cell, as
  // Excel has always read =B2:B9*C2:C9 in row 5.
  const inLine = (p, cell) => {
    if (!cell || !p || (p.r0 === p.r1 && p.c0 === p.c1)) return null
    if (p.c0 === p.c1 && cell.r >= p.r0 && cell.r <= p.r1) return [cell.r, p.c0]
    if (p.r0 === p.r1 && cell.c >= p.c0 && cell.c <= p.c1) return [p.r0, cell.c]
    return null
  }
  const valuesAt = (p, leaveOut = null) => {
    const ix = indexOf.get(p.sheetId)
    if (!ix || p.r0 < 0 || p.c0 < 0) return fail(ERR.ref)
    // (Asked for more than the grid holds: empty beyond it, up to a point.)
    const r1 = Math.min(p.r1, Math.max(ix.rows.size - 1, p.r0))
    const c1 = Math.min(p.c1, Math.max(ix.cols.size - 1, p.c0))
    const rows = []
    for (let r = p.r0; r <= r1; r++) {
      const row = []
      for (let c = p.c0; c <= c1; c++) row.push(leaveOut?.(p.sheetId, r, c) ? null : evaluate(p.sheetId, r, c))
      rows.push(row)
    }
    return { range: rows }
  }

  // lists: whether a range is wanted whole (inside a function), or only
  // what's in line with the cell.
  const run = (node, here, cell, lists = false) => {
    switch (node.k) {
      case 'val': return node.v
      case 'err': return fail(node.code)
      case 'name': {
        for (let s = scope; s; s = s.up) if (s.has(node.v)) return s.get(node.v)
        // (Upper case, as names don't mind; round in a circle is an error.)
        if (!names?.has(node.v)) return fail(ERR.name)
        if (visiting.has(node.v)) return fail(ERR.cycle)
        visiting.add(node.v)
        try { return run(compile(names.get(node.v)), here, cell, lists) } finally { visiting.delete(node.v) }
      }
      case 'ref': {
        const at = resolve(node.tok, here)
        return at ? evaluate(at.sheetId, at.r, at.c) ?? null : fail(ERR.ref)
      }
      case 'table': case 'range': {
        const p = placeOf(node, here, cell)
        if (!p) return fail(ERR.ref)
        const one = !lists && inLine(p, cell)
        return one ? evaluate(p.sheetId, one[0], one[1]) ?? null : valuesAt(p)
      }
      case 'neg': return each([run(node.a, here, cell, lists)], ([a]) => { const v = num(a); return isError(v) ? v : node.sign === '-' ? -v : v })
      case 'pct': return each([run(node.a, here, cell, lists)], ([a]) => { const v = num(a); return isError(v) ? v : v / 100 })
      case 'bin': return each([run(node.a, here, cell, lists), run(node.b, here, cell, lists)], ([a, b]) => binaryOp(node.op, a, b))
      case 'call': {
        const name = node.name.replace(/^(_XLFN\.|_XLWS\.)+/, '')
        const arg = (i, otherwise = null) => (node.args[i] ? run(node.args[i], here, cell, lists) : otherwise)
        switch (name) {
          case 'IF': {
            const test = arg(0, false)
            if (test?.range) return each([test, arg(1, true), arg(2, false)], ([t, a, b]) => { const v = bool(t); return isError(v) ? v : (v ? a : b) ?? 0 })
            const v = bool(test)
            if (isError(v)) return v
            return node.args[v ? 1 : 2] ? arg(v ? 1 : 2) ?? 0 : v
          }
          case 'IFERROR': case 'IFNA': {
            const bad = (v) => isError(v) && (name === 'IFERROR' || v.code === ERR.na)
            const v = arg(0)
            if (v?.range) return each([v, arg(1, '')], ([a, b]) => (bad(a) ? b : a))
            return bad(v) ? arg(1, '') : v
          }
          case 'IFS':
            for (let i = 0; i < node.args.length; i += 2) { const v = bool(single(arg(i))); if (isError(v)) return v; if (v) return arg(i + 1) }
            return fail(ERR.na)
          case 'SWITCH': {
            const v = single(arg(0))
            if (isError(v)) return v
            let i = 1
            for (; i + 1 < node.args.length; i += 2) if (binaryOp('=', v, single(arg(i))) === true) return arg(i + 1)
            return i < node.args.length ? arg(i) : fail(ERR.na)
          }
          case 'CHOOSE': {
            const n = num(single(arg(0)))
            if (isError(n)) return n
            return node.args[Math.trunc(n)] && n >= 1 ? arg(Math.trunc(n)) : fail(ERR.value)
          }
          case 'ROW': case 'COLUMN': {
            const p = node.args[0] ? placeOf(node.args[0], here, cell) : { r0: cell.r, r1: cell.r, c0: cell.c, c1: cell.c }
            if (!p) return fail(ERR.ref)
            const list = name === 'ROW' ? Array.from({ length: p.r1 - p.r0 + 1 }, (_, i) => [p.r0 + i + 1]) : [Array.from({ length: p.c1 - p.c0 + 1 }, (_, i) => p.c0 + i + 1)]
            return list.length * list[0].length === 1 ? list[0][0] : { range: list }
          }
          case 'ROWS': case 'COLUMNS': {
            const p = placeOf(node.args[0], here, cell)
            if (p) return name === 'ROWS' ? p.r1 - p.r0 + 1 : p.c1 - p.c0 + 1
            const v = arg(0)
            return isError(v) ? v : !v?.range ? 1 : name === 'ROWS' ? v.range.length : v.range[0].length
          }
          case 'OFFSET': case 'INDIRECT': {
            const p = placeFrom(node, here)
            if (!p) return fail(ERR.ref)
            const one = !lists && inLine(p, cell)
            if (one) return evaluate(p.sheetId, one[0], one[1]) ?? null
            const v = valuesAt(p)
            return v.range?.length === 1 && v.range[0].length === 1 ? v.range[0][0] : v
          }
          case 'LET': {
            const was = scope
            try {
              for (let i = 0; i + 2 < node.args.length; i += 2) {
                if (node.args[i].k !== 'name') return fail(ERR.name)
                scope = within(scope, [node.args[i].v], [arg(i + 1)])
              }
              return node.args.length % 2 ? arg(node.args.length - 1) : fail(ERR.value)
            } finally { scope = was }
          }
          case 'LAMBDA': {
            const takes = node.args.slice(0, -1)
            if (!node.args.length || takes.some((a) => a.k !== 'name')) return fail(ERR.value)
            const [body, up] = [node.args.at(-1), scope]
            return { lambda: (...given) => { const was = scope; scope = within(up, takes.map((a) => a.v), given); try { return run(body, here, cell, true) } finally { scope = was } } }
          }
          case 'ISREF': return Boolean(placeOf(node.args[0], here))
          case 'ISFORMULA': { const p = placeOf(node.args[0], here); return p ? String(getCell(p.sheetId, p.r0, p.c0) ?? '').startsWith('=') : fail(ERR.value) }
        }
        for (let s = scope; s; s = s.up) if (s.get(node.name)?.lambda) return s.get(node.name).lambda(...node.args.map((_, i) => arg(i)))
        const fn = Object.hasOwn(FUNCTIONS, name) ? FUNCTIONS[name] : null
        if (!fn) return fail(ERR.name)
        const whole = !EACH.has(name)
        const first = name === 'SUBTOTAL' || name === 'AGGREGATE' ? single(arg(name === 'SUBTOTAL' ? 0 : 1)) : null
        const args = node.args.map((a, i) => {
          // Totals leave out other totals (they'd count things twice) and
          // rows a filter hides; SUBTOTAL(109, ...) any hidden row.
          if ((name === 'SUBTOTAL' && i) || (name === 'AGGREGATE' && i > 1)) {
            const p = placeOf(a, here, cell)
            const k = num(first)
            const skipTotals = name === 'SUBTOTAL' || k < 4
            const skipHidden = name === 'SUBTOTAL' ? (k > 100 ? 2 : 1) : [1, 3, 5, 7].includes(k) ? 2 : 0
            const leaveOut = (s, r, c) => { const h = getHidden?.(s, r) || 0; return (h && h <= skipHidden) || (skipTotals && /^=.*\b(SUBTOTAL|AGGREGATE)\(/i.test(getCell(s, r, c) ?? '')) }
            if (p) return valuesAt(p, leaveOut)
          }
          const v = run(a, here, cell, whole && !(i === 0 && KEY_FIRST.has(name)) ? true : lists)
          // (What's in a cell counts as a cell's: SUM(A1) passes over words.)
          return a.k === 'ref' && OVER_CELLS.has(name) ? { range: [[v]] } : v
        })
        // One value at a time, for functions that take one: over a range,
        // the answer is a range.
        // (Called with something missing, a function may trip: that's #VALUE!, not a crash.)
        const call = (a) => { try { return fn(a) } catch { return fail(ERR.value) } }
        if (EACH.has(name) && args.some((a) => a?.range)) return each(args, (one) => (one.find(isError) && !SEES_ERRORS.has(name) ? one.find(isError) : call(one)))
        const err = args.find((a) => isError(a))
        if (err && !SEES_ERRORS.has(name)) return err
        return call(args)
      }
    }
    return fail(ERR.parse)
  }
  // Every cell a formula elsewhere filled: [r, c, r and c of the formula].
  evaluate.spilled = (sheetId) => {
    const s = spillsOf(sheetId)
    for (const [r, c] of s.from) evaluate(sheetId, r, c)
    return [...s.cells].map(([key, [, r0, c0]]) => [...key.split('|').map(Number), r0, c0])
  }
  evaluate.borrowed = (sheetId, r, c) => borrowed.has(`${sheetId}|${r}|${c}`)
  return evaluate
}

// Works something out for each place in some ranges together (a single
// value, or a single row or column, stands for every place).
function each (args, fn) {
  if (!args.some((a) => a?.range)) return fn(args)
  const rows = Math.max(...args.map((a) => a?.range?.length || 1))
  const cols = Math.max(...args.map((a) => a?.range?.[0]?.length || 1))
  const at = (a, r, c) => {
    if (!a?.range) return a
    const row = a.range[a.range.length === 1 ? 0 : r]
    return row === undefined ? fail(ERR.na) : row.length === 1 ? row[0] : c < row.length ? row[c] : fail(ERR.na)
  }
  return { range: Array.from({ length: rows }, (_, r) => Array.from({ length: cols }, (_, c) => fn(args.map((a) => at(a, r, c))))) }
}

const SEES_ERRORS = new Set(['ISERROR', 'ISERR', 'ISNA', 'ERROR.TYPE', 'COUNT', 'COUNTA', 'COUNTBLANK', 'TYPE', 'AGGREGATE', 'ISTEXT', 'ISNUMBER', 'ISBLANK', 'ISLOGICAL', 'ISNONTEXT', 'N'])
// What takes one value and gives one back.
const EACH = new Set(('ABS SQRT POWER MOD INT ROUND ROUNDUP ROUNDDOWN NOT LEN UPPER LOWER TRIM LEFT RIGHT MID ISBLANK ISNUMBER ISTEXT ISERROR ' + EACH_MORE).split(' '))
// Worked out as they go (see run), so not in FUNCTIONS.
// Looked up by a single value, given first.
const KEY_FIRST = new Set(['VLOOKUP', 'HLOOKUP', 'MATCH', 'LOOKUP'])
// These go over whatever's in some cells, skipping what isn't a number.
const OVER_CELLS = new Set(['SUM', 'AVERAGE', 'MIN', 'MAX', 'COUNT', 'COUNTA', 'COUNTBLANK', 'PRODUCT', 'MEDIAN', 'STDEV', 'STDEV.S', 'STDEVP', 'STDEV.P', 'VAR', 'VAR.S', 'VARP', 'VAR.P', 'MODE', 'LARGE', 'SMALL', 'SUMSQ', 'GEOMEAN', 'HARMEAN', 'NPV', 'DEVSQ'])
const LAZY = ['LET', 'LAMBDA', 'IF', 'IFERROR', 'IFNA', 'IFS', 'SWITCH', 'CHOOSE', 'ROW', 'COLUMN', 'ROWS', 'COLUMNS', 'OFFSET', 'INDIRECT', 'ISREF', 'ISFORMULA']

// Functions whose answer is a list or a table to show whole. (A plain range,
// as in =B2:B9*2, still means the one in line with the cell, as in every
// workbook from before there were these.)
const SPILLS = /(?:^|[^A-Z0-9_.])(?:FILTER|SORT|SORTBY|UNIQUE|SEQUENCE|RANDARRAY|TRANSPOSE|TAKE|DROP|EXPAND|VSTACK|HSTACK|TOCOL|TOROW|WRAPROWS|WRAPCOLS|CHOOSEROWS|CHOOSECOLS|TEXTSPLIT|MAP|SCAN|BYROW|BYCOL|MAKEARRAY)\(/i
export const maySpill = (formula) => SPILLS.test(formula)

const single = (v) => (v?.range ? (v.range.length === 1 && v.range[0].length === 1 ? v.range[0][0] : fail(ERR.value)) : v)

function binaryOp (op, a, b) {
  if (isError(a)) return a
  if (isError(b)) return b
  if (op === '&') return str(a) + str(b)
  if (['=', '<>', '<', '>', '<=', '>='].includes(op)) {
    const norm = (v) => (v == null ? (typeof (v === a ? b : a) === 'number' ? 0 : '') : typeof v === 'string' ? v.toLowerCase() : v)
    const x = norm(a)
    const y = norm(b)
    switch (op) {
      case '=': return x === y
      case '<>': return x !== y
      case '<': return x < y
      case '>': return x > y
      case '<=': return x <= y
      case '>=': return x >= y
    }
  }
  const x = num(a)
  const y = num(b)
  if (isError(x)) return x
  if (isError(y)) return y
  switch (op) {
    case '+': return x + y
    case '-': return x - y
    case '*': return x * y
    case '/': return y === 0 ? fail(ERR.div0) : x / y
    case '^': return x ** y
  }
  return fail(ERR.parse)
}

Object.assign(FUNCTIONS, moreFunctions({ fail, ERR, isError, num, str, bool, flat, numbers, criterion, wildcard, literal, FUNCTIONS }))
export const FUNCTION_NAMES = [...Object.keys(FUNCTIONS), ...LAZY].sort()
