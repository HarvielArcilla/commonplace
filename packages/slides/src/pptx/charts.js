// Charts on a PowerPoint slide: their numbers, and how they're drawn. A
// chart is a file of its own inside the presentation, with a workbook its
// numbers came from. One that's changed has both changed, in place, so
// "Edit data" in PowerPoint shows what's on the slide.

import * as Y from 'yjs'
import { kids, kid, attr, xmlOf, openTag, innerOf, withProps, splice, esc, parseXml, find, findAll, textOf } from '@commonplace/formats/ooxml'
import { openXlsx, saveXlsx, exportXlsx } from '@commonplace/sheets/xlsx'
import { sheetList, setCell, insertRows, insertCols, deleteRows, deleteCols, formatValue, addSheet } from '@commonplace/sheets/model'
import { colIndex, literal } from '@commonplace/sheets/formula'
import { chartSpace, plotXml, titleXml, LEGEND, textData, numberData, cellsRef, sliceLook, solidFill } from '@commonplace/sheets/chart-xml'
import { isRound, colorAt, PALETTE } from '@commonplace/sheets/chart-draw'
import { colorOf, fillOf } from './look.js'
import { keyOf, readGrid } from '../grid.js'

const KINDS = { barChart: 'column', bar3DChart: 'column', lineChart: 'line', line3DChart: 'line', areaChart: 'area', area3DChart: 'area', pieChart: 'pie', pie3DChart: 'pie', doughnutChart: 'ring' }
const SER = 'c:idx c:order c:tx c:spPr c:explosion c:invertIfNegative c:pictureOptions c:marker c:dPt c:dLbls c:trendline c:errBars c:cat c:val c:smooth c:shape c:extLst'.split(' ')
const FILLS = ['a:noFill', 'a:solidFill', 'a:gradFill', 'a:blipFill', 'a:pattFill', 'a:grpFill']
const SPPR = ['a:xfrm', 'a:custGeom', 'a:prstGeom', ...FILLS, 'a:ln', 'a:effectLst', 'a:effectDag', 'a:scene3d', 'a:sp3d', 'a:extLst']
const LN = [...FILLS, 'a:prstDash', 'a:custDash', 'a:round', 'a:bevel', 'a:miter', 'a:headEnd', 'a:tailEnd', 'a:extLst']
const CHART = 'application/vnd.openxmlformats-officedocument.drawingml.chart+xml'
const BOOK = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
const MAX_POINTS = 1000
const val = (n, name) => attr(kid(n, name), 'val')
const num = (v) => (v == null || String(v).trim() === '' || !Number.isFinite(Number(v)) ? null : Number(v))
const lineOf = (kind) => /^c:line/.test(kind)

// What's in a chart's file, or null if it's of a kind commonSlides can't draw.
function parts (xml) {
  const root = parseXml(xml)
  const chart = kid(root, 'c:chart')
  const area = kid(chart, 'c:plotArea')
  const groups = kids(area).filter((n) => /Chart$/.test(n.name))
  const kinds = groups.map((n) => KINDS[n.name.slice(2)])
  if (!groups.length || kinds.includes(undefined)) return null
  // Lines over columns, or one kind.
  const main = groups[kinds.findIndex((k) => k !== 'line')] || groups[0]
  let kind = KINDS[main.name.slice(2)]
  if (kinds.some((k) => k !== kind && k !== 'line') || (kinds.includes('line') && kind !== 'line' && kind !== 'column')) return null
  if (kind === 'column' && val(main, 'c:barDir') === 'bar') { if (kinds.includes('line')) return null; kind = 'bar' }
  const axes = kids(area).filter((n) => /Ax$/.test(n.name))
  const axisOf = (g, type) => axes.find((a) => type.test(a.name) && kids(g, 'c:axId').some((i) => attr(i, 'val') === val(a, 'c:axId')))
  const own = axisOf(main, /valAx/)
  const series = groups.flatMap((group) => kids(group, 'c:ser').map((node) => ({ node, group, line: lineOf(group.name), second: Boolean(own && axisOf(group, /valAx/) !== own), tx: data(kid(node, 'c:tx')), cat: data(kid(node, 'c:cat')), val: data(kid(node, 'c:val')) })))
    .sort((a, b) => (num(val(a.node, 'c:order')) ?? 0) - (num(val(b.node, 'c:order')) ?? 0))
  if (!series.length) return null
  const cat = series.find((s) => s.cat?.points.size)?.cat || null
  const count = Math.max(...series.map((s) => s.val?.count || 0), cat?.count || 0)
  if (!count || count > MAX_POINTS) return null
  return { root, chart, area, groups, main, kind, axes, series, cat, count, stack: { stacked: 'stack', percentStacked: 'full' }[val(main, 'c:grouping')] || null, up: kind === 'bar' && val(kid(axisOf(main, /(cat|date)Ax/), 'c:scaling'), 'c:orientation') !== 'maxMin' }
}

// Words or numbers and where they came from: { ref, points: index -> text,
// count, format, many (labels in levels) }.
function data (box) {
  const n = kids(box)[0]
  if (!n) return null
  if (n.name === 'c:v') return { ref: null, points: new Map([[0, textOf(n)]]), count: 1 }
  const ref = kid(n, 'c:f') ? textOf(kid(n, 'c:f')) : null
  const cache = /Lit$/.test(n.name) ? n : kid(n, 'c:strCache') || kid(n, 'c:numCache') || kid(n, 'c:multiLvlStrCache')
  const read = (holder) => new Map(kids(holder, 'c:pt').map((p) => [num(attr(p, 'idx')) ?? 0, textOf(kid(p, 'c:v') || { kids: [] })]))
  const levels = kids(cache, 'c:lvl').map(read)
  const count = num(val(cache, 'c:ptCount')) || 0
  if (!levels.length) return { ref, points: read(cache), count, number: /^c:num/.test(n.name), format: kid(cache, 'c:formatCode') ? textOf(kid(cache, 'c:formatCode')) : null }
  const points = new Map()
  const said = levels.map(() => '')
  for (let i = 0; i < Math.min(count, MAX_POINTS); i++) { levels.forEach((l, k) => { if (l.has(i)) said[k] = l.get(i) }); points.set(i, [...said].reverse().filter(Boolean).join(' ')) }
  return { ref, points, count, many: true }
}

const usual = (theme, i) => theme.colors[`accent${i % 6 + 1}`] || colorAt(PALETTE.light, i)

export async function readChart (d, node, at, ctx) {
  const rid = attr(node, 'r:id')
  const path = ctx.rels.get(rid)?.target
  const xml = path && await d.pkg.text(path)
  const p = xml && parts(xml)
  if (!p) return null
  const { theme } = ctx
  const cells = {}
  const rows = [{ id: 'names' }]
  const cols = [{ id: 'labels' }]
  const show = (v, format) => (p.cat.number && num(v) != null ? formatValue(Number(v), format && format !== 'General' ? { fmt: format } : null) : v)
  const round = isRound(p.kind)
  const one = round && val(p.main, 'c:varyColors') === '0'
  for (let i = 0; i < p.count; i++) {
    const id = `r${i}`
    const own = round && kids(p.series[0].node, 'c:dPt').find((x) => val(x, 'c:idx') === String(i))
    const color = round && (fillOf(kid(own, 'c:spPr'), theme) || (one && fillOf(kid(p.series[0].node, 'c:spPr'), theme)) || usual(theme, i))
    rows.push({ id, ...(color ? { color } : {}) })
    const label = p.cat ? p.cat.points.get(i) : String(i + 1)
    if (label) cells[keyOf(id, 'labels')] = show(label, p.cat?.format)
  }
  p.series.forEach((s, i) => {
    const id = `s${i}`
    const spPr = kid(s.node, 'c:spPr')
    const color = (s.line ? fillOf(kid(spPr, 'a:ln'), theme) : fillOf(spPr, theme)) || usual(theme, num(val(s.node, 'c:idx')) ?? i)
    const fmt = s.val?.format && s.val.format !== 'General' ? s.val.format : null
    cols.push({ id, ...(round ? {} : { color }), ...(s.line && p.kind !== 'line' ? { line: true } : {}), ...(s.second ? { second: true } : {}), ...(fmt ? { fmt } : {}) })
    const name = s.tx?.points.get(0)
    if (name) cells[keyOf('names', id)] = name
    for (const [k, v] of s.val?.points || []) if (k < p.count && num(v) != null) cells[keyOf(`r${k}`, id)] = Number(v)
  })
  const title = kid(p.chart, 'c:title')
  const words = findAll(kid(title, 'c:tx') || { kids: [] }, 'a:t').map(textOf).join('') || textOf(find(kid(title, 'c:tx') || { kids: [] }, 'c:v') || { kids: [] })
  const labels = findAll(p.area, 'c:dLbls')
  const said = (n) => labels.some((l) => val(l, n) === '1')
  const ink = colorOf(kid(find(kid(p.root, 'c:txPr') || { kids: [] }, 'a:defRPr'), 'a:solidFill'), theme)
  return {
    type: 'chart', ...at, kind: p.kind, stack: p.stack, up: p.up || null,
    // (A title that says nothing itself says the one series' name.)
    title: title ? words || (p.series.length === 1 ? true : null) : null,
    legend: Boolean(kid(p.chart, 'c:legend')) || null,
    numbers: said('c:showPercent') ? 'percent' : said('c:showVal') || null,
    ink: ink && ink !== d.usualColor(ctx) ? ink : null,
    fill: fillOf(kid(p.root, 'c:spPr'), theme) || null,
    grid: { rows, cols, cells },
    node: { chart: rid }
  }
}

// ---- putting one back -----------------------------------------------------------------------

export async function saveChart (save, f, was, is) {
  const { pkg } = save
  const [a, b] = [readGrid(was.grid), readGrid(is.grid)]
  const list = (g) => JSON.stringify([g.rows, g.cols])
  const cellsOf = (g) => JSON.stringify(g.rows.map((r) => g.cols.map((c) => g.cell(r, c))))
  const colorsOf = (g) => JSON.stringify([...g.rows, ...g.cols].map((id) => { const { color, line, second } = g.about(id); return [color, line, second] }))
  const lines = list(a) !== list(b)
  const numbers = lines || cellsOf(a) !== cellsOf(b)
  const looks = ['kind', 'stack', 'title', 'legend'].filter((k) => (was[k] || null) !== (is[k] || null))
  if (!numbers && !looks.length && colorsOf(a) === colorsOf(b)) return
  const path = (await pkg.rels(save.path)).get(f.node.chart)?.target
  const xml = await pkg.text(path)
  const p = parts(xml)
  const file = { points: Array.from({ length: p.count }, (_x, i) => `r${i}`), series: p.series.map((_s, i) => `s${i}`) }
  const refs = numbers ? await workbook(save, path, p, file, a, b, lines) : null
  const edits = []

  // Each series as its parts, in the order a file has them.
  const [names, ...points] = b.rows
  const [labels, ...series] = b.cols
  const nth = (id, all) => { const i = all.indexOf(id); return i < 0 ? null : i }
  const say = (v) => (v == null ? '' : String(v))
  const labelsChanged = lines || points.some((r) => a.cell(r, labels) !== b.cell(r, labels))
  let top = Math.max(-1, ...p.series.map((s) => num(val(s.node, 'c:idx')) ?? 0))
  const made = series.map((id, i) => {
    const s = p.series[nth(id, file.series)] || null
    const like = s || p.series[nth(series.slice(0, i).reverse().find((x) => file.series.includes(x)), file.series)] || p.series.at(-1)
    const about = b.about(id)
    const before = a.about(id)
    const have = {}
    for (const n of kids(like.node)) (have[n.name] ||= []).push(n)
    const out = {}
    for (const [k, v] of Object.entries(have)) if (s || !['c:dPt', 'c:dLbls', 'c:trendline', 'c:errBars', 'c:extLst', 'c:tx'].includes(k)) out[k] = v.map(xmlOf).join('')
    if (!s) out['c:idx'] = `<c:idx val="${++top}"/>`
    if (lines) out['c:order'] = `<c:order val="${i}"/>`
    const from = (kind) => (refs ? refs[kind](id) : lines ? null : s?.[kind]?.ref ?? null)
    if (!s || (a.cell(names, id) !== b.cell(names, id)) || (lines && s.tx)) {
      const name = say(b.cell(names, id))
      const ref = from('tx')
      out['c:tx'] = name || ref ? `<c:tx>${ref ? textData([name], ref) : `<c:v>${esc(name)}</c:v>`}</c:tx>` : ''
    }
    if (labelsChanged && (p.cat || points.some((r) => b.cell(r, labels) != null))) out['c:cat'] = `<c:cat>${labelXml(p, file, a, b, labels, points, refs || !lines ? from('cat') ?? (refs ? refs.cat() : p.cat?.many ? null : p.cat?.ref) : null)}</c:cat>`
    if (!s || lines || points.some((r) => a.cell(r, id) !== b.cell(r, id))) {
      const raw = (r) => { const v = b.cell(r, id); if (typeof v !== 'number') return null; const old = s?.val?.points.get(nth(r, file.points)); return num(old) === v ? old : v }
      out['c:val'] = `<c:val>${numberData(points.map(raw), from('val'), like.val?.format || 'General')}</c:val>`
    }
    if (!s || about.color !== before.color) { if (!isRound(p.kind) && (about.color || s)) out['c:spPr'] = recolor(kid(like.node, 'c:spPr'), like.line, about.color) }
    // What's said of single points follows them.
    if (s && lines) {
      const at = (n) => nth(file.points[num(val(n, 'c:idx')) ?? -1], points)
      const moved = (n) => { const i = at(n); return i == null ? '' : xmlOf(n).replace(/<c:idx\b[^>]*\/>/, `<c:idx val="${i}"/>`) }
      if (have['c:dPt']) out['c:dPt'] = have['c:dPt'].map(moved).join('')
      if (have['c:dLbls']) out['c:dLbls'] = splice(like.node.src, kids(have['c:dLbls'][0], 'c:dLbl').map((n) => ({ from: n.start, to: n.end, text: moved(n) })), have['c:dLbls'][0].start, have['c:dLbls'][0].end)
    }
    if (isRound(p.kind) && i === 0) {
      let slices = out['c:dPt'] || ''
      points.forEach((r, k) => {
        const { color } = b.about(r)
        if (color === a.about(r).color || !color) return
        const old = parseXml(`<x>${slices}</x>`).kids.find((n) => val(n, 'c:idx') === String(k))
        slices = old ? slices.replace(xmlOf(old), () => withProps(xmlOf(old), 'c:dPt', ['c:idx', 'c:invertIfNegative', 'c:marker', 'c:bubble3D', 'c:explosion', 'c:spPr', 'c:pictureOptions', 'c:extLst'], { 'c:spPr': recolor(kid(old, 'c:spPr'), false, color) })) : slices + sliceLook(k, color)
      })
      if (slices) out['c:dPt'] = slices
    }
    const text = `<c:ser>${SER.map((k) => out[k] || '').join('')}${Object.keys(out).filter((k) => !SER.includes(k)).map((k) => out[k]).join('')}</c:ser>`
    const own = s && SER.every((k) => (out[k] || '') === (have[k] || []).map(xmlOf).join(''))
    return { id, s, like, out, about, text: own ? xmlOf(s.node) : text, same: Boolean(own) }
  })

  const redraw = (was.kind || null) !== (is.kind || null) || series.some((id) => file.series.includes(id) && (Boolean(a.about(id).line) !== Boolean(b.about(id).line) || Boolean(a.about(id).second) !== Boolean(b.about(id).second)))
  if (redraw) edits.push(...rebuild(p, was, is, made, points.map((r, i) => b.about(r).color || colorAt(PALETTE.light, i))))
  else {
    if (looks.includes('stack')) {
      const g = p.main
      const grouping = { stack: 'stacked', full: 'percentStacked' }[is.stack] || (/bar/i.test(g.name) ? 'clustered' : 'standard')
      const node = kid(g, 'c:grouping')
      if (node) edits.push({ from: node.start, to: node.end, text: `<c:grouping val="${grouping}"/>` })
      if (/^c:barChart/.test(g.name)) {
        const o = kid(g, 'c:overlap')
        const text = is.stack ? '<c:overlap val="100"/>' : ''
        const next = kid(g, 'c:serLines') || kids(g, 'c:axId')[0]
        edits.push(o ? { from: o.start, to: o.end, text } : { from: next.start, to: next.start, text })
      }
    }
    const byLike = new Map() // a series in the file -> the new ones after it
    for (const m of made) if (!m.s) byLike.set(m.like, (byLike.get(m.like) || '') + m.text)
    for (const s of p.series) {
      const m = made.find((x) => x.s === s)
      const text = (m ? m.text : '') + (byLike.get(s) || '')
      if (!m || !m.same || byLike.has(s)) edits.push({ from: s.node.start, to: s.node.end, text })
    }
    for (const g of p.groups) if (!made.some((m) => m.like.group === g)) dropGroup(edits, p, g)
  }
  if (looks.includes('title')) edits.push(...retitle(p, is.title))
  if (looks.includes('legend')) {
    const l = kid(p.chart, 'c:legend')
    edits.push(l ? { from: l.start, to: l.end, text: '' } : { from: p.area.end, to: p.area.end, text: LEGEND })
  }
  if (edits.length) await save.change(path, splice(xml, edits.sort((x, y) => x.from - y.from)))
}

// (A group with no series in it can't be: it goes, with an axis only it used.)
function dropGroup (edits, p, group) {
  for (let i = edits.length - 1; i >= 0; i--) if (edits[i].from >= group.start && edits[i].to <= group.end) edits.splice(i, 1)
  edits.push({ from: group.start, to: group.end, text: '' })
  const ids = (g) => kids(g, 'c:axId').map((n) => attr(n, 'val'))
  const used = new Set(p.groups.filter((g) => g !== group).flatMap(ids))
  for (const x of p.axes) if (ids(group).includes(val(x, 'c:axId')) && !used.has(val(x, 'c:axId'))) edits.push({ from: x.start, to: x.end, text: '' })
}

function labelXml (p, file, a, b, labels, points, ref) {
  // (Numbers and dates stay ones while they can.)
  const raw = points.map((r) => {
    const i = file.points.indexOf(r)
    const now = b.cell(r, labels)
    if (i >= 0 && a.cell(r, labels) === now) return p.cat?.points.get(i) ?? null
    return p.cat?.number && num(now) != null && (p.cat.format || 'General') === 'General' ? String(now) : undefined
  })
  if (p.cat?.number && !raw.includes(undefined)) return numberData(raw, ref, p.cat.format || 'General')
  return textData(points.map((r) => b.cell(r, labels) ?? ''), ref)
}

function recolor (spPr, line, color) {
  const xml = spPr ? xmlOf(spPr) : '<c:spPr></c:spPr>'
  if (line) {
    if (!color) return xml
    const ln = kid(spPr, 'a:ln')
    const set = Object.fromEntries(FILLS.map((f) => [f, null]))
    set['a:solidFill'] = solidFill(color)
    return withProps(xml, 'c:spPr', SPPR, { 'a:ln': withProps(ln ? xmlOf(ln) : '<a:ln w="28575" cap="rnd"></a:ln>', 'a:ln', LN, set) })
  }
  const set = Object.fromEntries(FILLS.map((f) => [f, null]))
  if (color) set['a:solidFill'] = solidFill(color)
  return withProps(xml, 'c:spPr', SPPR, set) || ''
}

// Another kind of chart, from the same series. Its axes stay as they were,
// if it had one of each and still does.
function rebuild (p, was, is, made, slices) {
  const inside = (x) => (x ? x.replace(/^<c:(tx|cat|val)>|<\/c:(tx|cat|val)>$/g, '') : '')
  const plot = plotXml({ type: is.kind, stack: is.stack || '', slices: isRound(is.kind) ? slices : [], up: is.up, series: made.map((m, i) => ({ tx: inside(m.out['c:tx']), cat: inside(m.out['c:cat']), x: inside(m.out['c:cat']), val: inside(m.out['c:val']), color: m.about.color || colorAt(PALETTE.light, i), line: m.about.line, second: m.about.second })) })
  const old = [...p.groups, ...p.axes].sort((x, y) => x.start - y.start)
  let text = plot
  const [cat, value] = [p.axes.find((x) => !/valAx/.test(x.name)), p.axes.find((x) => /valAx/.test(x.name))]
  if (p.axes.length === 2 && cat && value && !isRound(is.kind) && !/22222222"/.test(plot.replace(/"1(1|2)+"/g, ''))) {
    const side = (n, at) => { const pos = kid(n, 'c:axPos'); return pos ? splice(n.src, [{ from: pos.start, to: pos.end, text: `<c:axPos val="${at}"/>` }], n.start, n.end) : xmlOf(n) }
    const flat = is.kind === 'bar'
    text = `${plot.slice(0, plot.indexOf('<c:catAx>')).replaceAll('"111111111"', `"${val(cat, 'c:axId')}"`).replaceAll('"122222222"', `"${val(value, 'c:axId')}"`)}${flat === (was.kind === 'bar') ? xmlOf(cat) + xmlOf(value) : side(cat, flat ? 'l' : 'b') + side(value, flat ? 'b' : 'l')}`
  }
  const edits = old.map((n, i) => ({ from: n.start, to: n.end, text: i ? '' : text }))
  for (const n of ['c:view3D', 'c:floor', 'c:sideWall', 'c:backWall']) if (kid(p.chart, n)) edits.push({ from: kid(p.chart, n).start, to: kid(p.chart, n).end, text: '' })
  return edits
}

function retitle (p, title) {
  const t = kid(p.chart, 'c:title')
  const auto = kid(p.chart, 'c:autoTitleDeleted')
  const flag = `<c:autoTitleDeleted val="${title ? 0 : 1}"/>`
  const edits = auto ? [{ from: auto.start, to: auto.end, text: flag }] : []
  const add = auto ? '' : flag
  if (!title) return t ? [...edits, { from: t.start, to: t.end, text: add }] : edits
  if (!t) return [...edits, { from: p.chart.from, to: p.chart.from, text: titleXml(title) + add }]
  // (In the words it had, if it had any.)
  const run = find(kid(t, 'c:tx', 'c:rich') || { kids: [] }, 'a:r')
  const para = run?.up
  const words = `<a:r>${kid(run, 'a:rPr') ? xmlOf(kid(run, 'a:rPr')) : ''}<a:t>${esc(title)}</a:t></a:r>`
  if (para) {
    const rich = kid(t, 'c:tx', 'c:rich')
    const all = kids(rich, 'a:p')
    const text = `${openTag(para)}${kid(para, 'a:pPr') ? xmlOf(kid(para, 'a:pPr')) : ''}${words}${kid(para, 'a:endParaRPr') ? xmlOf(kid(para, 'a:endParaRPr')) : ''}</a:p>`
    return [...edits, { from: all[0].start, to: all.at(-1).end, text }]
  }
  const look = kid(t, 'c:txPr')
  const rich = `<c:tx><c:rich>${look ? innerOf(look).replace(/<a:p\b[\s\S]*$/, '') : '<a:bodyPr/>'}<a:p>${look && find(look, 'a:pPr') ? xmlOf(find(look, 'a:pPr')) : ''}${words}</a:p></c:rich></c:tx>`
  const tx = kid(t, 'c:tx')
  return [...edits, ...(tx ? [{ from: tx.start, to: tx.end, text: rich }] : [t.empty ? { from: t.start, to: t.end, text: `<c:title>${rich}</c:title>` } : { from: t.from, to: t.from, text: rich }])]
}

// ---- the workbook ----------------------------------------------------------------------------

function placeOf (ref) {
  const m = /^\(?(?:('(?:[^']|'')+'|[^!:]+)!)?\$?([A-Z]{1,3})\$?(\d+)(?::\$?([A-Z]{1,3})\$?(\d+))?\)?$/.exec(ref || '')
  if (!m) return null
  const [c0, r0] = [colIndex(m[2]), Number(m[3]) - 1]
  return { on: m[1] || '', sheet: (m[1] || '').replace(/^'|'$/g, '').replace(/''/g, "'"), r0, c0, r1: m[5] ? Number(m[5]) - 1 : r0, c1: m[4] ? colIndex(m[4]) : c0 }
}

// Where a chart's numbers are: points down a sheet and series across, or
// the other way. Null if they're anywhere else.
function laidOut (p) {
  const all = p.series.map((s) => ({ val: placeOf(s.val?.ref), tx: placeOf(s.tx?.ref), cat: placeOf(s.cat?.ref) }))
  const first = all[0].val
  if (!first || all.some((s) => !s.val || (p.cat && !s.cat))) return null
  if (new Set(all.flatMap((s) => [s.val, s.tx, s.cat]).filter(Boolean).map((x) => x.on)).size > 1) return null
  for (const [r0, r1, c0, c1] of [['r0', 'r1', 'c0', 'c1'], ['c0', 'c1', 'r0', 'r1']]) {
    if (first[r1] - first[r0] + 1 !== p.count) continue
    const lines = (x) => x[r0] === first[r0] && x[r1] === first[r1] && x[c0] === x[c1]
    if (!all.every((s) => lines(s.val) && (!s.cat || (lines(s.cat) && s.cat[c0] === (all[0].cat || s.cat)[c0])))) continue
    const heads = all.map((s) => s.tx).filter(Boolean)
    if (heads.length && (heads.length !== all.length || !all.every((s) => s.tx[r0] === heads[0][r0] && s.tx[c0] === s.val[c0]))) continue
    if (new Set(all.map((s) => s.val[c0])).size !== all.length) continue
    return { down: r0 === 'r0', on: first.on, sheet: first.sheet, from: first[r0], series: all.map((s) => s.val[c0]), labels: all[0].cat ? all[0].cat[c0] : null, names: heads.length ? heads[0][r0] : null }
  }
  return null
}

// Puts what's changed in the workbook too. Returns where everything is now
// ({ tx, cat, val }: series -> reference), or null if there's no workbook
// it could be put in.
async function workbook (save, path, p, file, a, b, lines) {
  const { pkg } = save
  const rid = attr(kid(p.root, 'c:externalData'), 'r:id')
  const link = rid && (await pkg.rels(path)).get(rid)
  const at = link && !link.external && laidOut(p)
  if (!at) return null
  const bytes = await pkg.bytes(link.target)
  const base = new Y.Doc()
  const now = new Y.Doc()
  try { await openXlsx(base, bytes) } catch { return null }
  Y.applyUpdate(now, Y.encodeStateAsUpdate(base))
  const sheetOf = () => sheetList(now).find((s) => !at.sheet || s.name.toLowerCase() === at.sheet.toLowerCase())
  const sheet = sheetOf()
  if (!sheet) return null
  const [pointLines, seriesLines] = at.down ? [sheet.rows, sheet.cols] : [sheet.cols, sheet.rows]
  const place = { points: new Map(file.points.map((id, i) => [id, pointLines[at.from + i]])), series: new Map(file.series.map((id, i) => [id, seriesLines[at.series[i]]])) }
  const labels = at.labels == null ? null : seriesLines[at.labels]
  const names = at.names == null ? null : pointLines[at.names]
  const of = (kind) => { const s = sheetOf(); return (kind === 'points') === at.down ? s.rows : s.cols }
  const [, ...points] = b.rows
  const [, ...series] = b.cols
  for (const [kind, ids] of [['points', points], ['series', series]]) {
    const rows = (kind === 'points') === at.down
    const [add, cut] = rows ? [insertRows, deleteRows] : [insertCols, deleteCols]
    let before = null
    // (New ones first, so there's always one to go beside.)
    const first = file[kind][0]
    for (const id of ids) {
      if (!place[kind].has(id)) {
        const i = before ? of(kind).indexOf(place[kind].get(before)) + 1 : of(kind).indexOf(place[kind].get(first))
        add(now, sheet.id, i)
        place[kind].set(id, of(kind)[i])
      }
      before = id
    }
    for (const id of file[kind]) if (!ids.includes(id)) { cut(now, sheet.id, of(kind).indexOf(place[kind].get(id))); place[kind].delete(id) }
  }
  const put = (point, line, v) => { const [r, c] = at.down ? [point, line] : [line, point]; const s = sheetOf(); setCell(now, sheet.id, s.rows.indexOf(r), s.cols.indexOf(c), typed(v)) }
  for (const id of series) if (names && a.cell('names', id) !== b.cell('names', id)) put(names, place.series.get(id), b.cell(b.rows[0], id))
  for (const r of points) {
    if (labels && a.cell(r, 'labels') !== b.cell(r, 'labels')) put(place.points.get(r), labels, b.cell(r, b.cols[0]))
    for (const id of series) if (a.cell(r, id) !== b.cell(r, id)) put(place.points.get(r), place.series.get(id), b.cell(r, id))
  }
  const out = await saveXlsx(bytes, base, now)
  if (out !== bytes) await save.change(link.target, out)
  if (!lines) return { tx: (id) => p.series[file.series.indexOf(id)].tx?.ref || null, val: (id) => p.series[file.series.indexOf(id)].val.ref, cat: () => p.cat?.ref || null }
  const [P, S] = [of('points'), of('series')]
  const on = at.on || (/^\w+$/.test(sheet.name) ? sheet.name : `'${sheet.name.replace(/'/g, "''")}'`)
  const [p0, p1] = [P.indexOf(place.points.get(points[0])), P.indexOf(place.points.get(points.at(-1)))]
  const ref = (x0, y, x1 = x0) => (at.down ? cellsRef(on, x0, y, x1, y) : cellsRef(on, y, x0, y, x1))
  return {
    tx: (id) => (names ? ref(P.indexOf(names), S.indexOf(place.series.get(id))) : null),
    cat: () => (labels ? ref(p0, S.indexOf(labels), p1) : null),
    val: (id) => ref(p0, S.indexOf(place.series.get(id)), p1)
  }
}

// What to type in a cell so it holds just this.
const typed = (v) => (typeof v === 'number' ? String(v) : v == null ? '' : v.startsWith('=') || literal(v) !== v ? `'${v}` : v)

// ---- a new one --------------------------------------------------------------------------------

export async function chartFrame (save, e, name) {
  const { pkg } = save
  const g = readGrid(e.grid)
  const [names, ...points] = g.rows
  const [labels, ...series] = g.cols
  const book = new Y.Doc()
  const sheet = addSheet(book, { name: 'Sheet1', rows: Math.max(20, g.rows.length), cols: Math.max(6, g.cols.length) })
  g.rows.forEach((r, i) => g.cols.forEach((c, j) => { const v = g.cell(r, c); if (v != null) setCell(book, sheet, i, j, typed(v)) }))
  const end = points.length
  const xml = chartSpace({
    type: e.kind,
    stack: e.stack || '',
    title: e.title === true ? String(g.cell(names, series[0]) ?? '') : e.title,
    legend: Boolean(e.legend),
    up: e.up,
    slices: isRound(e.kind) ? points.map((r, i) => g.about(r).color || colorAt(PALETTE.light, i)) : [],
    series: series.map((c, i) => ({
      ...g.about(c),
      tx: textData([g.cell(names, c) ?? `Series ${i + 1}`], cellsRef('Sheet1', 0, i + 1)),
      ...(e.kind === 'scatter' ? { x: numberData(points.map((r, k) => { const v = g.cell(r, labels); return v === '' || v == null || !Number.isFinite(Number(v)) ? k + 1 : Number(v) }), cellsRef('Sheet1', 1, 0, end)) } : { cat: textData(points.map((r) => g.cell(r, labels) ?? ''), cellsRef('Sheet1', 1, 0, end)) }),
      val: numberData(points.map((r) => { const v = g.cell(r, c); return typeof v === 'number' ? v : null }), cellsRef('Sheet1', 1, i + 1, end), g.about(c).fmt || 'General')
    }))
  }, `<c:txPr><a:bodyPr/><a:p><a:pPr><a:defRPr sz="1200">${e.ink ? solidFill(e.ink) : ''}</a:defRPr></a:pPr><a:endParaRPr lang="en-US"/></a:p></c:txPr><c:externalData r:id="rId1"><c:autoUpdate val="0"/></c:externalData>`)
  const path = pkg.free('ppt/charts/chart', '.xml')
  const data = pkg.free('ppt/embeddings/Microsoft_Excel_Sheet', '.xlsx')
  pkg.set(path, xml)
  pkg.set(data, await exportXlsx(book))
  await pkg.declare(path, CHART)
  await pkg.declareEnding('xlsx', BOOK)
  await pkg.relate(path, 'package', save.near(path, data))
  const rid = await pkg.relate(save.path, 'chart', save.near(save.path, path))
  const { k, ox, oy } = save.k
  return `<p:graphicFrame><p:nvGraphicFramePr>${name}/><p:cNvGraphicFramePr/><p:nvPr/></p:nvGraphicFramePr><p:xfrm><a:off x="${Math.round((e.x - ox) / k)}" y="${Math.round((e.y - oy) / k)}"/><a:ext cx="${Math.round(e.w / k)}" cy="${Math.round(e.h / k)}"/></p:xfrm><a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/chart"><c:chart xmlns:c="http://schemas.openxmlformats.org/drawingml/2006/chart" r:id="${rid}"/></a:graphicData></a:graphic></p:graphicFrame>`
}
