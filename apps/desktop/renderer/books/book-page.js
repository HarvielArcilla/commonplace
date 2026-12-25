// The hidden window that draws a book's pages for turning: a given page, or
// the one after or before it, exactly as commonBooks shows it. The
// background process (src/book-pages.js) asks, and pictures what's drawn.
// From Margins (github.com/HarvielArcilla/margins, MIT).

import { $t } from '@commonplace/words'
import ePub from 'epubjs'
import { bookFrame, dressFrame } from './book-frame.js'
import { applyPageCss, drawHighlights, dimWordEnds } from './book-style.js'
import { findCover, findBackCover, showCover, coverPlan } from './cover.js'
import { nextPaint } from './steady.js'

window.ePub = ePub // (its places, used to compare them)
const { onDraw, done, ready } = window.bookPage
const frame = bookFrame()
document.body.append(frame.view)

let ask = null
let L = null
let book = null
let of = '' // which book that is
let plan = null
let rendition = null
let as = '' // how it was laid out

function dress (contents) {
  const spread = L.cols === 2
  applyPageCss(contents, ask.s, ask.theme, {
    blankFirst: spread && plan.front >= 0 && contents.sectionIndex === plan.front + 1,
    endOnLeft: spread && plan.back > 0 && contents.sectionIndex === plan.back - 1 ? L.width / 2 : 0,
    expand: () => rendition?.manager?.views?.all?.().find((v) => v.contents === contents)?.expand()
  })
  drawHighlights(contents, ask.marks || [], ask.s, ask.theme)
  dimWordEnds(contents, ask.s)
}

async function open () {
  if (of === ask.src && book) return
  try { rendition?.destroy(); book?.destroy() } catch {}
  rendition = null
  let bytes = await (await fetch(ask.src)).arrayBuffer()
  if (ask.convert) bytes = await (await import('./to-epub.js')).toEpub(bytes, ask.convert)
  book = ePub(bytes)
  await book.ready
  // (The same covers as the book on screen has.)
  plan = ask.s.covers ? await coverPlan(book, { picture: false }) : { front: -1, back: -1 }
  of = ask.src
}

function lay () {
  const now = JSON.stringify([of, L.width, L.height, L.cols, L.gap])
  if (rendition && as === now) { rendition.getContents().forEach(dress); return }
  try { rendition?.destroy() } catch {}
  frame.pages.replaceChildren()
  rendition = book.renderTo(frame.pages, { width: L.width, height: L.height, allowScriptedContent: false, spread: L.cols === 2 ? 'always' : 'none', minSpreadWidth: 0, resizeOnOrientationChange: false, flow: 'paginated', manager: 'default', gap: L.gap })
  rendition.hooks.content.register(dress)
  as = now
}

async function settle () {
  await document.fonts.ready
  for (const c of rendition.getContents()) { await c.document.fonts?.ready; await c.cpEven }
  await nextPaint()
}

const at = () => rendition.currentLocation()?.start?.cfi

async function draw () {
  const { cfi, which } = ask
  ;({ L } = await dressFrame(frame, ask.s, ask.theme, ask.room))
  await open()
  lay()
  // A part that has just loaded can still change size as its faces and
  // pictures come, and epub.js can land a page early when a page starts in
  // the middle of a paragraph: looked at, and gone to again.
  await rendition.display(cfi)
  await settle()
  for (const go of ['next', 'display', 'prev']) {
    if (at() === cfi) break
    await rendition[go](go === 'display' ? cfi : undefined)
    await settle()
  }
  if (at() !== cfi) throw new Error($t('couldn’t find the page'))
  if (which !== 'current') {
    for (let tries = 0; tries < 3; tries++) {
      await rendition[which]()
      await settle()
      const now = rendition.currentLocation()
      if (now?.start?.cfi !== cfi || (which === 'next' ? now?.atEnd : now?.atStart)) break
    }
  }
  const shown = rendition.getContents()[0]
  await showCover(frame.stage, ask.s.covers ? findCover(shown) || findBackCover(shown, plan.back) : null, L.cols)
  await nextPaint()
  return at() || null
}

onDraw(async (next) => {
  ask = next // (one at a time: the background process waits for each)
  try { done({ id: next.id, ok: true, cfi: await draw() }) } catch (err) { done({ id: next.id, ok: false, error: String(err?.message || err) }) }
})
ready()
