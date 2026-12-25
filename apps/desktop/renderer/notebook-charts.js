// Charts saved in a notebook as what to draw, not as a picture: Plotly's
// and Vega-Lite's (Altair). They're drawn here from that, live to the
// pointer; nothing is fetched, and no code from the notebook runs.

import { $t } from '@commonplace/words'
import { el } from './ui.js'

const note = (text) => el('p', { class: 'nb-note' }, text)

// ---- Plotly ---------------------------------------------------------------------

// (Maps, 3D and the like need parts of Plotly several times this size.)
const TRACES = new Set(['scatter', 'bar', 'box', 'heatmap', 'histogram', 'histogram2d', 'histogram2dcontour', 'contour', 'violin', 'pie', 'image', 'scatterternary'])

export async function plotly (box, { data, layout }) {
  const traces = (Array.isArray(data) ? data : []).map((t) => ({ ...t, type: String(t?.type || 'scatter').replace(/gl$/, '') }))
  const odd = [...new Set(traces.map((t) => t.type).filter((t) => !TRACES.has(t)))]
  if (odd.length) { box.replaceChildren(note($t('This type of Plotly chart isn’t supported ({odd}). Run the notebook in Jupyter to see it.', { odd: odd.join(', ') }))); return null }
  const { default: Plotly } = await import('plotly.js-cartesian-dist-min')
  const holder = el('div', { class: 'nb-chart' })
  box.replaceChildren(holder)
  const { width, ...rest } = layout || {}
  await Plotly.newPlot(holder, traces, { ...rest, ...(width && width < box.clientWidth ? { width } : { autosize: true }) }, { responsive: true, displaylogo: false, showSendToCloud: false, showEditInChartStudio: false, modeBarButtonsToRemove: ['sendDataToCloud', 'lasso2d', 'select2d', 'toImage'] })
  return () => Plotly.purge(holder)
}

// ---- Vega and Vega-Lite -----------------------------------------------------------

export async function vegaChart (box, { spec, lite }) {
  const [vega, { expressionInterpreter }] = await Promise.all([import('vega'), import('vega-interpreter')])
  const quiet = { level () { return this }, error () { return this }, warn () { return this }, info () { return this }, debug () { return this } }
  if (lite) spec = (await import('vega-lite')).compile(spec, { logger: quiet }).spec
  // (Formulas are worked through by an interpreter, never made into code.)
  const never = () => Promise.reject(new Error($t('This chart’s data is online, and commonplace doesn’t download it.')))
  const holder = el('div', { class: 'nb-chart nb-vega' })
  const view = new vega.View(vega.parse(spec, null, { ast: true }), {
    expr: expressionInterpreter,
    loader: { load: never, sanitize: never, http: never, file: never },
    logger: quiet,
    renderer: 'svg',
    container: holder,
    hover: true
  })
  let far = false
  const sources = JSON.stringify(spec.data || []).match(/"url":"/)
  if (sources) far = true
  await view.runAsync()
  box.replaceChildren(holder, far ? note($t('Some of this chart’s data is online, and commonplace doesn’t download it.')) : '')
  return () => view.finalize()
}

// ---- found in a saved page ----------------------------------------------------------

// The JSON value starting at i, however much follows it.
function jsonAt (text, i) {
  while (/\s/.test(text[i])) i++
  const open = text[i]
  if (open === '"') { const m = /"(?:[^"\\]|\\.)*"/y; m.lastIndex = i; const s = m.exec(text)?.[0]; return s ? { value: JSON.parse(s), end: i + s.length } : null }
  if (open !== '{' && open !== '[') return null
  let depth = 0
  let quoted = false
  for (let p = i; p < text.length; p++) {
    const c = text[p]
    if (quoted) { if (c === '\\') p++; else if (c === '"') quoted = false } else if (c === '"') quoted = true
    else if (c === '{' || c === '[') depth++
    else if ((c === '}' || c === ']') && !--depth) { try { return { value: JSON.parse(text.slice(i, p + 1)), end: p + 1 } } catch { return null } }
  }
  return null
}

// Many notebooks save a chart as a little page with a script that draws it.
// The script isn't run; what it was told to draw is read out of it.
export function chartIn (html) {
  let at = html.search(/Plotly\.(newPlot|plot|react)\(/)
  if (at >= 0) {
    at = html.indexOf('(', at) + 1
    const id = jsonAt(html, at)
    const data = id && jsonAt(html, html.indexOf(',', id.end) + 1)
    const layout = data && jsonAt(html, html.indexOf(',', data.end) + 1)
    if (Array.isArray(data?.value)) return { kind: 'plotly', data: data.value, layout: layout?.value || {} }
  }
  for (const m of html.matchAll(/\}\s*\)\s*\(\s*(?=\{)|(?:const|let|var)\s+spec\s*=\s*(?=\{)/g)) {
    const spec = jsonAt(html, m.index + m[0].length)?.value
    const says = String(spec?.$schema || '')
    if (/vega/.test(says)) return { kind: 'vega', spec, lite: /vega-lite/.test(says) }
  }
  return null
}
