// Tables in an OpenDocument presentation: what each cell says and looks
// like, and putting changed ones back.

import { kids, kid, attr, xmlOf, openTag, withAttrs, toPx, fromPx, esc } from '@commonplace/formats/odf'
import { keyOf, readGrid, spansOf, cellLook } from '../grid.js'
import { readText } from '../text.js'

const GRAPHIC = 'style:graphic-properties'
const LO = 'loext:graphic-properties' // (what LibreOffice calls them in a cell)
const CELL = 'style:table-cell-properties'
const TEXT = 'style:text-properties'
const PARA = 'style:paragraph-properties'
const PARTS = { first: 'first-row', last: 'last-row', firstCol: 'first-column', lastCol: 'last-column', rows: 'banding-rows', cols: 'banding-columns' }
const STYLED = { whole: 'body', band1: 'odd-rows', band2: 'even-rows', col1: 'odd-columns', col2: 'even-columns', first: 'first-row', last: 'last-row', firstCol: 'first-column', lastCol: 'last-column' }
const EDGES = ['left', 'top', 'right', 'bottom']
const hex = (v) => (/^#[0-9a-f]{6}$/i.test(v || '') ? v.toLowerCase() : null)
const times = (n, kind) => Math.max(1, Math.min(1000, Number(attr(n, `table:number-${kind}-repeated`)) || 1))
const spread = (list, kind) => list.flatMap((n) => new Array(times(n, kind)).fill(n))
// Rows and columns can be in groups (a heading's).
const inside = (n, name) => kids(n).flatMap((k) => (k.name === name ? [k] : /^table:table-(header-|)(rows|columns|row-group|column-group)$/.test(k.name) ? inside(k, name) : []))

function dressed (d, style) {
  const v = (group, p) => d.styles.value('table-cell', style, group, p) ?? (group === GRAPHIC ? d.styles.value('table-cell', style, LO, p) : null)
  const fill = v(GRAPHIC, 'draw:fill')
  const back = hex(v(CELL, 'fo:background-color'))
  const all = v(PARA, 'fo:border') || v(CELL, 'fo:border')
  return {
    fill: fill === 'none' ? 'none' : (fill && (d.fill('table-cell', style, GRAPHIC) || d.fill('table-cell', style, LO))) || back || null,
    edges: EDGES.map((e) => { const m = /^([\d.]+(?:cm|mm|in|pt|px))\s+(\w+)\s+(#\w{6})$/.exec(v(PARA, `fo:border-${e}`) || v(CELL, `fo:border-${e}`) || all || ''); return !m || m[2] === 'none' ? (/none/.test(v(PARA, `fo:border-${e}`) || all || '') ? 'none' : null) : `${Math.max(1, Math.round(toPx(m[1]) * d.geo.k * 10) / 10)}px solid ${m[3].toLowerCase()}` }),
    valign: { middle: 'middle', bottom: 'bottom' }[v(GRAPHIC, 'draw:textarea-vertical-align') || v(CELL, 'style:vertical-align')] || 'top'
  }
}

export function readTable (d, frame, table, at) {
  const k = d.geo.k
  const cols = spread(inside(table, 'table:table-column'), 'columns')
  const rows = spread(inside(table, 'table:table-row'), 'rows')
  if (!rows.length || !cols.length || rows.length * cols.length > 5000) return null
  const long = (n, family, prop) => toPx(d.styles.value(family, attr(n, 'table:style-name'), `style:${family}-properties`, prop)) * k || 0
  const across = cols.map((c) => long(c, 'table-column', 'style:column-width'))
  const down = rows.map((r) => long(r, 'table-row', 'style:row-height') || long(r, 'table-row', 'style:min-row-height'))
  const parts = Object.fromEntries(Object.entries(PARTS).filter(([, n]) => attr(table, `table:use-${n}-styles`) === 'true').map(([p]) => [p, true]))
  const template = d.templates.get(attr(table, 'table:template-name'))
  const look = {}
  const styleOf = {}
  for (const [part, n] of Object.entries(STYLED)) {
    const style = attr(kid(template, `table:${n}`), 'table:style-name')
    if (!style) continue
    styleOf[part] = style
    const x = dressed(d, style)
    const r = d.base('table-cell', style)
    look[part] = { ...(x.fill ? { fill: x.fill } : {}), ...(r.color ? { color: `#${r.color.toLowerCase()}` } : {}), ...(r.bold ? { bold: true } : {}) }
  }
  const e = { look, parts }
  const ids = { rows: rows.map((_r, i) => `r${i}`), cols: cols.map((_c, i) => `c${i}`) }
  const cells = {}
  const nodes = {}
  rows.forEach((r, i) => spread(kids(r).filter((c) => /-cell$/.test(c.name)), 'columns').slice(0, cols.length).forEach((c, j) => {
    const key = keyOf(ids.rows[i], ids.cols[j])
    // (Its own style, its row's or its column's; then the table's for that place.)
    const own = attr(c, 'table:style-name') || attr(r, 'table:default-cell-style-name') || attr(cols[j], 'table:default-cell-style-name')
    const style = own || cellLook({ look: Object.fromEntries(Object.entries(styleOf).map(([p, s]) => [p, { s }])), parts }, i, j, rows.length, cols.length).s || (d.styles.get('table-cell', 'default') ? 'default' : null)
    const under = cellLook(e, i, j, rows.length, cols.length)
    const src = { family: 'table-cell', style, r: d.base('table-cell', style), role: null, cls: null, text: null }
    const w = d.words(d.paragraphs(c, src), src, null)
    const x = dressed(d, style)
    const covered = c.name === 'table:covered-table-cell'
    const [right, below] = [Number(attr(c, 'table:number-columns-spanned')) || 1, Number(attr(c, 'table:number-rows-spanned')) || 1]
    const bold = w.runs.length ? (under.bold ? (w.runs.every((t) => t.look.bold) ? null : false) : null) : w.lead.bold ? (under.bold ? null : true) : under.bold ? false : null
    if (under.bold && bold == null) for (const t of w.runs) delete t.m.bold
    cells[key] = {
      paras: w.paras, size: w.size, color: w.color === (under.color || '#000000') ? null : w.color || (under.color ? '#000000' : null), bold,
      align: w.paras[0]?.align || d.para(src, null, -1).align || 'left', valign: x.valign, fill: x.fill === (under.fill || null) ? null : x.fill,
      edges: x.edges.some(Boolean) ? x.edges : null,
      to: !covered && (right > 1 || below > 1) ? [ids.rows[Math.min(rows.length, i + below) - 1], ids.cols[Math.min(cols.length, j + right) - 1]] : null
    }
    nodes[key] = { node: c, style, src, holder: c, paras: w.paras, many: times(c, 'columns') > 1 }
  }))
  const total = (list) => Math.round(list.reduce((a, b) => a + b, 0))
  return {
    type: 'table', ...at, w: total(across) || at.w, h: Math.max(total(down), 1) > 1 ? total(down) : at.h, look, parts,
    grid: { rows: ids.rows.map((id, i) => ({ id, size: Math.max(1, Math.round(down[i] * 100) / 100) })), cols: ids.cols.map((id, i) => ({ id, size: Math.max(1, Math.round(across[i] * 100) / 100) })), cells },
    node: { table, tableNodes: { rows, cols, cells: nodes, ids } }
  }
}

const lengths = (g, kind, whole) => {
  const list = g[kind].map((id) => g.about(id).size || 20)
  const total = list.reduce((a, b) => a + b, 0) || 1
  return new Map(g[kind].map((id, i) => [id, list[i] / total * whole]))
}
const BORDER = '0.5pt solid '
const partsOf = (p = {}) => Object.fromEntries(Object.entries(PARTS).map(([k, n]) => [`table:use-${n}-styles`, p[k] ? 'true' : null]))
const effective = (e, g, r, c) => {
  const cell = g.cell(r, c) || {}
  const under = cellLook(e, g.rows.indexOf(r), g.cols.indexOf(c), g.rows.length, g.cols.length)
  return { ...cell, color: cell.color || under.color || null, bold: cell.bold ?? under.bold ?? false, fill: cell.fill || under.fill || null, line: under.line || null, edges: cell.edges || null }
}

// What a cell's style should say, for what's different. In the terms LibreOffice
// reads, and for a new cell in the format's own too; old: a file that says
// the first in an older way.
function dress (was, is, old) {
  const graphic = {}
  const para = {}
  if (!was || (was.fill || null) !== is.fill) Object.assign(graphic, is.fill && is.fill !== 'none' ? { 'draw:fill': 'solid', 'draw:fill-color': is.fill } : { 'draw:fill': 'none' })
  if ((was?.valign || 'top') !== (is.valign || 'top')) graphic['draw:textarea-vertical-align'] = is.valign || 'top'
  if ((was?.line || null) !== is.line && !is.edges) for (const e of EDGES) para[`fo:border-${e}`] = is.line ? BORDER + is.line : 'none'
  if (!was && is.edges) is.edges.forEach((x, i) => { const m = /^([\d.]+)px solid (#\w{6})$/.exec(x || ''); if (m) para[`fo:border-${EDGES[i]}`] = `${Math.round(Number(m[1]) * 75) / 100}pt solid ${m[2]}`; else if (x) para[`fo:border-${EDGES[i]}`] = 'none' })
  const plain = {}
  if (!was) {
    if (is.fill && is.fill !== 'none') plain['fo:background-color'] = is.fill
    for (const [k, v] of Object.entries(para)) plain[k] = v
  }
  return { ...(Object.keys(plain).length ? { [CELL]: plain } : {}), ...(Object.keys(graphic).length ? { [old ? GRAPHIC : LO]: graphic } : {}), ...(Object.keys(para).length ? { [PARA]: para } : {}) }
}

// save: the slide saver (save.js). The edits to a table's XML.
export function saveTable (save, f, was, is) {
  const { node, table, tableNodes: src } = f.node
  const [a, b] = [readGrid(was.grid), readGrid(is.grid)]
  const k = save.d.geo.k
  const [wide0, wide1, tall0, tall1] = [lengths(a, 'cols', was.w), lengths(b, 'cols', is.w), lengths(a, 'rows', was.h), lengths(b, 'rows', is.h)]
  const lines = (g) => JSON.stringify([g.rows, g.cols])
  const same = lines(a) === lines(b)
  const spans = spansOf(b)
  const spanKey = (x) => JSON.stringify([[...x.from], [...x.covered.keys()]])
  const merged = same && spanKey(spansOf(a)) === spanKey(spans)
  const line = (family, prop, node, id, x0, x1, name) => {
    const style = node && attr(node, 'table:style-name')
    const plain = node ? withAttrs(openTag(node), { [`table:number-${name}-repeated`]: null }) : `<table:table-${name.slice(0, -1)}>`
    if (node && Math.abs(x1.get(id) - x0.get(id)) < 0.01) return plain
    return withAttrs(plain, { 'table:style-name': save.st.like(family, style, { [`style:${family}-properties`]: { [prop]: fromPx(x1.get(id) / k, 'cm') } }), 'xml:id': null })
  }
  // (A cell with no words still says how they'd look.)
  const sized = (patch, now) => { if (!readText(now.text).some((p) => p.tokens.length)) patch[TEXT] = { 'fo:font-size': `${Math.round((now.size || 18) / save.d.geo.pt * 2) / 2}pt` }; return patch }
  const nearest = (list, id, has) => { const i = list.indexOf(id); for (let d = 1; d < list.length; d++) for (const j of [i - d, i + d]) if (list[j] && has(list[j])) return list[j]; return null }
  const colNode = new Map(src.ids.cols.map((id, i) => [id, src.cols[i]]))
  const rowNode = new Map(src.ids.rows.map((id, i) => [id, src.rows[i]]))
  let changed = !same || JSON.stringify(partsOf(was.parts)) !== JSON.stringify(partsOf(is.parts))
  const cols = b.cols.map((id) => {
    const n = colNode.get(id)
    const x = line('table-column', 'style:column-width', n || colNode.get(nearest(b.cols, id, (c) => colNode.has(c))), id, n ? wide0 : new Map([[id, -1]]), wide1, 'columns')
    if (!n || x !== withAttrs(openTag(n), { 'table:number-columns-repeated': null })) changed = true
    return x.replace(/>$/, '/>')
  }).join('')
  const says = (style) => save.st.chain('table-cell', style).some((n) => kid(n, GRAPHIC))
  const cellXml = (r, c) => {
    const key = keyOf(r, c)
    const own = src.cells[key]
    const now = effective(is, b, r, c)
    const over = spans.covered.has(key)
    const span = spans.from.get(key)
    if (own) {
      const before = effective(was, a, r, c)
      const patch = dress(before, now, says(own.style))
      const words = !now.text ? null : save.text({ paras: own.paras, node: { ...own } }, { ...before, text: before.text }, now)
      if (words != null) sized(patch, now)
      if (merged && !Object.keys(patch).length && words == null) return own.many ? `${withAttrs(openTag(own.node), { 'table:number-columns-repeated': null })}${own.node.src.slice(own.node.from, own.node.to)}</${own.node.name}>` : xmlOf(own.node)
      changed = true
      const name = over ? 'table:covered-table-cell' : 'table:table-cell'
      const open = withAttrs(openTag(own.node).replace(/^<[\w:-]+/, `<${name}`), { 'table:number-columns-repeated': null, 'table:number-columns-spanned': span?.cols > 1 ? span.cols : null, 'table:number-rows-spanned': span?.rows > 1 ? span.rows : null, ...(Object.keys(patch).length ? { 'table:style-name': save.st.like('table-cell', own.style, patch) } : {}) })
      return `${open}${words ?? own.node.src.slice(own.node.from, own.node.to)}</${name}>`
    }
    changed = true
    const at = [rowNode.has(r) ? r : nearest(b.rows, r, (x) => rowNode.has(x)), colNode.has(c) ? c : nearest(b.cols, c, (x) => colNode.has(x))]
    const near = src.cells[keyOf(...at)] || null
    const patch = sized(dress(null, now, near && says(near.style)), now)
    const style = save.st.like('table-cell', near?.style || null, patch)
    return newCell(save, now, style, over, span)
  }
  const rows = b.rows.map((id) => {
    const n = rowNode.get(id)
    const open = line('table-row', 'style:row-height', n || rowNode.get(nearest(b.rows, id, (r) => rowNode.has(r))), id, n ? tall0 : new Map([[id, -1]]), tall1, 'rows')
    if (!n || open !== withAttrs(openTag(n), { 'table:number-rows-repeated': null })) changed = true
    return `${open}${b.cols.map((c) => cellXml(id, c)).join('')}</table:table-row>`
  }).join('')
  if (!changed) return []
  const rest = kids(table).filter((n) => !/^table:table-(column|row|header|rows|columns)/.test(n.name)).map(xmlOf).join('')
  const edits = [{ from: table.start, to: table.end, text: `${withAttrs(openTag(table), partsOf(is.parts))}${rest}${cols}${rows}</table:table>` }]
  // (A picture of how it was.)
  for (const i of kids(node, 'draw:image')) edits.push({ from: i.start, to: i.end, text: '' })
  return edits
}

function newCell (save, now, style, over, span) {
  const src = { family: 'table-cell', style, r: save.d.base('table-cell', style), role: null, cls: null, text: null }
  const next = readText(now.text)
  const words = next.length ? save.paras(next, [], src, { was: now, is: now, redo: true, aligned: true }) : '<text:p/>'
  const name = over ? 'table:covered-table-cell' : 'table:table-cell'
  return `${withAttrs(`<${name}>`, { 'table:style-name': style, 'table:number-columns-spanned': span?.cols > 1 ? span.cols : null, 'table:number-rows-spanned': span?.rows > 1 ? span.rows : null })}${words}</${name}>`
}

// A new table, in a frame.
export function tableXml (save, e, where) {
  const g = readGrid(e.grid)
  const { k, pt } = save.d.geo
  const [wide, tall] = [lengths(g, 'cols', e.w), lengths(g, 'rows', e.h)]
  const spans = spansOf(g)
  const style = (family, prop, px) => save.st.like(family, null, { [`style:${family}-properties`]: { [prop]: fromPx(px / k, 'cm') } })
  const cell = (r, c) => {
    const now = effective(e, g, r, c)
    const { [LO]: graphic, ...rest } = dress(null, now)
    const patch = { [LO]: { ...graphic, 'fo:padding-top': '0.05in', 'fo:padding-bottom': '0.05in', 'fo:padding-left': '0.1in', 'fo:padding-right': '0.1in' }, ...rest, [TEXT]: { 'fo:font-size': `${Math.round((now.size || 18) / pt * 2) / 2}pt`, 'fo:color': now.color || null, 'fo:font-weight': now.bold ? 'bold' : null } }
    return newCell(save, now, save.st.like('table-cell', null, patch), spans.covered.has(keyOf(r, c)), spans.from.get(keyOf(r, c)))
  }
  return `<draw:frame draw:layer="layout" ${where}><table:table${Object.entries(partsOf(e.parts)).filter(([, v]) => v).map(([n, v]) => ` ${n}="${esc(v)}"`).join('')}>${g.cols.map((c) => `<table:table-column table:style-name="${style('table-column', 'style:column-width', wide.get(c))}"/>`).join('')}${g.rows.map((r) => `<table:table-row table:style-name="${style('table-row', 'style:row-height', tall.get(r))}">${g.cols.map((c) => cell(r, c)).join('')}</table:table-row>`).join('')}</table:table></draw:frame>`
}
