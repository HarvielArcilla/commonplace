// One of commonSheets' charts as an Excel chart, drawn from the same cells,
// so it changes with them there too.

import { a1 } from '../formula.js'
import { esc } from './book.js'

const COLORS = ['2F5FA7', 'C2602A', '3A8A5A', '8A5BB8', 'B98A12', 'C34A72']
const abs = (r, c) => a1(r, c).replace(/^([A-Z]+)(\d+)$/, '$$$1$$$2')

export function chartXml ({ type, title, sheet, range, data }) {
  const count = data?.labels.length || 0
  const series = data?.series || []
  // (As chartData reads them: a heading row if there is one, a first column of labels.)
  const wide = range.c1 - range.c0 + 1
  const labelled = wide > series.length
  const headed = series.some((s, i) => s.name !== `Series ${i + 1}`)
  const top = range.r0 + (headed ? 1 : 0)
  const end = top + count - 1
  const ref = (r0, r1, c) => `${sheet}!${abs(r0, c)}${r1 === r0 ? '' : `:${abs(r1, c)}`}`
  const text = (list) => `<c:strCache><c:ptCount val="${list.length}"/>${list.map((v, i) => `<c:pt idx="${i}"><c:v>${esc(v)}</c:v></c:pt>`).join('')}</c:strCache>`
  const nums = (list) => `<c:numCache><c:formatCode>General</c:formatCode><c:ptCount val="${list.length}"/>${list.map((v, i) => (v == null ? '' : `<c:pt idx="${i}"><c:v>${v}</c:v></c:pt>`)).join('')}</c:numCache>`
  const fill = (hex) => `<a:solidFill><a:srgbClr val="${hex}"/></a:solidFill>`
  const pie = type === 'pie'
  const ser = (pie ? series.slice(0, 1) : series).map((s, i) => {
    const c = range.c0 + (labelled ? 1 : 0) + i
    const look = pie ? '' : type === 'line' ? `<c:spPr><a:ln w="28575" cap="rnd">${fill(COLORS[i % 6])}<a:round/></a:ln></c:spPr><c:marker><c:symbol val="none"/></c:marker>` : `<c:spPr>${fill(COLORS[i % 6])}</c:spPr><c:invertIfNegative val="0"/>`
    const points = pie ? s.values.map((_, k) => `<c:dPt><c:idx val="${k}"/><c:bubble3D val="0"/><c:spPr>${fill(COLORS[k % 6])}</c:spPr></c:dPt>`).join('') : ''
    return `<c:ser><c:idx val="${i}"/><c:order val="${i}"/>${headed ? `<c:tx><c:strRef><c:f>${esc(ref(range.r0, range.r0, c))}</c:f>${text([s.name])}</c:strRef></c:tx>` : ''}${look}${points}${labelled ? `<c:cat><c:strRef><c:f>${esc(ref(top, end, range.c0))}</c:f>${text(data.labels)}</c:strRef></c:cat>` : ''}<c:val><c:numRef><c:f>${esc(ref(top, end, c))}</c:f>${nums(s.values)}</c:numRef></c:val>${type === 'line' ? '<c:smooth val="0"/>' : ''}</c:ser>`
  }).join('')
  const axes = pie ? '' : `<c:catAx><c:axId val="111111111"/><c:scaling><c:orientation val="${type === 'bar' ? 'maxMin' : 'minMax'}"/></c:scaling><c:delete val="0"/><c:axPos val="${type === 'bar' ? 'l' : 'b'}"/><c:numFmt formatCode="General" sourceLinked="1"/><c:majorTickMark val="none"/><c:minorTickMark val="none"/><c:tickLblPos val="low"/><c:crossAx val="222222222"/><c:crosses val="autoZero"/></c:catAx><c:valAx><c:axId val="222222222"/><c:scaling><c:orientation val="minMax"/></c:scaling><c:delete val="0"/><c:axPos val="${type === 'bar' ? 'b' : 'l'}"/><c:majorGridlines><c:spPr><a:ln w="6350">${fill('E4E6EB')}</a:ln></c:spPr></c:majorGridlines><c:numFmt formatCode="General" sourceLinked="1"/><c:majorTickMark val="none"/><c:minorTickMark val="none"/><c:tickLblPos val="nextTo"/><c:crossAx val="111111111"/><c:crosses val="${type === 'bar' ? 'max' : 'autoZero'}"/></c:valAx>`
  const ids = '<c:axId val="111111111"/><c:axId val="222222222"/>'
  const plot = pie
    ? `<c:pieChart><c:varyColors val="1"/>${ser}<c:firstSliceAng val="0"/></c:pieChart>`
    : type === 'line'
      ? `<c:lineChart><c:grouping val="standard"/><c:varyColors val="0"/>${ser}<c:marker val="1"/>${ids}</c:lineChart>`
      : `<c:barChart><c:barDir val="${type === 'bar' ? 'bar' : 'col'}"/><c:grouping val="clustered"/><c:varyColors val="0"/>${ser}<c:gapWidth val="60"/>${ids}</c:barChart>`
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<c:chartSpace xmlns:c="http://schemas.openxmlformats.org/drawingml/2006/chart" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><c:roundedCorners val="0"/><c:chart>${title ? `<c:title><c:tx><c:rich><a:bodyPr/><a:p><a:r><a:rPr lang="en-US" sz="1300" b="0"/><a:t>${esc(title)}</a:t></a:r></a:p></c:rich></c:tx><c:overlay val="0"/></c:title>` : ''}<c:autoTitleDeleted val="${title ? 0 : 1}"/><c:plotArea><c:layout/>${plot}${axes}</c:plotArea>${pie || series.length > 1 ? '<c:legend><c:legendPos val="b"/><c:overlay val="0"/></c:legend>' : ''}<c:plotVisOnly val="1"/><c:dispBlanksAs val="gap"/></c:chart></c:chartSpace>`
}
