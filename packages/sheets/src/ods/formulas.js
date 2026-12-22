// Formulas between OpenFormula's way of saying where something is
// ([.A1], [$'Other one'.C3]) and ours, and moving those places along when
// rows, columns or sheets do.

import { quoteSheet } from '../formula.js'
import { moveRef } from '../xlsx/refs.js'

// Parts of a formula outside "strings", changed by fn.
const outsideStrings = (text, fn) => text.split(/("(?:[^"]|"")*")/).map((part, i) => (i % 2 ? part : fn(part))).join('')
// (Functions that go by another name there.)
const THERE = { 'STDEV.S': 'COM.MICROSOFT.STDEV.S' }

// "of:=SUM([.A1:.B2];[$Other.C3])" -> "=SUM(A1:B2,Other!C3)"
export function fromOpenFormula (formula) {
  const f = String(formula).replace(/^(of|oooc|msoxl):/, '')
  return outsideStrings(f.startsWith('=') ? f : `=${f}`, (part) => part
    .replace(/\[([^\]]+)\]/g, (_, ref) => {
      let sheetOf = null
      return ref.split(/:(?=[^']*(?:'[^']*'[^']*)*$)/).map((end) => {
        const m = /^\$?(?:'((?:[^']|'')+)'|([^.']*))\.(\$?[A-Za-z]{1,3}\$?\d+|\$?[A-Za-z]{1,3}|\$?\d+|#REF!)$/.exec(end.trim())
        if (!m) return end
        const name = m[1] != null ? m[1].replace(/''/g, "'") : m[2]
        const cell = m[3]
        if (!name || name === sheetOf) return cell
        sheetOf = name
        return `${quoteSheet(name)}!${cell}`
      }).join(':')
    })
    .replace(/;/g, ',').replace(/\|(?=[^{}]*\})/g, ';').replace(/~/g, ',').replace(/\b(?:COM\.MICROSOFT|ORG\.LIBREOFFICE|ORG\.OPENOFFICE)\./g, ''))
}

// "=SUM(A1:B2,Other!C3)" -> "of:=SUM([.A1:.B2];[$Other.C3])"
export function toOpenFormula (input) {
  const end = '\\$?[A-Za-z]{1,3}\\$?\\d+'
  const ref = new RegExp(`(?<![A-Za-z0-9_.!'$])(?:('(?:[^']|'')+'|[A-Za-z_\\u0080-\\uffff][\\w.\\u0080-\\uffff]*)!)?(?:(${end})(?::(${end}))?|(\\$?[A-Za-z]{1,3}):(\\$?[A-Za-z]{1,3})|(\\$?\\d+):(\\$?\\d+))(?![A-Za-z0-9_(.])`, 'g')
  return 'of:' + outsideStrings(String(input), (part) => part
    .replace(/,/g, ';')
    .replace(ref, (_, sheet, a, b, c1, c2, r1, r2) => {
      const name = sheet ? `$${sheet.startsWith("'") ? sheet : `'${sheet}'`}` : ''
      const [x, y] = a ? [a, b] : c1 ? [c1, c2] : [r1, r2]
      return `[${name}.${x}${y ? `:.${y}` : ''}]`
    })
    .replace(/(?<![\w.])([A-Z][A-Z0-9.]*)(?=\()/gi, (n) => THERE[n.toUpperCase()] || n))
}

const SHEET = `(\\$?)((?:'(?:[^']|'')+'|[^\\s'.:$[\\];()=+\\-*/&<>,"~^%|{}!]+)?)`
const LINE = '\\$?[A-Za-z]{1,3}|\\$?\\d+' // (a whole column or row)
// (Places in another file, 'file:///…'#$Sheet1.A1, are its own.)
const PLACE = new RegExp(`'(?:[^']|'')*'#[^\\];]*|${SHEET}\\.(\\$?[A-Za-z]{1,3}\\$?\\d+(?![\\w(])|(?:${LINE})(?=:))(?::${SHEET}\\.(\\$?[A-Za-z]{1,3}\\$?\\d+|${LINE})(?![\\w(]))?`, 'g')
const plain = (s) => (s.startsWith("'") ? s.slice(1, -1).replace(/''/g, "'") : s)
const quoted = (s) => (/^[A-Za-z_][\w]*$/.test(s) ? s : `'${s.replace(/'/g, "''")}'`)

// Places written "Sheet.A1:Sheet.B2", moved. here: the sheet a bare one is on.
export function movePlaces (text, moves, here) {
  return text.replace(PLACE, (all, d, sheet, a, d2, sheet2, b) => {
    if (!a) return all
    const move = moves.get((sheet ? plain(sheet) : here || '').toLowerCase())
    if (!move) return all
    if (move.name == null) return `${d}${sheet}.#REF!`
    const to = moveRef(b ? `${a}:${b}` : a, move)
    const name = (s) => (s ? quoted(move.name) : '')
    if (to == null) return `${d}${name(sheet)}.#REF!`
    const [x, y] = to.split(':')
    return `${d}${name(sheet)}.${x}${b ? `:${d2}${sheet2 ? quoted(moves.get(plain(sheet2).toLowerCase())?.name ?? plain(sheet2)) : ''}.${y ?? x}` : ''}`
  })
}

export const moveOpenFormula = (f, moves, here) => outsideStrings(f, (part) => part.replace(/\[[^\]]+\]/g, (ref) => movePlaces(ref, moves, here)))
