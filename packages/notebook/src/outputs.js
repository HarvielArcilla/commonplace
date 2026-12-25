// What a cell gave back, as Jupyter keeps it, sorted into what each is. Of
// the ways an output was saved, the best that can be shown is given: a
// chart to draw, a table, a picture, maths, then text. Nothing here runs.

import { $t } from '@commonplace/words'

const MAX_OUTPUT = 200000 // letters of plain text
export const joined = (s) => (Array.isArray(s) ? s.join('') : typeof s === 'string' ? s : s == null ? '' : JSON.stringify(s))

const PICTURES = ['image/svg+xml', 'image/png', 'image/jpeg', 'image/webp', 'image/gif']
const base64 = (s) => { const b = new TextEncoder().encode(s); let out = ''; for (let i = 0; i < b.length; i += 8192) out += String.fromCharCode(...b.subarray(i, i + 8192)); return btoa(out) }
export function imageIn (data, meta) {
  const type = PICTURES.find((t) => data?.[t])
  if (!type) return null
  const body = type === 'image/svg+xml' ? base64(joined(data[type])) : joined(data[type]).replace(/\s/g, '')
  return { kind: 'image', src: `data:${type};base64,${body}`, width: Number(meta?.[type]?.width) || null }
}

export function outputsOf (list) {
  const out = []
  for (const o of (list || []).slice(0, 500)) {
    if (o.output_type === 'stream') {
      const err = (o.name || o.stream) === 'stderr'
      const last = out.at(-1)
      const text = joined(o.text)
      if (last?.stream && last.err === err) last.text += text
      else out.push({ kind: 'text', stream: true, err, text })
      continue
    }
    if (o.output_type === 'error' || o.output_type === 'pyerr') { out.push({ kind: 'error', name: String(o.ename || $t('Error')), value: String(o.evalue || ''), trace: (o.traceback || []).join('\n').slice(0, MAX_OUTPUT) }); continue }
    // (In the old layout an output is its own data: { png, html, text }.)
    const d = o.data || { 'image/png': o.png, 'image/jpeg': o.jpeg, 'image/svg+xml': o.svg, 'text/html': o.html, 'text/latex': o.latex, 'text/plain': o.text }
    const plain = joined(d['text/plain']).slice(0, MAX_OUTPUT)
    const chart = d['application/vnd.plotly.v1+json']
    const vega = Object.keys(d).find((k) => /^application\/vnd\.vega(lite)?\.v\d/.test(k))
    if (chart?.data) out.push({ kind: 'plotly', data: chart.data, layout: chart.layout })
    else if (vega) out.push({ kind: 'vega', spec: d[vega], lite: /vegalite/.test(vega) })
    else if (d['application/vnd.jupyter.widget-view+json'] && !d['text/html']) out.push({ kind: 'widget' })
    else if (d['text/html']) out.push({ kind: 'html', text: joined(d['text/html']), plain })
    else if (imageIn(d)) out.push(imageIn(d, o.metadata))
    else if (d['text/markdown']) out.push({ kind: 'markdown', text: joined(d['text/markdown']) })
    else if (d['text/latex']) out.push({ kind: 'latex', text: joined(d['text/latex']) })
    else if (plain) out.push({ kind: 'text', text: plain })
    else if (d['application/json']) out.push({ kind: 'text', text: JSON.stringify(d['application/json'], null, 2).slice(0, MAX_OUTPUT) })
  }
  for (const o of out) {
    if (!o.stream) continue
    // A progress bar goes back and writes over its own line: only the last is kept.
    o.text = o.text.replace(/\r\n/g, '\n').split('\n').map((l) => (l.includes('\r') ? l.split('\r').filter(Boolean).at(-1) ?? '' : l)).join('\n').trimEnd()
    if (o.text.length > MAX_OUTPUT) { o.text = o.text.slice(0, MAX_OUTPUT); o.cut = true }
    delete o.stream
  }
  return out.filter((o) => o.kind !== 'text' || o.text)
}
