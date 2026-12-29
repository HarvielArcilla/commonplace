// Charts in an OpenDocument presentation. A chart is a document of its own
// inside the file, with its numbers in a table: a column of labels, then one
// for each series.

import { kids, kid, attr, xmlOf, openTag, withAttrs, splice, esc, parseXml, findAll, readText, writeText, ODF_NS } from '@commonplace/formats/odf'
import { colorAt, PALETTE, isRound } from '@commonplace/sheets/chart-draw'
import { colIndex, colName } from '@commonplace/sheets/formula'
import { keyOf, readGrid } from '../grid.js'

const KINDS = { 'chart:bar': 'column', 'chart:line': 'line', 'chart:area': 'area', 'chart:circle': 'pie', 'chart:ring': 'ring' }
const CLASS = { column: 'chart:bar', bar: 'chart:bar', line: 'chart:line', area: 'chart:area', pie: 'chart:circle', ring: 'chart:ring' }
const seriesClass = (kind, line) => (line ? 'chart:line' : kind === 'ring' ? 'chart:circle' : CLASS[kind])
const PROPS = 'style:chart-properties'
const GRAPHIC = 'style:graphic-properties'
const TYPE = 'application/vnd.oasis.opendocument.chart'
const hex = (v) => (/^#[0-9a-f]{6}$/i.test(v || '') ? v.toLowerCase() : null)
const usual = (i) => colorAt(PALETTE.light, i)
const rowsIn = (n) => kids(n).flatMap((k) => (k.name === 'table:table-row' ? [k] : /rows$/.test(k.name) ? rowsIn(k) : []))
const spread = (list) => list.flatMap((n) => new Array(Math.min(1000, Number(attr(n, 'table:number-columns-repeated')) || 1)).fill(n))
// "local-table.$B$2:.$B$5" -> its column and rows
const placeOf = (ref) => { const m = /^(?:[^.]*)\.\$?([A-Z]+)\$?(\d+)(?::[^.]*\.\$?([A-Z]+)\$?(\d+))?$/.exec(ref || ''); return m ? { c: colIndex(m[1]), c1: m[3] ? colIndex(m[3]) : colIndex(m[1]), r0: Number(m[2]) - 1, r1: Number(m[4] || m[2]) - 1 } : null }

function parts (xml) {
  const root = parseXml(xml)
  const chart = findAll(root, 'chart:chart')[0]
  const plot = kid(chart, 'chart:plot-area')
  let kind = KINDS[attr(chart, 'chart:class')]
  if (!plot || !kind) return null
  const styles = new Map(findAll(root, 'style:style').map((s) => [attr(s, 'style:name'), s]))
  const prop = (n, group, p) => attr(kid(styles.get(attr(n, 'chart:style-name')), group), p)
  if (kind === 'column' && prop(plot, PROPS, 'chart:vertical') === 'true') kind = 'bar'
  const nodes = kids(plot, 'chart:series')
  const classes = nodes.map((n) => { const k = KINDS[attr(n, 'chart:class') || attr(chart, 'chart:class')]; return kind === 'ring' && k === 'pie' ? 'ring' : k })
  if (!nodes.length || classes.some((k) => k !== kind && !(kind === 'bar' && k === 'column') && !(kind === 'column' && k === 'line'))) return null
  const x = kids(plot, 'chart:axis').find((a) => attr(a, 'chart:dimension') === 'x')
  const cat = kid(x, 'chart:categories')
  const table = kid(chart, 'table:table')
  const grid = rowsIn(table).map((r) => spread(kids(r).filter((c) => /-cell$/.test(c.name))))
  const labels = cat && placeOf(attr(cat, 'table:cell-range-address'))
  const series = nodes.map((node, i) => ({ node, line: classes[i] === 'line' && kind !== 'line', second: attr(node, 'chart:attached-axis') === 'secondary-y', val: placeOf(attr(node, 'chart:values-cell-range-address')), name: placeOf(attr(node, 'chart:label-cell-address')) }))
  if (series.some((s) => !s.val || s.val.c !== s.val.c1 || s.val.r0 !== series[0].val.r0) || kids(nodes[0], 'chart:domain').length) return null
  const from = series[0].val.r0
  const count = Math.max(...series.map((s) => s.val.r1 - s.val.r0 + 1))
  if (count < 1 || count > 1000) return null
  const at = (r, c) => { const n = grid[r]?.[c]; return n ? { text: kids(n, 'text:p').map(readText).join('\n'), value: attr(n, 'office:value-type') === 'string' ? null : attr(n, 'office:value') } : null }
  return { root, chart, plot, kind, styles, prop, series, x, cat, labels, table, from, count, at, stack: prop(plot, PROPS, 'chart:percentage') === 'true' ? 'full' : prop(plot, PROPS, 'chart:stacked') === 'true' ? 'stack' : null, up: kind === 'bar' && prop(x, PROPS, 'chart:reverse-direction') !== 'true' }
}

const pointsOf = (s) => kids(s.node, 'chart:data-point').flatMap((n) => new Array(Math.min(1000, Number(attr(n, 'chart:repeated')) || 1)).fill(n))

// xml: the chart's own content.xml.
export function readChart (xml, at, name) {
  const p = parts(xml)
  if (!p) return null
  const round = isRound(p.kind)
  const cells = {}
  const rows = [{ id: 'names' }]
  const points = round ? pointsOf(p.series[0]) : []
  for (let i = 0; i < p.count; i++) {
    rows.push({ id: `r${i}`, ...(round ? { color: hex(p.prop(points[i], GRAPHIC, 'draw:fill-color')) || usual(i) } : {}) })
    const label = p.labels ? Array.from({ length: p.labels.c1 - p.labels.c + 1 }, (_x, j) => p.at(p.from + i, p.labels.c + j)?.text).filter(Boolean).join(' ') : String(i + 1)
    if (label) cells[keyOf(`r${i}`, 'labels')] = label
  }
  const cols = [{ id: 'labels' }]
  p.series.forEach((s, i) => {
    const line = s.line || p.kind === 'line'
    cols.push({ id: `s${i}`, ...(round ? {} : { color: hex(p.prop(s.node, GRAPHIC, line ? 'svg:stroke-color' : 'draw:fill-color')) || usual(i) }), ...(s.line ? { line: true } : {}), ...(s.second ? { second: true } : {}) })
    const said = s.name && p.at(s.name.r0, s.name.c)?.text
    if (said) cells[keyOf('names', `s${i}`)] = said
    for (let j = 0; j < p.count; j++) { const v = p.at(p.from + j, s.val.c)?.value; if (v != null && Number.isFinite(Number(v))) cells[keyOf(`r${j}`, `s${i}`)] = Number(v) }
  })
  const title = kid(p.chart, 'chart:title')
  const fill = p.prop(p.chart, GRAPHIC, 'draw:fill')
  return {
    type: 'chart', ...at, kind: p.kind, stack: p.stack, up: p.up || null, title: title ? kids(title, 'text:p').map(readText).join(' ') || null : null,
    legend: Boolean(kid(p.chart, 'chart:legend')) || null, fill: fill === 'solid' ? hex(p.prop(p.chart, GRAPHIC, 'draw:fill-color')) : null,
    grid: { rows, cols, cells }, node: { chart: name }
  }
}

// ---- writing ------------------------------------------------------------------------------

const cellXml = (v) => (typeof v === 'number' ? `<table:table-cell office:value-type="float" office:value="${v}"><text:p>${v}</text:p></table:table-cell>` : `<table:table-cell office:value-type="string"><text:p>${writeText(v ?? '')}</text:p></table:table-cell>`)
const EMPTY = '<table:table-cell><text:p/></table:table-cell>'
function tableOf (g) {
  const row = (r) => `<table:table-row>${g.cols.map((c, j) => { const v = g.cell(r, c); return v == null && j ? EMPTY : cellXml(v) }).join('')}</table:table-row>`
  const n = g.cols.length - 1
  return `<table:table table:name="local-table"><table:table-header-columns><table:table-column/></table:table-header-columns><table:table-columns><table:table-column${n > 1 ? ` table:number-columns-repeated="${n}"` : ''}/></table:table-columns><table:table-header-rows>${row(g.rows[0])}</table:table-header-rows><table:table-rows>${g.rows.slice(1).map(row).join('')}</table:table-rows></table:table>`
}
const refs = (i, count) => ({ 'chart:values-cell-range-address': `local-table.$${colName(i)}$2:.$${colName(i)}$${count + 1}`, 'chart:label-cell-address': `local-table.$${colName(i)}$1` })
const styleXml = (name, props) => `<style:style style:name="${name}" style:family="chart">${Object.entries(props).map(([group, set]) => withAttrs(`<${group}/>`, set)).join('')}</style:style>`
const lookOf = (line, color) => ({ [GRAPHIC]: line ? { 'draw:stroke': 'solid', 'svg:stroke-width': '0.08cm', 'svg:stroke-color': color } : { 'draw:stroke': 'none', 'draw:fill': 'solid', 'draw:fill-color': color } })
const plotLook = (kind, stack) => ({ 'chart:vertical': kind === 'bar' ? 'true' : 'false', 'chart:stacked': stack === 'stack' ? 'true' : 'false', 'chart:percentage': stack === 'full' ? 'true' : 'false', 'chart:overlap': stack ? '100' : '0' })

export function chartXml (e) {
  const g = readGrid(e.grid)
  const count = g.rows.length - 1
  const round = isRound(e.kind)
  const styles = []
  const style = (props) => { styles.push(styleXml(`ch${styles.length + 1}`, props)); return `ch${styles.length}` }
  const words = { 'fo:font-size': '12pt', ...(e.ink ? { 'fo:color': e.ink } : {}) }
  const whole = style({ [GRAPHIC]: { 'draw:stroke': 'none', 'draw:fill': 'none' }, 'style:text-properties': words })
  const plot = style({ [PROPS]: { ...plotLook(e.kind, e.stack), 'chart:auto-position': 'true', 'chart:auto-size': 'true' } })
  const [x, y] = [style({ [PROPS]: { 'chart:display-label': 'true', 'chart:reverse-direction': e.kind === 'bar' && !e.up ? 'true' : 'false' }, 'style:text-properties': words }), style({ [PROPS]: { 'chart:display-label': 'true', 'chart:reverse-direction': round ? 'true' : 'false' }, [GRAPHIC]: { 'draw:stroke': 'none' }, 'style:text-properties': words })]
  const [rule, clear] = [style({ [GRAPHIC]: { 'draw:stroke': 'solid', 'svg:stroke-width': '0.02cm', 'svg:stroke-color': '#e4e6eb' } }), style({ [GRAPHIC]: { 'draw:stroke': 'none', 'draw:fill': 'none' }, 'style:text-properties': words })]
  const cols = g.cols.slice(1)
  const second = cols.some((c) => g.about(c).second)
  const series = cols.map((c, i) => {
    const about = g.about(c)
    const line = e.kind === 'line' || (e.kind === 'column' && about.line)
    const name = style({ [PROPS]: { 'chart:symbol-type': line ? 'automatic' : 'none' }, ...lookOf(line, about.color || usual(i)) })
    const points = round ? g.rows.slice(1).map((r, k) => `<chart:data-point chart:style-name="${style(lookOf(false, g.about(r).color || usual(k)))}"/>`).join('') : `<chart:data-point chart:repeated="${count}"/>`
    return `${withAttrs('<chart:series>', { 'chart:style-name': name, ...refs(i + 1, count), 'chart:class': seriesClass(e.kind, line), 'chart:attached-axis': about.second ? 'secondary-y' : second ? 'primary-y' : null })}${points}</chart:series>`
  }).join('')
  const title = e.title === true ? g.cell(g.rows[0], cols[0]) : e.title
  return `<?xml version="1.0" encoding="UTF-8"?>\n<office:document-content ${ODF_NS} office:version="1.3"><office:automatic-styles>${styles.join('')}</office:automatic-styles><office:body><office:chart><chart:chart chart:class="${CLASS[e.kind]}" chart:style-name="${whole}">${title ? titleXml(title) : ''}${e.legend ? withAttrs(LEGEND, { 'chart:style-name': clear }) : ''}<chart:plot-area chart:style-name="${plot}" chart:data-source-has-labels="both"><chart:axis chart:dimension="x" chart:name="primary-x" chart:style-name="${x}"><chart:categories table:cell-range-address="local-table.$A$2:.$A$${count + 1}"/></chart:axis><chart:axis chart:dimension="y" chart:name="primary-y" chart:style-name="${y}"><chart:grid chart:class="major" chart:style-name="${rule}"/></chart:axis>${second ? `<chart:axis chart:dimension="y" chart:name="secondary-y" chart:style-name="${y}"/>` : ''}${series}<chart:wall chart:style-name="${clear}"/></chart:plot-area>${tableOf(g)}</chart:chart></office:chart></office:body></office:document-content>`
}
const titleXml = (t) => `<chart:title><text:p>${writeText(t)}</text:p></chart:title>`
const LEGEND = '<chart:legend chart:legend-position="bottom" style:legend-expansion="wide"/>'

const free = (odf) => { let n = 1; while (odf.has(`Object ${n}`) || odf.has(`Object ${n}/content.xml`)) n++; return `Object ${n}` }
const frameOf = (name) => `<draw:object xlink:href="./${esc(name)}" xlink:type="simple" xlink:show="embed" xlink:actuate="onLoad"/>`

export async function newChart (save, e, where) {
  const { odf } = save.d
  const name = free(odf)
  await odf.addObject(name, TYPE, chartXml(e))
  return `<draw:frame draw:layer="layout" ${where}>${frameOf(name)}</draw:frame>`
}

// The edits to the slide's XML for a chart that's changed, or that's on a
// copy of a slide (which needs one of its own). The chart itself is changed
// where it is.
export async function saveChart (save, f, was, is, copying) {
  const { odf } = save.d
  const name = f.node.chart
  const path = `${name}/content.xml`
  save.charts ||= new Map() // a chart's path -> as it was in the file
  if (!save.charts.has(path)) save.charts.set(path, await odf.text(path))
  const xml = save.charts.get(path)
  const next = changed(xml, was, is)
  if (next === xml && !copying) return []
  const edits = kids(f.node.node, 'draw:image').map((n) => ({ from: n.start, to: n.end, text: '' }))
  if (!copying) { odf.set(path, next); return edits }
  const own = free(odf)
  await odf.addObject(own, TYPE, next)
  const styles = await odf.text(`${name}/styles.xml`)
  if (styles) { odf.set(`${own}/styles.xml`, styles); await odf.list([[`${own}/styles.xml`, 'text/xml']]) }
  const object = kid(f.node.node, 'draw:object')
  return [{ from: object.start, to: object.end, text: frameOf(own) }, ...(next === xml ? [] : edits)]
}

function changed (xml, was, is) {
  const [a, b] = [readGrid(was.grid), readGrid(is.grid)]
  const all = (g) => JSON.stringify([g.rows, g.cols, g.rows.map((r) => g.cols.map((c) => g.cell(r, c)))])
  const looks = (g) => JSON.stringify([...g.rows, ...g.cols].map((id) => { const { color, line, second } = g.about(id); return [color, line, second] }))
  const numbers = all(a) !== all(b)
  const told = ['kind', 'stack', 'title', 'legend'].filter((k) => (was[k] || null) !== (is[k] || null))
  if (!numbers && !told.length && looks(a) === looks(b)) return xml
  const p = parts(xml)
  const edits = []
  const styles = []
  // A style like another but for some of what it says.
  const restyle = (n, sets) => {
    const old = p.styles.get(attr(n, 'chart:style-name'))
    let i = 1
    while (p.styles.has(`cp${i}`)) i++
    const name = `cp${i}`
    let out = old ? `${withAttrs(openTag(old), { 'style:name': name })}${old.src.slice(old.from, old.to)}</style:style>` : `<style:style style:name="${name}" style:family="chart"></style:style>`
    for (const [group, set] of Object.entries(sets)) {
      const node = parseXml(out)
      const have = kid(node, group)
      out = have ? splice(out, [{ from: have.start, to: have.empty ? have.end : have.from, text: withAttrs(out.slice(have.start, have.empty ? have.end : have.from), set) }]) : splice(out, [{ from: group === PROPS ? node.from : (kid(node, PROPS)?.end ?? node.from), to: group === PROPS ? node.from : (kid(node, PROPS)?.end ?? node.from), text: withAttrs(`<${group}/>`, set) }])
    }
    p.styles.set(name, parseXml(out))
    styles.push(out)
    return name
  }
  const count = b.rows.length - 1
  const lines = a.rows.join() !== b.rows.join()
  const round = isRound(is.kind)
  if (numbers) {
    edits.push({ from: p.table.start, to: p.table.end, text: tableOf(b) })
    if (p.cat) edits.push({ from: p.cat.start, to: p.cat.end, text: withAttrs(xmlOf(p.cat), { 'table:cell-range-address': `local-table.$A$2:.$A$${count + 1}` }) })
    else if (p.x) edits.push(p.x.empty ? { from: p.x.start, to: p.x.end, text: `${openTag(p.x)}<chart:categories table:cell-range-address="local-table.$A$2:.$A$${count + 1}"/></chart:axis>` } : { from: p.x.from, to: p.x.from, text: `<chart:categories table:cell-range-address="local-table.$A$2:.$A$${count + 1}"/>` })
  }
  const kind = (was.kind || null) !== (is.kind || null)
  const list = b.cols.slice(1).map((id, i) => {
    const s = p.series[a.cols.indexOf(id) - 1] || null
    const like = s || p.series.at(-1)
    const [now, before] = [b.about(id), a.about(id)]
    const line = is.kind === 'line' || (is.kind === 'column' && Boolean(now.line))
    const head = {}
    if (numbers) Object.assign(head, refs(i + 1, count))
    if (!s || kind || Boolean(now.line) !== Boolean(before.line)) head['chart:class'] = seriesClass(is.kind, line)
    if (s && Boolean(now.second) !== Boolean(before.second)) head['chart:attached-axis'] = now.second ? 'secondary-y' : 'primary-y'
    if (!round && (!s || kind || now.color !== before.color || Boolean(now.line) !== Boolean(before.line))) head['chart:style-name'] = restyle(like.node, lookOf(line, now.color || usual(i)))
    let inner = like.node.src.slice(like.node.from, like.node.to)
    const slices = round && !i && (kind || b.rows.slice(1).some((r) => a.about(r).color !== b.about(r).color))
    if (!s || lines || kind || slices) {
      const old = s ? pointsOf(s) : []
      const points = round
        ? b.rows.slice(1).map((r, k) => { const n = old[a.rows.indexOf(r) - 1]; const color = b.about(r).color || usual(k); return `<chart:data-point chart:style-name="${n && !kind && a.about(r).color === color && attr(n, 'chart:style-name') ? attr(n, 'chart:style-name') : restyle(n || like.node, lookOf(false, color))}"/>` }).join('')
        : `<chart:data-point chart:repeated="${count}"/>`
      inner = kids(like.node).filter((n) => n.name !== 'chart:data-point' && s).map(xmlOf).join('') + points
    }
    if (s && !Object.keys(head).length && inner === like.node.src.slice(like.node.from, like.node.to)) return xmlOf(s.node)
    return `${withAttrs(openTag(like.node), head)}${inner}</chart:series>`
  })
  const nodes = p.series.map((s) => s.node)
  if (list.join('') !== nodes.map(xmlOf).join('')) nodes.forEach((n, i) => edits.push({ from: n.start, to: n.end, text: i ? '' : list.join('') }))
  const head = {}
  if (kind) head['chart:class'] = CLASS[is.kind]
  if (Object.keys(head).length) edits.push({ from: p.chart.start, to: p.chart.from, text: withAttrs(openTag(p.chart), head) })
  if (kind || told.includes('stack')) edits.push({ from: p.plot.start, to: p.plot.from, text: withAttrs(openTag(p.plot), { 'chart:style-name': restyle(p.plot, { [PROPS]: { ...plotLook(is.kind, is.stack), 'chart:symbol-type': is.kind === 'line' ? 'automatic' : null } }) }) })
  const [title, legend] = [kid(p.chart, 'chart:title'), kid(p.chart, 'chart:legend')]
  if (told.includes('title')) {
    const first = kid(title, 'text:p')
    if (!title) edits.push({ from: p.chart.from, to: p.chart.from, text: titleXml(is.title) })
    else edits.push(!is.title ? { from: title.start, to: title.end, text: '' } : first ? { from: first.start, to: kids(title, 'text:p').at(-1).end, text: `${openTag(first)}${writeText(is.title)}</text:p>` } : { from: title.start, to: title.end, text: titleXml(is.title) })
  }
  if (told.includes('legend')) edits.push(legend ? { from: legend.start, to: legend.end, text: '' } : { from: p.plot.start, to: p.plot.start, text: LEGEND })
  if (styles.length) { const auto = findAll(p.root, 'office:automatic-styles')[0]; if (auto && !auto.empty) edits.push({ from: auto.to, to: auto.to, text: styles.join('') }); else { const body = findAll(p.root, 'office:body')[0]; edits.push({ from: auto?.start ?? body.start, to: auto?.end ?? body.start, text: `<office:automatic-styles>${styles.join('')}</office:automatic-styles>` }) } }
  return splice(xml, edits)
}
