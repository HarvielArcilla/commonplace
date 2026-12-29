// Choosing a color in commonPaint: its brightness and strength in a square,
// its hue along a line, and the ones that go with it.

import { $t } from '@commonplace/words'
import { fromHsv, HARMONIES, harmony, hsvOf } from '@commonplace/paint/colors'
import { el } from './ui.js'

const HOW = 'commonplace.harmony'
const howNow = () => { try { return HARMONIES[localStorage.getItem(HOW)] ? localStorage.getItem(HOW) : 'analogous' } catch { return 'analogous' } }

// get(): the color now; set(color, done): a new one (done: it's been let go).
export function colorBox ({ get, set }) {
  let [h, s, v] = hsvOf(get())
  const dot = el('span', { class: 'cb-dot' })
  const square = el('div', { class: 'cb-square', role: 'slider', tabindex: '0', 'aria-label': $t('Saturation and brightness'), 'aria-valuemin': '0', 'aria-valuemax': '100' }, dot)
  const hue = el('input', { type: 'range', class: 'cb-hue', min: '0', max: '360', 'aria-label': $t('Hue') })
  const hex = el('input', { class: 'cb-hex', maxlength: '7', spellcheck: 'false', autocomplete: 'off', 'aria-label': $t('Color code') })
  const now = el('span', { class: 'cb-now' })
  const with_ = el('div', { class: 'paint-swatches cb-with' })
  const how = el('select', { class: 'tool-select', 'aria-label': $t('Colors that go with it'), title: $t('Colors that go with it'), onchange: () => { try { localStorage.setItem(HOW, how.value) } catch {} show() } }, ...Object.entries(HARMONIES).map(([id, [name]]) => el('option', { value: id, selected: id === howNow() || null }, name)))
  function show () {
    const c = get()
    square.style.setProperty('--hue', fromHsv(h, 1, 1))
    dot.style.left = `${s * 100}%`; dot.style.top = `${(1 - v) * 100}%`
    dot.style.setProperty('--swatch', c); now.style.setProperty('--swatch', c)
    square.setAttribute('aria-valuenow', String(Math.round(v * 100)))
    square.setAttribute('aria-valuetext', c)
    hue.value = String(Math.round(h))
    if (document.activeElement !== hex) hex.value = c
    with_.replaceChildren(...harmony(c, how.value).map((x) => el('button', { type: 'button', style: `--swatch:${x}`, title: x, 'aria-label': x, onclick: () => { set(x, true); [h, s, v] = hsvOf(x); show() } })))
  }
  const put = (done) => { set(fromHsv(h, s, v), done); show() }
  const drag = (e) => { const r = square.getBoundingClientRect(); s = Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)); v = 1 - Math.max(0, Math.min(1, (e.clientY - r.top) / r.height)); put(false) }
  square.addEventListener('pointerdown', (e) => { square.setPointerCapture(e.pointerId); drag(e) })
  square.addEventListener('pointermove', (e) => { if (square.hasPointerCapture(e.pointerId)) drag(e) })
  square.addEventListener('pointerup', () => put(true))
  square.addEventListener('keydown', (e) => {
    const by = { ArrowLeft: [-0.02, 0], ArrowRight: [0.02, 0], ArrowUp: [0, 0.02], ArrowDown: [0, -0.02] }[e.key]
    if (!by) return
    e.preventDefault(); e.stopPropagation()
    s = Math.max(0, Math.min(1, s + by[0])); v = Math.max(0, Math.min(1, v + by[1])); put(true)
  })
  hue.addEventListener('input', () => { h = Number(hue.value); put(false) })
  hue.addEventListener('change', () => put(true))
  hex.addEventListener('keydown', (e) => e.stopPropagation())
  hex.addEventListener('input', () => { const c = hex.value.trim().replace(/^#?/, '#').toLowerCase(); if (/^#[0-9a-f]{6}$/.test(c)) { [h, s, v] = hsvOf(c); set(c, true); show() } })
  hex.addEventListener('blur', show)
  show()
  return el('div', { class: 'cb' }, square, hue, el('div', { class: 'cb-row' }, now, hex, how), with_)
}
