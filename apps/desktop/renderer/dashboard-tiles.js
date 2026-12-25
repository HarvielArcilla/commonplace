// What a dashboard's tiles look like: a chart, a number, a table, words.

import { $t, locale } from '@commonplace/words'
import { chartSvg } from '@commonplace/sheets/chart-draw'
import { formatValue } from '@commonplace/sheets/model'
import { mathMarkdown } from './math-markdown.js'
import { clean } from './rendered.js'
import { isDark } from './theme.js'
import { cp } from './state.js'
import { el } from './ui.js'

// Large numbers are said short (12.3K), and all along an axis the same way.
const UNITS = [[1e9, 'B', 1e9], [1e6, 'M', 1e6], [1e4, 'K', 1e3]] // from, said as, of
const unitFor = (n, style) => (style?.nf === 'percent' || style?.fmt ? null : UNITS.find(([from]) => Math.abs(n) >= from) || null)
export function inWords (v, style, unit = null) {
  if (v == null) return '–'
  if (typeof v === 'boolean') return v ? $t('Yes') : $t('No')
  if (typeof v !== 'number') return /^\d{4}-\d{2}-\d{2}/.test(v) ? new Date(v.length > 10 ? v : `${v}T12:00`).toLocaleDateString(locale(), { month: 'short', day: 'numeric', year: 'numeric' }) : String(v)
  if (unit && v) {
    const n = v / unit[2]
    const o = { maximumFractionDigits: Math.abs(n) >= 100 ? 0 : 1 }
    return `${n.toLocaleString(locale(), style?.nf === 'currency' ? { ...o, style: 'currency', currency: style.cur || 'USD', minimumFractionDigits: 0 } : o)}${unit[1]}`
  }
  return style ? formatValue(v, style) : v.toLocaleString(locale(), { maximumFractionDigits: Math.abs(v) >= 100 ? 0 : 2 })
}
const short = (v, style) => inWords(v, style, typeof v === 'number' ? unitFor(v, style) : null)

const uiFont = () => getComputedStyle(document.body).getPropertyValue('--ui').trim() || 'sans-serif'

// onPick(i): the thing at i on the axis was clicked. chosen: those shown full
// strength, or null for all.
export function chartTile (a, { type = 'column', stack = '' }, { width, height, onPick = null, chosen = null }) {
  const style = a.series[0]?.style
  const box = el('div', { class: 'dt-chart' })
  if (!a.series.length || a.series.every((s) => s.values.every((v) => v == null))) { box.append(el('p', { class: 'dt-none' }, $t('No data'))); return box }
  const heap = (i) => a.series.reduce((n, x) => (stack ? n + Math.abs(x.values[i] || 0) : Math.max(n, Math.abs(x.values[i] || 0))), 0)
  const unit = unitFor(a.labels.reduce((n, _, i) => Math.max(n, heap(i)), 0), style)
  box.innerHTML = chartSvg({ labels: a.labels, series: a.series.map((s) => ({ ...s, format: (n) => inWords(n, s.style) })) }, { type, stack, width: Math.max(80, width), height: Math.max(60, height), dark: isDark(), surface: null, font: uiFont(), marks: Boolean(onPick), axis: (n) => inWords(n, style, unit) })
  if (!onPick) return box
  for (const n of box.querySelectorAll('[data-at]')) { const i = Number(n.dataset.at); n.classList.add('dt-mark'); if (chosen && !chosen.has(a.keys[i])) n.classList.add('dim') }
  box.addEventListener('click', (e) => { const n = e.target.closest('[data-at]'); if (n) { e.stopPropagation(); onPick(Number(n.dataset.at)) } })
  return box
}

// trend: { now, before, line, step } or null.
export function numberTile (a, trend) {
  const { style } = a.totals[0]
  const v = trend ? trend.now : a.total[0]
  const box = el('div', { class: 'dt-number' }, el('strong', { title: inWords(v, style) }, short(v, style)))
  if (!trend) return box
  const { before, step } = trend
  const by = typeof v === 'number' && before ? (v - before) / Math.abs(before) : null
  const than = { day: 'yesterday', week: $t('last week'), month: $t('last month'), quarter: $t('last quarter'), year: $t('last year') }[step]
  box.append(el('p', { class: 'dt-than' }, by == null ? $t('{hasBefore, select, true {{short}} other {None}} {than}', { short: before ? short(before, style) : '', hasBefore: Boolean(before), than }) : el('span', {}, el('b', {}, `${by >= 0 ? '▲' : '▼'} ${Math.abs(by).toLocaleString(locale(), { style: 'percent', maximumFractionDigits: Math.abs(by) < 0.1 ? 1 : 0 })}`), ' ', $t('vs. {than} ({short})', { than, short: short(before, style) }))))
  const line = trend.line.map((x) => (typeof x === 'number' ? x : null))
  if (line.filter((x) => x != null).length > 1) box.append(spark(line))
  return box
}
function spark (line) {
  const nums = line.filter((x) => x != null)
  const [lo, hi] = [Math.min(...nums), Math.max(...nums)]
  const at = (v, i) => `${(i / (line.length - 1) * 100).toFixed(1)},${(26 - (hi > lo ? (v - lo) / (hi - lo) : 0.5) * 22).toFixed(1)}`
  const pts = line.map((v, i) => (v == null ? null : at(v, i))).filter(Boolean)
  return el('div', { class: 'dt-spark', html: `<svg viewBox="0 0 100 30" preserveAspectRatio="none" aria-hidden="true"><path d="M${pts.join('L')}" fill="none" stroke="currentColor" stroke-width="1.6" vector-effect="non-scaling-stroke" stroke-linejoin="round"/></svg>` })
}

// Groups read across, or a plain list.
export function tableTile (a) {
  if (a.rows) {
    const right = a.cols.map((c) => c.kind === 'number')
    return grid(a.cols.map((c) => c.name), a.rows.map((r) => r.map((v, i) => (v == null ? '' : inWords(v, a.cols[i].style)))), right, a.more ? $t('and {n} more', { n: a.more.toLocaleString(locale()) }) : null)
  }
  if (!a.by) return grid(a.totals.map((t) => t.name), [a.total.map((v, i) => inWords(v, a.totals[i].style))], a.total.map(() => true))
  return grid([a.by, ...a.series.map((s) => s.name)], a.labels.map((l, i) => [l, ...a.series.map((s) => inWords(s.values[i], s.style))]), [false, ...a.series.map(() => true)])
}
const grid = (heads, rows, right, more = null) => el('div', { class: 'dt-table' }, rows.length
  ? el('table', {}, el('thead', {}, el('tr', {}, ...heads.map((h, i) => el('th', { class: right[i] ? 'num' : null }, h)))), el('tbody', {}, ...rows.map((r) => el('tr', {}, ...r.map((v, i) => el('td', { class: right[i] ? 'num' : null }, v))))))
  : el('p', { class: 'dt-none' }, $t('No data')), more ? el('p', { class: 'dt-more' }, more) : null)

const WORDS = ':host{display:block} :first-child{margin-top:0} h1,h2,h3{font-family:var(--display);font-weight:400;line-height:1.15;margin:.6em 0 .3em} h1{font-size:28px} h2{font-size:22px} h3{font-size:17px} p,ul,ol{margin:0 0 .6em} a{color:var(--accent)} img{max-width:100%} table{border-collapse:collapse} td,th{padding:3px 10px 3px 0;border-bottom:1px solid var(--rule);text-align:left}'
export function wordsTile (words) {
  const host = el('div', { class: 'dt-words' })
  const root = host.attachShadow({ mode: 'open' }) // (their styles stay theirs)
  root.innerHTML = `<style>${WORDS}</style>${clean(mathMarkdown(words || ''))}`
  root.addEventListener('click', (e) => { const a = e.composedPath().find((n) => n.tagName === 'A'); if (a) { e.preventDefault(); cp.openLink(a.href) } })
  return host
}
