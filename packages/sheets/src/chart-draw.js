// Draws a chart as plain SVG, the same in a spreadsheet's grid, on a slide,
// as an exported image and pasted into a document. No DOM code.
//
// What to draw is { labels: [text], series: [{ name, values: [number|null],
// format, color, line, second }], colors: [a pie's slices] }. A series can
// be a line over columns (line), and measured by an axis of its own on the
// right (second). For a scatter, x: [number|null] says how far along each
// point is.
//
// The palettes were checked for color-blind separation; every chart with
// more than one series also has a legend, so color never carries meaning
// alone.

import { $t } from '@commonplace/words'

export const CHART_TYPES = { column: $t('Columns'), bar: $t('Bars'), line: $t('Line'), area: $t('Area'), pie: $t('Pie'), ring: $t('Doughnut'), scatter: $t('Scatter') }
// How series share their place (not for pies).
export const STACKS = { '': $t('Side by side'), stack: $t('Stacked'), full: $t('Stacked to 100%') }
export const isRound = (type) => type === 'pie' || type === 'ring'

export const PALETTE = {
  light: ['#2f5fa7', '#c2602a', '#3a8a5a', '#8a5bb8', '#b98a12', '#c34a72', '#008fa5', '#6b7a00'],
  dark: ['#5b8ad6', '#d4733b', '#4fa775', '#a07fd6', '#b68a1c', '#d4688f', '#0aa3b8', '#8f9c1e']
}
// The color of the nth series. (Past the last, the same ones again, paler;
// lines are dashed too.)
export function colorAt (list, i, onto = '#ffffff') {
  const c = list[i % list.length]
  if (i < list.length || !/^#[0-9a-f]{6}$/i.test(c)) return c
  const part = (hex, k) => parseInt(hex.slice(1 + k * 2, 3 + k * 2), 16)
  return `#${[0, 1, 2].map((k) => Math.round(part(c, k) * 0.55 + part(onto, k) * 0.45).toString(16).padStart(2, '0')).join('')}`
}
const INK = {
  light: { surface: '#ffffff', text: '#1f2430', soft: '#5c6270', grid: '#e4e6eb', axis: '#c9ccd3' },
  dark: { surface: '#1d2027', text: '#e6e7ea', soft: '#a6abb6', grid: '#2a2e36', axis: '#3a3f4a' }
}
const FONT = '"Iowan Old Style", Charter, "Sitka Text", Cambria, Georgia, serif'

const esc = (s) => String(s).replace(/[&<>"]/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[ch])
const fit = (s, n) => (s.length > n ? s.slice(0, Math.max(1, n - 1)) + '…' : s)
const sum = (list) => list.reduce((a, b) => a + b, 0)

// Round steps for an axis from lo to hi.
function ticks (lo, hi) {
  if (lo === hi) { hi = lo + 1; lo = Math.min(0, lo) }
  const raw = (hi - lo) / 4
  const mag = 10 ** Math.floor(Math.log10(raw))
  const step = [1, 2, 2.5, 5, 10].map((k) => k * mag).find((k) => k >= raw)
  const start = Math.floor(lo / step) * step
  const out = []
  for (let v = start; v <= hi + step * 1e-9; v += step) out.push(Number(v.toPrecision(12)))
  if (out[out.length - 1] < hi) out.push(Number((out[out.length - 1] + step).toPrecision(12)))
  return out
}

const short = (n) => {
  const a = Math.abs(n)
  if (a >= 1e9) return `${+(n / 1e9).toFixed(1)}B`
  if (a >= 1e6) return `${+(n / 1e6).toFixed(1)}M`
  if (a >= 1e4) return `${+(n / 1e3).toFixed(1)}K`
  return String(+n.toFixed(2))
}

// A bar with its free end rounded and its baseline end square.
function bar (x, y, w, h, horizontal, flip, round = 4) {
  const r = Math.min(round, (horizontal ? h : w) / 2, Math.abs(horizontal ? w : h))
  if (!horizontal) {
    if (flip) return `M${x},${y}h${w}v${h - r}a${r},${r} 0 0 1 ${-r},${r}h${-(w - 2 * r)}a${r},${r} 0 0 1 ${-r},${-r}z`
    return `M${x},${y + h}v${-(h - r)}a${r},${r} 0 0 1 ${r},${-r}h${w - 2 * r}a${r},${r} 0 0 1 ${r},${r}v${h - r}z`
  }
  if (flip) return `M${x + w},${y}h${-(w - r)}a${r},${r} 0 0 0 ${-r},${r}v${h - 2 * r}a${r},${r} 0 0 0 ${r},${r}h${w - r}z`
  return `M${x},${y}h${w - r}a${r},${r} 0 0 1 ${r},${r}v${h - 2 * r}a${r},${r} 0 0 1 ${-r},${r}h${-(w - r)}z`
}

// options: { type, stack, title, width, height, dark, scale (of the words),
// ink (the words' color), surface (null for none), palette, font, legend
// (false for none), up (bars from the bottom), numbers (written on it;
// 'percent' for shares), trend (a scatter's straight line through each
// series), axis (how to say a value on the axis), marks (each
// part of it says which it is: data-at, data-of) }.
export function chartSvg (data, { type = 'column', stack = '', title = '', width = 440, height = 280, dark = false, scale = 1, ink: words = null, surface, palette = null, font = FONT, legend = true, up = false, numbers = false, axis = null, marks = false, trend = false } = {}) {
  const base = INK[dark ? 'dark' : 'light']
  const back = surface === undefined ? base.surface : surface
  const ink = words ? { surface: back || 'none', text: words, soft: words, grid: faint(words, 0.14), axis: faint(words, 0.35) } : { ...base, surface: back }
  const own = palette || PALETTE[dark ? 'dark' : 'light']
  // (Drawn at a size where words are 11 px, then scaled.)
  const [W, H] = [width / scale, height / scale]
  const parts = []
  const text = (x, y, s, { size = 11, color = ink.soft, anchor = 'start', weight = 400 } = {}) =>
    parts.push(`<text x="${+x.toFixed(2)}" y="${+y.toFixed(2)}" font-size="${size}" fill="${color}" text-anchor="${anchor}" font-weight="${weight}">${esc(s)}</text>`)
  let top = 14
  if (title) { text(words ? W / 2 : 14, 24, fit(title, Math.floor(W / 8)), { size: 14, color: ink.text, weight: 600, anchor: words ? 'middle' : 'start' }); top = 38 }

  // (From a file somebody else may have written: a color is only a color,
  // and what isn't a number is a gap.)
  const colorOr = (c, or) => (typeof c === 'string' && /^(#[0-9a-f]{3,8}|[a-z]{3,20}|(rgb|hsl)a?\([\d.,%\s/]+\)|var\(--[\w-]+\))$/i.test(c) ? c : or)
  const series = (Array.isArray(data?.series) ? data.series : []).filter((s) => Array.isArray(s?.values)).map((s, i) => ({ ...s, name: String(s.name ?? ''), values: s.values.map((v) => (Number.isFinite(v) ? v : null)), color: colorOr(s.color, colorAt(own, i, base.surface)), pale: !s.color && i >= own.length }))
  const labels = (Array.isArray(data?.labels) ? data.labels : []).map((l) => (l == null || typeof l === 'object' ? '' : l))
  const o = { type, stack, top, width: W, height: H, ink, text, up, axis, numbers, mark: marks ? (at, of) => ` data-at="${at}" data-of="${of}"` : () => '', slices: labels.map((_l, i) => colorOr(data.colors?.[i], colorAt(own, i, base.surface))), x: (Array.isArray(data?.x) ? data.x : labels.map((_l, i) => i + 1)).map((n) => (Number.isFinite(n) ? n : null)), xName: String(data?.xName ?? ''), trend }
  const empty = !series.length || series.every((s) => s.values.every((v) => v == null))
  if (empty) text(W / 2, H / 2, words ? $t('No numeric data') : $t('Select cells with numbers to chart'), { anchor: 'middle' })
  else {
    // Legend: always for two or more series, so color never works alone.
    const shown = type === 'pie' ? series.slice(0, 1) : series
    if (legend && (shown.length > 1 || isRound(type))) {
      const items = isRound(type) ? labels.map((l, i) => ({ name: l, color: o.slices[i] })) : shown
      let x = 14
      for (const item of items) {
        const name = fit(String(item.name), 18)
        const w = 16 + name.length * 6.2 + 14
        if (x + w > W - 8) { if (x === 14 || o.top > H / 3) break; x = 14; o.top += 16 }
        parts.push(`<rect x="${x}" y="${o.top}" width="10" height="10" rx="2" fill="${item.color}"/>`)
        text(x + 15, o.top + 9, name, { size: 11, color: ink.text })
        x += w
      }
      o.top += 22
    }
    if (isRound(type)) shown.forEach((s, i) => round(parts, s, labels, { ...o, nth: i, of: shown.length }))
    else if (type === 'scatter') scatter(parts, shown, o)
    else axes(parts, shown, labels, o)
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${+W.toFixed(2)} ${+H.toFixed(2)}" width="${width}" height="${height}" font-family='${font.replace(/'/g, '"')}' role="img" aria-label="${esc(title || $t('Chart'))}">${back ? `<rect width="${W}" height="${H}" fill="${back}"/>` : ''}${parts.join('')}</svg>`
}

const faint = (hex, a) => { const m = /^#(..)(..)(..)$/.exec(hex); return m ? `rgba(${m.slice(1).map((x) => parseInt(x, 16)).join(',')},${a})` : hex }

function axes (parts, series, labels, o) {
  const { type, top, width, height, ink, text, up, axis } = o
  const horizontal = type === 'bar'
  const n = labels.length
  const full = o.stack === 'full'
  // Each series as what it covers at each point: [from, to] or null.
  const heaped = (s) => Boolean(o.stack) && !(s.line && type !== 'line')
  const total = labels.map((_l, i) => sum(series.filter(heaped).map((s) => Math.abs(s.values[i] ?? 0))) || 1)
  const plus = new Array(n).fill(0)
  const minus = new Array(n).fill(0)
  const list = series.map((s, nth) => ({
    ...s,
    nth,
    line: type === 'line' || (type !== 'area' && !horizontal && Boolean(s.line)),
    area: type === 'area' && !s.line,
    heaped: heaped(s),
    spans: labels.map((_l, i) => {
      const v = s.values[i]
      if (!heaped(s)) return v == null ? null : [0, v]
      if (v == null && type !== 'area') return null
      const part = full ? (v || 0) / total[i] * 100 : v || 0
      const heap = part < 0 ? minus : plus
      heap[i] += part
      return [heap[i] - part, heap[i]]
    })
  }))
  const scaleOf = (some) => {
    const values = some.flatMap((s) => s.spans).filter(Boolean).map((x) => x[1])
    const steps = full && some.some((s) => s.heaped) ? (Math.min(0, ...values) < 0 ? [-100, -50, 0, 50, 100] : [0, 25, 50, 75, 100]) : ticks(Math.min(0, ...values), Math.max(0, ...values))
    return { steps, min: steps[0], max: steps[steps.length - 1] }
  }
  const second = !horizontal && list.some((s) => s.second) && list.some((s) => !s.second)
  const first = scaleOf(second ? list.filter((s) => !s.second) : list)
  const other = second ? scaleOf(list.filter((s) => s.second)) : null
  const say = (v) => (full ? `${v}%` : axis ? axis(v) : short(v))
  const room = (steps) => Math.max(...steps.map((s) => say(s).length)) * 6.5 + 14
  const labelW = horizontal ? Math.min(110, width * 0.35, 12 + Math.max(0, ...labels.map((l) => l.length)) * 6.2) : room(first.steps)
  const left = 10 + labelW
  // (Half of the last number along the foot goes past the end of it.)
  const right = width - (other ? room(other.steps) + 6 : horizontal ? Math.max(16, say(first.steps.at(-1)).length * 3.2 + 4) : 16)
  const bottom = height - (horizontal ? 24 : 28)
  const span = horizontal ? right - left : bottom - top
  const on = ({ min, max }) => (v) => (horizontal ? left + ((v - min) / (max - min)) * span : bottom - ((v - min) / (max - min)) * span)
  const pos = on(first)

  // Grid lines and value labels.
  for (const s of first.steps) {
    const p = +pos(s).toFixed(2)
    const line = `stroke="${s === 0 ? ink.axis : ink.grid}" stroke-width="1"/>`
    if (horizontal) {
      parts.push(`<line x1="${p}" x2="${p}" y1="${top}" y2="${bottom}" ${line}`)
      text(p, bottom + 16, say(s), { anchor: 'middle' })
    } else {
      parts.push(`<line x1="${left}" x2="${right}" y1="${p}" y2="${p}" ${line}`)
      text(left - 6, p + 4, say(s), { anchor: 'end' })
    }
  }
  if (other) for (const s of other.steps) text(right + 6, on(other)(s) + 4, short(s))

  const band = (horizontal ? bottom - top : right - left) / Math.max(1, n)
  const every = Math.max(1, Math.ceil(n / Math.max(1, Math.floor((horizontal ? bottom - top : right - left) / (horizontal ? 16 : 56)))))
  const place = (i) => (horizontal && up ? n - 1 - i : i)
  labels.forEach((l, i) => {
    if (i % every) return
    const mid = (horizontal ? top : left) + band * (place(i) + 0.5)
    if (horizontal) text(left - 6, mid + 4, fit(l, Math.floor((labelW - 12) / 6.2)), { anchor: 'end' })
    else text(mid, bottom + 17, fit(l, Math.max(3, Math.floor((band * every) / 6.5))), { anchor: 'middle' })
  })

  const tipOf = (s, i) => `<title>${esc(`${labels[i]} · ${s.name}: ${(s.format || short)(s.values[i])}`)}</title>`
  const write = (s, i, x, y, anchor = 'middle', color = ink.text) => { if (o.numbers && s.values[i] != null && n * series.length <= 60) text(x, y, (s.format || short)(s.values[i]), { size: 10, color, anchor }) }
  const zeroOf = ({ min, max }) => Math.max(min, Math.min(max, 0))
  const bars = list.filter((s) => !s.line && !s.area)

  // Areas, then columns or bars, then the lines over them.
  for (const s of list.filter((x) => x.area)) {
    const at = (i, v) => `${(left + band * (i + 0.5)).toFixed(1)},${pos(v).toFixed(1)}`
    const runs = []
    s.spans.forEach((x, i) => { if (!x) return; if (runs.length && runs.at(-1).at(-1) === i - 1) runs.at(-1).push(i); else runs.push([i]) })
    for (const run of runs) {
      const tops = run.map((i) => at(i, s.spans[i][1]))
      parts.push(`<path d="M${tops.join('L')}L${[...run].reverse().map((i) => at(i, s.heaped ? s.spans[i][0] : zeroOf(first))).join('L')}Z" fill="${s.color}" fill-opacity="${s.heaped ? 0.85 : 0.45}"><title>${esc(String(s.name))}</title></path><path d="M${tops.join('L')}" fill="none" stroke="${s.color}" stroke-width="2" stroke-linejoin="round"/>`)
    }
  }
  // One group per label, a 2 px gap between neighbors.
  const inner = band * 0.72
  const slots = o.stack ? 1 : Math.max(1, bars.length)
  const gap = Math.min(2, inner / slots / 4)
  const thick = Math.max(0.5, (inner - gap * (slots - 1)) / slots)
  bars.forEach((s, k) => {
    const p = on(s.second && other ? other : first)
    s.spans.forEach((x, i) => {
      if (!x) return
      const v = s.values[i]
      const at = (horizontal ? top : left) + band * place(i) + (band - inner) / 2 + (o.stack ? 0 : k * (thick + gap))
      const [a, b] = [p(s.heaped ? x[0] : zeroOf(s.second && other ? other : first)), p(x[1])]
      const long = Math.max(o.stack ? 0 : 1, Math.abs(b - a))
      const end = o.stack ? 0 : 4
      parts.push(`<path d="${horizontal ? bar(Math.min(a, b), at, long, thick, true, v < 0, end) : bar(at, Math.min(a, b), thick, long, false, v < 0, end)}" fill="${s.color}"${o.mark(i, s.nth)}>${tipOf(s, i)}</path>`)
      if (o.stack) { if (long > 14) write(s, i, horizontal ? (a + b) / 2 : at + thick / 2, horizontal ? at + thick / 2 + 4 : (a + b) / 2 + 4, 'middle', onColor(s.color)) } else if (horizontal) write(s, i, b + (v < 0 ? -4 : 4), at + thick / 2 + 4, v < 0 ? 'end' : 'start')
      else write(s, i, at + thick / 2, v < 0 ? b + 12 : b - 4)
    })
  })
  for (const s of list.filter((x) => x.line)) {
    const p = on(s.second && other ? other : first)
    const pts = s.spans.map((x, i) => (x ? [left + band * (i + 0.5), p(x[1])] : null))
    let d = ''
    let pen = false
    for (const q of pts) { if (!q) { pen = false; continue } d += `${pen ? 'L' : 'M'}${q[0].toFixed(1)},${q[1].toFixed(1)}`; pen = true }
    parts.push(`<path d="${d}" fill="none" stroke="${s.color}" stroke-width="2"${s.pale ? ' stroke-dasharray="6 4"' : ''} stroke-linejoin="round" stroke-linecap="round"/>`)
    if (n > 40) continue
    pts.forEach((q, i) => {
      if (!q || s.values[i] == null) return
      parts.push(`<circle cx="${q[0].toFixed(1)}" cy="${q[1].toFixed(1)}" r="4" fill="${s.color}" stroke="${ink.surface}" stroke-width="2"${o.mark(i, s.nth)}>${tipOf(s, i)}</circle>`)
      write(s, i, q[0], q[1] - 8)
    })
  }
}

// The straight line nearest to some points: { slope, from (where it meets
// the axis), fits (R², 0 to 1) }, or null.
export function lineThrough (points) {
  const n = points.length
  if (n < 2) return null
  const [mx, my] = [0, 1].map((k) => sum(points.map((p) => p[k])) / n)
  const xx = sum(points.map((p) => (p[0] - mx) ** 2))
  if (!xx) return null
  const xy = sum(points.map((p) => (p[0] - mx) * (p[1] - my)))
  const yy = sum(points.map((p) => (p[1] - my) ** 2))
  return { slope: xy / xx, from: my - xy / xx * mx, fits: yy ? xy * xy / (xx * yy) : 1 }
}

// Points, each as far along and as high as two numbers say.
function scatter (parts, series, { top, width, height, ink, text, x, xName, trend, mark }) {
  const list = series.map((s, nth) => ({ ...s, nth, points: s.values.map((v, i) => [x[i], v, i]).filter((p) => p[0] != null && p[1] != null) }))
  const all = list.flatMap((s) => s.points)
  if (!all.length) return
  const ends = (k) => { const v = all.map((p) => p[k]); const [lo, hi] = [v.reduce((a, b) => Math.min(a, b)), v.reduce((a, b) => Math.max(a, b))]; return ticks(lo > 0 && lo < (hi - lo) ? 0 : lo, hi < 0 && -hi < (hi - lo) ? 0 : hi) }
  const [across, up] = [ends(0), ends(1)]
  const left = 24 + Math.max(...up.map((n) => short(n).length)) * 6.5
  const [right, bottom] = [width - 18, height - (xName ? 42 : 28)]
  const px = (n) => left + (n - across[0]) / (across.at(-1) - across[0]) * (right - left)
  const py = (n) => bottom - (n - up[0]) / (up.at(-1) - up[0]) * (bottom - top)
  for (const n of up) { const y = +py(n).toFixed(2); parts.push(`<line x1="${left}" x2="${right}" y1="${y}" y2="${y}" stroke="${n === up[0] || n === 0 ? ink.axis : ink.grid}" stroke-width="1"/>`); text(left - 6, y + 4, short(n), { anchor: 'end' }) }
  for (const n of across) { const at = +px(n).toFixed(2); parts.push(`<line x1="${at}" x2="${at}" y1="${top}" y2="${bottom}" stroke="${n === across[0] || n === 0 ? ink.axis : ink.grid}" stroke-width="1"/>`); text(at, bottom + 16, short(n), { anchor: 'middle' }) }
  if (xName) text((left + right) / 2, bottom + 33, fit(xName, Math.floor((right - left) / 6.5)), { anchor: 'middle' })
  const r = all.length > 300 ? 2.5 : 4
  for (const s of list) {
    const line = trend ? lineThrough(s.points) : null
    if (line) {
      const xs = s.points.map((p) => p[0])
      const [a, b] = [xs.reduce((p, q) => Math.min(p, q)), xs.reduce((p, q) => Math.max(p, q))]
      parts.push(`<line x1="${px(a).toFixed(1)}" y1="${py(line.slope * a + line.from).toFixed(1)}" x2="${px(b).toFixed(1)}" y2="${py(line.slope * b + line.from).toFixed(1)}" stroke="${s.color}" stroke-width="2" stroke-dasharray="6 4"><title>${esc($t('{name}: {slope} for each 1 across (R² {fits})', { name: s.name, slope: short(line.slope), fits: line.fits.toFixed(2) }))}</title></line>`)
    }
    for (const [a, b, i] of s.points) parts.push(`<circle cx="${px(a).toFixed(1)}" cy="${py(b).toFixed(1)}" r="${r}" fill="${s.color}"${s.pale ? ' fill-opacity="0.75"' : ''} stroke="${ink.surface}" stroke-width="1.5"${mark(i, s.nth)}><title>${esc(`${s.name}: ${short(a)}, ${(s.format || short)(b)}`)}</title></circle>`)
  }
}

// Black or white, whichever can be read on a color.
function onColor (hex) {
  const m = /^#(..)(..)(..)$/.exec(hex)
  if (!m) return '#ffffff'
  const [r, g, b] = m.slice(1).map((x) => parseInt(x, 16))
  return r * 0.299 + g * 0.587 + b * 0.114 > 150 ? '#1f2430' : '#ffffff'
}

function round (parts, s, labels, { type, top, width, height, slices, ink, text, numbers, mark, nth, of }) {
  const vals = s.values.map((v) => (v != null && v > 0 ? v : 0))
  const total = sum(vals)
  if (!total) return
  const cx = width / 2
  const cy = top + (height - top) / 2
  const whole = Math.max(20, Math.min(width / 2 - 20, (height - top) / 2 - 12))
  // (A ring for each series, the first inside.)
  const thick = whole * 0.42 / of
  const hole = type === 'ring' ? whole * 0.58 + thick * nth : 0
  const r = type === 'ring' ? hole + thick : whole
  const at = (t, q) => `${(cx + q * Math.cos(t)).toFixed(2)},${(cy + q * Math.sin(t)).toFixed(2)}`
  let a = -Math.PI / 2
  vals.forEach((v, i) => {
    if (!v) return
    const b = a + (v / total) * Math.PI * 2
    const tip = `<title>${esc(`${labels[i]}: ${s.format ? s.format(v) : short(v)} (${Math.round((v / total) * 100)}%)`)}</title>`
    if (v === total) {
      parts.push(hole ? `<circle cx="${cx}" cy="${cy}" r="${(r + hole) / 2}" fill="none" stroke="${slices[i]}" stroke-width="${r - hole}"${mark(i, nth)}>${tip}</circle>` : `<circle cx="${cx}" cy="${cy}" r="${r}" fill="${slices[i]}"${mark(i, nth)}>${tip}</circle>`)
    } else {
      const big = b - a > Math.PI ? 1 : 0
      const d = hole ? `M${at(a, r)}A${r},${r} 0 ${big} 1 ${at(b, r)}L${at(b, hole)}A${hole},${hole} 0 ${big} 0 ${at(a, hole)}Z` : `M${cx},${cy}L${at(a, r)}A${r},${r} 0 ${big} 1 ${at(b, r)}Z`
      parts.push(`<path d="${d}" fill="${slices[i]}"${ink.surface && ink.surface !== 'none' ? ` stroke="${ink.surface}" stroke-width="2"` : ''}${mark(i, nth)}>${tip}</path>`)
    }
    if (numbers && v / total > 0.04) { const m = (a + b) / 2; const q = hole ? (r + hole) / 2 : r * 0.68; text(cx + q * Math.cos(m), cy + q * Math.sin(m) + 4, numbers === 'percent' ? `${Math.round(v / total * 100)}%` : s.format ? s.format(v) : short(v), { size: 10, anchor: 'middle', color: onColor(slices[i]) }) }
    a = b
  })
}
