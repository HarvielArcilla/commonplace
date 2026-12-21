// commonBooks: reading an ePub, laid out and turned like a book. From
// Margins (github.com/HarvielArcilla/margins, MIT): its layout (lines a
// set number of characters long, two pages only when each holds a
// comfortable line), its reading stylesheet and its highlight drawing.
// Scripts in books never run.

import ePub from 'epubjs'
import { el } from '../ui.js'
import { findTheme } from './themes.js'
import { DEFAULTS, applyPageCss, drawHighlights } from './book-style.js'

window.ePub = ePub // (epub.js's CFI, used to compare places)
const SETTINGS_KEY = 'commonplace.books'

export function loadSettings () {
  try { return { ...DEFAULTS, ...JSON.parse(localStorage.getItem(SETTINGS_KEY) || '{}') } } catch { return { ...DEFAULTS } }
}
export function saveSettings (s) { try { localStorage.setItem(SETTINGS_KEY, JSON.stringify(s)) } catch {} }

// onState({ chapter, percent, cfi, atStart, atEnd }) as you read;
// onSelect({ cfi, text, rect }) when text is selected;
// onMarkClick(id, rect) when a highlight is clicked.
export function mountBook ({ parent, src, convert = null, at = null, onState = () => {}, onSelect = () => {}, onMarkClick = () => {}, onError = () => {} }) {
  const v = { s: loadSettings(), marks: [], hits: new Map(), gone: false, toc: [], location: null }
  v.stage = el('div', { class: 'book-stage' })
  v.bookEl = el('div', { class: 'book-pages' })
  v.prevBtn = el('button', { type: 'button', class: 'book-turn book-prev', 'aria-label': 'Previous page', onclick: () => v.rendition?.prev() }, '‹')
  v.nextBtn = el('button', { type: 'button', class: 'book-turn book-next', 'aria-label': 'Next page', onclick: () => v.rendition?.next() }, '›')
  v.stage.append(v.bookEl, v.prevBtn, v.nextBtn)
  parent.replaceChildren(v.stage)

  const theme = () => findTheme(v.s.theme)
  const paint = () => {
    const t = theme()
    v.stage.style.setProperty('--book-bg', t.bg)
    v.stage.style.setProperty('--book-fg', t.fg)
    v.stage.classList.toggle('book-dark', Boolean(t.dark))
  }

  const onKey = (e) => {
    if (e.target.closest?.('input, textarea, select, [contenteditable]')) return
    if (['ArrowRight', 'PageDown'].includes(e.key) || (e.key === ' ' && !e.shiftKey)) { e.preventDefault(); v.rendition?.next() }
    if (['ArrowLeft', 'PageUp'].includes(e.key) || (e.key === ' ' && e.shiftKey)) { e.preventDefault(); v.rendition?.prev() }
  }
  document.addEventListener('keydown', onKey)

  const report = () => {
    const loc = v.location
    if (!loc) return
    let percent = null
    if (v.book?.locations?.length?.()) {
      const p = v.book.locations.percentageFromCfi(loc.start.cfi)
      if (typeof p === 'number' && !Number.isNaN(p)) percent = p
    }
    onState({ chapter: chapterOf(loc)?.label || '', percent, cfi: loc.start.cfi, atStart: Boolean(loc.atStart), atEnd: Boolean(loc.atEnd) })
  }

  const chapterOf = (loc) => {
    const href = loc.start.href?.split('#')[0]
    let best = null
    for (const t of v.toc) {
      if (t.spineIndex < 0) continue
      if (t.href?.split('#')[0] === href) return t
      if (t.spineIndex <= loc.start.index && (!best || t.spineIndex >= best.spineIndex)) best = t
    }
    return best
  }

  const drawIn = (contents) => {
    applyPageCss(contents, v.s, theme())
    v.hits.set(contents, drawHighlights(contents, v.marks, v.s, theme()))
  }

  const wire = (contents) => {
    const doc = contents.document
    const frame = () => doc.defaultView.frameElement
    const outside = (r) => { const f = frame().getBoundingClientRect(); return { left: f.left + r.left, right: f.left + r.right, top: f.top + r.top, bottom: f.top + r.bottom, width: r.width, height: r.height } }
    doc.addEventListener('keydown', onKey)
    doc.addEventListener('mouseup', () => setTimeout(() => {
      const sel = doc.getSelection()
      if (!sel || sel.isCollapsed || !sel.rangeCount) return
      const range = sel.getRangeAt(0)
      const text = range.toString().replace(/\s+/g, ' ').trim()
      if (!text) return
      let cfi
      try { cfi = contents.cfiFromRange(range) } catch { return }
      onSelect({ cfi, text, rect: outside(range.getBoundingClientRect()), clear: () => sel.removeAllRanges() })
    }, 0))
    doc.addEventListener('click', (e) => {
      if (e.target.closest?.('a[href]')) return
      const sel = doc.getSelection()
      if (sel && !sel.isCollapsed) return
      const pos = doc.caretRangeFromPoint?.(e.clientX, e.clientY)
      const hits = v.hits.get(contents) || []
      const hit = pos && [...hits].reverse().find(({ range }) => { try { return range.comparePoint(pos.startContainer, pos.startOffset) === 0 } catch { return false } })
      if (hit) { onMarkClick(hit.h.id, outside(hit.range.getBoundingClientRect())); return }
      // Clicking the outer thirds of the page turns it.
      const x = e.clientX - doc.defaultView.scrollX
      const w = frame().clientWidth
      const fx = (frame().getBoundingClientRect().left + x - v.stage.getBoundingClientRect().left) / v.stage.clientWidth
      if (v.s.flow === 'paginated' && w) { if (fx < 0.25) v.rendition.prev(); else if (fx > 0.75) v.rendition.next() }
    })
  }

  async function open () {
    let bytes = await (await fetch(src)).arrayBuffer()
    // (Kindle and FictionBook books: made into an ePub first.)
    if (convert) bytes = await (await import('./to-epub.js')).toEpub(bytes, convert)
    if (v.gone) return
    v.book = ePub(bytes)
    await v.book.ready
    const nav = await v.book.loaded.navigation
    v.toc = flatten(nav.toc || [])
    for (const t of v.toc) {
      const sec = v.book.spine.get(t.href?.split('#')[0]) || v.book.spine.get(t.href)
      t.spineIndex = sec ? sec.index : -1
    }
    v.meta = v.book.package?.metadata || {}
    await render(at)
    // Percentages need the book measured: in the background, once it's open.
    setTimeout(async () => {
      if (v.gone) return
      try { await v.book.locations.generate(1200); report() } catch {}
    }, 1200)
  }

  async function render (target) {
    paint()
    const L = layout(v.s, v.stage)
    Object.assign(v.bookEl.style, { left: `${L.padX}px`, top: `${L.padY}px`, width: `${L.width}px`, height: `${L.height}px` })
    try { v.rendition?.destroy() } catch {}
    v.bookEl.replaceChildren()
    v.stage.dataset.flow = v.s.flow
    const opts = { width: L.width, height: L.height, allowScriptedContent: false, spread: L.cols === 2 ? 'always' : 'none', minSpreadWidth: 0, resizeOnOrientationChange: false }
    if (v.s.flow === 'paginated') Object.assign(opts, { flow: 'paginated', manager: 'default', gap: L.gap })
    else Object.assign(opts, { flow: 'scrolled-doc', manager: 'default' })
    v.layout = L
    v.rendition = v.book.renderTo(v.bookEl, opts)
    v.rendition.hooks.content.register((contents) => { drawIn(contents); wire(contents) })
    // (Not while tearing down or rebuilding: those moves aren't the reader's.)
    v.rendition.on('relocated', (loc) => { if (v.gone || v.rebuilding) return; v.location = loc; report() })
    v.rebuilding = Boolean(target)
    try { await v.rendition.display(target || undefined) } catch { await v.rendition.display() } finally { v.rebuilding = false }
    const loc = v.rendition.currentLocation?.()
    if (loc?.start) { v.location = loc; report() }
  }

  const resize = new ResizeObserver(() => {
    clearTimeout(v.resizeTimer)
    v.resizeTimer = setTimeout(() => {
      if (!v.rendition || v.gone) return
      const L = layout(v.s, v.stage)
      if (v.layout && L.width === v.layout.width && L.height === v.layout.height && L.cols === v.layout.cols) return
      render(v.location?.start?.cfi)
    }, 200)
  })
  resize.observe(v.stage)

  open().catch((err) => { if (!v.gone) onError(err) })

  return {
    next: () => v.rendition?.next(),
    prev: () => v.rendition?.prev(),
    goTo: (target) => v.rendition?.display(target),
    get toc () { return v.toc },
    get meta () { return v.meta || {} },
    get settings () { return { ...v.s } },
    // Changes how the book reads (and remembers it, on this computer).
    setSettings (patch) {
      v.s = { ...v.s, ...patch }
      saveSettings(v.s)
      const relayout = ['flow', 'spread', 'marginH', 'lineLength', 'fontSize', 'lineHeight', 'font', 'publisherStyles', 'paragraphSpacing', 'paragraphIndent', 'textAlign'].some((k) => k in patch)
      if (relayout) return render(v.location?.start?.cfi)
      paint()
      for (const c of v.rendition?.getContents?.() || []) drawIn(c)
    },
    // Highlights to show: [{ id, cfi, color, style, mine? }].
    setMarks (marks) {
      v.marks = marks
      for (const c of v.rendition?.getContents?.() || []) v.hits.set(c, drawHighlights(c, v.marks, v.s, theme()))
    },
    // Shows a place, and makes it stand out for a moment.
    async reveal (cfi) {
      try { await v.rendition?.display(cfi) } catch { return }
      for (const c of v.rendition?.getContents?.() || []) {
        let range = null
        try { range = c.range(cfi) } catch {}
        if (!range) continue
        c.window.CSS.highlights.set('cp-flash', new c.window.Highlight(range))
        setTimeout(() => c.window?.CSS?.highlights?.delete('cp-flash'), 1600)
      }
    },
    // The text at a place (for exporting).
    async textAt (cfi) {
      try { return (await v.book.getRange(cfi))?.toString().replace(/\s+/g, ' ').trim() || '' } catch { return '' }
    },
    chapterAt (cfi) {
      try {
        const spine = new ePub.CFI(cfi).spinePos
        return [...v.toc].reverse().find((t) => t.spineIndex >= 0 && t.spineIndex <= spine)?.label || ''
      } catch { return '' }
    },
    compare: (a, b) => { try { return new ePub.CFI().compare(a, b) } catch { return 0 } },
    destroy () {
      v.gone = true
      resize.disconnect()
      clearTimeout(v.resizeTimer)
      document.removeEventListener('keydown', onKey)
      try { v.rendition?.destroy() } catch {}
      setTimeout(() => { try { v.book?.destroy() } catch {} }, 1000)
    }
  }
}

function flatten (items, depth = 0, out = []) {
  for (const it of items) {
    out.push({ id: it.id, label: (it.label || '').trim(), href: it.href, depth, spineIndex: -1 })
    if (it.subitems?.length) flatten(it.subitems, depth + 1, out)
  }
  return out
}

const even = (n) => 2 * Math.round(n / 2)

// The page's size for the window and settings (Margins' layoutFor): margins
// shrink on small windows, lines are a number of characters long, and two
// pages show only when each can hold a comfortable line.
function layout (s, stage) {
  const W = stage.clientWidth
  const H = stage.clientHeight
  const fs = s.fontSize
  const paginated = s.flow === 'paginated'
  const m = Math.round(Math.min(s.marginH, Math.max(14, W * 0.055)))
  const mv = Math.round(Math.max(8, H * 0.04))
  const measure = s.lineLength > 0 && s.lineLength < 130 ? s.lineLength * fs * 0.5 : Infinity
  const gap = paginated ? even(Math.max(48, fs * 2)) : 0
  let cols = 1
  if (paginated && s.spread === 'auto') {
    const perPage = (W - 2 * m + gap) / 2 - gap
    cols = perPage >= Math.max(300, Math.min(measure, fs * 34) * 0.88) ? 2 : 1
  }
  const avail = W - 2 * m + gap
  let width
  if (paginated) {
    const textW = Math.max(160, Math.min(measure, avail / cols - gap))
    width = even(Math.min(W, cols * (textW + gap)))
  } else {
    width = even(Math.min(W, Math.max(160, Math.min(measure, W - 2 * m)) * 1.2))
  }
  return { cols, gap, padX: Math.max(0, Math.floor((W - width) / 2)), padY: mv, width, height: Math.max(120, H - 2 * mv) }
}
