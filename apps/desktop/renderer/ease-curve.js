// How something gets from one moment to the next: one of the ready-made
// ways, or a curve of its own, drawn by its two handles. For anything with
// moments (core/moments.js): designs and videos.

import { $t } from '@commonplace/words'
import { EASES, NEAR, asCurve, curveOf } from '@commonplace/core/moments'
import { el } from './ui.js'
import { svgEl } from './canvas-view.js'

export const easeOptions = (ease) => [...EASES, [curveOf(ease) ? ease : 'curve', $t('Custom curve')]]
// What picking one of those makes it, from what it was.
export const easePicked = (picked, was) => (picked === 'curve' ? asCurve(NEAR[was] || NEAR.smooth) : picked)

const SIZE = 132
const ROOM = 34 // above and below, for a curve that goes past where it's going
export function curveBox (ease, onChange) {
  let c = curveOf(ease)
  if (!c) return null
  const at = ([x, y]) => [x * SIZE, ROOM + (1 - y) * SIZE]
  const way = svgEl('path', { class: 'ease-way' })
  const arms = [svgEl('path', { class: 'ease-arm' }), svgEl('path', { class: 'ease-arm' })]
  const dots = [0, 1].map((i) => svgEl('circle', { r: 6, class: 'ease-dot', tabindex: 0, role: 'slider', 'aria-label': i ? $t('Second handle') : $t('First handle') }))
  const box = svgEl('svg', { viewBox: `-8 0 ${SIZE + 16} ${SIZE + ROOM * 2}`, class: 'ease-box', role: 'group', 'aria-label': $t('Easing curve') })
  box.append(svgEl('rect', { x: 0, y: ROOM, width: SIZE, height: SIZE, class: 'ease-frame' }), ...arms, way, ...dots)
  const show = () => {
    const [a, b] = [at([c[0], c[1]]), at([c[2], c[3]])]
    way.setAttribute('d', `M${at([0, 0])}C${a} ${b} ${at([1, 1])}`)
    arms[0].setAttribute('d', `M${at([0, 0])}L${a}`)
    arms[1].setAttribute('d', `M${at([1, 1])}L${b}`)
    dots.forEach((d, i) => { const [x, y] = i ? b : a; d.setAttribute('cx', x); d.setAttribute('cy', y); d.setAttribute('aria-valuetext', c.slice(i * 2, i * 2 + 2).join(', ')) })
  }
  const move = (i, x, y) => { const n = [...c]; n[i * 2] = x; n[i * 2 + 1] = y; c = curveOf(asCurve(n)); show() }
  dots.forEach((d, i) => {
    d.addEventListener('pointerdown', (e) => {
      if (e.button) return
      e.preventDefault()
      d.setPointerCapture(e.pointerId)
      d.onpointermove = (ev) => { const p = new DOMPoint(ev.clientX, ev.clientY).matrixTransform(box.getScreenCTM().inverse()); move(i, p.x / SIZE, 1 - (p.y - ROOM) / SIZE) }
      d.onpointerup = d.onpointercancel = () => { d.onpointermove = d.onpointerup = d.onpointercancel = null; onChange(asCurve(c)) }
    })
    d.addEventListener('keydown', (e) => {
      const by = { ArrowLeft: [-0.05, 0], ArrowRight: [0.05, 0], ArrowUp: [0, 0.05], ArrowDown: [0, -0.05] }[e.key]
      if (!by) return
      e.preventDefault()
      move(i, c[i * 2] + by[0], c[i * 2 + 1] + by[1])
      onChange(asCurve(c))
    })
  })
  show()
  return el('div', { class: 'ease-edit' }, box)
}
