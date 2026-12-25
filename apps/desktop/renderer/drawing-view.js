// A CAD drawing (.dxf), in ink on paper: drag to move, wheel to zoom, its
// size in its own units underneath. Read-only.

import { $t, locale } from '@commonplace/words'
import { el } from './ui.js'
import { cp } from './state.js'

export async function drawing (box, source, name, done, { cover = false } = {}) {
  const d = await cp.viewDrawing(source)
  const [x0, y0, x1, y1] = d.bounds
  const canvas = el('canvas', { class: 'map-canvas', tabindex: '0', role: 'img', 'aria-label': $t('{name}, a drawing', { name }) })
  const stage = el('div', { class: 'map-stage' }, canvas)
  let W = 0
  let H = 0
  let view = null // { x, y: the middle; k: px to a unit }
  const pad = cover ? 24 : 72
  const all = () => Math.min((W - pad) / Math.max(x1 - x0, 1e-9), (H - pad) / Math.max(y1 - y0, 1e-9))
  const home = () => { view = { x: (x0 + x1) / 2, y: (y0 + y1) / 2, k: Number.isFinite(all()) ? all() : 1 }; draw() }
  let due = false
  const draw = () => { if (!due) { due = true; requestAnimationFrame(() => { due = false; paint() }) } }

  function paint () {
    if (!view || !W) return
    const css = getComputedStyle(canvas)
    const g = canvas.getContext('2d')
    const r = Math.min(2, devicePixelRatio)
    g.setTransform(r, 0, 0, r, 0, 0)
    g.clearRect(0, 0, W, H)
    const px = (p) => [(p[0] - view.x) * view.k + W / 2, H / 2 - (p[1] - view.y) * view.k]
    g.strokeStyle = g.fillStyle = css.getPropertyValue('--ink').trim()
    g.lineWidth = cover ? 0.8 : 1
    g.lineJoin = 'round'
    g.beginPath()
    for (const l of d.lines) {
      if (l.length === 1) { const [a, b] = px(l[0]); g.moveTo(a - 2, b); g.lineTo(a + 2, b); g.moveTo(a, b - 2); g.lineTo(a, b + 2); continue }
      for (let i = 0; i < l.length; i++) { const [a, b] = px(l[i]); if (i) g.lineTo(a, b); else g.moveTo(a, b) }
    }
    g.stroke()
    for (const w of d.words) {
      const size = w.height * view.k * 1.3
      if (size < 3 || size > 2000) continue
      const [a, b] = px(w.at)
      if (a < -W || a > 2 * W || b < -H || b > 2 * H) continue
      g.save()
      g.translate(a, b)
      g.rotate(-w.turn)
      g.font = `${size}px ${css.getPropertyValue('--serif')}`
      g.textAlign = w.middle ? 'center' : 'left'
      g.textBaseline = w.top ? 'top' : 'alphabetic'
      w.text.split('\n').forEach((t, i) => g.fillText(t, 0, i * size * 1.25))
      g.restore()
    }
  }

  const zoom = (by, x = W / 2, y = H / 2) => {
    const k = Math.max(all() / 4, Math.min(all() * 5000, view.k * by))
    view.x += (x - W / 2) * (1 / view.k - 1 / k)
    view.y -= (y - H / 2) * (1 / view.k - 1 / k)
    view.k = k
    draw()
  }
  const move = (dx, dy) => { view.x -= dx / view.k; view.y += dy / view.k; draw() }
  canvas.addEventListener('wheel', (e) => { e.preventDefault(); const at = canvas.getBoundingClientRect(); zoom(Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0018)), e.clientX - at.left, e.clientY - at.top) }, { passive: false })
  canvas.addEventListener('pointerdown', (e) => { canvas.setPointerCapture(e.pointerId); canvas.classList.add('moving') })
  canvas.addEventListener('pointermove', (e) => { if (canvas.hasPointerCapture(e.pointerId)) move(e.movementX, e.movementY) })
  for (const t of ['pointerup', 'pointercancel']) canvas.addEventListener(t, () => canvas.classList.remove('moving'))
  canvas.addEventListener('keydown', (e) => {
    const go = { ArrowLeft: () => move(60, 0), ArrowRight: () => move(-60, 0), ArrowUp: () => move(0, 60), ArrowDown: () => move(0, -60), '+': () => zoom(1.4), '=': () => zoom(1.4), '-': () => zoom(1 / 1.4) }[e.key]
    if (go) { e.preventDefault(); go() }
  })

  const n = (v) => v.toLocaleString(locale(), { maximumFractionDigits: v < 10 ? 2 : v < 100 ? 1 : 0 })
  const missing = d.left.length ? $t('Not shown: {map}', { map: d.left.map((t) => t.toLowerCase()).join(', ') }) : d.cut ? $t('This drawing is too large to show in full') : ''
  box.replaceChildren(cover ? stage : el('div', { class: 'drawing' }, stage,
    el('footer', { class: 'view-caption' },
      el('span', {}, `${n(x1 - x0)} × ${n(y1 - y0)}${d.unit ? ` ${d.unit}` : ''}`),
      missing ? el('span', {}, missing) : null,
      el('span', { class: 'view-caption-gap' }),
      el('button', { type: 'button', class: 'btn btn-quiet', 'aria-label': $t('Zoom out'), onclick: () => zoom(1 / 1.6) }, '−'),
      el('button', { type: 'button', class: 'btn btn-quiet', 'aria-label': $t('Zoom in'), onclick: () => zoom(1.6) }, '+'),
      el('button', { type: 'button', class: 'btn btn-quiet', onclick: home }, $t('Contain')))))

  const fit = () => {
    const first = !W
    W = stage.clientWidth
    H = stage.clientHeight
    const r = Math.min(2, devicePixelRatio)
    canvas.width = W * r
    canvas.height = H * r
    if (first && W) home(); else draw()
  }
  const watch = new ResizeObserver(fit)
  watch.observe(stage)
  const theme = new MutationObserver(draw)
  theme.observe(document.documentElement, { attributeFilter: ['data-theme'] })
  done.push(() => { watch.disconnect(); theme.disconnect() })
  // (A picture of it as it stands, for a cover.)
  return { still () { fit(); paint(); return canvas.toDataURL('image/png') } }
}
