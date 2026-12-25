// What a book is shown in: the desk, the page on it with its paper and fold,
// the text, and the light over it all. The same for the book on screen and
// for the hidden window that draws the pages either side (book-page.js), so
// a picture of a page is the page.

import { el } from '../ui.js'
import { isDark, mix } from './themes.js'
import { layoutFor, deskFor } from './layout.js'
import { dressPaper } from './paper.js'
import { kept } from './kept.js'

export const OWN_PAPER = 'paper'

export function bookFrame () {
  const f = {}
  f.paper = el('div', { class: 'book-paper', hidden: '' })
  f.spine = el('div', { class: 'book-spine', hidden: '' })
  f.pages = el('div', { class: 'book-pages' })
  f.viewer = el('div', { class: 'book-viewer' }, f.pages)
  f.stage = el('div', { class: 'book-stage' }, f.paper, f.spine, f.viewer)
  f.over = el('div', { class: 'book-over', 'aria-hidden': 'true' })
  f.light = Object.fromEntries(['vignette', 'warm', 'dim'].map((k) => [k, el('div', { class: `book-light book-${k}`, hidden: '' })]))
  f.view = el('div', { class: 'book-view' }, f.stage, ...Object.values(f.light), f.over)
  return f
}

// Colors, desk, paper and light, and where the text goes. room: { W, H } of
// the whole view. Returns its layout.
export async function dressFrame (f, s, theme, room) {
  const dark = isDark(theme)
  const desk = deskFor(s, room.W, room.H)
  const L = layoutFor(s, room.W - 2 * desk.x, room.H - 2 * desk.y)
  const set = (k, v) => f.view.style.setProperty(k, v)
  set('--book-bg', theme.bg)
  set('--book-fg', theme.fg)
  set('--book-accent', theme.accent)
  set('--book-desk', s.deskColor || mix(theme.bg, dark ? '#000000' : '#3a2f22', dark ? 0.35 : 0.16))
  set('--book-radius', `${desk.radius}px`)
  f.view.classList.toggle('book-dark', dark)
  f.view.classList.toggle('on-desk', desk.x > 0 || desk.y > 0)
  f.view.dataset.flow = s.flow
  Object.assign(f.stage.style, { left: `${desk.x}px`, right: `${desk.x}px`, top: `${desk.y}px`, bottom: `${desk.y}px` })
  Object.assign(f.pages.style, { left: `${L.padX}px`, top: `${L.padY}px`, width: `${L.width}px`, height: `${L.height}px` })
  // (Gone entirely at no strength, not left as layers to draw.)
  for (const [k, by] of [['dim', 1 - s.brightness / 100], ['warm', (s.warmth / 100) * 0.22], ['vignette', s.vignette / 100]]) {
    f.light[k].hidden = by <= 0.001
    f.light[k].style.opacity = String(by)
  }
  dressPaper(f, s, dark, { cols: L.cols, own: s.paperType === 'custom' ? await kept(OWN_PAPER) : null })
  return { L, radius: desk.radius }
}
