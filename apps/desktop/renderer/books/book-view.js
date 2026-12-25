// commonBooks: a book open on the page. It's laid out, dressed, turned and
// found your way about in here; the parts are theirs:
//   settings.js, presets.js   how books read
//   layout.js, book-frame.js, paper.js, book-style.js, cover.js   the page
//   turn-control.js (turning.js, curl.js, page-pictures.js), turn-input.js   turning it
//   hands-free.js, ruler.js, aloud.js   help with reading
//   book-length.js, book-text.js, reading-time.js   how far, finding, how long
// From Margins (github.com/HarvielArcilla/margins, MIT). Scripts in books
// never run.

import { $t } from '@commonplace/words'
import ePub from 'epubjs'
import { isDark as appIsDark } from '../theme.js'
import { themeOf } from './themes.js'
import { BookSettings } from './settings.js'
import { bookFrame, dressFrame } from './book-frame.js'
import { layoutFor, deskFor, sameLayout } from './layout.js'
import { applyPageCss, drawHighlights, dimWordEnds } from './book-style.js'
import { BookCovers } from './book-covers.js'
import { BookLength } from './book-length.js'
import { turnControl } from './turn-control.js'
import { turnInput, keyTurns } from './turn-input.js'
import { handsFree } from './hands-free.js'
import { readingRuler } from './ruler.js'
import { readingAloud } from './aloud.js'
import { readingTime } from './reading-time.js'
import { wordsIn, rangeOf, findIn } from './book-text.js'
import { idle, nextPaint, perFrame } from './steady.js'

window.ePub = ePub // (epub.js's places, used to compare them)

// Settings that don't change how a page looks, so pictures of pages stay good.
const UNSEEN = /^(pageAnimation|animationMs|curlFrom|key[A-Z]|clickZones|invertZones|wheel|swipe|gamepad|auto|voice|facts|scrubber|goal|idle|wpm|own|highlight(Color|Style)|ruler)/
// Settings that move the text, so the page is laid out again.
const MOVES = new Set(['deskX', 'deskY', 'spread', 'columnGap', 'marginH', 'marginV', 'lineLength', 'fontSize', 'fontWeight', 'boldWeight', 'lineHeight', 'font', 'letterSpacing', 'wordSpacing', 'paragraphSpacing', 'paragraphIndent', 'publisherStyles', 'headingFont', 'headingScale', 'smallCapsHeadings', 'imageFit', 'textAlign', 'wordBreaks', 'dropCaps', 'ligatures', 'oldStyleNumbers'])
const REMADE = new Set(['flow', 'covers'])
const FOUND_MOST = 500

// book: a name for it that stays the same (its settings and length are kept
// under it), or null for a quick look, which has no turning, sounds or time.
// convert: what it is, if not an ePub. at: where to open it.
// onState() as you read (see `state` below); onSelect({ cfi, text, rect });
// onMarkClick(id, rect); onMenu() for a click in the middle; onRead({ seconds,
// pages, words }) now and then.
export function mountBook ({ parent, src, book: name = null, convert = null, at = null, onState = () => {}, onSelect = () => {}, onMarkClick = () => {}, onMenu = () => {}, onRead = () => {}, onError = () => {} }) {
  const settings = new BookSettings(name)
  const frame = bookFrame()
  const b = {
    src,
    convert,
    plain: !name,
    el: frame,
    toc: [],
    marks: [],
    hits: new WeakMap(), // a page -> the highlights drawn on it
    location: null,
    anchor: null, // where you are, however the pages fall
    layout: null,
    radius: 0,
    jumps: 0,
    gone: false,
    turning: false,
    turnedAt: 0,
    get s () { return settings.values },
    get cols () { return b.layout?.cols || 1 },
    get theme () { return themeOf(b.s, appIsDark()) },
    get room () { return { W: Math.round(frame.view.clientWidth), H: Math.round(frame.view.clientHeight) } },
    contents: () => { try { return b.rendition?.getContents() || [] } catch { return [] } },
    told: () => { if (!b.gone && b.location) onState(state()) }
  }
  b.covers = new BookCovers(b)
  b.length = new BookLength(b)
  parent.replaceChildren(frame.view)
  frame.view.tabIndex = -1

  // ---- turning, and what follows from it -------------------------------------------

  const time = readingTime(b, { onRead })
  const control = turnControl(b, {
    asked: () => { time.touched(); hands.touched() },
    turned: (you) => { ruler.draw(); if (you) aloud.again() }
  })
  const { turn, onScreen } = control
  const hands = handsFree(b, { turn, changed: () => b.told() })
  const ruler = readingRuler(b, { turn })
  const aloud = readingAloud(b, { onScreen: visible, next: () => turn(1, { by: 'itself' }), changed: () => b.told() })
  const input = turnInput(b, { turn, onScreen, touched: () => time.touched(), menu: () => onMenu() })
  if (!b.plain) input.on(frame.view)

  let others = () => {}
  function key (e) {
    if (b.gone || e.defaultPrevented) return
    if (!turns(e)) others(e)
  }
  // True if a key was for turning pages (or moving the ruler).
  function turns (e) {
    if (e.metaKey || e.ctrlKey || e.altKey || e.target.closest?.('input, textarea, select, button, [contenteditable], [role="dialog"], [role="menu"]')) return false
    if (ruler.on && ['ArrowUp', 'ArrowDown'].includes(e.key)) { e.preventDefault(); ruler.by(e.key === 'ArrowDown' ? 1 : -1); return true }
    const dir = keyTurns(e, b.s, onScreen)
    if (!dir) return false
    e.preventDefault()
    turn(dir, { held: e.repeat })
    return true
  }
  const moved = perFrame((y) => { time.touched(); ruler.to(y) })
  const onMove = (e) => moved(e.clientY)
  document.addEventListener('keydown', key)
  frame.view.addEventListener('mousemove', onMove)
  frame.view.addEventListener('mousedown', (e) => control.grab({ x: e.clientX, y: e.clientY }, e, null))
  frame.view.addEventListener('click', (e) => { if (!control.wasDrag) input.click({ x: e.clientX, y: e.clientY }) })

  // ---- a page that has just loaded -------------------------------------------------

  const dress = (contents) => {
    const spread = b.s.flow === 'paginated' && b.cols === 2
    const { theme } = b
    applyPageCss(contents, b.s, theme, {
      blankFirst: spread && b.covers.front >= 0 && contents.sectionIndex === b.covers.front + 1,
      endOnLeft: spread && b.covers.back > 0 && contents.sectionIndex === b.covers.back - 1 ? b.layout.width / 2 : 0,
      expand: () => { try { b.rendition.manager.views.all().find((v) => v.contents === contents)?.expand(); b.rendition.reportLocation() } catch {} }
    })
    draw(contents)
    dimWordEnds(contents, b.s)
  }
  const draw = (contents) => b.hits.set(contents, drawHighlights(contents, b.marks, b.s, b.theme))

  function wire (contents) {
    const doc = contents.document
    const box = () => doc.defaultView.frameElement.getBoundingClientRect()
    const point = (e) => { const f = box(); return { x: f.left + e.clientX, y: f.top + e.clientY } }
    const outside = (r) => { const f = box(); return { left: f.left + r.left, right: f.left + r.right, top: f.top + r.top, bottom: f.top + r.bottom, width: r.width, height: r.height } }
    if (b.covers.isCover(contents)) b.covers.show(contents) // (at once, not after it has shown as a page)
    if (!b.plain) input.on(doc)
    control.pageLoaded(contents)
    doc.addEventListener('keydown', key)
    doc.addEventListener('mousemove', (e) => moved(point(e).y))
    doc.addEventListener('mousedown', (e) => control.grab(point(e), e, doc))
    doc.addEventListener('mouseup', () => setTimeout(() => {
      const sel = doc.getSelection()
      if (!sel?.rangeCount || sel.isCollapsed) return
      const range = sel.getRangeAt(0)
      const text = range.toString().replace(/\s+/g, ' ').trim()
      if (!text) return
      let cfi
      try { cfi = contents.cfiFromRange(range) } catch { return }
      onSelect({ cfi, text, rect: outside(range.getBoundingClientRect()), clear: () => sel.removeAllRanges() })
    }, 0))
    doc.addEventListener('click', (e) => {
      if (control.wasDrag || e.target.closest?.('a[href]')) return // (epub.js follows a book's own links)
      const sel = doc.getSelection()
      if (sel && !sel.isCollapsed) return
      const on = doc.caretRangeFromPoint?.(e.clientX, e.clientY)
      const hit = on && [...b.hits.get(contents) || []].reverse().find(({ range }) => { try { return range.comparePoint(on.startContainer, on.startOffset) === 0 } catch { return false } })
      if (hit) onMarkClick(hit.h.id, outside(hit.range.getBoundingClientRect()))
      else input.click(point(e))
    })
  }

  // ---- opening it, and laying it out ------------------------------------------------

  async function open () {
    let bytes = await (await fetch(src)).arrayBuffer()
    // (Kindle and FictionBook books: made into an ePub first.)
    if (convert) bytes = await (await import('./to-epub.js')).toEpub(bytes, convert)
    if (b.gone) return
    b.book = ePub(bytes)
    await b.book.ready
    const nav = await b.book.loaded.navigation
    b.toc = flatten(nav.toc || [])
    for (const t of b.toc) t.part = (b.book.spine.get(t.href?.split('#')[0]) || b.book.spine.get(t.href))?.index ?? -1
    b.meta = b.book.package?.metadata || {}
    b.rtl = (b.meta.direction || b.book.package?.spine?.direction) === 'rtl'
    await b.covers.find()
    if (b.gone) return
    await lay(at)
    if (b.plain) return
    await idle(1500)
    await b.length.measure(name && `${name}|${bytes.byteLength}`)
    b.told()
  }

  let laying = null
  let again = false
  // Lays the book out, afresh if its pages fall differently, and goes to
  // where you were.
  function lay (to = b.anchor, { afresh = false } = {}) {
    if (laying) { again ||= true; return laying }
    laying = (async () => {
      const { L, radius } = await dressFrame(frame, b.s, b.theme, b.room)
      const same = b.rendition && !afresh && sameLayout(L, b.layout)
      Object.assign(b, { layout: L, radius })
      control.pictures.forget()
      if (same) { b.contents().forEach(dress); await show(to) } else await make(to)
      ruler.draw()
    })().finally(() => { laying = null; if (again && !b.gone) { again = false; lay() } })
    return laying
  }

  async function make (to) {
    try { b.rendition?.destroy() } catch {}
    frame.pages.replaceChildren()
    const { layout: L, s } = b
    b.rendition = b.book.renderTo(frame.pages, {
      width: L.width,
      height: L.height,
      allowScriptedContent: false,
      spread: L.cols === 2 ? 'always' : 'none',
      minSpreadWidth: 0,
      resizeOnOrientationChange: false,
      ...(s.flow === 'paginated' ? { flow: 'paginated', manager: 'default', gap: L.gap } : s.flow === 'scrolled' ? { flow: 'scrolled-doc', manager: 'default' } : { flow: 'scrolled', manager: 'continuous' })
    })
    b.rendition.hooks.content.register((contents) => { dress(contents); wire(contents) })
    b.rendition.on('relocated', (loc) => { if (!b.gone && !b.making) arrived(loc) })
    // (Until it's where it was, its moves aren't yours.)
    b.making = true
    try { await show(to) } finally { b.making = false }
    const loc = b.rendition.currentLocation()
    if (loc?.start && !b.gone) arrived(loc)
  }

  async function show (to) {
    try { await b.rendition.display(to || undefined) } catch { await b.rendition.display() }
    if (!to || b.gone) return
    // (It can land before the faces and pictures have: looked at, and shown again.)
    await nextPaint()
    if (!onPage(to, b.rendition.currentLocation())) await b.rendition.display(to).catch(() => {})
  }

  const compare = (x, y) => { try { return new ePub.CFI().compare(x, y) } catch { return 0 } }
  const onPage = (cfi, loc) => Boolean(cfi && loc?.start) && (!String(cfi).startsWith('epubcfi(') || (compare(cfi, loc.start.cfi) >= 0 && compare(cfi, loc.end.cfi) <= 0))

  function arrived (loc) {
    const was = b.location
    const same = was?.start.cfi === loc.start.cfi
    if (!same) b.covers.atBack = false
    b.location = loc
    b.covers.show()
    // Where you are stays put while it's still on the page (its edges move
    // when the page is laid out again).
    if (!onPage(b.anchor, loc)) b.anchor = loc.start.cfi
    // A move that isn't a turn is a jump: pages being drawn for where you
    // were are dropped, and those here drawn straight away.
    const jumped = was && !same && !b.turning && performance.now() - b.turnedAt > 500
    if (jumped) b.jumps++
    control.pictures.prepareSoon(jumped ? 30 : 160, { soon: jumped })
    if (was && !same) time.page(loc.start.cfi, visible)
    b.told()
  }

  // ---- where you are ----------------------------------------------------------------

  function chapterOf (loc) {
    const href = loc.start.href?.split('#')[0]
    let best = null
    for (const t of b.toc) {
      if (t.part < 0) continue
      if (t.href?.split('#')[0] === href) return t
      if (t.part <= loc.start.index && (!best || t.part >= best.part)) best = t
    }
    return best
  }
  function state () {
    const loc = b.location
    const chapter = chapterOf(loc)
    const { page, total } = loc.start.displayed || {}
    const next = chapter ? Math.min(Infinity, ...b.toc.filter((t) => t.part > chapter.part).map((t) => t.part)) : Infinity
    const left = b.length.left(next)
    const pace = b.pace || b.s.wpm
    return {
      chapter: chapter?.label || '',
      href: chapter?.href || '',
      percent: b.length.at(),
      cfi: loc.start.cfi,
      page: b.s.flow !== 'paginated' ? null : b.cover ? { cover: b.covers.atBack || loc.start.index === b.covers.back ? $t('Back cover') : $t('Cover') } : page ? { page, of: total } : null,
      left: left && { chapter: left.chapter / pace, book: left.book / pace },
      atStart: Boolean(loc.atStart),
      atEnd: Boolean(loc.atEnd) || b.covers.atBack,
      byItself: hands.on,
      aloud: aloud.on
    }
  }

  // What's on the page now: { range, contents }.
  function visible () {
    const loc = b.location
    const contents = loc && b.contents().find((c) => c.sectionIndex === loc.start.index)
    if (!contents) return null
    try {
      const range = contents.document.createRange()
      const start = contents.range(loc.start.cfi)
      range.setStart(start.startContainer, start.startOffset)
      let end = null
      try { if (loc.end.index === loc.start.index) end = contents.range(loc.end.cfi) } catch {}
      if (end) range.setEnd(end.endContainer, end.endOffset); else range.setEnd(contents.document.body, contents.document.body.childNodes.length)
      return { range, contents }
    } catch { return null }
  }

  // Marks a place for a moment ('cp-flash'), or until something else is found ('cp-found').
  function point (mark, cfi) {
    for (const c of b.contents()) {
      c.window?.CSS.highlights.delete(mark)
      let range = null
      try { range = new ePub.CFI(cfi).spinePos === c.sectionIndex ? c.range(cfi) : null } catch {}
      if (!range) continue
      c.window.CSS.highlights.set(mark, new c.window.Highlight(range))
      if (mark === 'cp-flash') setTimeout(() => { try { c.window?.CSS.highlights.delete(mark) } catch {} }, 1600)
    }
    control.pictures.forget()
  }
  async function reveal (cfi, mark = 'cp-flash') {
    try { await b.rendition.display(cfi) } catch { return }
    point(mark, cfi)
  }

  // ---- finding ------------------------------------------------------------------------

  let looking = 0
  // onFound(all so far, done) as each part is read: [{ cfi, chapter, before, text, after }].
  async function find (phrase, onFound) {
    const mine = ++looking
    const all = []
    // (Some words either side, whole ones.)
    const about = (text, from, to) => text.slice(from, to).replace(/\s+/g, ' ')
    for (const part of phrase.trim() ? b.book.spine.spineItems : []) {
      await idle(60)
      if (mine !== looking || b.gone) return
      try {
        await part.load(b.book.load.bind(b.book))
        const words = wordsIn(part.document.body)
        const chapter = [...b.toc].reverse().find((t) => t.part >= 0 && t.part <= part.index)?.label || ''
        for (const [from, to] of findIn(words.text, phrase, FOUND_MOST - all.length)) {
          all.push({ cfi: part.cfiFromRange(rangeOf(words, from, to)), chapter, before: about(words.text, Math.max(0, from - 60), from).replace(from > 60 ? /^\S*\s/ : '', ''), text: about(words.text, from, to), after: about(words.text, to, to + 80).replace(/\s\S*$/, '') })
        }
      } catch {}
      onFound(all, false)
      if (all.length >= FOUND_MOST) break
    }
    onFound(all, true)
  }

  // ---- changes to how it reads ---------------------------------------------------------

  let relay = 0
  settings.on((changed) => {
    if (changed.every((k) => UNSEEN.test(k))) { ruler.draw(); b.told(); control.pictures.prepareSoon(); return }
    clearTimeout(relay)
    const afresh = changed.some((k) => REMADE.has(k))
    if (!b.book?.isOpen) return
    if (changed.includes('covers')) b.covers.find().then(() => lay(undefined, { afresh: true }))
    else if (afresh || changed.some((k) => MOVES.has(k))) relay = setTimeout(() => lay(undefined, { afresh }), afresh ? 0 : 120)
    else dressAgain()
  })
  async function dressAgain () {
    const { L, radius } = await dressFrame(frame, b.s, b.theme, b.room)
    Object.assign(b, { layout: { ...b.layout, ...L }, radius })
    b.contents().forEach(dress)
    b.covers.show()
    control.pictures.forget()
    b.told()
  }
  const themed = new MutationObserver(() => { if (b.s.darkTheme && b.rendition) dressAgain() })
  themed.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] })

  // (Blank while the window is being dragged to a new size, laid out once it stops.)
  let size = ''
  let resizing = 0
  const resized = new ResizeObserver(() => {
    const { W, H } = b.room
    const now = `${W}x${H}`
    if (now === size || !W || !H) return
    const first = !size
    size = now
    if (first || !b.rendition) return
    const desk = deskFor(b.s, W, H)
    if (!sameLayout(layoutFor(b.s, W - 2 * desk.x, H - 2 * desk.y), b.layout)) frame.view.classList.add('resizing')
    clearTimeout(resizing)
    resizing = setTimeout(async () => { await lay(); frame.view.classList.remove('resizing') }, 200)
  })
  resized.observe(frame.view)

  open().catch((err) => { if (!b.gone) { console.warn(err); onError(err) } })

  return {
    settings,
    get toc () { return b.toc },
    get meta () { return b.meta || {} },
    get state () { return b.location ? state() : null },
    get length () { return b.length.total },
    turns: control.pictures.status,
    set pace (wpm) { b.pace = wpm; b.told() },
    // Keys that aren't for turning, wherever they're pressed.
    onKey (fn) { others = fn },
    next: () => turn(1),
    prev: () => turn(-1),
    goTo: (to) => { time.touched(); return b.rendition?.display(to) },
    goToPercent (fraction) { const cfi = b.length.cfiAt(fraction); if (cfi) b.rendition.display(cfi); return Boolean(cfi) },
    byItself: () => hands.toggle(),
    aloud: () => aloud.toggle(),
    say: (text) => aloud.say(text),
    find,
    stopFinding () { looking++; point('cp-found', '') },
    reveal,
    // Highlights to show: [{ id, cfi, color, style, mine? }].
    setMarks (marks) {
      b.marks = marks
      b.contents().forEach(draw)
      control.pictures.forget()
    },
    // This page's place and first words, for a bookmark; and whether a place is on it.
    here () { const v = visible(); return b.location && { cfi: b.location.start.cfi, chapter: chapterOf(b.location)?.label || '', text: v ? v.range.toString().replace(/\s+/g, ' ').trim().slice(0, 140) : '' } },
    onPage: (cfi) => onPage(cfi, b.location),
    chapterAt (cfi) {
      try { const part = new ePub.CFI(cfi).spinePos; return [...b.toc].reverse().find((t) => t.part >= 0 && t.part <= part)?.label || '' } catch { return '' }
    },
    compare,
    destroy () {
      b.gone = true
      clearTimeout(relay)
      clearTimeout(resizing)
      resized.disconnect()
      themed.disconnect()
      document.removeEventListener('keydown', key)
      for (const part of [time, aloud, hands, ruler, input, control, b.covers]) part.destroy()
      try { b.rendition?.destroy() } catch {}
      // (Parts still loading are let finish first.)
      setTimeout(() => { try { b.book?.destroy() } catch {} }, 1000)
    }
  }
}

function flatten (items, depth = 0, out = []) {
  for (const it of items) {
    out.push({ id: it.id, label: (it.label || '').trim(), href: it.href, depth, part: -1 })
    if (it.subitems?.length) flatten(it.subitems, depth + 1, out)
  }
  return out
}
