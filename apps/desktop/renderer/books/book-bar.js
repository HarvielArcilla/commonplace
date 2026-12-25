// The line along the foot of a book: how it reads, a bookmark, finding,
// reading aloud, and where you are, with a line to drag through it.

import { el, svg, openMenu } from '../ui.js'
import { icons } from '../icons.js'
import { minutes } from './book-length.js'

const clock = () => new Date().toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })

// does: { settings, find, bookmark (or null), more: () => menu items }.
export function bookBar (book, does) {
  const tool = (label, icon, run, extra = {}) => el('button', { type: 'button', class: 'tool', title: label, 'aria-label': label.replace(/ \(.*\)$/, ''), onclick: run, ...extra }, svg(icon))
  const mark = does.bookmark && tool('Bookmark this page (B)', icons.bookmark, does.bookmark, { 'aria-pressed': 'false' })
  const aloud = tool('Read aloud (V)', icons.loud, () => book.aloud(), { 'aria-pressed': 'false' })
  const auto = tool('Turn by itself (P)', icons.playAll, () => book.byItself(), { 'aria-pressed': 'false' })
  const facts = el('span', { class: 'book-facts' })
  const line = el('input', { type: 'range', class: 'book-line', min: '0', max: '1000', step: '1', 'aria-label': 'Through the book', onchange: () => { if (!book.goToPercent(Number(line.value) / 1000)) draw() }, onpointerup: () => line.blur() })
  let last = null

  const says = (s) => ({
    chapter: s.chapter,
    page: s.page && (s.page.cover || `Page ${s.page.page} of ${s.page.of}`),
    'chapter-left': s.left && `${minutes(s.left.chapter)} left in the chapter`,
    'book-left': s.left && `${minutes(s.left.book)} left in the book`,
    percent: s.percent != null && `${Math.round(s.percent * 100)}%`,
    clock: clock()
  })
  function draw (s = last) {
    if (!s) return
    last = s
    const now = says(s)
    const shown = book.settings.values.facts.filter((f) => now[f])
    facts.replaceChildren(...shown.map((f) => el('span', { class: `fact-${f}` }, now[f])))
    line.hidden = !book.settings.values.scrubber
    if (document.activeElement !== line) line.value = String(Math.round((s.percent || 0) * 1000))
    line.style.setProperty('--at', `${(s.percent || 0) * 100}%`)
    mark?.setAttribute('aria-pressed', String(does.marked()))
    aloud.setAttribute('aria-pressed', String(s.aloud))
    auto.setAttribute('aria-pressed', String(s.byItself))
  }
  const minute = setInterval(() => { if (book.settings.values.facts.includes('clock')) draw() }, 20e3)

  return {
    node: el('div', { class: 'book-bar' },
      el('button', { type: 'button', class: 'btn btn-quiet book-aa', 'aria-haspopup': 'dialog', title: 'How it reads (,)', onclick: does.settings }, 'Aa'),
      mark,
      tool('Find in the book (/)', icons.search, does.find),
      aloud,
      auto,
      tool('More', icons.more, (e) => openMenu(e.currentTarget, does.more(), { label: 'This book' }), { 'aria-haspopup': 'menu' }),
      line, facts),
    draw,
    destroy () { clearInterval(minute) }
  }
}
