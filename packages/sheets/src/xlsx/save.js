// Saves a commonSheets file back into the Excel workbook it was opened
// from: only what changed is changed. Cells nobody touched keep their XML
// to the letter, and everything commonSheets doesn't know (pivot tables,
// macros, pictures, slicers, print settings) stays as it was.
//
//   saveXlsx(bytes, base, now) -> the new workbook's bytes
//
// bytes is the workbook, base a Y.Doc as it was read from it, and now the
// same document with people's changes. Rows and columns are known by id,
// so "what changed" is plain: a cell whose content differs, a row that's
// new, one that's gone. When rows, columns or sheets move, every reference
// in the workbook moves with them (refs.js).

import { sheetMap, cellKey, freezeOf, CHARTS, DEFAULT_WIDTH } from '../model.js'
import { same, sorted, whatChanged } from '../changes.js'
import { namesChanged } from '../names.js'
import { a1, colName, isError, literal, quoteSheet, toDisplay, parses } from '../formula.js'
import { resolveRange, RULES, rulesFor } from '../rules.js'
import { MERGES, mergesOn, PICTURES } from '../merges.js'
import { dataUrlToBuffer } from '@commonplace/formats/image-size'
import { chartData } from '../charts.js'
import { attrOf, Book, cellsOf, esc, readCell, rowsOf, splitSheet, unesc } from './book.js'
import { moveFormula, moveFormulasIn, movePlacesIn, moveRef, shiftFormulaBy } from './refs.js'
import { Styles } from './styles.js'
import { chartXml } from './chart.js'
import { PAPER_NUMBERS, pxToWidth } from './read.js'

// Newer functions, which the file marks so older Excels know they don't know them.
const NEWER = new Map(Object.entries({ _xlfn: 'CONCAT TEXTJOIN IFS SWITCH MAXIFS MINIFS XLOOKUP XMATCH UNIQUE SORTBY SEQUENCE TEXTBEFORE TEXTAFTER TEXTSPLIT TAKE DROP VSTACK HSTACK TOCOL TOROW WRAPROWS WRAPCOLS EXPAND CHOOSEROWS CHOOSECOLS RANDARRAY LET LAMBDA MAP REDUCE SCAN BYROW BYCOL MAKEARRAY IFNA XOR DAYS ISOWEEKNUM NUMBERVALUE UNICHAR UNICODE CEILING.MATH FLOOR.MATH BASE STDEV.S STDEV.P VAR.S VAR.P MODE.SNGL PERCENTILE.INC PERCENTILE.EXC QUARTILE.INC QUARTILE.EXC PERCENTRANK.INC RANK.EQ RANK.AVG COVARIANCE.P COVARIANCE.S FORECAST.LINEAR NORM.DIST NORM.S.DIST NORM.INV NORM.S.INV AGGREGATE NETWORKDAYS.INTL WORKDAY.INTL BITAND BITOR BITXOR', '_xlfn._xlws': 'FILTER SORT' }).flatMap(([p, list]) => list.split(' ').map((n) => [n, p])))
NEWER.delete('AGGREGATE'); NEWER.delete('NETWORKDAYS.INTL'); NEWER.delete('WORKDAY.INTL')
export const toFile = (f) => f.replace(/"(?:[^"]|"")*"|'(?:[^']|'')*'|(?<![\w.])([A-Za-z][A-Za-z0-9.]*)(?=\s*\()/g, (all, name) => (name && NEWER.has(name.toUpperCase()) ? `${NEWER.get(name.toUpperCase())}.${name.toUpperCase()}` : all))

const ORDER = 'sheetPr dimension sheetViews sheetFormatPr cols sheetData sheetCalcPr sheetProtection protectedRanges scenarios autoFilter sortState dataConsolidate customSheetViews mergeCells phoneticPr conditionalFormatting dataValidations hyperlinks printOptions pageMargins pageSetup headerFooter rowBreaks colBreaks customProperties cellWatches ignoredErrors smartTags drawing legacyDrawing legacyDrawingHF picture oleObjects controls webPublishItems tableParts extLst'.split(' ')

// Puts an element among a sheet's own, in the place Excel expects it.
function place (part, name, xml) {
  const at = ORDER.indexOf(name)
  let depth = 0
  for (const m of part.matchAll(/<(\/?)(?:\w+:)?(\w+)\b[^>]*?(\/?)>/g)) {
    if (m[1]) { if (--depth < 0) break; continue } // (the end of the sheet)
    if (!depth && ORDER.indexOf(m[2]) > at) return part.slice(0, m.index) + xml + part.slice(m.index)
    if (!m[3]) depth++
  }
  const end = part.search(/<\/(?:\w+:)?worksheet>/)
  return end < 0 ? part + xml : part.slice(0, end) + xml + part.slice(end)
}

export async function saveXlsx (bytes, base, now) {
  const book = await Book.open(bytes)
  const styles = await Styles.of(book)
  const { was, is, wasBy, moves, moved, changes, ctx, evNow } = whatChanged(base, now, fileName)
  const parts = new Map(was.map((s) => [s.id, book.sheets.find((x) => x.grid && x.name === s.name)]))

  // ---- tables have a name for each column, written in their top row
  const tables = new Map() // sheet id -> [{ path, ... }]
  for (const s of is) {
    const part = parts.get(s.id)
    if (!part) continue
    for (const [id, rel] of await book.rels(part.path)) {
      if (rel.type !== 'table') continue
      const t = await moveTable(book, rel.target, moves, wasBy.get(s.id).name, s, evNow, (r, c, text) => {
        const map = changes.get(s.id)
        if (!map.has(r)) map.set(r, new Map())
        const cur = map.get(r).get(c)
        map.get(r).set(c, { cell: { v: text, s: cur?.cell?.s ?? sheetMap(now, s.id).get('cells').get(cellKey(s.rows[r], s.cols[c]))?.s }, was: cur?.was, content: true, style: cur?.style })
      })
      if (!t) { await book.unrelate(part.path, id); await book.undeclare(rel.target); book.remove(rel.target) }
      tables.set(s.id, [...(tables.get(s.id) || []), { id, gone: !t }])
    }
  }

  // ---- each sheet
  for (const s of is) {
    let part = parts.get(s.id)
    const old = wasBy.get(s.id)
    const fresh = !part
    if (fresh) part = await addPart(book, fileName(s, is))
    const move = old ? moves.get(old.name.toLowerCase()) : {}
    const here = old?.name || s.name
    const xml = await book.text(part.path)
    const halves = splitSheet(xml)
    let { before, after } = halves
    const map = changes.get(s.id)
    const data = sheetData(halves, { move, moves, moved, map, here, s, ctx, evNow, styles, colStyles: colStyles(before) })
    if (move.row || move.col) {
      before = movePlacesIn(moveCols(before, move), move)
      after = movePlacesIn(after, move)
    }
    if (moved) {
      after = moveFormulasIn(after, 'formula|formula1|formula2|f', moves, here)
      // (Newer kinds of rule keep their places as text.)
      if (move.row || move.col) after = after.replace(/(<((?:\w+:)?sqref)>)([^<]*)(<\/\2>)/g, (all, a, _t, refs, b) => { const to = refs.split(/\s+/).map((r) => moveRef(r, move)).filter(Boolean).join(' ') || 'XFD1048576'; return a + to + b })
    }
    after = merges(after, base, now, old, s)
    after = after.replace(/<((?:\w+:)?(?:mergeCells|hyperlinks|dataValidations))\b[^>]*>\s*<\/\1>/g, '').replace(/(<(?:\w+:)?mergeCells)\s+count="\d+"/, '$1')
    for (const t of tables.get(s.id) || []) if (t.gone) after = after.replace(/<(?:\w+:)?tablePart\b[^>]*?\/>/g, (x) => (attrOf(x, '[A-Za-z]+:id') === t.id ? '' : x)).replace(/<((?:\w+:)?tableParts)\b[^>]*>\s*<\/\1>/, '').replace(/(<(?:\w+:)?tableParts)\s+count="\d+"/, '$1')
    before = widths(before, base, now, old, s)
    before = panes(before, base, now, old, s)
    after = rules(after, base, now, old, s, styles, is.length && old ? was.indexOf(old) : -1)
    if (data !== halves.data || fresh) before = before.replace(/<(?:\w+:)?dimension\b[^>]*?\/>/, '')
    ;[before, after] = paper(before, after, base, now, old, s, halves.ns)
    after = protection(after, base, now, old, s, halves.ns)
    const n = halves.ns
    const out = `${before}<${n}sheetData>${data}</${n}sheetData>${after}`
    if (out !== `${halves.before}<${n}sheetData>${halves.data}</${n}sheetData>${halves.after}`) book.set(part.path, out)
    parts.set(s.id, part)
    if (move.row || move.col) await moveAttached(book, part.path, move)
  }

  if (moved) await moveElsewhere(book, moves)
  await placed(book, base, now, is, parts)
  await sheetOrder(book, was, is, parts)
  await saveNames(book, base, now)
  styles.save()

  // Excel works everything out again when it opens the file, so an answer
  // that commonSheets couldn't give isn't left out of date.
  const chain = book.part('calcChain')
  if (chain) { await book.undeclare(chain); book.remove(chain); for (const [id, r] of book.workbookRels) if (r.type === 'calcChain') await book.unrelate(book.main, id) }
  let wb = await book.text(book.main)
  if (/<(?:\w+:)?calcPr\b/.test(wb)) wb = wb.replace(/<((?:\w+:)?calcPr)\b([^>]*?)(\/?)>/, (all, tag, attrs, end) => `<${tag}${attrs.replace(/\s+fullCalcOnLoad="[^"]*"/, '')} fullCalcOnLoad="1"${end}>`)
  else {
    const ns = /<((?:\w+:)?)workbook\b/.exec(wb)[1]
    const at = wb.search(/<(?:\w+:)?(?:oleSize|customWorkbookViews|pivotCaches|smartTagPr|smartTagTypes|webPublishing|fileRecoveryPr|webPublishObjects|extLst)\b|<\/(?:\w+:)?workbook>/)
    wb = `${wb.slice(0, at)}<${ns}calcPr fullCalcOnLoad="1"/>${wb.slice(at)}`
  }
  book.set(book.main, wb)
  return book.toBuffer()
}

// A sheet's name, as Excel allows it: 31 letters, some not allowed, no two the same.
function fileName (s, all) {
  const clean = (n) => n.replace(/[\\/?*[\]:]/g, ' ').replace(/^'+|'+$/g, '').slice(0, 31).trim() || 'Sheet'
  const used = new Set()
  for (const x of all) {
    let name = clean(x.name)
    for (let i = 2; used.has(name.toLowerCase()); i++) name = `${clean(x.name).slice(0, 28)} ${i}`
    used.add(name.toLowerCase())
    if (x.id === s.id) return name
  }
  return clean(s.name)
}

// ---- cells -------------------------------------------------------------------------

function colStyles (before) {
  const list = [...(/<(?:\w+:)?cols>([\s\S]*?)<\/(?:\w+:)?cols>/.exec(before)?.[1] || '').matchAll(/<(?:\w+:)?col\b([^>]*?)\/?>/g)].map((m) => [Number(attrOf(m[1], 'min')) - 1, Number(attrOf(m[1], 'max')) - 1, Number(attrOf(m[1], 'style')) || 0])
  return (c) => list.find(([a, b]) => c >= a && c <= b)?.[2] || 0
}

function sheetData (halves, o) {
  const { move, moves, moved, map, here, styles, colStyles: styleOfCol } = o
  if (!moved && !map.size) return halves.data
  const n = halves.ns
  const toRow = move.row || ((i) => i)
  const toCol = move.col || ((i) => i)
  // Formulas filled down are kept once, by the first cell; if that one
  // changes, or things move, each has to say its own.
  let spell = moved
  const shared = new Map()
  if (/\bt="shared"/.test(halves.data)) {
    for (const row of rowsOf(halves.data)) {
      if (!row.inner.includes('shared')) continue
      for (const x of cellsOf(row.inner)) {
        const f = readCell(x, []).formula
        if (f?.kind === 'shared' && f.text) { shared.set(f.shared, { text: f.text, r: row.r, c: x.c }); if (map.get(row.r)?.get(x.c)?.content) spell = true }
      }
    }
  }
  const rows = []
  const left = new Set(map.keys())
  for (const row of rowsOf(halves.data)) {
    const r = toRow(row.r)
    if (r < 0) continue
    const mine = map.get(r)
    left.delete(r)
    const formulas = row.inner.includes('<f') || /<\w+:f\b/.test(row.inner)
    if (!mine && r === row.r && !move.col && !(formulas && (moved || (spell && row.inner.includes('shared'))))) { rows.push([r, row.xml]); continue }
    const cells = []
    const todo = new Set(mine?.keys() || [])
    const rowStyle = Number(attrOf(row.attrs, 's')) || 0
    for (const x of cellsOf(row.inner)) {
      const c = toCol(x.c)
      if (c < 0) continue
      todo.delete(c)
      const ch = mine?.get(c)
      cells.push([c, cellXml(x, r, c, ch, row.r, n)])
    }
    for (const c of todo) { const xml = cellXml(null, r, c, mine.get(c), row.r, n, rowStyle || styleOfCol(c)); if (xml) cells.push([c, xml]) }
    cells.sort((a, b) => a[0] - b[0])
    const attrs = row.attrs.replace(/\s+(?:r|spans)\s*=\s*"[^"]*"/g, '')
    const body = cells.map((x) => x[1]).join('')
    if (body || attrs.trim()) rows.push([r, `<${n}row r="${r + 1}"${attrs}>${body}</${n}row>`])
  }
  for (const r of left) {
    const body = [...map.get(r)].sort((a, b) => a[0] - b[0]).map(([c, ch]) => cellXml(null, r, c, ch, r, n, styleOfCol(c))).join('')
    if (body) rows.push([r, `<${n}row r="${r + 1}">${body}</${n}row>`])
  }
  rows.sort((a, b) => a[0] - b[0])
  return rows.map((x) => x[1]).join('')

  // One cell: as it was, where it is now, with what changed.
  function cellXml (x, r, c, ch, wasRow, ns, column = 0) {
    const fileStyle = x ? Number(attrOf(x.attrs, 's')) || 0 : column
    if (ch?.content) {
      const s = styles.formatFor(fileStyle, x || !ch.was ? ch.was?.s : styles.look(fileStyle), ch.cell?.s)
      const v = ch.cell?.v ?? ''
      if (v === '') return s ? `<${ns}c r="${a1(r, c)}" s="${s}"/>` : ''
      return written(r, c, v, s, ns)
    }
    let xml = x ? x.xml : ''
    if (!x) return ch?.style ? `<${ns}c r="${a1(r, c)}" s="${styles.formatFor(fileStyle, ch.was?.s, ch.cell?.s)}"/>` : ''
    if (attrOf(x.attrs, 'r') !== a1(r, c)) xml = xml.replace(/^<([\w:]+)\b([^>]*?)(\/?)>/, (all, tag, attrs, end) => `<${tag} r="${a1(r, c)}"${attrs.replace(/\s+r\s*=\s*"[^"]*"/, '')}${end}>`)
    if (ch?.style) { const s = styles.formatFor(fileStyle, ch.was?.s, ch.cell?.s); xml = xml.replace(/^<([\w:]+)\b([^>]*?)(\/?)>/, (all, tag, attrs, end) => `<${tag}${attrs.replace(/\s+s\s*=\s*"[^"]*"/, '')} s="${s}"${end}>`) }
    if (moved || (spell && x.inner.includes('shared'))) {
      xml = xml.replace(/<((?:\w+:)?f)\b([^>]*?)(?:\/>|>([\s\S]*?)<\/\1>)/, (all, tag, attrs, text) => {
        let f = text == null ? '' : unesc(text)
        if (attrOf(attrs, 't') === 'shared') {
          const from = shared.get(attrOf(attrs, 'si'))
          if (!from) return all
          f = shiftFormulaBy(from.text, wasRow - from.r, x.c - from.c)
          attrs = attrs.replace(/\s+(?:t|si|ref)\s*=\s*"[^"]*"/g, '')
        }
        const ref = attrOf(attrs, 'ref')
        if (ref && (move.row || move.col)) attrs = attrs.replace(/\bref\s*=\s*"[^"]*"/, `ref="${moveRef(ref, move) || a1(r, c)}"`)
        return `<${tag}${attrs}>${esc(moved ? moveFormula(f, moves, here) : f)}</${tag}>`
      })
    }
    if (ch?.value) {
      const [type, body] = valueXml(o.evNow(o.s.id, r, c), ns, true)
      const f = /<((?:\w+:)?f)\b[^>]*?(?:\/>|>[\s\S]*?<\/\1>)/.exec(xml)?.[0] || ''
      xml = xml.replace(/^<([\w:]+)\b([^>]*?)(\/?)>[\s\S]*$/, (all, tag, attrs) => `<${tag}${attrs.replace(/\s+t\s*=\s*"[^"]*"/, '')}${type}>${f}${body}</${tag}>`)
    }
    return xml
  }

  function written (r, c, v, s, ns) {
    const open = `<${ns}c r="${a1(r, c)}"${s ? ` s="${s}"` : ''}`
    if (typeof v === 'string' && v.startsWith('=') && v.length > 1) {
      const f = toDisplay(v, { ...o.ctx, sheetId: o.s.id }).slice(1)
      // (Excel won't open a workbook with a formula it can't read, so one
      // that isn't finished goes in as the words that were typed.)
      if (!parses(v)) return `${open} t="inlineStr"><${ns}is><${ns}t xml:space="preserve">${esc(`=${f}`)}</${ns}t></${ns}is></${ns}c>`
      const [type, body] = valueXml(o.evNow(o.s.id, r, c), ns, true)
      const area = o.map.get(r)?.get(c)?.area
      return `${open}${type}><${ns}f${area ? ` t="array" ref="${a1(r, c)}:${a1(r + area.rows - 1, c + area.cols - 1)}"` : ''}>${esc(toFile(f))}</${ns}f>${body}</${ns}c>`
    }
    const [type, body] = valueXml(literal(v), ns, false)
    return body ? `${open}${type}>${body}</${ns}c>` : `${open}/>`
  }
}

function valueXml (v, ns, formula) {
  if (v == null) return ['', '']
  if (isError(v)) return [' t="e"', `<${ns}v>${/^#(?:NULL!|DIV\/0!|VALUE!|REF!|NAME\?|NUM!|N\/A)$/.test(v.code) ? v.code : '#VALUE!'}</${ns}v>`]
  if (typeof v === 'boolean') return [' t="b"', `<${ns}v>${v ? 1 : 0}</${ns}v>`]
  if (typeof v === 'number') return ['', `<${ns}v>${v}</${ns}v>`]
  if (formula) return [' t="str"', `<${ns}v>${esc(v)}</${ns}v>`]
  return [' t="inlineStr"', `<${ns}is><${ns}t xml:space="preserve">${esc(v)}</${ns}t></${ns}is>`]
}

// ---- widths and panes ------------------------------------------------------------------

function moveCols (before, move) {
  if (!move.col) return before
  return before.replace(/<((?:\w+:)?cols)>([\s\S]*?)<\/\1>/, (all, tag, inner) => {
    const out = []
    for (const m of inner.matchAll(/<(?:\w+:)?col\b([^>]*?)\/?>/g)) {
      const ref = moveRef(`${colName(Number(attrOf(m[1], 'min')) - 1)}:${colName(Math.min(16384, Number(attrOf(m[1], 'max'))) - 1)}`, move)
      if (!ref) continue
      const [a, b] = ref.split(':').map((x) => { let n = 0; for (const ch of x) n = n * 26 + ch.charCodeAt(0) - 64; return Math.min(16384, n) })
      out.push(m[0].replace(/\bmin="\d+"/, `min="${a}"`).replace(/\bmax="\d+"/, `max="${b}"`))
    }
    return out.length ? `<${tag}>${out.join('')}</${tag}>` : ''
  })
}

function widths (before, base, now, old, s) {
  const a = old ? sheetMap(base, old.id).get('widths') : new Map()
  const b = sheetMap(now, s.id).get('widths')
  const want = new Map()
  s.cols.forEach((id, c) => { if ((a.get(id) ?? null) !== (b.get(id) ?? null)) want.set(c, b.get(id) ?? DEFAULT_WIDTH) })
  if (!want.size) return before
  const cols = [...(/<(?:\w+:)?cols>([\s\S]*?)<\/(?:\w+:)?cols>/.exec(before)?.[1] || '').matchAll(/<(?:\w+:)?col\b([^>]*?)\/?>/g)].map((m) => ({ min: Number(attrOf(m[1], 'min')) - 1, max: Number(attrOf(m[1], 'max')) - 1, attrs: m[1].replace(/\s+(?:min|max)\s*=\s*"[^"]*"/g, '') }))
  for (const [c, px] of want) {
    const i = cols.findIndex((x) => c >= x.min && c <= x.max)
    const attrs = (i < 0 ? '' : cols[i].attrs.replace(/\s+(?:width|customWidth|bestFit|hidden)\s*=\s*"[^"]*"/g, '')) + ` width="${pxToWidth(px)}" customWidth="1"`
    const mid = { min: c, max: c, attrs }
    if (i < 0) cols.push(mid)
    else { const x = cols[i]; cols.splice(i, 1, ...[x.min < c ? { ...x, max: c - 1 } : null, mid, x.max > c ? { ...x, min: c + 1 } : null].filter(Boolean)) }
  }
  cols.sort((x, y) => x.min - y.min)
  const ns = /<((?:\w+:)?)worksheet\b/.exec(before)?.[1] || ''
  const xml = `<${ns}cols>${cols.map((x) => `<${ns}col min="${x.min + 1}" max="${x.max + 1}"${x.attrs.replace(/\/$/, '')}/>`).join('')}</${ns}cols>`
  return /<(?:\w+:)?cols>/.test(before) ? before.replace(/<((?:\w+:)?cols)>[\s\S]*?<\/\1>/, () => xml) : before + xml
}

function panes (before, base, now, old, s) {
  const a = old ? freezeOf(base, old.id) : { rows: 0, cols: 0 }
  const b = freezeOf(now, s.id)
  if (same(a, b)) return before
  const ns = /<((?:\w+:)?)worksheet\b/.exec(before)?.[1] || ''
  const pane = b.rows || b.cols ? `<${ns}pane${b.cols ? ` xSplit="${b.cols}"` : ''}${b.rows ? ` ySplit="${b.rows}"` : ''} topLeftCell="${a1(b.rows, b.cols)}" activePane="${b.rows && b.cols ? 'bottomRight' : b.rows ? 'bottomLeft' : 'topRight'}" state="frozen"/>` : ''
  let out = before.replace(/<(?:\w+:)?pane\b[^>]*?\/>/g, '').replace(/(<(?:\w+:)?selection\b[^>]*?)\s+pane="[^"]*"/g, '$1')
  // (With the panes gone, only one selection makes sense.)
  let first = true
  out = out.replace(/<(?:\w+:)?selection\b[^>]*?(?:\/>|>[\s\S]*?<\/(?:\w+:)?selection>)/g, (x) => { const keep = first && !pane; first = false; return keep ? x : '' })
  if (!pane) return out
  if (/<(?:\w+:)?sheetView\b[^>]*\/>/.test(out)) return out.replace(/<((?:\w+:)?sheetView)\b([^>]*)\/>/, `<$1$2>${pane}</$1>`)
  if (/<(?:\w+:)?sheetView\b/.test(out)) return out.replace(/<(?:\w+:)?sheetView\b[^>]*>/, (x) => x + pane)
  const views = `<${ns}sheetViews><${ns}sheetView workbookViewId="0">${pane}</${ns}sheetView></${ns}sheetViews>`
  const at = out.search(/<(?:\w+:)?(?:sheetFormatPr|cols)\b/)
  return at < 0 ? out + views : out.slice(0, at) + views + out.slice(at)
}

// ---- paper, and a locked sheet ---------------------------------------------------------

const pageOf = (doc, s) => (s ? sheetMap(doc, s.id)?.get('page') : null) || null
function paper (before, after, base, now, old, s, ns) {
  const p = pageOf(now, s)
  if (!p || same(sorted(pageOf(base, old)), sorted(p))) return [before, after]
  const without = (xml, name) => xml.replace(new RegExp(`<(?:\\w+:)?${name}\\b[^>]*?(?:/>|>[\\s\\S]*?</(?:\\w+:)?${name}>)`), '')
  let out = ['printOptions', 'pageMargins', 'pageSetup'].reduce(without, after)
  if (p.lines || p.heads) out = place(out, 'printOptions', `<${ns}printOptions${p.heads ? ' headings="1"' : ''}${p.lines ? ' gridLines="1"' : ''}/>`)
  const m = (Number(p.margin ?? 15) / 25.4).toFixed(3)
  out = place(out, 'pageMargins', `<${ns}pageMargins left="${m}" right="${m}" top="${m}" bottom="${m}" header="0.3" footer="0.3"/>`)
  out = place(out, 'pageSetup', `<${ns}pageSetup${PAPER_NUMBERS[p.size] ? ` paperSize="${PAPER_NUMBERS[p.size]}"` : ''} orientation="${p.landscape ? 'landscape' : 'portrait'}"${p.fit === 'actual' ? '' : ` fitToWidth="1" fitToHeight="${p.fit === 'page' ? 1 : 0}"`}/>`)
  // (Whether it's made to fit is said at the top of the sheet.)
  const fits = p.fit === 'actual' ? '' : `<${ns}pageSetUpPr fitToPage="1"/>`
  let top = without(before, 'pageSetUpPr')
  if (fits) {
    if (/<(?:\w+:)?sheetPr\b[^>]*\/>/.test(top)) top = top.replace(/<((?:\w+:)?sheetPr)\b([^>]*)\/>/, `<$1$2>${fits}</$1>`)
    else if (/<(?:\w+:)?sheetPr\b/.test(top)) top = top.replace(/<\/(?:\w+:)?sheetPr>/, (end) => fits + end)
    else top = top.replace(/(<(?:\w+:)?worksheet\b[^>]*>)/, `$1<${ns}sheetPr>${fits}</${ns}sheetPr>`)
  }
  return [top, out]
}

// A whole sheet that's locked is protected there too. (Not one with cells
// left open: which those are is part of every cell's format.)
function protection (after, base, now, old, s, ns) {
  const of = (doc, x) => (x ? rulesFor(doc, x.id, 'lock').filter((r) => !r.range?.rows && !r.range?.cols) : [])
  const [a, b] = [of(base, old), of(now, s)]
  if (a.length === b.length) return after
  const bare = after.replace(/<(?:\w+:)?sheetProtection\b[^>]*?(?:\/>|>[\s\S]*?<\/(?:\w+:)?sheetProtection>)/, '')
  return b.length && b.every((r) => !r.open?.length) ? place(bare, 'sheetProtection', `<${ns}sheetProtection sheet="1" objects="1" scenarios="1"/>`) : bare
}

// ---- merged cells ------------------------------------------------------------------

// (Rows and columns that moved have taken them along already: only ones
// merged or taken apart here are different.)
function merges (after, base, now, old, s) {
  const was = new Map(old ? [...base.getMap(MERGES)].filter(([, m]) => m.sheet === s.id) : [])
  const is = new Map([...now.getMap(MERGES)].filter(([, m]) => m.sheet === s.id))
  if (was.size === is.size && [...is].every(([k, m]) => same(m.range, was.get(k)?.range))) return after
  const list = mergesOn(now, s).map((m) => `${a1(m.r0, m.c0)}:${a1(m.r1, m.c1)}`)
  const bare = after.replace(/<((?:\w+:)?mergeCells)\b[^>]*>[\s\S]*?<\/\1>/, '')
  return list.length ? place(bare, 'mergeCells', `<mergeCells count="${list.length}">${list.map((ref) => `<mergeCell ref="${ref}"/>`).join('')}</mergeCells>`) : bare
}

// ---- rules ------------------------------------------------------------------------

function rules (after, base, now, old, s, styles, index) {
  const of = (doc, id) => new Map([...doc.getMap(RULES)].filter(([, r]) => r?.sheet === id))
  const a = old ? of(base, old.id) : new Map()
  const b = of(now, s.id)
  const plain = ({ created, ...r }) => r
  const gone = new Set([...a].filter(([id, r]) => !b.has(id) || !same(sorted(plain(r)), sorted(plain(b.get(id))))).map(([id]) => id))
  const fresh = [...b].filter(([id]) => !a.has(id) || gone.has(id)).map(([, r]) => ({ rule: r, at: resolveRange(s, r.range) })).filter((x) => x.at)
  if (!gone.size && !fresh.length) return after
  // (Whose place each rule had: see rulesIn in read.js.)
  let n = 0
  after = after.replace(/<((?:\w+:)?dataValidation)\b([^>]*?)(?:\/>|>[\s\S]*?<\/\1>)/g, (xml, tag, attrs) => {
    const k = n++
    const refs = (attrOf(attrs, 'sqref') || '').split(/\s+/)
    const keep = refs.filter((_, j) => !gone.has(`x${index}d${k}r${j}`))
    return keep.length === refs.length ? xml : keep.length ? xml.replace(/\bsqref="[^"]*"/, `sqref="${keep.join(' ')}"`) : ''
  })
  n = 0
  after = after.replace(/<((?:\w+:)?conditionalFormatting)\b([^>]*)>([\s\S]*?)<\/\1>/g, (xml, tag, attrs, inner) => {
    const refs = (attrOf(attrs, 'sqref') || '').split(/\s+/)
    const kept = inner.replace(/<((?:\w+:)?cfRule)\b[^>]*?(?:\/>|>[\s\S]*?<\/\1>)/g, (r) => { const k = n++; return refs.some((_, j) => gone.has(`x${index}f${k}r${j}`)) ? '' : r })
    return /<(?:\w+:)?cfRule\b/.test(kept) ? xml.replace(inner, () => kept) : ''
  })
  const num = (v) => (v === '' || v == null ? null : Number.isFinite(Number(v)) ? String(Number(v)) : `"${String(v).replace(/"/g, '""')}"`)
  const checks = []
  // (Each new rule goes ahead of the ones there, as it does here.)
  const formats = fresh.filter((x) => x.rule.kind === 'format').sort((x, y) => (y.rule.created || 0) - (x.rule.created || 0))
  if (formats.length) after = after.replace(/(<(?:\w+:)?cfRule\b[^>]*?\spriority=")(\d+)(")/g, (_, x, p, y) => x + (Number(p) + formats.length) + y)
  let xml = ''
  formats.forEach(({ rule, at }, i) => {
    const ref = `${a1(at.r0, at.c0)}:${a1(at.r1, at.c1)}`
    const f = (...list) => list.map((x) => `<formula>${esc(x)}</formula>`).join('')
    const open = (type, extra = '') => `<cfRule type="${type}" dxfId="${styles.rule(rule.style)}" priority="${i + 1}"${extra}>`
    const top = a1(at.r0, at.c0)
    const one = {
      gt: () => `${open('cellIs', ' operator="greaterThan"')}${f(num(rule.a) || '0')}</cfRule>`,
      lt: () => `${open('cellIs', ' operator="lessThan"')}${f(num(rule.a) || '0')}</cfRule>`,
      eq: () => `${open('cellIs', ' operator="equal"')}${f(num(rule.a) || '""')}</cfRule>`,
      between: () => `${open('cellIs', ' operator="between"')}${f(num(rule.a) || '0', num(rule.b) || '0')}</cfRule>`,
      contains: () => `${open('containsText', ` operator="containsText" text="${esc(rule.a)}"`)}${f(`NOT(ISERROR(SEARCH("${String(rule.a).replace(/"/g, '""')}",${top})))`)}</cfRule>`,
      notEmpty: () => `${open('expression')}${f(`LEN(TRIM(${top}))>0`)}</cfRule>`,
      scale: () => `<cfRule type="colorScale" priority="${i + 1}"><colorScale><cfvo type="min"/><cfvo type="max"/><color rgb="FF${(rule.from || '#ffffff').slice(1).toUpperCase()}"/><color rgb="FF${(rule.to || '#5b8ad6').slice(1).toUpperCase()}"/></colorScale></cfRule>`
    }[rule.when]
    if (one) xml += `<conditionalFormatting sqref="${ref}">${one()}</conditionalFormatting>`
  })
  if (xml) after = place(after, 'conditionalFormatting', xml)
  for (const { rule, at } of fresh.filter((x) => x.rule.kind === 'check')) {
    const ref = `${a1(at.r0, at.c0)}:${a1(at.r1, at.c1)}`
    // (Excel holds 255 letters of choices in a rule.)
    const list = (o) => { const out = []; let len = 0; for (const x of o) { const t = x.replace(/[",]/g, ' '); if (len + t.length + 1 > 255) break; out.push(t); len += t.length + 1 } return `"${out.join(',')}"` }
    checks.push(rule.check === 'number'
      ? `<dataValidation type="decimal" allowBlank="1" showErrorMessage="1" errorStyle="warning" sqref="${ref}"><formula1>${Number(rule.min ?? -1e15)}</formula1><formula2>${Number(rule.max ?? 1e15)}</formula2></dataValidation>`
      : `<dataValidation type="list" allowBlank="1" showErrorMessage="1" errorStyle="warning" sqref="${ref}"><formula1>${esc(rule.check === 'checkbox' ? '"TRUE,FALSE"' : list(rule.options || []))}</formula1></dataValidation>`)
  }
  after = after.replace(/<((?:\w+:)?dataValidations)\b[^>]*>\s*<\/\1>/, '')
  if (checks.length) after = /<(?:\w+:)?dataValidations\b/.test(after) ? after.replace(/<\/(?:\w+:)?dataValidations>/, (end) => checks.join('') + end) : place(after, 'dataValidations', `<dataValidations>${checks.join('')}</dataValidations>`)
  return after.replace(/(<(?:\w+:)?dataValidations\b[^>]*?)\s+count="\d+"/, '$1')
}

// ---- tables ----------------------------------------------------------------------

// A table's place and its columns, moved; each column named as its heading
// is. False if there's nothing left of it.
async function moveTable (book, path, moves, here, s, evNow, write) {
  const move = moves.get(here.toLowerCase())
  let xml = await book.text(path)
  const was = xml
  const open = /<(?:\w+:)?table\b([^>]*)>/.exec(xml)[1]
  const ref = attrOf(open, 'ref')
  const to = moveRef(ref, move)
  if (!to || !to.includes(':')) return false
  const at = (r) => r.split(':').map((x) => /^([A-Z]+)(\d+)$/.exec(x)).map((m) => { let n = 0; for (const ch of m[1]) n = n * 26 + ch.charCodeAt(0) - 64; return [Number(m[2]) - 1, n - 1] })
  const [[, c0], [, c1]] = at(ref)
  const [[top, x0], [, x1]] = at(to)
  if (move.row || move.col) xml = movePlacesIn(xml, move)
  xml = moveFormulasIn(xml, 'calculatedColumnFormula|totalsRowFormula', moves, here)
  const toCol = move.col || ((i) => i)
  const cols = [...xml.matchAll(/<((?:\w+:)?tableColumn)\b[^>]*?(?:\/>|>[\s\S]*?<\/\1>)/g)].map((m) => m[0])
  const from = new Map()
  for (let c = c0; c <= c1; c++) from.set(toCol(c), cols[c - c0])
  const headed = attrOf(open, 'headerRowCount') !== '0'
  const names = new Set()
  let id = Math.max(0, ...cols.map((x) => Number(attrOf(x, 'id')) || 0))
  const list = []
  for (let c = x0; c <= x1; c++) {
    let col = from.get(c) || `<tableColumn id="${++id}" name=""/>`
    let name = headed ? evNow(s.id, top, c) : unesc(attrOf(col, 'name') || '')
    name = name == null || isError(name) ? '' : String(name)
    const given = name
    if (!name) name = `Column${c - x0 + 1}`
    for (let i = 2, stem = name; names.has(name.toLowerCase()); i++) name = `${stem}${i}`
    names.add(name.toLowerCase())
    if (headed && name !== given) write(top, c, name)
    // (Line breaks in a heading are written _x000a_ here.)
    const say = esc(name).replace(/\r?\n/g, '_x000a_')
    if (attrOf(col, 'name') !== name && unesc(attrOf(col, 'name') || '').replace(/_x000a_/gi, '\n') !== name) col = col.replace(/\sname="[^"]*"/, ` name="${say}"`)
    list.push(col)
  }
  if (list.join('') !== cols.join('')) xml = xml.replace(/<((?:\w+:)?tableColumns)\b[^>]*>[\s\S]*?<\/\1>/, (all, tag) => `<${tag} count="${list.length}">${list.join('')}</${tag}>`)
  if (xml !== was) book.set(path, xml)
  return true
}

// ---- what else says where things are --------------------------------------------------

// Things attached to a sheet: comments, pictures and charts' places, pivots.
async function moveAttached (book, path, move) {
  for (const rel of (await book.rels(path)).values()) {
    if (rel.external) continue
    const xml = await book.text(rel.target)
    if (xml == null) continue
    let out = xml
    if (/^(comments|threadedComment|pivotTable|queryTable)$/.test(rel.type)) out = movePlacesIn(xml, move)
    else if (rel.type === 'drawing') out = moveAnchors(xml, move)
    else if (rel.type === 'vmlDrawing') {
      out = xml.replace(/<v:shape\b[\s\S]*?<\/v:shape>/g, (shape) => {
        const r = Number(/<x:Row>\s*(\d+)/.exec(shape)?.[1])
        const c = Number(/<x:Column>\s*(\d+)/.exec(shape)?.[1])
        if (Number.isNaN(r) || Number.isNaN(c)) return shape
        const nr = move.row ? move.row(r) : r
        const nc = move.col ? move.col(c) : c
        if (nr < 0 || nc < 0) return ''
        return shape.replace(/(<x:Row>\s*)\d+/, `$1${nr}`).replace(/(<x:Column>\s*)\d+/, `$1${nc}`)
          .replace(/(<x:Anchor>)([^<]*)/, (_, a, list) => { const v = list.split(',').map(Number); if (v.length !== 8) return a + list; v[0] += nc - c; v[4] += nc - c; v[2] += nr - r; v[6] += nr - r; return a + v.map((x) => Math.max(0, x)).join(', ') })
      })
    }
    if (out !== xml) book.set(rel.target, out)
  }
}

function moveAnchors (xml, move) {
  const near = (to, i) => { if (!to) return i; for (let k = i; k >= 0; k--) { const n = to(k); if (n >= 0) return n + (k === i ? 0 : 1) } return 0 }
  return xml.replace(/(<((?:\w+:)?(?:from|to))>)([\s\S]*?)(<\/\2>)/g, (all, a, _t, inner, b) => a + inner.replace(/(<(?:\w+:)?col>)(\d+)/, (_, x, n) => x + near(move.col, Number(n))).replace(/(<(?:\w+:)?row>)(\d+)/, (_, x, n) => x + near(move.row, Number(n))) + b)
}

// The workbook's names, charts and pivot tables' sources.
async function moveElsewhere (book, moves) {
  let wb = await book.text(book.main)
  const at = book.sheets.map((s) => s.name)
  wb = wb.replace(/(<((?:\w+:)?definedName)\b([^>]*)>)([^<]*)(<\/\2>)/g, (all, open, _t, attrs, body, close) => open + esc(moveFormula(unesc(body), moves, at[Number(attrOf(attrs, 'localSheetId'))] || '')) + close)
  book.set(book.main, wb)
  for (const path of Object.keys(book.zip.files)) {
    if (/^xl\/charts\/[^/]+\.xml$/.test(path)) {
      const xml = await book.text(path)
      const out = moveFormulasIn(xml, 'f', moves, '')
      if (out !== xml) book.set(path, out)
    } else if (/^xl\/pivotCache\/pivotCacheDefinition[^/]*\.xml$/.test(path)) {
      const xml = await book.text(path)
      const out = xml.replace(/<(?:\w+:)?worksheetSource\b[^>]*?\/>/, (tag) => {
        const move = moves.get((attrOf(tag, 'sheet') || '').toLowerCase())
        if (!move?.name) return tag
        const ref = attrOf(tag, 'ref')
        return tag.replace(/\ssheet="[^"]*"/, ` sheet="${esc(move.name)}"`).replace(/\sref="[^"]*"/, ` ref="${(ref && moveRef(ref, move)) || ref}"`)
      })
      if (out !== xml) book.set(path, out)
    }
  }
}

// ---- charts and pictures -----------------------------------------------------------

const EMU = 9525
const A = 'http://schemas.openxmlformats.org/drawingml/2006/main'

async function placed (book, base, now, is, parts) {
  const both = (doc) => new Map([...doc.getMap(CHARTS), ...doc.getMap(PICTURES)])
  const a = both(base)
  const b = both(now)
  const plain = ({ created, ...r }) => sorted(r)
  for (const s of is) {
    const part = parts.get(s.id)
    const gone = [...a].filter(([id, c]) => c.sheet === s.id && (!b.has(id) || !same(plain(c), plain(b.get(id)))))
    const fresh = [...b].filter(([id, c]) => c.sheet === s.id && (!a.has(id) || gone.some(([x]) => x === id)))
    if (!gone.length && !fresh.length) continue
    let drawing = [...(await book.rels(part.path)).values()].find((r) => r.type === 'drawing')?.target
    if (!drawing) {
      drawing = free(book, 'xl/drawings/drawing', '.xml')
      book.set(drawing, '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<xdr:wsDr xmlns:xdr="http://schemas.openxmlformats.org/drawingml/2006/spreadsheetDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"></xdr:wsDr>')
      await book.declare(drawing, 'application/vnd.openxmlformats-officedocument.drawing+xml')
      const id = await book.relate(part.path, 'drawing', `../drawings/${drawing.split('/').pop()}`)
      const xml = await book.text(part.path)
      const { before, data, after, ns } = splitSheet(xml)
      book.set(part.path, `${before}<${ns}sheetData>${data}</${ns}sheetData>${place(after, 'drawing', `<${ns}drawing xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" r:id="${id}"/>`)}`)
    }
    let xml = await book.text(drawing)
    // (Numbered by its place among the drawings: see chartsOf in read.js.)
    const nth = (id) => Number(/^x(\d+)[cp]/.exec(id)?.[1] ?? NaN)
    const tags = [...xml.matchAll(/<((?:\w+:)?(?:twoCellAnchor|oneCellAnchor|absoluteAnchor))\b[^>]*>[\s\S]*?<\/\1>/g)].map((m) => m[0])
    const corner = (c) => ({ col: Math.max(0, s.cols.indexOf(c.at.col)), row: Math.max(0, s.rows.indexOf(c.at.row)) })
    const kept = new Set()
    for (const [id, c] of gone) {
      const old = tags[nth(id)]
      if (!old) continue
      const next = b.get(id)
      // Only moved or resized: the same chart, somewhere else.
      const rest = ({ at, w, h, ...x }) => plain(x)
      if (next && same(rest(c), rest(next))) {
        const p = corner(next)
        kept.add(id)
        xml = xml.replace(old, () => old.replace(/<((?:\w+:)?)(?:twoCellAnchor|oneCellAnchor)\b[^>]*>/, '<$1oneCellAnchor>').replace(/<\/((?:\w+:)?)(?:twoCellAnchor|oneCellAnchor)>$/, '</$1oneCellAnchor>')
          .replace(/<((?:\w+:)?)from>[\s\S]*?<\/\1from>/, (_, n) => `<${n}from><${n}col>${p.col}</${n}col><${n}colOff>0</${n}colOff><${n}row>${p.row}</${n}row><${n}rowOff>0</${n}rowOff></${n}from>`)
          .replace(/<((?:\w+:)?)to>[\s\S]*?<\/\1to>/, (_, n) => `<${n}ext cx="${next.w * EMU}" cy="${next.h * EMU}"/>`)
          .replace(/(<(?:\w+:)?from>[\s\S]*?<\/(?:\w+:)?from>\s*<(?:\w+:)?ext )cx="\d+" cy="\d+"/, `$1cx="${next.w * EMU}" cy="${next.h * EMU}"`))
      } else xml = xml.replace(old, '')
    }
    const prefix = /<((?:\w+:)?)wsDr\b/.exec(xml)?.[1] ?? 'xdr:'
    for (const [id, c] of fresh) {
      if (kept.has(id)) continue
      const range = c.src ? null : resolveRange(s, c.range)
      if (!range && !c.src) continue
      const p = corner(c)
      const n = prefix
      const no = 1 + Math.max(1, ...[...xml.matchAll(/<(?:\w+:)?cNvPr\b[^>]*?\bid="(\d+)"/g)].map((m) => Number(m[1])))
      const said = (inside) => `<${n}oneCellAnchor><${n}from><${n}col>${p.col}</${n}col><${n}colOff>0</${n}colOff><${n}row>${p.row}</${n}row><${n}rowOff>0</${n}rowOff></${n}from><${n}ext cx="${c.w * EMU}" cy="${c.h * EMU}"/>${inside}<${n}clientData/></${n}oneCellAnchor>`
      let anchor
      if (c.src) {
        const { mime, data } = dataUrlToBuffer(c.src)
        const path = free(book, 'xl/media/image', `.${mime.split('/')[1]}`)
        book.set(path, data)
        await book.declare(path, mime)
        const rid = await book.relate(drawing, 'image', `../media/${path.split('/').pop()}`)
        anchor = said(`<${n}pic><${n}nvPicPr><${n}cNvPr id="${no}" name="Picture ${no}"${c.alt ? ` descr="${esc(c.alt)}"` : ''}/><${n}cNvPicPr><a:picLocks xmlns:a="${A}" noChangeAspect="1"/></${n}cNvPicPr></${n}nvPicPr><${n}blipFill><a:blip xmlns:a="${A}" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" r:embed="${rid}"/><a:stretch xmlns:a="${A}"><a:fillRect/></a:stretch></${n}blipFill><${n}spPr><a:xfrm xmlns:a="${A}"><a:off x="0" y="0"/><a:ext cx="${c.w * EMU}" cy="${c.h * EMU}"/></a:xfrm><a:prstGeom xmlns:a="${A}" prst="rect"><a:avLst/></a:prstGeom></${n}spPr></${n}pic>`)
      } else {
        const path = free(book, 'xl/charts/chart', '.xml')
        book.set(path, chartXml({ ...c, sheet: quoteSheet(fileName(s, is)), range, data: chartData(now, c) }))
        await book.declare(path, 'application/vnd.openxmlformats-officedocument.drawingml.chart+xml')
        const rid = await book.relate(drawing, 'chart', `../charts/${path.split('/').pop()}`)
        anchor = said(`<${n}graphicFrame macro=""><${n}nvGraphicFramePr><${n}cNvPr id="${no}" name="${esc(c.title || `Chart ${no}`)}"/><${n}cNvGraphicFramePr/></${n}nvGraphicFramePr><${n}xfrm><a:off xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" x="0" y="0"/><a:ext xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" cx="0" cy="0"/></${n}xfrm><a:graphic xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/chart"><c:chart xmlns:c="http://schemas.openxmlformats.org/drawingml/2006/chart" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" r:id="${rid}"/></a:graphicData></a:graphic></${n}graphicFrame>`)
      }
      xml = /<(?:\w+:)?wsDr\b[^>]*\/>/.test(xml) ? xml.replace(/<((?:\w+:)?wsDr)\b([^>]*)\/>/, (_, t, at) => `<${t}${at}>${anchor}</${t}>`) : xml.replace(/<\/(?:\w+:)?wsDr>/, (end) => anchor + end)
    }
    book.set(drawing, xml)
  }
}

function free (book, stem, end) { let n = 1; while (book.zip.file(`${stem}${n}${end}`)) n++; return `${stem}${n}${end}` }

// ---- sheets ------------------------------------------------------------------------

async function addPart (book, name) {
  const path = free(book, 'xl/worksheets/sheet', '.xml')
  book.set(path, '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData></sheetData></worksheet>')
  await book.declare(path, 'application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml')
  const target = path.startsWith(`${book.main.split('/').slice(0, -1).join('/')}/`) ? path.slice(book.main.lastIndexOf('/') + 1) : `/${path}`
  return { name, path, rid: await book.relate(book.main, 'worksheet', target), grid: true, fresh: true }
}

// Names for places, given or taken away since. (After the sheets have their
// order; a name as it was stays just as it was written.)
async function saveNames (book, base, now) {
  const { set, gone } = namesChanged(base, now)
  if (!set.length && !gone.length) return
  const changed = new Set([...set.map(([name]) => name), ...gone])
  let wb = await book.text(book.main)
  wb = wb.replace(/<((?:\w+:)?definedName)\b([^>]*)>[^<]*<\/\1>/g, (all, _t, attrs) => (attrOf(attrs, 'localSheetId') == null && changed.has((attrOf(attrs, 'name') || '').toUpperCase()) ? '' : all))
  const ns = /<((?:\w+:)?)sheets>/.exec(wb)[1]
  const added = set.map(([name, f]) => `<${ns}definedName name="${esc(name)}">${esc(toFile(f))}</${ns}definedName>`).join('')
  if (/<(?:\w+:)?definedNames>/.test(wb)) wb = wb.replace(/(<\/(?:\w+:)?definedNames>)/, (end) => added + end)
  else if (added) wb = wb.replace(/<\/(?:\w+:)?sheets>(?:\s*<(?:\w+:)?(functionGroups|externalReferences)\b[\s\S]*?<\/(?:\w+:)?\1>)*/, (all) => `${all}<${ns}definedNames>${added}</${ns}definedNames>`)
  book.set(book.main, wb.replace(/<((?:\w+:)?definedNames)>\s*<\/\1>/, ''))
}

// The list of sheets: names, order, the new and the gone. (Chart sheets
// and other kinds stay where they were among the rest.)
async function sheetOrder (book, was, is, parts) {
  const gone = was.filter((s) => !is.some((x) => x.id === s.id)).map((s) => parts.get(s.id))
  const list = is.map((s) => ({ ...parts.get(s.id), now: fileName(s, is) }))
  const kept = book.sheets.filter((x) => x.grid && !gone.includes(x))
  if (!gone.length && list.length === kept.length && list.every((x, i) => x.path === kept[i].path && x.now === kept[i].name)) return
  let wb = await book.text(book.main)
  let next = Math.max(0, ...[...wb.matchAll(/\bsheetId="(\d+)"/g)].map((m) => Number(m[1])))
  const prefix = /<(?:\w+:)?sheet\b[^>]*?\s(\w+):id=/.exec(wb)?.[1] || 'r'
  const ns = /<((?:\w+:)?)sheets>/.exec(wb)[1]
  const tag = (x) => (x.fresh ? `<${ns}sheet name="${esc(x.now)}" sheetId="${++next}" xmlns:${prefix}="http://schemas.openxmlformats.org/officeDocument/2006/relationships" ${prefix}:id="${x.rid}"/>` : x.tag.replace(/\sname="[^"]*"/, ` name="${esc(x.now).replace(/\$/g, '$$$$')}"`))
  const order = [...list]
  book.sheets.forEach((x, i) => { if (!x.grid) order.splice(Math.min(i, order.length), 0, { ...x, now: x.name }) })
  wb = wb.replace(/<((?:\w+:)?sheets)>[\s\S]*?<\/\1>/, (_, t) => `<${t}>${order.map(tag).join('')}</${t}>`)
  // Names that belong to one sheet say which by number.
  const to = book.sheets.map((x) => order.findIndex((y) => y.path === x.path))
  wb = wb.replace(/<((?:\w+:)?definedName)\b([^>]*)>[^<]*<\/\1>/g, (all, _t, attrs) => {
    const i = attrOf(attrs, 'localSheetId')
    if (i == null) return all
    return to[Number(i)] < 0 ? '' : all.replace(/\blocalSheetId="\d+"/, `localSheetId="${to[Number(i)]}"`)
  }).replace(/<((?:\w+:)?definedNames)>\s*<\/\1>/, '')
  wb = wb.replace(/\b(activeTab|firstSheet)="(\d+)"/g, (_, k, i) => `${k}="${Math.max(0, to[Number(i)] ?? 0)}"`)
  book.set(book.main, wb)
  for (const x of gone) { await book.undeclare(x.path); await book.unrelate(book.main, x.rid); book.remove(x.path) }
}
