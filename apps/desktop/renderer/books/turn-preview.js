// The little open books in "How it reads" that show what each turn does.
// The curl and flip are drawn by the same page the reader turns; the rest
// are plain CSS (books.css). They only move while pointed at.

import { el } from '../ui.js'
import { Curl } from './curl.js'
import { LEAF_KINDS } from './turning.js'

const CYCLE = 2600 // ms
const spread = (cls) => el('span', { class: `turn-spread ${cls}` }, el('span', {}), el('span', {}))

export function turnPreviews (settings) {
  const engines = new Set() // (few can be open at once, so they're let go of)

  function picture (W, H, colors) {
    const c = document.createElement('canvas')
    c.width = W * 2
    c.height = H * 2
    const g = c.getContext('2d')
    g.scale(2, 2)
    g.fillStyle = colors.bg
    g.fillRect(0, 0, W, H)
    g.fillStyle = colors.fg
    g.globalAlpha = 0.32
    for (const x of [0.08, 0.56]) for (let y = H * 0.16, i = 0; y < H * 0.86; y += 3.4, i++) g.fillRect(W * x, y, W * (i % 6 === 5 ? 0.21 : 0.36), 1.3)
    return c
  }

  function leaf (box, kind) {
    let engine = null
    let raf = 0
    const draw = (t) => {
      if (!engine) {
        const W = box.clientWidth
        const H = box.clientHeight
        if (!W || !H) return
        engine = new Curl(box, { grid: [24, 16] })
        if (!engine.ok) return
        engines.add(engine)
        const css = getComputedStyle(box)
        const colors = { bg: css.getPropertyValue('--book-bg').trim() || '#fff', fg: css.getPropertyValue('--book-fg').trim() || '#222' }
        engine.begin({ image: picture(W, H, colors), W, H, cap: { x: 0, y: 0, w: W, h: H }, hinge: W / 2, side: 1, leaf: { w: W / 2, top: 0, h: H }, stat: [0, W / 2], paper: colors.bg, persp: 0.004 })
        engine.show(true)
      }
      if (!engine.ok) return
      const angle = kind === 'flip' ? 0 : ({ top: -0.26, middle: 0 }[settings.values.curlFrom] ?? 0.26)
      engine.draw(t, angle, { backAlpha: 1 - Math.min(1, Math.max(0, (t - 0.9) / 0.1)), rigid: kind === 'flip' })
    }
    const still = () => { cancelAnimationFrame(raf); raf = 0; draw(0.32) }
    box.parentNode.addEventListener('pointerenter', () => {
      const from = performance.now()
      const step = (now) => {
        if (!box.isConnected) return
        const k = Math.min(1, Math.max(0, (((now - from) % CYCLE) / CYCLE - 0.15) / 0.55))
        draw(k < 0.5 ? 4 * k ** 3 : 1 - (-2 * k + 2) ** 3 / 2)
        raf = requestAnimationFrame(step)
      }
      raf = requestAnimationFrame(step)
    })
    box.parentNode.addEventListener('pointerleave', still)
    requestAnimationFrame(still)
  }

  return {
    card (kind, { name, blurb }, on, choose) {
      const curls = LEAF_KINDS.has(kind)
      const box = el('span', { class: 'turn-look', 'data-turn': kind }, spread('turn-new'), curls ? null : spread('turn-old'))
      const card = el('button', { type: 'button', class: 'turn-card', 'aria-pressed': String(on), title: blurb, onclick: choose }, box, el('span', { class: 'turn-name' }, name))
      if (curls) leaf(box, kind)
      return card
    },
    done () { for (const e of engines) e.destroy(); engines.clear() }
  }
}
