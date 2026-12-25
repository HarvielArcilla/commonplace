// Saves a commonSheets file back into the OpenDocument spreadsheet it was
// opened from: only the cells that changed are written. Charts, comments,
// pivot tables and everything else stay.

import { $t } from '@commonplace/words'
import { attr, kids, xmlOf, openTag, withAttrs, splice, within, esc, writeText, fromPx } from '@commonplace/formats/odf'
import { formatValue, sheetMap, DEFAULT_WIDTH } from '../model.js'
import { isError, toDisplay } from '../formula.js'
import { same, sorted, whatChanged } from '../changes.js'
import { namesChanged } from '../names.js'
import { mergesOn, PICTURES } from '../merges.js'
import { Ods, cellRuns, EPOCH } from './read.js'
import { toOpenFormula, moveOpenFormula, movePlaces } from './formulas.js'
import { styleOfCode } from './formats.js'

const DAY = 86400000
const VALUE = ['office:value-type', 'calcext:value-type', 'office:value', 'office:date-value', 'office:time-value', 'office:boolean-value', 'office:string-value', 'office:currency', 'table:formula', 'table:number-matrix-columns-spanned', 'table:number-matrix-rows-spanned']
const PLACES = /\b(table:(?:cell-range-address|target-range-address|base-cell-address|cell-address|table-background-cell-range|end-cell-address|source-cell-range-addresses|target-cell-address|content-validation-name-x|print-ranges)|calcext:(?:target-range-address|base-cell-address)|chart:(?:values-cell-range-address|label-cell-address)|loext:cell-range-address|draw:notify-on-update-of-ranges)="([^"]*)"/g

// The last row there's anything in. (Not Math.max(...): a long sheet has more
// rows than a call takes.)
const lastOf = (map) => { let last = -1; for (const r of map.keys()) if (r > last) last = r; return last }

export async function saveOds (bytes, base, now) {
  const o = await Ods.open(bytes)
  const nameOf = (s) => s.name
  const w = whatChanged(base, now, nameOf)
  const { was, is, moves, moved, changes, ctx, evNow } = w
  if (was.length !== Math.max(1, o.sheets.length)) throw new Error($t('This file has changed since it was opened, so it can’t be saved in place.'))
  if (!o.sheets.length && is.length === 1 && !sheetMap(now, is[0].id).get('cells').size) return bytes
  const src = new Map(was.map((s, i) => [s.id, o.sheets[i]]).filter(([, x]) => x))
  const c = new Cells(o, { ctx, evNow, now })
  for (const s of is) await placed(o, base, now, s, was.find((x) => x.id === s.id), changes.get(s.id))
  const tables = new Map()
  for (const s of is) {
    const f = src.get(s.id)
    const old = was.find((x) => x.id === s.id)
    tables.set(s.id, f ? c.table(s, old, f, changes.get(s.id), base, moved ? moves : null) : c.fresh(s, changes.get(s.id)))
  }
  const { content } = o.odf
  let edits = []
  const same_ = is.length === o.sheets.length && is.every((s, i) => src.get(s.id) === o.sheets[i])
  if (same_) { for (const s of is) { const f = src.get(s.id); const x = tables.get(s.id); if (x !== null) edits.push({ from: f.node.start, to: f.node.end, text: x }) } } else {
    // Sheets added, taken away or put in another order.
    const all = is.map((s) => tables.get(s.id) ?? xmlOf(src.get(s.id).node)).join('')
    if (o.sheets.length) o.sheets.forEach((f, i) => edits.push({ from: f.node.start, to: f.node.end, text: i ? '' : all }))
    else edits.push(within(o.book, content.slice(o.book.from, o.book.to) + all))
  }
  if (moved) {
    // Names, filters and the like, outside the sheets.
    for (const n of kids(o.book)) if (n.name !== 'table:table') { const x = xmlOf(n); const y = along(x, moves, null); if (x !== y) edits.push({ from: n.start, to: n.end, text: y }) }
    for (const path of Object.keys(o.odf.zip.files)) {
      if (!/^Object [^/]+\/content\.xml$/.test(path)) continue
      const x = await o.odf.text(path)
      const y = along(x, moves, null)
      if (x !== y) o.odf.set(path, y)
    }
  }
  const styles = o.styles.edit()
  if (styles) edits.push(styles)
  const names = namesChanged(base, now)
  if (!edits.length && !names.set.length && !names.gone.length) return bytes
  o.odf.set('content.xml', withNames(splice(content, edits), names, is[0].name))
  return o.odf.toBuffer()
}

// Names for places, given or taken away since.
function withNames (xml, { set, gone }, first) {
  const changed = new Set([...set.map(([name]) => name), ...gone])
  if (!changed.size) return xml
  // (The workbook's own come after its last sheet; a sheet has its own inside.)
  const from = Math.max(xml.lastIndexOf('</table:table>'), xml.lastIndexOf('<office:spreadsheet'))
  let rest = xml.slice(from).replace(/<table:named-(?:range|expression)\b[^>]*?\btable:name="([^"]*)"[^>]*?(?:\/>|>[\s\S]*?<\/table:named-(?:range|expression)>)/g, (all, name) => (changed.has(name.toUpperCase()) ? '' : all))
  const added = set.map(([name, f]) => `<table:named-expression table:name="${esc(name)}" table:base-cell-address="${esc(`$'${first.replace(/'/g, "''")}'.$A$1`)}" table:expression="${esc(toOpenFormula(`=${f}`).replace(/^of:=/, ''))}"/>`).join('')
  if (rest.includes('</table:named-expressions>')) rest = rest.replace('</table:named-expressions>', () => `${added}</table:named-expressions>`)
  else if (added) rest = rest.replace(/<table:(?:database-ranges|data-pilot-tables|consolidation|dde-links)\b|<\/office:spreadsheet>/, (next) => `<table:named-expressions>${added}</table:named-expressions>${next}`)
  return xml.slice(0, from) + rest.replace(/<table:named-expressions>\s*<\/table:named-expressions>/, '')
}

// Which cells are merged now, and the pictures in them, as changes to the
// cells: span: { rows, cols } on the first of merged ones (null: not any
// more), covered: whether it's one of the others; drop, add: pictures.
async function placed (o, base, now, s, old, map) {
  const cells = sheetMap(now, s.id).get('cells')
  const before = old && sheetMap(base, s.id).get('cells')
  const touch = (r, c) => {
    if (!s.rows[r] || !s.cols[c]) return {}
    if (!map.has(r)) map.set(r, new Map())
    const row = map.get(r)
    const key = `${s.rows[r]}:${s.cols[c]}`
    if (!row.has(c)) row.set(c, { cell: cells.get(key) || null, was: before?.get(key), content: false, style: false })
    return row.get(c)
  }
  const every = (m, run) => { for (let r = m.r0; r <= Math.min(m.r1, m.r0 + 5000); r++) for (let c = m.c0; c <= Math.min(m.c1, m.c0 + 500); c++) run(touch(r, c), r, c) }
  const size = (m) => `${m.r1 - m.r0},${m.c1 - m.c0}`
  const is = mergesOn(now, s)
  const was = new Map(old ? mergesOn(base, old).map((m) => [m.id, m]) : [])
  const kept = new Set(is.filter((m) => was.has(m.id) && size(was.get(m.id)) === size(m)).map((m) => m.id))
  for (const [id, m] of was) {
    if (kept.has(id)) continue
    for (let r = m.r0; r <= m.r1; r++) for (let c = m.c0; c <= m.c1; c++) { const [i, j] = [s.rows.indexOf(old.rows[r]), s.cols.indexOf(old.cols[c])]; if (i >= 0 && j >= 0) Object.assign(touch(i, j), { span: null, covered: false }) }
  }
  for (const m of is) if (!kept.has(m.id)) every(m, (x, r, c) => Object.assign(x, r === m.r0 && c === m.c0 ? { span: { rows: m.r1 - m.r0 + 1, cols: m.c1 - m.c0 + 1 }, covered: false } : { span: null, covered: true }))

  const of = (doc) => new Map([...doc.getMap(PICTURES)].filter(([, p]) => p?.sheet === s.id))
  const [a, b] = [old ? of(base) : new Map(), of(now)]
  const say = ({ created, ...p }) => sorted(p)
  for (const [id, p] of a) {
    if (b.has(id) && same(say(p), say(b.get(id)))) continue
    const nth = /n(\d+)$/.exec(id)?.[1]
    const [r, c] = [s.rows.indexOf(p.at.row), s.cols.indexOf(p.at.col)]
    if (nth !== undefined && r >= 0 && c >= 0) (touch(r, c).drop ??= new Set()).add(Number(nth))
  }
  for (const [id, p] of b) {
    if (a.has(id) && same(say(p), say(a.get(id)))) continue
    const path = await o.odf.addPicture(p.src)
    const [r, c] = [Math.max(0, s.rows.indexOf(p.at.row)), Math.max(0, s.cols.indexOf(p.at.col))]
    if (path) (touch(r, c).add ??= []).push(`<draw:frame draw:z-index="0" svg:width="${fromPx(p.w)}" svg:height="${fromPx(p.h)}" svg:x="0in" svg:y="0in"><draw:image xlink:href="${path}" xlink:type="simple" xlink:show="embed" xlink:actuate="onLoad"><text:p/></draw:image>${p.alt ? `<svg:desc>${esc(p.alt)}</svg:desc>` : ''}</draw:frame>`)
  }
}

// A table has to have a column and a row, a row a cell, and a group of them
// something in it.
function whole (xml) {
  let out = xml.replace(/<table:table-row\b([^>]*?)(?:\/>|>\s*<\/table:table-row>)/g, '<table:table-row$1><table:table-cell/></table:table-row>')
  for (let was = null; was !== out;) { was = out; out = out.replace(/<table:table-(header-rows|rows|row-group|header-columns|columns|column-group)\b[^>]*>\s*<\/table:table-\1>/g, '') }
  if (!/<table:table-row\b/.test(out)) out = out.replace(/(<(?:table:named-expressions|calcext:|table:database)[\s\S]*)?<\/table:table>$/, (end) => `<table:table-row><table:table-cell/></table:table-row>${end}`)
  if (!/<table:table-column\b/.test(out)) out = out.replace(/<table:table-(header-rows|rows|row-group|row)\b/, (row) => `<table:table-column/>${row}`)
  return out
}

const along = (xml, moves, here) => xml
  .replace(PLACES, (all, name, v) => { const to = movePlaces(v, moves, here); return to.includes('#REF!') && /-cell-address$/.test(name) ? all : `${name}="${to}"` })
  .replace(/\b(table:(?:formula|expression|condition)|calcext:value|style:condition)="([^"]*)"/g, (_all, name, v) => `${name}="${moveOpenFormula(v, moves, here)}"`)

class Cells {
  constructor (o, given) { Object.assign(this, { o, ...given }) }

  // A sheet's XML, or null if it's as it was.
  table (s, old, f, map, base, moves) {
    const xml = this.o.odf.content
    const move = moves?.get(old.name.toLowerCase()) || {}
    const widthsWas = sheetMap(base, s.id).get('widths')
    const widthsNow = sheetMap(this.now, s.id).get('widths')
    const wide = s.cols.map((id, i) => ((widthsWas.get(id) ?? DEFAULT_WIDTH) !== (widthsNow.get(id) ?? DEFAULT_WIDTH) ? i : -1)).filter((i) => i >= 0)
    if (!map.size && !move.row && !move.col && !wide.length && s.name === old.name && !moves) return null
    this.sheet = s
    const colsNow = this.order(old.cols, s.cols)
    const rowsNow = this.order(old.rows, s.rows)
    let edits = []
    // Columns: how wide.
    const runsC = f.cols
    if (move.col || wide.length) edits = edits.concat(this.lines(runsC, colsNow, old.cols.length, 'columns', { changed: (n) => wide.includes(n) && 'width', piece: (run, n) => this.column(run, widthsNow.get(s.cols[n])), fresh: (n) => (wide.includes(n) ? this.column(null, widthsNow.get(s.cols[n])) : '<table:table-column/>'), gap: (n) => `<table:table-column table:number-columns-repeated="${n}"/>`, end: f.node.from }))
    // Rows. (One that's changed, or whose cells have moved along, is
    // written on its own; the rest stay in the runs they were in.)
    const last = lastOf(map)
    const used = rowsNow.slice(0, Math.max(last + 1, rowsNow.findLastIndex((b) => b >= 0 && b < f.height) + 1))
    if (move.row || move.col || map.size) {
      edits = edits.concat(this.lines(f.rows, used, old.rows.length, 'rows', {
        changed: (n) => map.has(n) || (move.col ? 'cols' : false),
        piece: (run, n) => this.row(run, map.get(n) || new Map(), n, colsNow, old.cols.length, Boolean(move.col)),
        fresh: (n) => this.row(null, map.get(n) || new Map(), n, colsNow, old.cols.length, false),
        gap: (n) => `<table:table-row table:number-rows-repeated="${n}"><table:table-cell/></table:table-row>`,
        end: f.node.to
      }))
    }
    let out = splice(xml, edits, f.node.start, f.node.end)
    if (s.name !== old.name) out = out.replace(/^<table:table\b[^>]*>/, (t) => withAttrs(t, { 'table:name': s.name }))
    if (moves) out = along(out, moves, old.name)
    return whole(out.replace(/\bcp:formula=/g, 'table:formula='))
  }

  // For each line now, which it was (-1: new).
  order (a, b) { const at = new Map(a.map((id, i) => [id, i])); return b.map((id) => at.get(id) ?? -1) }

  // Lines that repeat, taken apart where they need to be. runs: the file's;
  // now: for each line now, which it was; size: how many there were here
  // (the file can go on past that, and does again).
  lines (runs, now, size, what, { changed, piece, fresh, gap, end }) {
    const pieces = new Map(runs.map((r) => [r, []]))
    const runAt = (i) => runs.find((r) => i >= r.at && i < r.at + r.count)
    const covered = runs.length ? runs.at(-1).at + runs.at(-1).count : 0
    let here = runs[0] || null
    let top = -1 // the furthest line kept so far: one before it has moved
    const tail = []
    let blank = 0 // (lines the file doesn't have, before one it needs)
    const N = `table:number-${what}-repeated`
    now.forEach((b, n) => {
      const run = b >= 0 && b < covered ? runAt(b) : null
      const x = changed(n)
      if (run && b > top) {
        top = b
        here = run
        const list = pieces.get(run)
        const back = list.at(-1)
        if (!x && back?.kept) back.kept++
        else if (!x) list.push({ kept: 1 })
        else if (x === 'cols' && back?.cols && b === back.b + back.n) back.n++
        else list.push(x === 'cols' ? { cols: piece(run, n), n: 1, b } : { text: piece(run, n) })
        return
      }
      if (run) { pieces.get(here).push({ text: piece(run, n) }); return }
      const past = b >= covered || blank || tail.length || !here
      if (past && !x) { blank++; return }
      if (!past) { pieces.get(here).push({ text: fresh(n) }); return }
      if (blank) tail.push(gap(blank))
      blank = 0
      tail.push(fresh(n))
    })
    let edits = []
    let added = 0
    for (const list of pieces.values()) for (const p of list) added += p.kept || p.n || 1
    let more = 0
    for (const r of runs) more += Math.max(0, r.at + r.count - Math.max(r.at, size))
    // (The end of the sheet stays where it was.)
    const over = Math.max(0, added + tail.length + more - ({ rows: 1048576, columns: 16384 }[what]))
    runs.forEach((run) => {
      const list = pieces.get(run)
      const beyond = Math.max(0, run.at + run.count - Math.max(run.at, size)) - (run === runs.at(-1) ? over : 0)
      if (beyond > 0) { if (list.at(-1)?.kept) list.at(-1).kept += beyond; else list.push({ kept: beyond }) }
      if (list.length === 1 && list[0].kept === run.count) return
      // (What came before the first run goes before it.)
      const xml = this.o.odf.content
      const tag = xml.slice(run.node.start, run.node.empty ? run.node.end : run.node.from)
      const rest = run.node.empty ? '' : xml.slice(run.node.from, run.node.end)
      edits.push({ from: run.node.start, to: run.node.end, text: list.map((p) => (p.kept ? withAttrs(tag, { [N]: p.kept > 1 ? p.kept : null }) + rest : p.cols ? p.cols.replace(/^<[^>]*>/, (t) => withAttrs(t, { [N]: p.n > 1 ? p.n : null })) : p.text)).join('') })
    })
    if (tail.length) { const lastRun = runs.at(-1); edits.push({ from: lastRun ? lastRun.node.end : end, to: lastRun ? lastRun.node.end : end, text: tail.join('') }) }
    return edits
  }

  column (run, px) {
    const name = run && attr(run.node, 'table:style-name')
    const like = this.o.styles.value('table-column', name, 'style:table-column-properties', 'style:column-width')
    return withAttrs(run ? xmlOf(run.node) : '<table:table-column/>', { 'table:number-columns-repeated': null, 'table:style-name': this.o.styles.like('table-column', name, { 'style:table-column-properties': { 'style:column-width': fromPx(px ?? DEFAULT_WIDTH, like), 'style:use-optimal-column-width': null } }) })
  }

  // One row, with its changed cells.
  row (run, map, n, colsNow, size, moved) {
    const xml = this.o.odf.content
    const node = run?.node
    const runs = node ? cellRuns(node) : []
    const last = lastOf(map)
    const covered = runs.length ? runs.at(-1).at + runs.at(-1).count : 0
    const used = moved ? colsNow : colsNow.slice(0, Math.max(last + 1, colsNow.findLastIndex((b) => b >= 0 && b < covered) + 1))
    if (!node || !runs.length) {
      let out = ''
      let gap = 0
      for (let c = 0; c <= last; c++) { if (!map.has(c)) { gap++; continue } if (gap) out += `<table:table-cell${gap > 1 ? ` table:number-columns-repeated="${gap}"` : ''}/>`; gap = 0; out += this.cell(null, map.get(c), n, c) }
      return `${node ? withAttrs(openTag(node), { 'table:number-rows-repeated': null }) : '<table:table-row>'}${out || '<table:table-cell/>'}</table:table-row>`
    }
    const edits = this.lines(runs, used, size, 'columns', {
      changed: (c) => map.has(c),
      piece: (r, c) => this.cell(r, map.get(c), n, c),
      fresh: (c) => this.cell(null, map.get(c), n, c),
      gap: (k) => `<table:table-cell table:number-columns-repeated="${k}"/>`,
      end: node.to
    })
    return withAttrs(openTag(node), { 'table:number-rows-repeated': null }) + splice(xml, edits, node.from, node.to) + '</table:table-row>'
  }

  cell (run, change, r, c) {
    const node = run?.node
    if (!change) return node ? withAttrs(xmlOf(node), { 'table:number-columns-repeated': null }) : '<table:table-cell/>'
    const { cell, was } = change
    const tag = change.covered === undefined ? node?.name || 'table:table-cell' : change.covered ? 'table:covered-table-cell' : 'table:table-cell'
    let open = withAttrs(node ? openTag(node).replace(node.name, tag) : `<${tag}>`, { 'table:number-columns-repeated': null })
    if (change.span !== undefined) open = withAttrs(open, { 'table:number-columns-spanned': change.span?.cols ?? null, 'table:number-rows-spanned': change.span?.rows ?? null })
    const st = cell?.s || null
    if (change.style && !same(sorted(was?.s), sorted(st))) {
      const name = node ? this.o.styleOf(run, { cols: [] }) : null
      open = withAttrs(open, { 'table:style-name': this.style(name, was?.s || {}, st || {}) })
    }
    const frames = node ? kids(node).filter((k) => k.name.startsWith('draw:')) : []
    const kept = (k) => !change.drop?.has(frames.indexOf(k))
    const added = (change.add || []).join('')
    if (!change.content && !change.value && node) return `${open}${change.drop ? kids(node).filter(kept).map(xmlOf).join('') : node.empty ? '' : node.src.slice(node.from, node.to)}${added}</${tag}>`
    // Its words; a comment or a picture in it stays.
    const rest = node ? kids(node).filter((k) => k.name !== 'text:p' && kept(k)).map(xmlOf).join('') + added : added
    open = withAttrs(open, Object.fromEntries(VALUE.map((k) => [k, null])))
    const v = cell && this.evNow(this.sheet.id, r, c)
    if (!cell || (cell.v === '' || cell.v == null)) return `${open}${rest}</${tag}>`
    const at = {}
    const shown = formatValue(v, st)
    if (String(cell.v).startsWith('=')) at['cp:formula'] = toOpenFormula(toDisplay(cell.v, { ...this.ctx, sheetId: this.sheet.id }))
    if (change.area) Object.assign(at, { 'table:number-matrix-columns-spanned': change.area.cols, 'table:number-matrix-rows-spanned': change.area.rows })
    if (isError(v)) Object.assign(at, { 'office:value-type': 'string', 'office:string-value': '' })
    else if (typeof v === 'number') {
      const kind = { percent: 'percentage', currency: 'currency', date: 'date' }[st?.nf] || 'float'
      at['office:value-type'] = kind
      if (kind === 'date') { const t = new Date(EPOCH + Math.round(v * DAY)); if (Number.isFinite(t.getTime()) && t.getUTCFullYear() < 10000 && t.getUTCFullYear() > 0) at['office:date-value'] = t.toISOString().replace(/\.000Z$|Z$/, '').replace(/T00:00:00$/, ''); else { at['office:value-type'] = 'float'; at['office:value'] = v } } else at['office:value'] = v
      if (kind === 'currency') at['office:currency'] = st.cur || 'USD'
    } else if (typeof v === 'boolean') Object.assign(at, { 'office:value-type': 'boolean', 'office:boolean-value': String(v) })
    else at['office:value-type'] = 'string'
    // (withAttrs writes them nearest first: said backwards, they read right.)
    for (const [k, x] of Object.entries(at).reverse()) open = withAttrs(open, { [k]: String(x) })
    return `${open}${String(shown).split('\n').map((l) => `<text:p>${writeText(l)}</text:p>`).join('')}${rest}</${tag}>`
  }

  // The name of a style like the one it had, looking as it does now.
  style (name, a, b) {
    const diff = (k) => (a[k] ?? null) !== (b[k] ?? null)
    const patch = {}
    const attrs = {}
    const text = {}
    if (diff('b')) text['fo:font-weight'] = b.b ? 'bold' : 'normal'
    if (diff('i')) text['fo:font-style'] = b.i ? 'italic' : 'normal'
    if (diff('u')) { text['style:text-underline-style'] = b.u ? 'solid' : 'none'; if (b.u) { text['style:text-underline-width'] = 'auto'; text['style:text-underline-color'] = 'font-color' } }
    if (diff('fg')) text['fo:color'] = b.fg || '#000000'
    if (Object.keys(text).length) patch['style:text-properties'] = text
    if (diff('bg')) patch['style:table-cell-properties'] = { 'fo:background-color': b.bg || 'transparent' }
    if (diff('al')) { patch['style:paragraph-properties'] = { 'fo:text-align': { left: 'start', center: 'center', right: 'end' }[b.al] || null }; patch['style:table-cell-properties'] = { ...patch['style:table-cell-properties'], 'style:text-align-source': b.al ? 'fix' : 'value-type' } }
    if (['nf', 'dp', 'cur', 'fmt'].some(diff)) {
      this.numbers ||= new Map()
      const key = JSON.stringify([b.nf, b.dp, b.cur, b.fmt])
      if (!this.numbers.has(key)) {
        let n = this.numbers.size + 1
        while (this.o.styles.data.has(`cpN${n}`)) n++
        const xml = styleOfCode(`cpN${n}`, b)
        if (xml) { this.o.styles.add(xml); this.o.styles.data.set(`cpN${n}`, null) }
        this.numbers.set(key, xml ? `cpN${n}` : null)
      }
      attrs['style:data-style-name'] = this.numbers.get(key)
    }
    return this.o.styles.like('table-cell', name, patch, attrs)
  }

  fresh (s, given) {
    this.sheet = s
    const m = sheetMap(this.now, s.id)
    const cells = m.get('cells')
    const widths = m.get('widths')
    const rowAt = new Map(s.rows.map((id, i) => [id, i]))
    const colAt = new Map(s.cols.map((id, i) => [id, i]))
    const map = new Map()
    let wide = 0
    for (const [key, cell] of cells) {
      const [r, c] = key.split(':')
      const [i, j] = [rowAt.get(r), colAt.get(c)]
      if (i === undefined || j === undefined) continue
      if (!map.has(i)) map.set(i, new Map())
      map.get(i).set(j, { ...given?.get(i)?.get(j), cell, content: true, style: Boolean(cell.s) })
      wide = Math.max(wide, j + 1)
    }
    for (const [i, row] of given || []) for (const [j, x] of row) { if (!map.has(i)) map.set(i, new Map()); if (!map.get(i).has(j)) map.get(i).set(j, x); wide = Math.max(wide, j + 1) }
    s.cols.forEach((id, i) => { if (widths.has(id)) wide = Math.max(wide, i + 1) })
    let out = ''
    for (let c = 0; c < Math.max(1, wide); c++) { const px = widths.get(s.cols[c]); out += px ? `<table:table-column table:style-name="${this.o.styles.like('table-column', null, { 'style:table-column-properties': { 'style:column-width': fromPx(px) } })}"/>` : '<table:table-column/>' }
    let gap = 0
    const last = lastOf(map)
    for (let r = 0; r <= last; r++) {
      if (!map.has(r)) { gap++; continue }
      if (gap) out += `<table:table-row${gap > 1 ? ` table:number-rows-repeated="${gap}"` : ''}><table:table-cell/></table:table-row>`
      gap = 0
      out += this.row(null, map.get(r), r, [], 0, false)
    }
    return `<table:table table:name="${esc(s.name)}">${out}${map.size ? '' : '<table:table-row><table:table-cell/></table:table-row>'}</table:table>`.replace(/\bcp:formula=/g, 'table:formula=')
  }
}

