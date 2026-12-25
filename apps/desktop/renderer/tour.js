// A short introduction to what's on screen: each step points at one thing
// and says what it's for. What each app's says is in tours.js. It can be
// left at any step, and taken again from the ••• menu or from Settings.

import { $t } from '@commonplace/words'
import { el } from './ui.js'
import { TOURS } from './tours.js'

// Which have been seen on this computer. A Drive set up before there were
// introductions isn't shown any by itself: `auto` is set by welcome.js.
const KEY = 'commonplace.tours'
const read = () => { try { return JSON.parse(localStorage.getItem(KEY)) || {} } catch { return {} } }
const write = (fields) => { try { localStorage.setItem(KEY, JSON.stringify({ ...read(), ...fields })) } catch {} }
export const showByThemselves = (auto) => write({ auto })

export const hasTour = (id) => Boolean(TOURS[id])
// The first time, for someone new.
export function offerTour (id) {
  const { auto, seen = [] } = read()
  if (auto && TOURS[id] && !seen.includes(id)) takeTour(id, { offered: true })
}

let going = null
export function takeTour (id, { offered = false } = {}) {
  going?.end()
  const steps = (TOURS[id] || []).filter((s) => spot(s))
  if (!steps.length) return
  const { seen = [] } = read()
  if (!seen.includes(id)) write({ seen: [...seen, id] })
  const before = document.activeElement
  let at = 0
  const ring = el('div', { class: 'tour-ring', 'aria-hidden': 'true' })
  const card = el('section', { class: 'tour-card', role: 'dialog', 'aria-modal': 'true', 'aria-live': 'polite', tabindex: '-1' })
  const shade = el('div', { class: 'tour', onclick: (e) => { if (e.target === shade) card.focus() } }, ring, card)
  const go = (n) => { if (n >= steps.length) { end(); return } at = Math.max(0, n); draw() }
  const draw = () => {
    const s = steps[at]
    const last = at === steps.length - 1
    card.setAttribute('aria-label', s.title)
    card.replaceChildren(
      el('p', { class: 'tour-count' }, $t('{n} of {total}', { n: at + 1, total: steps.length })),
      el('h2', {}, s.title), el('p', {}, s.text),
      el('div', { class: 'tour-go' },
        last ? null : el('button', { type: 'button', class: 'btn btn-quiet', onclick: end }, $t('Skip')),
        offered && !at && !last ? el('button', { type: 'button', class: 'btn btn-quiet', onclick: () => { showByThemselves(false); end() } }, $t('Don’t show again')) : null,
        el('span', { class: 'spacer' }),
        at ? el('button', { type: 'button', class: 'btn', onclick: () => go(at - 1) }, $t('Back')) : null,
        el('button', { type: 'button', class: 'btn btn-primary', 'data-next': '', onclick: () => go(at + 1) }, last ? $t('Done') : $t('Next'))))
    place()
    card.querySelector('[data-next]').focus()
  }
  // Beside what it's about: below or above it if there's room, or at a side.
  const place = () => {
    const n = spot(steps[at])
    if (!n) { end(); return }
    const b = n.getBoundingClientRect()
    const [w, h] = [innerWidth, innerHeight]
    const box = { left: Math.max(4, b.left - 6), top: Math.max(4, b.top - 6), right: Math.min(w - 4, b.right + 6), bottom: Math.min(h - 4, b.bottom + 6) }
    Object.assign(ring.style, { left: `${box.left}px`, top: `${box.top}px`, width: `${box.right - box.left}px`, height: `${box.bottom - box.top}px` })
    const [cw, ch] = [card.offsetWidth, card.offsetHeight]
    const within = (x, most) => Math.min(Math.max(12, x), most - 12)
    const middle = within((box.top + box.bottom - ch) / 2, h - ch)
    const [x, y] = box.bottom + ch + 24 < h ? [within(box.left, w - cw), box.bottom + 12]
      : box.right + cw + 24 < w ? [box.right + 12, middle]
        : box.left - cw - 24 > 0 ? [box.left - cw - 12, middle]
          : box.top - ch - 24 > 0 ? [within(box.left, w - cw), box.top - ch - 12]
            : [within((box.left + box.right - cw) / 2, w - cw), middle]
    Object.assign(card.style, { left: `${x}px`, top: `${y}px` })
  }
  // (What it points at doesn't take the keys while it's pointed at.)
  const key = (e) => {
    if (e.key === 'Escape') end()
    else if (e.key === 'ArrowRight') go(at + 1)
    else if (e.key === 'ArrowLeft') go(at - 1)
    else if (e.key === 'Tab') { const all = [...card.querySelectorAll('button')]; all[(all.indexOf(document.activeElement) + (e.shiftKey ? all.length - 1 : 1)) % all.length].focus() } else if (e.key === 'Enter' || e.key === ' ') return
    e.preventDefault(); e.stopPropagation()
  }
  function end () {
    if (!going) return
    going = null
    window.removeEventListener('keydown', key, true)
    window.removeEventListener('resize', place)
    shade.remove()
    if (before?.isConnected) before.focus?.({ preventScroll: true })
  }
  going = { end }
  document.body.append(shade)
  window.addEventListener('keydown', key, true)
  window.addEventListener('resize', place)
  draw()
}

function spot (step) {
  for (const sel of [].concat(step.at)) { const n = document.querySelector(sel); if (n?.checkVisibility() && n.getClientRects().length) return n }
  return null
}
