// Moving references along when rows, columns or sheets are added, taken
// away or renamed: in formulas, names, charts, rules, everywhere a
// workbook says where something is.
//
// moves: Map of sheet name (lower case) -> { name: its name now, or null if
// it's gone; row, col: (old index) -> new index, or -1 if that's gone }.

import { colName, quoteSheet } from '../formula.js'
import { colNumber, esc, unesc } from './book.js'

const same = (i) => i

// Where a span of lines went: its ends move in to what's left of it.
function span (a, b, to) {
  let x = to(a)
  let y = to(b)
  if (x < 0) for (let i = a + 1; i <= b && x < 0; i++) x = to(i)
  if (y < 0) for (let i = b - 1; i >= a && y < 0; i--) y = to(i)
  return x < 0 || y < 0 ? null : [x, y]
}

const CELL = /^(\$?)([A-Za-z]{1,3})(\$?)(\d{1,7})$/

// One reference without its sheet ("$A$1", "A1:B2", "A:C", "2:5"), moved;
// null if there's nothing left of it.
export function moveRef (ref, move) {
  const row = move.row || same
  const col = move.col || same
  const [p, q] = ref.split(':')
  const a = CELL.exec(p)
  if (a) {
    const b = q ? CELL.exec(q) : a
    if (!b) return ref
    const rs = span(Number(a[4]) - 1, Number(b[4]) - 1, row)
    const cs = span(colNumber(a[2].toUpperCase()), colNumber(b[2].toUpperCase()), col)
    if (!rs || !cs) return null
    const one = (m, c, r) => `${m[1]}${colName(c)}${m[3]}${r + 1}`
    return q ? `${one(a, cs[0], rs[0])}:${one(b, cs[1], rs[1])}` : one(a, cs[0], rs[0])
  }
  let m = /^(\$?)([A-Za-z]{1,3}):(\$?)([A-Za-z]{1,3})$/.exec(ref)
  if (m) { const s = span(colNumber(m[2].toUpperCase()), colNumber(m[4].toUpperCase()), col); return s && `${m[1]}${colName(s[0])}:${m[3]}${colName(s[1])}` }
  m = /^(\$?)(\d+):(\$?)(\d+)$/.exec(ref)
  if (m) { const s = span(Number(m[2]) - 1, Number(m[4]) - 1, row); return s && `${m[1]}${s[0] + 1}:${m[3]}${s[1] + 1}` }
  return ref
}

// Text, a reference (with its sheet), a number, or a name, whichever comes
// first: so "Q1" in quotes, LOG10( and 1E5 aren't taken for cells.
const PART = /"(?:[^"]|"")*"|((?:'(?:[^']|'')+'|[A-Za-z_\u0080-\uffff[][\w.\u0080-\uffff[\]]*)!)?(\$?[A-Za-z]{1,3}\$?\d{1,7}(?::\$?[A-Za-z]{1,3}\$?\d{1,7})?|\$?[A-Za-z]{1,3}:\$?[A-Za-z]{1,3}|\$?\d{1,7}:\$?\d{1,7})(?![\w(.!])|\d+\.?\d*(?:[eE][+-]?\d+)?|(?:'(?:[^']|'')+'|[A-Za-z_\\\u0080-\uffff[][\w.\u0080-\uffff\]]*)(!)?(?:\[(?:[^[\]]|\[[^\]]*\])*\])?/g

export function moveFormula (formula, moves, here) {
  return formula.replace(PART, (all, sheet, ref, named) => {
    if (named) { // another sheet's name for something: 'Q1'!Rate
      const s = all.slice(0, -1)
      const m = moves.get((s.startsWith("'") ? s.slice(1, -1).replace(/''/g, "'") : s).toLowerCase())
      return m?.name ? `${quoteSheet(m.name)}!` : all
    }
    if (!ref) return all
    const name = sheet ? (sheet.startsWith("'") ? sheet.slice(1, -2).replace(/''/g, "'") : sheet.slice(0, -1)) : here
    if (sheet && /[[\]]/.test(name)) return all // (another workbook)
    const move = moves.get(String(name).toLowerCase())
    if (!move) return all
    if (move.name == null) return '#REF!'
    const to = moveRef(ref, move)
    const prefix = sheet ? (move.name === name ? sheet : `${quoteSheet(move.name)}!`) : ''
    return to == null ? `${prefix}#REF!` : prefix + to
  })
}

// Formulas inside some XML, by the names of the elements that hold them.
export function moveFormulasIn (xml, tags, moves, here) {
  return xml.replace(new RegExp(`(<((?:\\w+:)?(?:${tags}))\\b[^>]*?>)([^<]*)(</\\2>)`, 'g'), (all, open, _tag, body, close) => {
    const was = unesc(body)
    const now = moveFormula(was, moves, here)
    return now === was ? all : open + esc(now) + close
  })
}

// Places given as attributes (ref="A1:B2", sqref="A1 C3:C9"). What's left
// with no place at all goes, with whatever was in it.
export function movePlacesIn (xml, move) {
  const list = (s) => s.split(/\s+/).filter(Boolean).map((r) => moveRef(r, move)).filter(Boolean).join(' ')
  const out = xml.replace(/(<((?:\w+:)?(\w+))\b[^>]*?\s(?:ref|sqref)=")([^"]*)("[^>]*?)(\/>|>)/g, (all, open, tag, local, ref, rest, end) => {
    const to = list(ref)
    if (to) return open + to + rest + end
    return end === '/>' ? '' : `${open}#GONE${rest}${end}`
  }).replace(/\s(topLeftCell|activeCell)="([A-Z]+\d+)"/g, (all, name, ref) => { const to = moveRef(ref, move); return to ? ` ${name}="${to}"` : '' })
  return out.replace(/<((?:\w+:)?\w+)\b[^>]*?\s(?:ref|sqref)="#GONE"[^>]*>[\s\S]*?<\/\1>/g, '')
}

// A formula copied down dr rows and across dc columns: what each cell that
// shares one (as Excel stores a filled-down column) says for itself.
export function shiftFormulaBy (formula, dr, dc) {
  return formula.replace(PART, (all, sheet, ref) => {
    if (!ref) return all
    let gone = false
    const out = ref.replace(/(\$?)([A-Za-z]{1,3})(?=\$?\d|:|$)|(\$?)(\d{1,7})/g, (x, ca, col, ra, row) => {
      if (col) { if (ca) return x; const c = colNumber(col.toUpperCase()) + dc; if (c < 0 || c > 16383) gone = true; return colName(Math.max(0, c)) }
      if (ra) return x
      const r = Number(row) + dr
      if (r < 1 || r > 1048576) gone = true
      return String(r)
    })
    return (sheet || '') + (gone ? '#REF!' : out)
  })
}
