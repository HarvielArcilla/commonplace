// Read-only slides, drawn the same way everywhere they appear: the strip of
// thumbnails, presenting (on this screen or another), printing and history.

import * as Y from 'yjs'
import { readSlide, theme, WIDTH, HEIGHT } from '@commonplace/slides/model'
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

// What a box shows besides its words: a picture, an outline, or a thing
// from a file.
export function boxArt (e) {
  const mirror = e.flip ? `transform:scale(${e.flip.includes('h') ? -1 : 1},${e.flip.includes('v') ? -1 : 1})` : null
  if (e.type === 'shape' && e.path) {
    const svg = document.createElementNS(SVG, 'svg')
    svg.setAttribute('class', 'slide-outline')
    if (mirror) svg.setAttribute('style', mirror)
    const path = document.createElementNS(SVG, 'path')
    const line = /^(line|.*Connector\d?)$/.test(e.shape || '')
    for (const [k, v] of Object.entries({ d: fitPath(e.path, e.w, e.h), fill: line ? 'none' : e.fill || 'none', stroke: e.stroke || 'none', 'stroke-width': e.strokeW || 1 })) path.setAttribute(k, v)
    svg.append(path)
    return svg
  }
  if (e.type === 'image' || (e.type === 'kept' && e.src && !e.rows)) {
    const [l, t, r, b] = e.crop || [0, 0, 0, 0]
    const img = el('img', { src: e.src, alt: e.alt || e.label || '', draggable: 'false' })
    if (e.crop) Object.assign(img.style, { position: 'absolute', width: `${100 / (1 - l - r)}%`, height: `${100 / (1 - t - b)}%`, left: `${-100 * l / (1 - l - r)}%`, top: `${-100 * t / (1 - t - b)}%` })
    return el('div', { class: 'slide-picture', style: mirror }, img)
  }
  if (e.type !== 'kept') return null
  if (e.rows) return el('table', { class: 'slide-table' }, el('tbody', {}, ...e.rows.map((r) => el('tr', {}, ...r.map((c) => el('td', {}, c))))))
  return el('div', { class: 'slide-kept' }, e.label || '')
}

// What a slide's layout puts behind it.
export function renderBackdrop (s, t) {
  return el('div', { class: 'slide-backdrop', 'aria-hidden': 'true' }, ...s.backdrop.map((e) => {
    const box = el('div', { class: `slide-el slide-${e.type}`, 'data-valign': e.valign || 'top', 'data-shape': e.path ? '' : e.shape || '' }, boxArt(e), e.words?.trim() ? el('div', { class: 'slide-el-text' }, el('div', { class: 'slide-text' }, ...e.words.split('\n').map((w) => el('p', {}, w || ' ')))) : null)
    Object.assign(box.style, boxStyle(e, t))
    return box
  }))
}

export function renderSlide (ydoc, slideId) {
  const s = readSlide(ydoc, slideId)
  const t = theme(ydoc)
  const node = el('div', { class: 'slide-static', style: `background:${s?.bg || '#fff'};font-family:${t.font};color:${t.fg}` })
  if (s?.backdrop.length) node.append(renderBackdrop(s, t))
  for (const e of s?.elements || []) {
    const box = el('div', { class: `slide-el slide-${e.type}`, 'data-valign': e.valign || 'top', 'data-shape': e.path ? '' : e.shape || '' }, boxArt(e))
    Object.assign(box.style, boxStyle(e, t))
    if (e.text) box.append(el('div', { class: 'slide-el-text' }, el('div', { class: 'slide-text' }, ...fragmentToDom(e.text))))
    node.append(box)
  }
  return node
}

// Rich text from a fragment as DOM nodes (text is set as text, never HTML).
function fragmentToDom (frag) {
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
