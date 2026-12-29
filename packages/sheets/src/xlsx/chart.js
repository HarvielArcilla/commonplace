// Charts as Office files have them (chartN.xml), in workbooks and on slides.

import { a1 } from '../formula.js'
import { colorAt, PALETTE, isRound } from '../chart-draw.js'
import { esc } from './book.js'

const color = (i) => colorAt(PALETTE.light, i)
const abs = (r, c) => a1(r, c).replace(/^([A-Z]+)(\d+)$/, '$$$1$$$2')
export const cellsRef = (sheet, r0, c0, r1 = r0, c1 = c0) => `${sheet}!${abs(r0, c0)}${r1 === r0 && c1 === c0 ? '' : `:${abs(r1, c1)}`}`
export const solidFill = (hex) => `<a:solidFill><a:srgbClr val="${String(hex).replace('#', '').toUpperCase()}"/></a:solidFill>`

const words = (list) => `<c:ptCount val="${list.length}"/>${list.map((v, i) => `<c:pt idx="${i}"><c:v>${esc(v ?? '')}</c:v></c:pt>`).join('')}`
const figures = (list) => `<c:ptCount val="${list.length}"/>${list.map((v, i) => (v == null ? '' : `<c:pt idx="${i}"><c:v>${v}</c:v></c:pt>`)).join('')}`
// Words or numbers with the cells they're from (f), or on their own.
export const textData = (list, f) => (f ? `<c:strRef><c:f>${esc(f)}</c:f><c:strCache>${words(list)}</c:strCache></c:strRef>` : `<c:strLit>${words(list)}</c:strLit>`)
export const numberData = (list, f, format = 'General') => (f ? `<c:numRef><c:f>${esc(f)}</c:f><c:numCache><c:formatCode>${esc(format)}</c:formatCode>${figures(list)}</c:numCache></c:numRef>` : `<c:numLit><c:formatCode>${esc(format)}</c:formatCode>${figures(list)}</c:numLit>`)

// A series drawn as a line, or filled.
export const seriesLook = (line, color) => (line ? `<c:spPr><a:ln w="28575" cap="rnd">${solidFill(color)}<a:round/></a:ln></c:spPr>` : `<c:spPr>${solidFill(color)}</c:spPr>`)
export const sliceLook = (i, color) => `<c:dPt><c:idx val="${i}"/><c:bubble3D val="0"/><c:spPr>${solidFill(color)}</c:spPr></c:dPt>`

// One series: tx, cat and val are XML (or '').
function seriesXml (s, i, { type, slices }) {
  const line = type === 'line' || s.line
  const ink = s.color || color(i)
  const look = isRound(type) ? slices.map((c, k) => sliceLook(k, c)).join('') : `${seriesLook(line, ink)}${line ? '<c:marker><c:symbol val="none"/></c:marker>' : type === 'area' ? '' : '<c:invertIfNegative val="0"/>'}`
  return `<c:ser><c:idx val="${i}"/><c:order val="${i}"/>${s.tx ? `<c:tx>${s.tx}</c:tx>` : ''}${look}${s.cat ? `<c:cat>${s.cat}</c:cat>` : ''}<c:val>${s.val}</c:val>${line ? '<c:smooth val="0"/>' : ''}</c:ser>`
}

// A series of points: x and val are XML.
function pointsXml (s, i, trend) {
  const ink = s.color || color(i)
  const line = trend ? `<c:trendline><c:spPr><a:ln w="19050">${solidFill(ink)}<a:prstDash val="dash"/></a:ln></c:spPr><c:trendlineType val="linear"/><c:dispRSqr val="0"/><c:dispEq val="0"/></c:trendline>` : ''
  return `<c:ser><c:idx val="${i}"/><c:order val="${i}"/>${s.tx ? `<c:tx>${s.tx}</c:tx>` : ''}<c:spPr><a:ln w="19050"><a:noFill/></a:ln></c:spPr><c:marker><c:symbol val="circle"/><c:size val="6"/><c:spPr>${solidFill(ink)}</c:spPr></c:marker>${line}${s.x ? `<c:xVal>${s.x}</c:xVal>` : ''}<c:yVal>${s.val}</c:yVal><c:smooth val="0"/></c:ser>`
}
const valAx = (id, cross, at) => `<c:valAx><c:axId val="${id}"/><c:scaling><c:orientation val="minMax"/></c:scaling><c:delete val="0"/><c:axPos val="${at}"/><c:majorGridlines><c:spPr><a:ln w="6350">${solidFill('E4E6EB')}</a:ln></c:spPr></c:majorGridlines><c:numFmt formatCode="General" sourceLinked="1"/><c:majorTickMark val="none"/><c:minorTickMark val="none"/><c:tickLblPos val="low"/><c:crossAx val="${cross}"/><c:crosses val="autoZero"/></c:valAx>`

const GROUPING = { '': 'standard', stack: 'stacked', full: 'percentStacked' }

// What's inside a plot area: its series and their axes.
export function plotXml ({ type, stack = '', series, slices = [], up = false, trend = false }) {
  if (type === 'scatter') return `<c:scatterChart><c:scatterStyle val="lineMarker"/><c:varyColors val="0"/>${series.map((s, i) => pointsXml(s, i, trend)).join('')}<c:axId val="111111111"/><c:axId val="122222222"/></c:scatterChart>${valAx('111111111', '122222222', 'b')}${valAx('122222222', '111111111', 'l')}`
  const o = { type, slices }
  if (isRound(type)) {
    const ser = series.map((s, i) => seriesXml(s, i, o)).join('')
    return type === 'pie' ? `<c:pieChart><c:varyColors val="1"/>${ser}<c:firstSliceAng val="0"/></c:pieChart>` : `<c:doughnutChart><c:varyColors val="1"/>${ser}<c:firstSliceAng val="0"/><c:holeSize val="58"/></c:doughnutChart>`
  }
  const flat = type === 'bar'
  const ids = (n) => `<c:axId val="${n}11111111"/><c:axId val="${n}22222222"/>`
  const list = series.map((s, i) => ({ ...s, i, line: type === 'line' || (type !== 'area' && !flat && s.line) }))
  const group = (some, line, n) => {
    if (!some.length) return ''
    const inner = `<c:varyColors val="0"/>${some.map((s) => seriesXml(s, s.i, o)).join('')}`
    const heap = line && type !== 'line' ? '' : stack
    if (line) return `<c:lineChart><c:grouping val="${GROUPING[heap]}"/>${inner}<c:marker val="1"/>${ids(n)}</c:lineChart>`
    if (type === 'area') return `<c:areaChart><c:grouping val="${GROUPING[heap]}"/>${inner}${ids(n)}</c:areaChart>`
    return `<c:barChart><c:barDir val="${flat ? 'bar' : 'col'}"/><c:grouping val="${heap ? GROUPING[heap] : 'clustered'}"/>${inner}<c:gapWidth val="60"/>${heap ? '<c:overlap val="100"/>' : ''}${ids(n)}</c:barChart>`
  }
  const second = !flat && list.some((s) => s.second) && list.some((s) => !s.second)
  const on = (n) => list.filter((s) => (second && s.second ? 2 : 1) === n)
  const axes = (n) => {
    const own = n === 1
    const at = flat ? ['l', 'b'] : ['b', own ? 'l' : 'r']
    return `<c:catAx><c:axId val="${n}11111111"/><c:scaling><c:orientation val="${flat && !up ? 'maxMin' : 'minMax'}"/></c:scaling><c:delete val="${own ? 0 : 1}"/><c:axPos val="${at[0]}"/><c:numFmt formatCode="General" sourceLinked="1"/><c:majorTickMark val="none"/><c:minorTickMark val="none"/><c:tickLblPos val="low"/><c:crossAx val="${n}22222222"/><c:crosses val="autoZero"/></c:catAx><c:valAx><c:axId val="${n}22222222"/><c:scaling><c:orientation val="minMax"/></c:scaling><c:delete val="0"/><c:axPos val="${at[1]}"/>${own ? `<c:majorGridlines><c:spPr><a:ln w="6350">${solidFill('E4E6EB')}</a:ln></c:spPr></c:majorGridlines>` : ''}<c:numFmt formatCode="${stack === 'full' && own ? '0%' : 'General'}" sourceLinked="${stack === 'full' && own ? 0 : 1}"/><c:majorTickMark val="none"/><c:minorTickMark val="none"/><c:tickLblPos val="nextTo"/><c:crossAx val="${n}11111111"/><c:crosses val="${!own || (flat && !up) ? 'max' : 'autoZero'}"/></c:valAx>`
  }
  const groups = (n) => group(on(n).filter((s) => !s.line), false, n) + group(on(n).filter((s) => s.line), true, n)
  return groups(1) + (second ? groups(2) : '') + axes(1) + (second ? axes(2) : '')
}

export const titleXml = (title) => `<c:title><c:tx><c:rich><a:bodyPr/><a:p><a:pPr><a:defRPr sz="1300" b="0"/></a:pPr><a:r><a:rPr lang="en-US" sz="1300" b="0"/><a:t>${esc(title)}</a:t></a:r></a:p></c:rich></c:tx><c:overlay val="0"/></c:title>`
export const LEGEND = '<c:legend><c:legendPos val="b"/><c:overlay val="0"/></c:legend>'

// A whole chart. after: what else its file says at its end.
export function chartSpace ({ title, legend = true, ...o }, after = '') {
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<c:chartSpace xmlns:c="http://schemas.openxmlformats.org/drawingml/2006/chart" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><c:roundedCorners val="0"/><c:chart>${title ? titleXml(title) : ''}<c:autoTitleDeleted val="${title ? 0 : 1}"/><c:plotArea><c:layout/>${plotXml(o)}</c:plotArea>${legend && (isRound(o.type) || o.series.length > 1) ? LEGEND : ''}<c:plotVisOnly val="1"/><c:dispBlanksAs val="gap"/></c:chart>${after}</c:chartSpace>`
}

// One of commonSheets' charts, drawn from the same cells, so it changes
// with them there too.
export function chartXml ({ type, stack, trend, title, sheet, range, data }) {
  const count = data?.labels.length || 0
  const series = data?.series || []
  // (As chartData reads them: a heading row if there is one, a first column of labels.)
  const labelled = Boolean(series.length) && !data.x && series[0].col > range.c0
  const headed = series.some((s, i) => s.name !== `Series ${i + 1}`)
  const top = range.r0 + (headed ? 1 : 0)
  const end = top + count - 1
  return chartSpace({
    type,
    stack,
    title,
    trend,
    slices: isRound(type) ? (data?.labels || []).map((_l, k) => color(k)) : [],
    series: series.map((s, i) => {
      const c = s.col
      return {
        line: s.line,
        second: s.second,
        x: data.x ? numberData(data.x, cellsRef(sheet, top, data.xCol, end)) : '',
        tx: headed ? textData([s.name], cellsRef(sheet, range.r0, c)) : '',
        cat: labelled ? textData(data.labels, cellsRef(sheet, top, range.c0, end)) : '',
        val: numberData(s.values, cellsRef(sheet, top, c, end))
      }
    })
  })
}
