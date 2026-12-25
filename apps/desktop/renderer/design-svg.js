// An SVG brought into a design as shapes that can be changed, and a shape's
// look as CSS. The browser reads the file and works out where everything ends
// up; nothing in it runs or is fetched.

import { $t } from '@commonplace/words'
import { addShape, makeGroup } from '@commonplace/whiteboard/model'
import { nodesFrom } from '@commonplace/design/combine'
import { pathFields } from '@commonplace/design/path'
import { FACE, adopt } from '@commonplace/design/model'
import { faceNamed, stackOf } from '@commonplace/type'

const MOST = 2000
const hex = (value) => {
  const m = /^rgba?\((\d+), (\d+), (\d+)(?:, ([\d.]+))?\)$/.exec(value)
  if (!m || Number(m[4] ?? 1) === 0) return null
  return `#${m.slice(1, 4).map((n) => Number(n).toString(16).padStart(2, '0')).join('')}`
}

const num = (n, name, or = 0) => { const x = n[name]?.baseVal?.value; return Number.isFinite(x) ? x : or }
function pathOf (n) {
  const points = () => [...n.points].map((p) => `${p.x} ${p.y}`).join('L')
  switch (n.localName) {
    case 'path': return n.getAttribute('d')
    case 'polygon': return `M${points()}Z`
    case 'polyline': return `M${points()}`
    case 'line': return `M${num(n, 'x1')} ${num(n, 'y1')}L${num(n, 'x2')} ${num(n, 'y2')}`
    case 'circle': case 'ellipse': {
      const [cx, cy, rx, ry] = [num(n, 'cx'), num(n, 'cy'), num(n, n.localName === 'circle' ? 'r' : 'rx'), num(n, n.localName === 'circle' ? 'r' : 'ry')]
      return `M${cx - rx} ${cy}A${rx} ${ry} 0 0 1 ${cx + rx} ${cy}A${rx} ${ry} 0 0 1 ${cx - rx} ${cy}Z`
    }
    case 'rect': {
      const [x, y, w, h] = ['x', 'y', 'width', 'height'].map((k) => num(n, k))
      const r = Math.min(num(n, 'rx') || num(n, 'ry'), w / 2, h / 2)
      return r ? `M${x + r} ${y}H${x + w - r}A${r} ${r} 0 0 1 ${x + w} ${y + r}V${y + h - r}A${r} ${r} 0 0 1 ${x + w - r} ${y + h}H${x + r}A${r} ${r} 0 0 1 ${x} ${y + h - r}V${y + r}A${r} ${r} 0 0 1 ${x + r} ${y}Z` : `M${x} ${y}H${x + w}V${y + h}H${x}Z`
    }
  }
  return null
}

// text: the file. at: where its top left goes. Returns the shapes' ids.
export function svgIn (ydoc, text, at) {
  const doc = new DOMParser().parseFromString(text, 'image/svg+xml')
  const root = doc.documentElement
  if (root.localName !== 'svg') throw new Error($t('This isn’t an SVG file.'))
  root.querySelectorAll('script, foreignObject, image, use, style, animate, animateTransform, set').forEach((n) => { if (n.localName !== 'style' || /@import|url\(/i.test(n.textContent)) n.remove() })
  // (Laid out unseen, in a document of its own, so its styles touch nothing.)
  const holder = document.createElement('div')
  holder.style.cssText = 'position:fixed;left:-99999px;top:0;visibility:hidden'
  const shadow = holder.attachShadow({ mode: 'closed' })
  const svg = document.importNode(root, true)
  for (const n of [svg, ...svg.querySelectorAll('*')]) for (const a of [...n.attributes]) if (/^on|href$/i.test(a.name) || /url\(\s*['"]?(?!['"]?#)|image-set|@import/i.test(a.value)) n.removeAttributeNode(a)
  shadow.append(svg)
  document.body.append(holder)
  const ids = []
  try {
    const found = [...svg.querySelectorAll('path, polygon, polyline, line, circle, ellipse, rect, text')].filter((n) => !n.closest('defs, clipPath, mask, symbol, pattern, marker')).slice(0, MOST)
    ydoc.transact(() => {
      for (const n of found) {
        const m = n.getCTM()
        const css = getComputedStyle(n)
        if (!m || css.display === 'none' || css.visibility === 'collapse') continue
        const k = Math.sqrt(Math.abs(m.a * m.d - m.b * m.c))
        const to = (x, y) => [m.a * x + m.c * y + m.e, m.b * x + m.d * y + m.f]
        const arm = (x, y) => [m.a * x + m.c * y, m.b * x + m.d * y]
        const [fill, stroke] = [css.fill === 'none' ? null : hex(css.fill), css.stroke === 'none' ? null : hex(css.stroke)]
        const opacity = Number(css.opacity) * Number(fill ? css.fillOpacity : css.strokeOpacity)
        const look = { ...(opacity < 1 ? { opacity } : {}) }
        if (n.localName === 'text') {
          const b = n.getBBox()
          const [x, y] = to(b.x, b.y)
          if (n.textContent.trim()) ids.push(addShape(ydoc, { type: 'text', x: at.x + x - 4, y: at.y + y - 4, w: b.width * k + 24, h: b.height * k + 8, text: n.textContent.trim(), size: parseFloat(css.fontSize) * k, weight: Number(css.fontWeight) >= 600 ? 700 : 400, font: faceFor(css.fontFamily), color: fill || '#1f2430', ...look }))
          continue
        }
        let read
        try { read = nodesFrom(pathOf(n) || '') } catch { continue }
        if (!read.nodes.length || (!fill && !stroke)) continue
        const nodes = read.nodes.map((q) => { const [x, y] = to(q.x, q.y); const [ix, iy] = arm(q.ix, q.iy); const [ox, oy] = arm(q.ox, q.oy); return { ...q, x: x + at.x, y: y + at.y, ix, iy, ox, oy } })
        ids.push(addShape(ydoc, { ...pathFields(nodes, read.open), color: fill || 'none', ...(stroke ? { stroke, strokeWidth: parseFloat(css.strokeWidth) * k } : { stroke: 'none' }), ...look }))
      }
      if (ids.length > 1) makeGroup(ydoc, ids)
      adopt(ydoc, ids)
    })
  } finally { holder.remove() }
  if (!ids.length) throw new Error($t('This SVG contains nothing that can be converted to shapes.'))
  return ids
}

// The typeface of ours a list of them names, or the nearest kind.
const faceFor = (list) => list.split(',').map((n) => n.trim().replace(/^["']|["']$/g, '')).find(faceNamed) || (/mono/i.test(list) ? 'JetBrains Mono' : /serif/i.test(list) && !/sans/i.test(list) ? FACE : $t('Inter'))

// A shape's look, for whoever builds it as a page. (s: as it's drawn, its
// colors looked up.)
export function cssOf (s) {
  const px = (n) => `${Math.round(n * 100) / 100}px`
  const out = [`width: ${px(s.w)}`, `height: ${px(s.h)}`]
  const gradient = s.color2 && (s.fillStyle === 'line' ? `linear-gradient(${Math.round((s.fillTurn ?? 90) + 90)}deg, ${s.color}, ${s.color2})` : s.fillStyle === 'round' ? `radial-gradient(${s.color}, ${s.color2})` : null)
  if (s.type === 'text') {
    out.push(`font-family: ${stackOf(s.font || FACE)}`, `font-size: ${px(s.size || 18)}`, `font-weight: ${s.weight || 400}`, `line-height: ${s.leading || 1.3}`, `color: ${s.color}`, `text-align: ${s.align || 'left'}`)
    if (s.track) out.push(`letter-spacing: ${s.track}em`)
    if (s.italic) out.push('font-style: italic')
    if (s.caps) out.push('text-transform: uppercase')
  } else if (s.type !== 'image') out.push(`background: ${gradient || s.color || '#ffffff'}`)
  if (s.type === 'ellipse') out.push('border-radius: 50%')
  else if (s.radius) out.push(`border-radius: ${px(s.radius)}`)
  if (s.stroke && s.stroke !== 'none') out.push(`border: ${px(s.strokeWidth ?? 2)} ${s.dash === 'dash' ? 'dashed' : s.dash === 'dot' ? 'dotted' : 'solid'} ${s.stroke}`)
  if (s.shadow || s.shadowX || s.shadowY) out.push(`box-shadow: ${px(s.shadowX || 0)} ${px(s.shadowY || 0)} ${px(s.shadow || 0)} ${s.shadowColor || '#000000'}${Math.round((s.shadowStrength ?? 0.3) * 255).toString(16).padStart(2, '0')}`)
  if (s.blur) out.push(`filter: blur(${px(s.blur)})`)
  if (s.opacity != null && s.opacity < 1) out.push(`opacity: ${s.opacity}`)
  if (s.turn) out.push(`transform: rotate(${s.turn}deg)`)
  if (s.flow) out.push('display: flex', `flex-direction: ${s.flow}`, `gap: ${px(s.gap ?? 16)}`, `padding: ${px(s.pad ?? 16)}`, `align-items: ${s.lined === 'center' ? 'center' : s.lined === 'end' ? 'flex-end' : 'flex-start'}`)
  return `${out.join(';\n')};`
}
