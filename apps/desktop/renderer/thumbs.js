// A file in miniature, from what the Drive knows of it without opening it:
// for the Drive's icons, templates, and peeking at a link.

import { $t, locale } from '@commonplace/words'
import { el, svg } from './ui.js'
import { kindIcon } from './icons.js'
import { cover, canCover } from './covers.js'

// Miniature of the first page. Paged docs show as a sheet; markdown as a ruled card.
export function thumbnail (f) {
  const text = f.preview || ''
  if (f.waitingForPeer) return el('div', { class: 'thumb thumb-waiting', 'aria-hidden': 'true' }, el('span', {}, $t('Not here yet')))
  if (f.kind === 'paged') {
    return el('div', { class: 'thumb thumb-paged', 'aria-hidden': 'true' },
      el('div', { class: 'thumb-sheet' }, el('p', {}, text.slice(0, 380) || ' ')))
  }
  if (f.kind === 'sheet') {
    const grid = f.thumb?.grid || []
    return el('div', { class: 'thumb thumb-grid', 'aria-hidden': 'true' },
      el('table', {}, el('tbody', {}, ...Array.from({ length: 6 }, (_, r) => el('tr', {}, ...Array.from({ length: 4 }, (_, c) => el('td', {}, grid[r]?.[c] || '')))))))
  }
  if (f.kind === 'table') {
    const t = f.thumb || { head: [], rows: [] }
    return el('div', { class: 'thumb thumb-table', 'aria-hidden': 'true' },
      el('table', {}, el('thead', {}, el('tr', {}, ...t.head.map((h) => el('th', {}, h)))),
        el('tbody', {}, ...t.rows.map((r) => el('tr', {}, ...r.map((c) => el('td', {}, c.c ? el('span', { class: `opt opt-${c.c}` }, c.t) : c.t)))))))
  }
  if (f.kind === 'slides') {
    const t = f.thumb
    const k = 168 / 960
    const slide = el('div', { class: 'thumb-slide', style: `background:${t?.bg || '#fff'};font-family:${t?.font || 'inherit'}` },
      ...(t?.boxes || []).map((b) => el('div', {
        class: `thumb-box thumb-box-${b.type}`,
        style: `left:${b.x * k}px;top:${b.y * k}px;width:${b.w * k}px;height:${b.h * k}px;font-size:${Math.max(4, b.size * k)}px;text-align:${b.align};${b.bold ? 'font-weight:700;' : ''}${b.fill ? `background:${b.fill};` : ''}`
      }, b.text)))
    if (canCover(f)) cover(slide, f)
    return el('div', { class: 'thumb thumb-slides', 'aria-hidden': 'true' }, slide,
      t?.count > 1 ? el('span', { class: 'thumb-count-badge' }, $t('{count} slides', { count: t.count })) : null)
  }
  if (f.kind === 'project') {
    const lists = f.thumb?.lists || []
    return el('div', { class: 'thumb thumb-tasks', 'aria-hidden': 'true' }, ...lists.slice(0, 3).map((l) => el('div', { class: 'tt-list' },
      el('span', { class: 'tt-name' }, l.name),
      ...l.cards.slice(0, 3).map((c) => el('span', { class: `tt-card${c.done ? ' done' : ''}` }, c.title || ' ')))))
  }
  if (f.kind === 'calendar') {
    const t = f.thumb
    if (!t) return el('div', { class: 'thumb thumb-cal', 'aria-hidden': 'true' })
    const cells = [...Array(t.startsOn).fill(null), ...Array.from({ length: t.days }, (_, i) => i + 1)]
    return el('div', { class: 'thumb thumb-cal', 'aria-hidden': 'true' },
      el('span', { class: 'tc-month' }, new Date(t.year, t.month, 1).toLocaleDateString(locale(), { month: 'long' })),
      el('div', { class: 'tc-grid' }, ...cells.map((d) => el('span', { class: `tc-day${d === t.today ? ' today' : ''}${d && t.busy[d] ? ' busy' : ''}`, style: d && t.busy[d] ? `--ev:${t.busy[d]}` : null }, d ? String(d) : ''))))
  }
  if (f.kind === 'whiteboard' || f.kind === 'design') {
    const box = boardThumb(f.thumb?.shapes || [])
    if (canCover(f)) cover(box, f)
    return box
  }
  if (f.kind === 'map') {
    const box = el('div', { class: 'thumb thumb-file', 'aria-hidden': 'true' }, svg(kindIcon('map')))
    if (canCover(f)) cover(box, f)
    return box
  }
  if ((f.kind === 'paint' || f.kind === 'solid') && f.thumb?.image) return el('div', { class: 'thumb thumb-image', 'aria-hidden': 'true' }, el('img', { src: f.thumb.image, alt: '' }))
  if (f.kind === 'dashboard') {
    const tiles = f.thumb?.tiles || []
    const tall = Math.max(12, ...tiles.map((t) => t.y + t.h))
    return el('div', { class: 'thumb thumb-dash', 'aria-hidden': 'true' }, ...tiles.map((t) => el('i', { class: `td-${t.kind}${t.type ? ` td-${t.type}` : ''}`, style: `left:${t.x / 12 * 100}%;top:${t.y / tall * 100}%;width:${t.w / 12 * 100}%;height:${t.h / tall * 100}%` })))
  }
  if (f.kind === 'music') {
    return el('div', { class: 'thumb thumb-music', 'aria-hidden': 'true' }, ...(f.thumb?.rows || []).map(([color, spans]) => el('div', { style: `--c:${color}` }, ...spans.map(([a, b]) => el('i', { style: `left:${a * 100}%;width:${(b - a) * 100}%` })))))
  }
  if (f.kind === 'file') {
    const t = f.thumb
    if (t?.image) return el('div', { class: 'thumb thumb-image', 'aria-hidden': 'true' }, el('img', { src: t.image, alt: '' }))
    const box = el('div', { class: `thumb thumb-file${t?.risky ? ' risky' : ''}`, 'aria-hidden': 'true' }, svg(kindIcon('file', t?.kind)), el('span', { class: 'tfile-ext' }, (t?.ext || 'file').slice(0, 7)))
    if (canCover(f)) cover(box, f)
    return box
  }
  if (f.kind === 'form') {
    const t = f.thumb || { questions: [] }
    return el('div', { class: 'thumb thumb-form', 'aria-hidden': 'true' },
      el('div', { class: 'tf-sheet' }, ...t.questions.slice(0, 3).map((q) => el('div', { class: 'tf-q' },
        el('span', { class: 'tf-title' }, q.title),
        ...(q.options.length ? q.options.slice(0, 2).map((o) => el('span', { class: 'tf-opt' }, o)) : [el('span', { class: 'tf-line' })])))),
      t.responses ? el('span', { class: 'thumb-count-badge' }, $t('{n, plural, one {# answer} other {# answers}}', { n: t.responses })) : null)
  }
  return el('div', { class: 'thumb thumb-markdown', 'aria-hidden': 'true' }, el('p', {}, text.slice(0, 300) || ' '))
}

// A whiteboard in miniature (the model has already scaled it to 160 x 100).
function boardThumb (shapes) {
  const ns = 'http://www.w3.org/2000/svg'
  const svgNode = document.createElementNS(ns, 'svg')
  svgNode.setAttribute('viewBox', '-6 -6 172 112')
  const add = (tag, attrs) => { const n = document.createElementNS(ns, tag); for (const [k, val] of Object.entries(attrs)) n.setAttribute(k, val); svgNode.append(n) }
  for (const s of shapes) {
    const color = s.color || '#8a8f9b'
    if (s.type === 'pen' && s.points?.length > 2) add('polyline', { points: s.points.map((n, i) => n + (i % 2 ? s.y : s.x)).join(' '), fill: 'none', stroke: color, 'stroke-width': 1.2 })
    else if (s.type === 'arrow' || s.type === 'line') add('line', { x1: s.x, y1: s.y, x2: s.x + s.w, y2: s.y + s.h, stroke: color, 'stroke-width': 1.2 })
    else if (s.type === 'ellipse') add('ellipse', { cx: s.x + s.w / 2, cy: s.y + s.h / 2, rx: Math.abs(s.w / 2), ry: Math.abs(s.h / 2), fill: color, stroke: '#1f2430', 'stroke-width': 0.6 })
    else if (s.type === 'text') add('rect', { x: s.x, y: s.y + s.h * 0.3, width: s.w * 0.7, height: Math.max(1.5, s.h * 0.25), fill: color, opacity: 0.5 })
    else add('rect', { x: s.x, y: s.y, width: s.w, height: s.h, rx: 1, fill: color, ...(s.type === 'rect' ? { stroke: '#1f2430', 'stroke-width': 0.6 } : {}) })
  }
  return el('div', { class: 'thumb thumb-board', 'aria-hidden': 'true' }, svgNode)
}
