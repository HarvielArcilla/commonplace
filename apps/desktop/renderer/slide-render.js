// Read-only slides, drawn the same way everywhere they appear: the strip of
// thumbnails, presenting (on this screen or another), printing and history.

import * as Y from 'yjs'
import { readSlide, slideIds, theme, chartOf, WIDTH, HEIGHT } from '@commonplace/slides/model'
import { readGrid, spansOf, cellLook } from '@commonplace/slides/grid'
import { chartSvg } from '@commonplace/sheets/chart-draw'
import { formatValue } from '@commonplace/sheets/model'
import { isLine } from '@commonplace/slides/shapes'
import { alongWay } from '@commonplace/slides/builds'
import { el } from './ui.js'

// A slide drawn at `k` times its size.
export function scaled (node, k) {
  node.style.transform = `scale(${k})`
  node.style.transformOrigin = '0 0'
  return el('div', { class: 'slide-scaled', style: `width:${WIDTH * k}px;height:${HEIGHT * k}px` }, node)
}

// The color of a box's text: its own, the theme's title color for titles,
// or (empty) the slide's text color.
export const textColor = (e, t) => e.color || (e.role === 'title' && t.title !== t.fg ? t.title : '')

// How a box is placed and dressed, for its style attribute.
export function boxStyle (e, t) {
  const plain = e.type === 'shape' && !e.path
  return {
    left: `${e.x}px`,
    top: `${e.y}px`,
    width: `${e.w}px`,
    height: `${e.h}px`,
    zIndex: String(e.z || 0),
    fontSize: `${e.size || 20}px`,
    textAlign: e.align || 'left',
    fontWeight: e.bold ? '700' : '',
    color: textColor(e, t),
    background: plain ? e.fill || 'transparent' : '',
    border: plain && e.stroke ? `${e.strokeW || 1}px solid ${e.stroke}` : '',
    transform: e.rot ? `rotate(${e.rot}deg)` : ''
  }
}

// An outline drawn for a box 1000 wide and high, at another size.
const fitPath = (d, w, h) => d.replace(/([MLHVCQAZ])([^MLHVCQAZ]*)/g, (_all, c, rest) => {
  const n = rest.trim().split(/[\s,]+/).filter(Boolean).map(Number)
  const size = (i) => c === 'H' ? w : c === 'V' ? h : c === 'A' ? [w, h, 0, 0, 0, w, h][i % 7] : i % 2 ? h : w
  return c + n.map((v, i) => (size(i) ? Math.round(v * size(i) / 100) / 10 : v)).join(' ')
})
const SVG = 'http://www.w3.org/2000/svg'

// (Named by how it looks, as the same line can be drawn in several places.)
const headId = (e) => `arrow-${String(e.stroke || '').replace(/\W/g, '')}`
function arrowhead (e) {
  const m = document.createElementNS(SVG, 'marker')
  for (const [k, v] of Object.entries({ id: headId(e), viewBox: '0 0 10 10', refX: 8.5, refY: 5, markerWidth: 4.5, markerHeight: 4.5, orient: 'auto-start-reverse' })) m.setAttribute(k, v)
  const p = document.createElementNS(SVG, 'path')
  p.setAttribute('d', 'M0 0L10 5L0 10z')
  p.setAttribute('fill', e.stroke || 'currentColor')
  m.append(p)
  return m
}

// What a box shows besides its words: a picture, an outline, or a thing
// from a file.
export function boxArt (e) {
  const mirror = e.flip ? `transform:scale(${e.flip.includes('h') ? -1 : 1},${e.flip.includes('v') ? -1 : 1})` : null
  if (e.type === 'shape' && e.path) {
    const svg = document.createElementNS(SVG, 'svg')
    svg.setAttribute('class', 'slide-outline')
    if (mirror) svg.setAttribute('style', mirror)
    const path = document.createElementNS(SVG, 'path')
    const line = isLine(e.shape) || Boolean(e.ends)
    for (const [k, v] of Object.entries({ d: fitPath(e.path, e.w, e.h), fill: line ? 'none' : e.fill || 'none', stroke: e.stroke || 'none', 'stroke-width': e.strokeW || 1 })) path.setAttribute(k, v)
    if (e.ends) svg.append(arrowhead(e))
    for (const [at, k] of [['start', 'marker-start'], ['end', 'marker-end']]) if ([at, 'both'].includes(e.ends)) path.setAttribute(k, `url(#${headId(e)})`)
    svg.append(path)
    // (Wide enough to press on.)
    if (line) { const grip = path.cloneNode(); grip.setAttribute('stroke', 'transparent'); grip.setAttribute('stroke-width', Math.max(14, (e.strokeW || 1) + 8)); grip.removeAttribute('marker-start'); grip.removeAttribute('marker-end'); svg.append(grip) }
    return svg
  }
  if (e.type === 'image' || (e.type === 'kept' && e.src)) {
    const [l, t, r, b] = e.crop || [0, 0, 0, 0]
    const img = el('img', { src: e.src, alt: e.alt || e.label || '', draggable: 'false' })
    if (e.crop) Object.assign(img.style, { position: 'absolute', width: `${100 / (1 - l - r)}%`, height: `${100 / (1 - t - b)}%`, left: `${-100 * l / (1 - l - r)}%`, top: `${-100 * t / (1 - t - b)}%` })
    return el('div', { class: 'slide-picture', style: mirror }, img)
  }
  if (e.type !== 'kept') return null
  return el('div', { class: 'slide-kept' }, e.label || '')
}

// How a table's cell looks, for its style attribute.
export function cellStyle (cell, look) {
  const x = cell || {}
  const fill = x.fill || look.fill
  const line = look.line ? `1px solid ${look.line}` : ''
  const [l, t, r, b] = x.edges || []
  return Object.entries({
    'font-size': `${x.size || 18}px`,
    color: x.color || look.color,
    'font-weight': (x.bold ?? look.bold) ? '700' : '400',
    'text-align': x.align,
    'vertical-align': x.valign || 'top',
    background: fill && fill !== 'none' ? fill : '',
    'border-left': l || line,
    'border-top': t || line,
    'border-right': r || line,
    'border-bottom': b || line
  }).filter(([, v]) => v).map(([k, v]) => `${k}:${v}`).join(';')
}

// A table's columns and rows by their share of it.
export function fitTable (table, e, g) {
  const share = (kind, whole) => { const list = g[kind].map((id) => g.about(id).size || 20); const all = list.reduce((a, b) => a + b, 0); return list.map((x) => x / all * whole) }
  share('cols', e.w).forEach((w, i) => { table.querySelectorAll('col')[i].style.width = `${w}px` })
  share('rows', e.h).forEach((h, i) => { table.rows[i].style.height = `${h}px` })
}

export function tableNode (e) {
  const g = readGrid(e.grid)
  const spans = spansOf(g)
  const table = el('table', { class: 'slide-table' }, el('colgroup', {}, ...g.cols.map(() => el('col'))), el('tbody', {}, ...g.rows.map((r, i) => el('tr', {}, ...g.cols.map((c, j) => {
    const key = `${r}:${c}`
    if (spans.covered.has(key)) return null
    const span = spans.from.get(key)
    const cell = g.cell(r, c)
    return el('td', { 'data-cell': key, rowspan: span?.rows > 1 ? String(span.rows) : null, colspan: span?.cols > 1 ? String(span.cols) : null, style: cellStyle(cell, cellLook(e, i, j, g.rows.length, g.cols.length)) }, el('div', { class: 'slide-text' }, ...(cell?.text ? fragmentToDom(cell.text) : [])))
  })))))
  fitTable(table, e, g)
  return table
}

export function chartNode (e, t) {
  const data = chartOf(e)
  const g = readGrid(e.grid)
  data.series.forEach((s, i) => { const { fmt } = g.about(g.cols[i + 1]); if (fmt) s.format = (n) => formatValue(n, { fmt }) })
  const node = el('div', { class: 'slide-chart' })
  const percent = /%/.test(g.about(g.cols[1])?.fmt || '') && data.series[0].format
  // (Everything said in it is set as text by chartSvg.)
  node.innerHTML = chartSvg(data, { type: e.kind, stack: e.stack || '', title: e.title === true ? (data.series.length === 1 ? data.series[0].name : '') : e.title || '', width: e.w, height: e.h, scale: 1.3, ink: e.ink || t.fg, surface: e.fill || null, font: t.font, legend: Boolean(e.legend), up: e.up, numbers: e.numbers || false, axis: percent || null })
  return node
}

const gridNode = (e, t) => (e.type === 'table' ? tableNode(e) : e.type === 'chart' ? chartNode(e, t) : null)

// What a slide's layout puts behind it.
// n: the slide's number.
export function renderBackdrop (s, t, n) {
  return el('div', { class: 'slide-backdrop', 'aria-hidden': 'true' }, ...s.backdrop.map((e) => {
    const box = el('div', { class: `slide-el slide-${e.type}`, 'data-valign': e.valign || 'top', 'data-shape': e.path ? '' : e.shape || '' }, boxArt(e) || gridNode(e, t), e.text && !e.field ? el('div', { class: 'slide-el-text' }, el('div', { class: 'slide-text' }, ...fragmentToDom(e.text))) : e.words?.trim() ? el('div', { class: 'slide-el-text' }, el('div', { class: 'slide-text' }, ...e.words.split('\n').map((w) => el('p', {}, w || ' ')))) : null)
    if (e.field) showNumber(box, n)
    Object.assign(box.style, boxStyle(e, t))
    return box
  }))
}

// What a box that holds the slide's number says.
export function showNumber (box, n) {
  let text = box.querySelector(':scope > .slide-el-text')
  if (!text) box.append(text = el('div', { class: 'slide-el-text' }, el('div', { class: 'slide-text' }, el('p'))))
  text.querySelector('p').textContent = String(n)
}

export function renderSlide (ydoc, slideId) {
  const s = readSlide(ydoc, slideId)
  const t = theme(ydoc)
  const node = el('div', { class: 'slide-static', style: `background:${s?.bg || '#fff'};font-family:${t.font};color:${t.fg}` })
  if (s?.backdrop.length) node.append(renderBackdrop(s, t, slideIds(ydoc).indexOf(slideId) + 1))
  for (const e of s?.elements || []) {
    const box = el('div', { class: `slide-el slide-${e.type}`, 'data-box': e.id, 'data-valign': e.valign || 'top', 'data-shape': e.path ? '' : e.shape || '' }, boxArt(e) || gridNode(e, t))
    Object.assign(box.style, boxStyle(e, t))
    if (e.field) showNumber(box, slideIds(ydoc).indexOf(slideId) + 1)
    else if (e.text) box.append(el('div', { class: 'slide-el-text' }, el('div', { class: 'slide-text' }, ...fragmentToDom(e.text))))
    node.append(box)
  }
  return node
}

// A slide partway through its animations: what the first `done` clicks bring
// is there, the rest isn't yet. fresh: what the last of them brought arrives.
export function showSteps (node, steps, done, fresh = false) {
  const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches
  const at = new Map() // box -> how far it has moved
  const first = new Set() // boxes and lines whose first turn has been seen
  steps.forEach((step, i) => {
    for (const { id, kind, how, line, ...way } of step) {
      const box = node.querySelector(`[data-box="${CSS.escape(id)}"]`)
      const p = line == null ? null : box?.querySelectorAll('.slide-text p')[line]
      const part = p ? (p.parentNode.matches('li') && p.parentNode.firstChild === p ? p.parentNode : p) : box
      if (!part || (line != null && !p)) continue
      // (A line's own say, so one inside a line that isn't there yet can show.)
      const see = (on) => { part.style.visibility = on ? 'visible' : 'hidden'; if (p) p.style.visibility = part.style.visibility }
      const now = fresh && i === done - 1
      if (kind === 'enter') {
        // (One that left before it came back in: there, then gone, then there.)
        if (i < done || !first.has(part)) see(i < done)
        if (now) part.classList.add(`arrive-${how}`)
      }
      first.add(part)
      if (i >= done) continue
      if (kind === 'exit') {
        if (now && how !== 'vanish') part.classList.add(`leave-${how}`)
        else { see(false); for (const x of box.querySelectorAll('.slide-text *')) x.style.visibility = 'hidden' }
      } else if (kind === 'stress') { if (now) part.classList.add(`stress-${how}`) } else if (kind === 'travel') {
        const from = at.get(box) || { x: 0, y: 0 }
        const to = { x: from.x + way.x, y: from.y + way.y }
        at.set(box, to)
        box.style.translate = `${to.x}px ${to.y}px`
        // (Once it's on the page, where an animation can run.)
        if (now && !still) requestAnimationFrame(() => box.animate(Array.from({ length: 25 }, (_, n) => { const a = alongWay(way, n / 24); return { translate: `${from.x + a.x}px ${from.y + a.y}px` } }), { duration: 900, easing: 'cubic-bezier(.4, .1, .2, 1)' }))
      }
    }
  })
  return node
}

// Rich text from a fragment as DOM nodes (text is set as text, never HTML).
export function fragmentToDom (frag) {
  const tags = { paragraph: 'p', bulletList: 'ul', orderedList: 'ol', listItem: 'li', hardBreak: 'br' }
  const walk = (node) => {
    if (node instanceof Y.XmlText) {
      return node.toDelta().map((d) => {
        if (typeof d.insert !== 'string') return null
        let out = document.createTextNode(d.insert)
        const a = d.attributes || {}
        const wrap = (tag, style) => { const w = document.createElement(tag); if (style) w.style.cssText = style; w.append(out); out = w }
        if (a.bold) wrap('strong')
        if (a.italic) wrap('em')
        if (a.underline) wrap('u')
        if (a.strike) wrap('s')
        if (a.textStyle) wrap('span', `${a.textStyle.color ? `color:${a.textStyle.color};` : ''}${a.textStyle.fontSize ? `font-size:${a.textStyle.fontSize};` : ''}`)
        return out
      }).filter(Boolean)
    }
    const tag = tags[node.nodeName]
    if (!tag) return node.toArray().flatMap(walk)
    const n = document.createElement(tag)
    for (const c of node.toArray().flatMap(walk)) n.append(c)
    if (tag === 'p' && !n.childNodes.length) n.append(document.createElement('br'))
    return [n]
  }
  return frag.toArray().flatMap(walk)
}
