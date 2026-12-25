// Turning pages: every way of asking for one ends here (turn-input.js,
// hands-free.js, the buttons). Every press is one page, and only the motion
// adapts, by how far the page on screen has moved when the next is asked for:
// - early, both go at one quick speed; the later, the nearer the ordinary;
// - a fourth while others are still waiting, or a key held down, is flipping
//   through: turns go at once, until there's a short pause.
// And dragging a page by its margin, with the curl.
// From Margins (github.com/HarvielArcilla/margins, MIT).

import { pageTurning } from './turning.js'

const PAUSE = 350 // ms without a turn asked for that ends flipping through
const MOST_WAITING = 12

export function turnControl (b, { asked = () => {}, turned = () => {} } = {}) {
  const turning = pageTurning(b)
  const still = matchMedia('(prefers-reduced-motion: reduce)')
  const waiting = [] // { dir, at once, pace }
  let busy = false
  let dragging = false
  let flipping = false
  let flipTimer = 0
  const flip = () => { flipping = true; clearTimeout(flipTimer); flipTimer = setTimeout(() => { flipping = false }, PAUSE) }

  // In a book read right to left, the next page is on the left.
  const onScreen = (dir) => (b.rtl ? -dir : dir)
  const move = (dir) => (dir > 0 ? b.rendition.next() : b.rendition.prev())

  // dir: 1 forward in reading, -1 back. by: 'you', 'itself' (hands-free,
  // reading aloud), or 'waited'. at: how far down the page it was clicked.
  async function turn (dir, { by = 'you', at = null, held = false, atOnce = false, pace = 1 } = {}) {
    if (!b.rendition || b.gone || dragging || b.covers.past(dir)) return
    const you = by === 'you'
    if (you) { asked(); if (flipping) flip() }
    if (busy) {
      if (held || flipping || waiting.length > 1) {
        flip()
        turning.stop()
        for (const w of waiting) w.atOnce = true
        if (waiting.length < MOST_WAITING) waiting.push({ dir, atOnce: true })
      } else {
        waiting.push({ dir, pace: turning.moving ? turning.chain() : 1 })
        turning.waiting(true)
      }
      return
    }
    if (held && you) flip()
    const { s } = b
    const cover = b.covers.turnAt(dir)
    const go = () => (cover ? b.covers.go(cover) : move(dir))
    busy = b.turning = true
    try {
      if (atOnce || held || (you && flipping) || s.flow !== 'paginated' || s.pageAnimation === 'none' || still.matches || b.plain) await go()
      else if (cover) await turning.coverTurn(cover, s.animationMs, go, { pace })
      else await turning.turn(s.pageAnimation, onScreen(dir), s.animationMs, go, { dir, at, pace, chained: by === 'waited' })
      turned(you)
    } catch (err) { if (!b.gone) console.warn('a page didn’t turn', err) } finally {
      busy = b.turning = false
      b.turnedAt = performance.now()
      turning.waiting(false)
    }
    const next = waiting.shift()
    if (next) turn(next.dir, { by: 'waited', ...next })
  }

  // ---- dragging -------------------------------------------------------------------

  // Pressed in the margin beside the text, and pulled toward the spine: the
  // page follows, and turns or falls back once let go.
  let letGo = null // (told of pages that load meanwhile, under the pointer)
  let wasDrag = false
  function grab (pt, e, doc) {
    const { s, layout: L } = b
    if (e.button !== 0 || s.flow !== 'paginated' || s.pageAnimation !== 'curl' || busy || !L || still.matches || b.plain || b.cover) return
    const stage = b.el.stage.getBoundingClientRect()
    if (pt.y < stage.top || pt.y > stage.bottom) return
    const side = pt.x >= stage.left + L.padX + L.width - L.inset - 2 ? 1 : pt.x <= stage.left + L.padX + L.inset + 2 ? -1 : 0
    const dir = onScreen(side)
    if (!side) return
    e.preventDefault() // (no selecting from the margin)
    if (b.covers.turnAt(dir) || b.covers.past(dir)) return // (covers open with a click)
    let held = null
    let latest = pt
    let over = false
    // (Over everything once it's a drag, so the pointer stays in this
    // document rather than a page's; pages that load are listened to too.)
    const shield = Object.assign(document.createElement('div'), { className: 'book-drag' })
    const heard = new Set()
    const listen = (w) => { if (!w || heard.has(w)) return; heard.add(w); w.addEventListener('mousemove', onMove, true); w.addEventListener('mouseup', onUp, true) }
    const place = (ev) => {
      const f = ev.view && ev.view !== window ? ev.view.frameElement?.getBoundingClientRect() : null
      return { x: (f?.left || 0) + ev.clientX, y: (f?.top || 0) + ev.clientY }
    }
    function onMove (ev) {
      latest = place(ev)
      if (held) { held.move(latest.x, latest.y); return }
      if (dragging || (pt.x - latest.x) * side <= 6) return
      dragging = busy = b.turning = true
      document.body.append(shield)
      asked()
      turning.drag({ sign: side, dir, x: pt.x, y: pt.y, go: () => move(dir), undo: () => move(-dir) }).then((page) => {
        if (!page) { end(); return }
        held = page
        held.move(latest.x, latest.y)
        if (over) finish()
      }, end)
    }
    const end = () => { dragging = busy = b.turning = false; b.turnedAt = performance.now() }
    const finish = async () => { const did = await held.release().catch(() => false); end(); if (did) turned(true) }
    function onUp () {
      for (const w of heard) { w.removeEventListener('mousemove', onMove, true); w.removeEventListener('mouseup', onUp, true) }
      shield.remove()
      letGo = null
      over = true
      if (dragging) { wasDrag = true; setTimeout(() => { wasDrag = false }, 400) }
      if (held) finish()
    }
    letGo = listen
    for (const w of [window, doc?.defaultView, ...b.contents().map((c) => c.window)]) listen(w)
  }

  return {
    turn,
    grab,
    onScreen,
    pictures: turning.pictures,
    // (The end of a drag isn't a click.)
    get wasDrag () { return wasDrag },
    pageLoaded: (contents) => letGo?.(contents.window),
    destroy () { clearTimeout(flipTimer); waiting.length = 0; turning.destroy() }
  }
}
