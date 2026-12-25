// A long list, drawn only as far as it's been scrolled: a hundred at first,
// and more as the end comes near. Below them an empty space as tall as the
// rest would be, so the scrollbar is right from the start.

import { el } from './ui.js'

const STEP = 100
const AHEAD = '1200px' // how far below the window it's drawn

let now = null // the list on screen: { place, items, make, item, parent, drawn, rest, each, io }

// make(f) draws one; item(f) is what look.js knows it by (or null). The same
// place drawn again comes back as far down as it was.
export function drawLong (parent, items, { place, make, item }) {
  const before = now?.place === place ? now : null
  now?.io.disconnect()
  const v = now = { place, items, make, item, parent, drawn: 0, each: before?.each || 0, rest: el('div', { class: 'long-rest', 'aria-hidden': 'true' }) }
  v.io = new IntersectionObserver((seen) => { if (seen.at(-1).isIntersecting) more(v, STEP) }, { root: parent.closest('.ledger'), rootMargin: `0px 0px ${AHEAD} 0px` })
  parent.append(v.rest)
  more(v, Math.max(STEP, before?.drawn || 0))
}

function more (v, n) {
  const next = v.items.slice(v.drawn, v.drawn + n)
  v.rest.before(...next.map(v.make))
  v.drawn += next.length
  v.io.unobserve(v.rest)
  const left = v.items.length - v.drawn
  if (!left) { v.rest.remove(); return }
  if (!v.each) v.each = (v.rest.getBoundingClientRect().top - v.parent.firstElementChild.getBoundingClientRect().top) / (v.parent.childElementCount - 1)
  v.rest.style.height = `${Math.round(left * v.each)}px`
  v.io.observe(v.rest) // (says at once whether that was enough)
}

const live = () => (now?.rest.isConnected ? now : null)

// The ones not drawn yet, as look.js knows them (or as as(f) gives them).
export function undrawn (as = null) {
  const v = live()
  return v ? v.items.slice(v.drawn).map(as || v.item).filter(Boolean) : []
}

// Draws down to the first one not drawn yet that fits. Whether there was one.
export function drawTo (fits) {
  const v = live()
  if (!v) return false
  const i = v.items.findIndex((f, at) => at >= v.drawn && fits(f))
  if (i < 0) return false
  more(v, i + 1 - v.drawn + STEP)
  return true
}
