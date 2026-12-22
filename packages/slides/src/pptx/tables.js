// Tables on a PowerPoint slide: what each cell says and looks like, once
// the table's style has had its say, and putting changed ones back.

import { kids, kid, attr, xmlOf, openTag, innerOf, withAttrs, withProps, esc } from '@commonplace/formats/ooxml'
import { colorOf, fillOf } from './look.js'
import { keyOf, readGrid, spansOf, cellLook, filled, TABLE_LOOKS } from '../grid.js'

const on = (v) => v === '1' || v === 'true'
const num = (v, d = 0) => (v == null || v === '' || !Number.isFinite(Number(v)) ? d : Number(v))
const FILLS = ['a:noFill', 'a:solidFill', 'a:gradFill', 'a:blipFill', 'a:pattFill', 'a:grpFill']
const TCPR = ['a:lnL', 'a:lnR', 'a:lnT', 'a:lnB', 'a:lnTlToBr', 'a:lnBlToTr', 'a:cell3D', ...FILLS, 'a:headers', 'a:extLst']
const EDGES = ['a:lnL', 'a:lnT', 'a:lnR', 'a:lnB']
const PARTS = { first: 'firstRow', last: 'lastRow', firstCol: 'firstCol', lastCol: 'lastCol', rows: 'bandRow', cols: 'bandCol' }
const STYLED = { whole: 'a:wholeTbl', band1: 'a:band1H', band2: 'a:band2H', col1: 'a:band1V', col2: 'a:band2V', first: 'a:firstRow', last: 'a:lastRow', firstCol: 'a:firstCol', lastCol: 'a:lastCol' }
// PowerPoint's usual style, in each of the theme's colors: files don't
// always say what it is.
const USUAL = { '{5C22544A-7EE6-4342-B048-85BDC9FD1C3A}': 'accent1', '{21E4AEA4-8DFA-4A89-87EB-49C32662AFE0}': 'accent2', '{F5AB1C69-6EDB-4FF4-983F-18BD219EF322}': 'accent3', '{00A15C55-8517-42AA-B614-E9B94910E393}': 'accent4', '{7DF18680-E054-41AD-8BC1-D1AEF772440D}': 'accent5', '{93296810-A885-4BE3-A3E7-6D5BEEA58F35}': 'accent6', '{073A0DAA-6AF3-43AB-8588-CEC1D06C72B9}': 'dk1' }

// styles: the file's own table styles, by name -> their node.
function lookOf (id, styles, theme) {
  const st = styles.get(id)
  const [fg, bg] = [theme.colors[theme.map?.tx1 || 'dk1'] || '#000000', theme.colors[theme.map?.bg1 || 'lt1'] || '#ffffff']
  if (!st) return USUAL[id] ? filled(theme.colors[USUAL[id]] || '#4472c4', fg, bg) : id === TABLE_LOOKS.plain.style || !id ? {} : { whole: { line: fg } }
  const out = {}
  for (const [part, name] of Object.entries(STYLED)) {
    const n = kid(st, name)
    if (!n) continue
    const words = kid(n, 'a:tcTxStyle')
    const cell = kid(n, 'a:tcStyle')
    const line = ['a:insideH', 'a:insideV', 'a:bottom', 'a:left', 'a:top'].map((e) => fillOf(kid(cell, 'a:tcBdr', e, 'a:ln'), theme)).find(Boolean)
    const p = { fill: fillOf(kid(cell, 'a:fill'), theme), color: colorOf(words, theme), bold: attr(words, 'b') === 'on' ? true : null, line }
    for (const k of Object.keys(p)) if (p[k] == null) delete p[k]
    if (Object.keys(p).length) out[part] = p
  }
  return out
}

// d: the deck being read. Returns the element, or null.
export function readTable (d, table, at, ctx, group) {
  const { theme } = ctx
  const pr = kid(table, 'a:tblPr')
  const k = d.geo.k
  const cols = kids(kid(table, 'a:tblGrid'), 'a:gridCol')
  const rows = kids(table, 'a:tr')
  const across = cols.map((c) => num(attr(c, 'w')) * k * (group?.sx || 1))
  const down = rows.map((r) => num(attr(r, 'h')) * k * (group?.sy || 1))
  if (!rows.length || !cols.length || rows.length * cols.length > 5000) return null
  const parts = Object.fromEntries(Object.entries(PARTS).filter(([, n]) => on(attr(pr, n))).map(([p]) => [p, true]))
  const style = kid(pr, 'a:tableStyleId') ? kid(pr, 'a:tableStyleId').kids.map((x) => x.text || '').join('').trim() : ''
  const look = lookOf(style, d.tableStyles, theme)
  const e = { look, parts }
  const ids = { rows: rows.map((_r, i) => `r${i}`), cols: cols.map((_c, i) => `c${i}`) }
  const cells = {}
  const nodes = {}
  const levels = d.levels(null, null, [], ctx, null)
  rows.forEach((r, i) => kids(r, 'a:tc').slice(0, cols.length).forEach((c, j) => {
    const key = keyOf(ids.rows[i], ids.cols[j])
    const tcPr = kid(c, 'a:tcPr')
    const under = cellLook(e, i, j, rows.length, cols.length)
    const base = (n) => ({ ...levels(n), ...(under.color ? { color: under.color } : {}), ...(under.bold ? { bold: true } : {}) })
    const body = kid(c, 'a:txBody')
    const w = d.words(body, base, theme, 1)
    // (Bold if its part of the table is, unless some of its words aren't.)
    const bold = under.bold ? (w.runs.every((t) => t.look.bold) ? null : false) : !w.runs.length && w.lead.bold ? true : null
    if (under.bold && bold == null) for (const t of w.runs) delete t.m.bold
    const edges = EDGES.map((n) => { const ln = kid(tcPr, n); if (!ln) return null; const c = fillOf(ln, theme); return c === undefined ? null : c ? `${Math.max(1, Math.round(num(attr(ln, 'w'), 12700) * k * 10) / 10)}px solid ${c}` : 'none' })
    const [right, below] = [num(attr(c, 'gridSpan'), 1), num(attr(c, 'rowSpan'), 1)]
    const covered = on(attr(c, 'hMerge')) || on(attr(c, 'vMerge'))
    const to = !covered && (right > 1 || below > 1) ? [ids.rows[Math.min(rows.length, i + below) - 1], ids.cols[Math.min(cols.length, j + right) - 1]] : null
    const anchor = attr(tcPr, 'anchor')
    cells[key] = {
      paras: w.paras, size: w.size, color: w.color === (under.color || d.usualColor(ctx)) ? null : w.color, bold,
      align: w.paras[0]?.align || levels(0).align || 'left', valign: anchor === 'ctr' ? 'middle' : anchor === 'b' ? 'bottom' : 'top',
      fill: fillOf(tcPr, theme) === null ? 'none' : fillOf(tcPr, theme) || null, edges: edges.some(Boolean) ? edges : null, to
    }
    nodes[key] = { node: c, body, levels: base, scale: 1, paras: w.paras }
  }))
  const total = (list) => Math.round(list.reduce((a, b) => a + b, 0))
  return {
    type: 'table', ...at, w: total(across) || at.w, h: total(down) || at.h, style: style || null, look, parts,
    grid: { rows: ids.rows.map((id, i) => ({ id, size: Math.max(1, Math.round(down[i] * 100) / 100) })), cols: ids.cols.map((id, i) => ({ id, size: Math.max(1, Math.round(across[i] * 100) / 100) })), cells },
    node: { table, tableNodes: { rows, cols, cells: nodes, ids } }
  }
}

// A line's real length on the slide: its share of the whole.
const lengths = (g, kind, whole) => {
  const list = g[kind].map((id) => g.about(id).size || 20)
  const total = list.reduce((a, b) => a + b, 0) || 1
  return new Map(g[kind].map((id, i) => [id, list[i] / total * whole]))
}

const effective = (e, g, r, c, cell) => {
  const under = cellLook(e, g.rows.indexOf(r), g.cols.indexOf(c), g.rows.length, g.cols.length)
  return { ...cell, color: cell?.color || under.color || null, bold: cell?.bold ?? under.bold ?? false }
}

// The changes to a table's XML. save: the slide saver (save.js).
export function saveTable (save, s, f, was, is) {
  const { table, tableNodes: src } = f.node
  const [a, b] = [readGrid(was.grid), readGrid(is.grid)]
  const k = save.k.k
  const g = f.node.group || { sx: 1, sy: 1 }
  const edits = []
  const same = (x, y) => x.length === y.length && x.every((v, i) => v === y[i])
  const lines = same(a.rows, b.rows) && same(a.cols, b.cols)
  const spans = [a, b].map(spansOf)
  const spanKey = (x) => JSON.stringify([[...x.from], [...x.covered.keys()]])
  const merged = lines && spanKey(spans[0]) === spanKey(spans[1])

  // How it's dressed.
  const pr = kid(table, 'a:tblPr')
  const [p0, p1] = [was.parts || {}, is.parts || {}]
  if (was.style !== is.style) uses(save, is.style)
  if (JSON.stringify(p0) !== JSON.stringify(p1) || was.style !== is.style) {
    const open = withAttrs(pr ? openTag(pr) : '<a:tblPr>', Object.fromEntries(Object.entries(PARTS).filter(([p]) => Boolean(p0[p]) !== Boolean(p1[p])).map(([p, n]) => [n, p1[p] ? 1 : null])))
    const rest = was.style === is.style ? innerOf(pr || { src: '', from: 0, to: 0 }) : kids(pr).filter((n) => n.name !== 'a:tableStyleId' && n.name !== 'a:tableStyle').map(xmlOf).join('').replace(/(<a:extLst\b|$)/, (x) => `${is.style ? `<a:tableStyleId>${esc(is.style)}</a:tableStyleId>` : ''}${x}`)
    edits.push(pr ? { from: pr.start, to: pr.end, text: `${open}${rest}</a:tblPr>` } : { from: table.from, to: table.from, text: `${open}${rest}</a:tblPr>` })
  }

  const [wide0, wide1, tall0, tall1] = [lengths(a, 'cols', was.w), lengths(b, 'cols', is.w), lengths(a, 'rows', was.h), lengths(b, 'rows', is.h)]
  // (A length the file has, by as much as it's changed here.)
  const emu = (old, x0, x1, by) => (old != null && Math.abs(x1 - x0) < 0.01 ? old : old && x0 ? Math.round(old * x1 / x0) : Math.round(x1 / k / by))
  const colNode = new Map(src.ids.cols.map((id, i) => [id, src.cols[i]]))
  const rowNode = new Map(src.ids.rows.map((id, i) => [id, src.rows[i]]))
  const colXml = (id) => {
    const n = colNode.get(id)
    const w = emu(n ? num(attr(n, 'w')) : null, wide0.get(id), wide1.get(id), g.sx)
    return n ? (w === num(attr(n, 'w')) ? xmlOf(n) : withAttrs(openTag(n), { w }) + innerOf(n) + '</a:gridCol>') : `<a:gridCol w="${w}"/>`
  }
  const grid = kid(table, 'a:tblGrid')
  const gridXml = `<a:tblGrid>${b.cols.map(colXml).join('')}</a:tblGrid>`
  if (!lines || b.cols.some((id) => colXml(id) !== xmlOf(colNode.get(id)))) edits.push({ from: grid.start, to: grid.end, text: gridXml })

  // Each cell as it should be, or null if it's as it was.
  const cellXml = (r, c, near) => {
    const key = keyOf(r, c)
    const own = src.cells[key]
    const m = own || near
    const now = effective(is, b, r, c, b.cell(r, c) || {})
    const before = m ? a.cell(...(own ? [r, c] : near.at)) || {} : {}
    const tc = m?.node
    const tcPr = kid(tc, 'a:tcPr')
    // (What its place in the table says about it isn't its own to say.)
    const under = cellLook(is, b.rows.indexOf(r), b.cols.indexOf(c), b.rows.length, b.cols.length)
    const old = { ...before, color: before.color || under.color || null, bold: before.bold ?? under.bold ?? false }
    const attrs = {}
    const set = {}
    if ((before.valign || 'top') !== (now.valign || 'top')) attrs.anchor = { top: null, middle: 'ctr', bottom: 'b' }[now.valign || 'top']
    if ((before.fill || null) !== (now.fill || null)) { for (const n of FILLS) set[n] = null; if (now.fill) set[now.fill === 'none' ? 'a:noFill' : 'a:solidFill'] = now.fill === 'none' ? '<a:noFill/>' : save.solid(now.fill) }
    const pr = Object.keys(attrs).length || Object.keys(set).length ? withProps(`${withAttrs(tcPr ? openTag(tcPr) : '<a:tcPr>', attrs)}${tcPr ? innerOf(tcPr) : ''}</a:tcPr>`, 'a:tcPr', TCPR, set) || '<a:tcPr/>' : null
    const words = now.text ? save.cellText(s, m, own, { ...old, valign: 'top' }, { ...now, valign: 'top' }) : null
    if (own && !pr && !words && merged) return null
    const body = words ?? (own?.body ? xmlOf(own.body) : '<a:txBody><a:bodyPr/><a:lstStyle/><a:p/></a:txBody>')
    let open = tc ? openTag(tc) : '<a:tc>'
    if (!own || !merged) {
      const span = spans[1].from.get(key)
      const over = spans[1].covered.get(key)
      const [r0, c0] = over ? over.split(':') : []
      open = withAttrs(open, { gridSpan: span?.cols > 1 ? span.cols : null, rowSpan: span?.rows > 1 ? span.rows : null, hMerge: over && c !== c0 ? 1 : null, vMerge: over && r !== r0 ? 1 : null })
      // (A covered cell also says how far the merged one goes the other way.)
      if (over) { const o = spans[1].from.get(over); if (c === c0 && o.cols > 1) open = withAttrs(open, { gridSpan: o.cols }); if (r === r0 && o.rows > 1) open = withAttrs(open, { rowSpan: o.rows }) }
      if (!own) open = withAttrs(open, { id: null })
    }
    return `${open}${body}${pr ?? (tcPr ? xmlOf(tcPr) : '<a:tcPr/>')}${kids(tc).filter((n) => !['a:txBody', 'a:tcPr'].includes(n.name)).map(xmlOf).join('')}</a:tc>`
  }
  const nearest = (list, id, has) => { const i = list.indexOf(id); for (let d = 1; d < list.length; d++) for (const j of [i - d, i + d]) if (list[j] && has(list[j])) return list[j]; return null }
  const inRow = (r, own) => b.cols.map((c) => {
    const from = own && src.cells[keyOf(r, c)] ? null : own ? [r, nearest(b.cols, c, (x) => src.cells[keyOf(r, x)])] : [nearest(b.rows, r, (x) => rowNode.has(x)), colNode.has(c) ? c : nearest(b.cols, c, (x) => colNode.has(x))]
    const near = from && src.cells[keyOf(...from)] ? { ...src.cells[keyOf(...from)], at: from } : null
    return cellXml(r, c, near) ?? xmlOf(src.cells[keyOf(r, c)].node)
  }).join('')
  const rowOpen = (n, h) => (h === num(attr(n, 'h')) ? openTag(n) : withAttrs(openTag(n), { h }))
  const rows = b.rows.map((r) => {
    const n = rowNode.get(r)
    const h = emu(n ? num(attr(n, 'h')) : null, tall0.get(r), tall1.get(r), g.sy)
    if (n && lines && merged && b.cols.every((c) => src.cells[keyOf(r, c)] || !b.cell(r, c))) {
      for (const c of b.cols) { const own = src.cells[keyOf(r, c)]; const text = own && cellXml(r, c, null); if (text != null) edits.push({ from: own.node.start, to: own.node.end, text }) }
      if (h !== num(attr(n, 'h'))) edits.push({ from: n.start, to: n.from, text: rowOpen(n, h) })
      return null
    }
    const like = n || rowNode.get(nearest(b.rows, r, (x) => rowNode.has(x)))
    const text = `${like ? withAttrs(openTag(like), { h }) : `<a:tr h="${h}">`}${inRow(r, Boolean(n))}${kids(n).filter((x) => x.name !== 'a:tc').map(xmlOf).join('')}</a:tr>`
    if (n && lines) { edits.push({ from: n.start, to: n.end, text }); return null }
    return text
  })
  if (!lines) {
    // (Written as one piece, with the rows that are the same as they were.)
    const all = rows.map((x, i) => x ?? xmlOf(rowNode.get(b.rows[i]))).join('')
    const [first, last] = [src.rows[0], src.rows.at(-1)]
    edits.push({ from: first.start, to: last.end, text: all })
  }
  return edits
}

const ours = new Set([...Object.keys(USUAL), ...Object.values(TABLE_LOOKS).map((l) => l.style)])
const uses = (save, style) => { if (ours.has(style)) (save.tableStyles ||= new Set()).add(style) }

// What a new table's style is, for files that don't say (PowerPoint knows
// its own by name; other apps don't).
export async function defineStyles (save) {
  const { pkg, d } = save
  const missing = [...(save.tableStyles || [])].filter((id) => !d.tableStyles.has(id))
  if (!missing.length) return
  const scheme = (c, more = '') => `<a:schemeClr val="${c}">${more}</a:schemeClr>`
  const line = (n, w, c) => `<a:${n}><a:ln w="${w}" cmpd="sng"><a:solidFill>${scheme(c)}</a:solidFill></a:ln></a:${n}>`
  const box = (c) => `<a:tcBdr>${['left', 'right', 'top', 'bottom', 'insideH', 'insideV'].map((n) => line(n, 12700, c)).join('')}</a:tcBdr>`
  const words = (c, b) => `<a:tcTxStyle${b ? ' b="on"' : ''}><a:fontRef idx="minor"><a:prstClr val="black"/></a:fontRef>${scheme(c)}</a:tcTxStyle>`
  const filling = (c, tint) => `<a:fill><a:solidFill>${scheme(c, tint ? `<a:tint val="${tint}"/>` : '')}</a:solidFill></a:fill>`
  const define = (id) => {
    const accent = USUAL[id]
    const name = accent ? `Medium Style 2${accent === 'dk1' ? '' : ` - Accent ${accent.slice(-1)}`}` : id === TABLE_LOOKS.plain.style ? 'No Style, No Grid' : 'No Style, Table Grid'
    const part = (n) => `<a:${n}>${words('lt1', true)}<a:tcStyle><a:tcBdr/>${filling(accent)}</a:tcStyle></a:${n}>`
    const band = (n) => `<a:${n}><a:tcStyle><a:tcBdr/>${filling(accent, 40000)}</a:tcStyle></a:${n}>`
    const whole = accent ? `${words('dk1')}<a:tcStyle>${box('lt1')}${filling(accent, 20000)}</a:tcStyle>` : `${words('tx1')}<a:tcStyle>${name.endsWith('Table Grid') ? box('tx1') : '<a:tcBdr/>'}<a:fill><a:noFill/></a:fill></a:tcStyle>`
    return `<a:tblStyle styleId="${id}" styleName="${name}"><a:wholeTbl>${whole}</a:wholeTbl>${accent ? ['band1H', 'band1V'].map(band).join('') + ['lastCol', 'firstCol', 'lastRow', 'firstRow'].map(part).join('') : ''}</a:tblStyle>`
  }
  const text = missing.map(define).join('')
  const path = [...d.rels.values()].find((r) => r.type === 'tableStyles')?.target
  const xml = path && await pkg.text(path)
  if (xml) { pkg.set(path, /<\/a:tblStyleLst>/.test(xml) ? xml.replace('</a:tblStyleLst>', () => `${text}</a:tblStyleLst>`) : xml.replace(/<a:tblStyleLst\b([^>]*)\/>/, (_all, at) => `<a:tblStyleLst${at}>${text}</a:tblStyleLst>`)); return }
  const made = 'ppt/tableStyles.xml'
  pkg.setXml(made, `<a:tblStyleLst xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" def="${TABLE_LOOKS.heading.style}">${text}</a:tblStyleLst>`)
  await pkg.declare(made, 'application/vnd.openxmlformats-officedocument.presentationml.tableStyles+xml')
  await pkg.relate(pkg.main, 'tableStyles', save.near(pkg.main, made))
}

// A new table.
export function tableXml (save, s, id, e, name) {
  const g = readGrid(e.grid)
  const { k, ox, oy } = save.k
  const [wide, tall] = [lengths(g, 'cols', e.w), lengths(g, 'rows', e.h)]
  const spans = spansOf(g)
  const emu = (px) => Math.round(px / k)
  const cell = (r, c) => {
    const key = keyOf(r, c)
    const x = effective(e, g, r, c, g.cell(r, c) || {})
    const own = g.cell(r, c) || {}
    const span = spans.from.get(key)
    const over = spans.covered.get(key)?.split(':')
    const o = over && spans.from.get(over.join(':'))
    const tag = withAttrs('<a:tc>', { gridSpan: span?.cols > 1 ? span.cols : o?.cols > 1 && c === over[1] ? o.cols : null, rowSpan: span?.rows > 1 ? span.rows : o?.rows > 1 && r === over[0] ? o.rows : null, hMerge: over && c !== over[1] ? 1 : null, vMerge: over && r !== over[0] ? 1 : null })
    const body = own.text ? save.cellText(s, null, null, null, x) : '<a:txBody><a:bodyPr/><a:lstStyle/><a:p/></a:txBody>'
    const lines = own.edges ? ['a:lnL', 'a:lnR', 'a:lnT', 'a:lnB'].map((n) => { const m = /^([\d.]+)px solid (#\w{6})$/.exec(own.edges[EDGES.indexOf(n)] || ''); return own.edges[EDGES.indexOf(n)] === 'none' ? `<${n} w="0"><a:noFill/></${n}>` : m ? `<${n} w="${emu(Number(m[1]))}">${save.solid(m[2])}</${n}>` : '' }).join('') : ''
    return `${tag}${body}${withAttrs('<a:tcPr>', { anchor: { middle: 'ctr', bottom: 'b' }[own.valign] || null })}${lines}${own.fill === 'none' ? '<a:noFill/>' : own.fill ? save.solid(own.fill) : ''}</a:tcPr></a:tc>`
  }
  const parts = Object.entries(PARTS).filter(([p]) => e.parts?.[p]).map(([, n]) => ` ${n}="1"`).join('')
  uses(save, e.style)
  return `<p:graphicFrame><p:nvGraphicFramePr>${name}/><p:cNvGraphicFramePr><a:graphicFrameLocks noGrp="1"/></p:cNvGraphicFramePr><p:nvPr/></p:nvGraphicFramePr><p:xfrm><a:off x="${Math.round((e.x - ox) / k)}" y="${Math.round((e.y - oy) / k)}"/><a:ext cx="${emu(e.w)}" cy="${emu(e.h)}"/></p:xfrm><a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/table"><a:tbl><a:tblPr${parts}>${e.style ? `<a:tableStyleId>${esc(e.style)}</a:tableStyleId>` : ''}</a:tblPr><a:tblGrid>${g.cols.map((c) => `<a:gridCol w="${emu(wide.get(c))}"/>`).join('')}</a:tblGrid>${g.rows.map((r) => `<a:tr h="${emu(tall.get(r))}">${g.cols.map((c) => cell(r, c)).join('')}</a:tr>`).join('')}</a:tbl></a:graphicData></a:graphic></p:graphicFrame>`
}
