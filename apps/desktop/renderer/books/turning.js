// Turning a page, as Margins does (github.com/HarvielArcilla/margins, MIT):
// the pictures of the pages (page-pictures.js) move, and the book itself
// moves underneath in a single step and is shown once it's on the page the
// picture shows. The curl and the flip are drawn with WebGL (curl.js); the
// rest slide a picture, which the compositor does without painting anything.

import { $t } from '@commonplace/words'
import { Curl } from './curl.js'
import { coverTurning } from './cover-turn.js'
import { Motion, bezier, smooth } from './turn-motion.js'
import { PagePictures } from './page-pictures.js'
import { animation, idle, nextFrame, nextPaint } from './steady.js'

export const ANIMATIONS = [
  { id: 'curl', name: $t('Page curl'), blurb: $t('The page bends and turns over') },
  { id: 'flip', name: $t('Swap directions'), blurb: $t('A rigid page turns over the spine') },
  { id: 'slide', name: $t('Slide'), blurb: $t('Slides slightly and crossfades') },
  { id: 'push', name: $t('Push'), blurb: $t('The new page pushes the old page out') },
  { id: 'cover', name: $t('Cover'), blurb: $t('The old page slides off the new page') },
  { id: 'fade', name: $t('Fade'), blurb: $t('Crossfades between pages') },
  { id: 'zoom', name: $t('Zoom'), blurb: $t('The old page zooms away') },
  { id: 'rise', name: $t('Slide up'), blurb: $t('Slides up and crossfades') },
  { id: 'none', name: $t('None'), blurb: $t('Instant') }
]
export const LEAF_KINDS = new Set(['curl', 'flip'])

const QUICK_LEAF = 220 // ms, when the next turn is waiting
const QUICK_SHEET = 170
const curlEase = bezier(0.42, 0.02, 0.2, 1) // the corner lifts briskly and the page settles softly
const flipEase = bezier(0.45, 0, 0.25, 1)
const releaseEase = bezier(0.2, 0.6, 0.25, 1)

// A picture lying over the page.
class Layer {
  constructor (stage, name) { this.stage = stage; this.name = name; this.el = null }
  show (picture, clip = '') {
    if (!this.el) { this.el = document.createElement('canvas'); this.el.className = this.name; this.stage.append(this.el) }
    const { el } = this
    const { bitmap, W, H } = picture
    if (el.width !== bitmap.width || el.height !== bitmap.height) { el.width = bitmap.width; el.height = bitmap.height }
    el.getContext('2d', { alpha: false }).drawImage(bitmap, 0, 0)
    Object.assign(el.style, { width: `${W}px`, height: `${H}px`, clipPath: clip, opacity: '', transform: '' })
    el.hidden = false
    return el
  }

  hide () { if (!this.el) return; this.el.getAnimations().forEach((a) => a.cancel()); this.el.hidden = true }
}

// b: the open book (book-view.js).
export function pageTurning (b) {
  const T = new Motion()
  const pictures = new PagePictures(b, { onHere: (p) => { if (LEAF_KINDS.has(b.s.pageAnimation) && !b.cover) curl().prewarm(p.bitmap) } })
  const under = new Layer(b.el.stage, 'turn-under')
  const snap = new Layer(b.el.stage, 'turn-snap')
  // Adaptive quality: if frames come slowly, the next turns draw the moving
  // page at a lower resolution (it is in motion, so this is hard to see).
  const QUALITY = [1, 0.9, 0.8, 0.7]
  let qualityStep = 0
  let engine = null
  let clickedAt = null // how far down the page it was clicked, 0..1
  // (Drawn in a layer over the page and the desk around it, so a page can
  // lift past its own edges.)
  const curl = () => { if (!engine) { engine = new Curl(b.el.over); engine.quality = QUALITY[qualityStep] } return engine }

  function themeColors () {
    const s = b.s
    const theme = b.theme || { bg: '#ffffff' }
    // drawn paper has to match the night light and dimming laid over the page
    const warm = (s.warmth / 100) * 0.22
    const dim = 1 - s.brightness / 100
    const orange = [1, 122 / 255, 16 / 255]
    const tint = [0, 1, 2].map((i) => (1 - warm + warm * orange[i]) * (1 - dim))
    return { paper: theme.bg, tint }
  }

  // Waits until the page the book just moved to has been drawn.
  async function settled () {
    await nextPaint()
    await document.fonts?.ready
    await nextFrame()
  }

  // Stricter, for taking the pictures away: the book has to be on the
  // expected page, with its fonts loaded and a quiet moment to lay out and
  // paint — the reader is looking at an exact picture meanwhile, so there is
  // no hurry, and revealing a half-drawn page is what makes text flicker.
  async function liveReady (cfi) {
    const t0 = performance.now()
    for (;;) {
      let cur = null
      try { cur = b.rendition?.currentLocation()?.start?.cfi } catch { /* busy */ }
      if (!cfi || cur === cfi || performance.now() - t0 > 700) break
      await nextFrame()
    }
    await document.fonts?.ready
    for (const c of b.contents()) { try { await c.document?.fonts?.ready } catch { /* gone */ } }
    if (!T.hurry && !T.handover) await Promise.race([idle(160), new Promise((r) => setTimeout(r, 160))])
    await nextPaint()
    await nextFrame()
  }

  // After `go()`: is the book really on the page this picture shows?
  function onPage (p) {
    if (!p) return false
    let cfi = null
    try { cfi = b.rendition.currentLocation()?.start?.cfi } catch { /* not ready */ }
    return cfi === p.cfi
  }

  // sign: +1 for a turn that moves leftward on screen (forward in
  // left-to-right books), -1 the other way. dir: +1 forward in reading order,
  // -1 back. at: how far down the page it was clicked, 0..1. pace, chained: see
  // turn-motion.js. go(): moves the book.
  async function turn (kind, sign, ms, go, { dir = sign, at = null, pace = 1, chained = false } = {}) {
    T.pace = pace
    // (a turn following straight on from another doesn't hold up for its picture)
    const waitFor = chained ? 90 : 450
    T.hurry = false
    clickedAt = at
    if (kind === 'none') return go()
    // nothing to turn to at either end of the book
    if ((dir > 0 && b.location?.atEnd) || (dir < 0 && b.location?.atStart)) return go()
    const which = dir > 0 ? 'next' : 'prev'
    return animation(async () => {
      const cfi = pictures.here
      const s = await pictures.current()
      if (!s) return liveTurn(kind, sign, ms, go)
      // the arriving page: in memory already, or on its way (and swapped in
      // the moment it arrives)
      const ctx = { which, cfi, n: pictures.known(cfi, which), coming: null }
      if (!ctx.n) {
        ctx.coming = pictures.neighbour(cfi, which)
        // Not ready (just after a jump, say): worth a short wait, rather than
        // starting the turn without the page underneath and swapping it in
        // halfway through.
        const got = await Promise.race([ctx.coming, new Promise((r) => setTimeout(() => r(null), waitFor))])
        if (got) ctx.n = got
      }
      if (LEAF_KINDS.has(kind) && curl().ok) await leafTurn(kind, sign, ms, go, s, ctx)
      else await sheetTurn(LEAF_KINDS.has(kind) ? 'slide' : kind, sign, ms, go, s, ctx)
    }).finally(() => { T.motion = false; pictures.prepareSoon() })
  }

  // The arriving picture, once the book has moved: checks it is the right page.
  function arrivingNow (ctx) {
    if (ctx.n && !onPage(ctx.n)) ctx.n = null
    return ctx.n
  }

  // Calls `use(picture)` if the arriving page turns up while still turning.
  function whenArrives (ctx, use) {
    if (ctx.n || !ctx.coming) return
    ctx.coming.then((p) => {
      if (!p || ctx.done || !onPage(p)) return
      ctx.n = p
      use(p)
    })
  }

  // Without any pictures: move the live book itself out, turn, and in again.
  async function liveTurn (kind, sign, ms, go) {
    T.motion = true
    const viewer = b.el.viewer
    const half = Math.max(140, ms * 0.7)
    const t = (x) => ({ transform: x })
    // Each animation keeps its own character in two halves: the old page
    // leaves, the book moves, the new page arrives.
    const plans = {
      fade: [[{ opacity: 1 }, { opacity: 0 }], [{ opacity: 0 }, { opacity: 1 }]],
      slide: [[{ transform: 'translateX(0)', opacity: 1 }, { transform: `translateX(${-sign * 4}%)`, opacity: 0 }],
        [{ transform: `translateX(${sign * 4}%)`, opacity: 0 }, { transform: 'translateX(0)', opacity: 1 }]],
      push: [[t('translateX(0)'), t(`translateX(${-sign * 100}%)`)], [t(`translateX(${sign * 100}%)`), t('translateX(0)')]],
      cover: [[t('translateX(0)'), t(`translateX(${-sign * 102}%)`)], [{ opacity: 0 }, { opacity: 1 }]],
      zoom: [[{ transform: 'scale(1)', opacity: 1 }, { transform: 'scale(1.06)', opacity: 0 }], [{ transform: 'scale(.97)', opacity: 0 }, { transform: 'scale(1)', opacity: 1 }]],
      rise: [[{ transform: 'translateY(0)', opacity: 1 }, { transform: `translateY(${-sign * 4}%)`, opacity: 0 }],
        [{ transform: `translateY(${sign * 4}%)`, opacity: 0 }, { transform: 'translateY(0)', opacity: 1 }]],
      // curl and flip: the page swings away about its edge and the next swings in
      flip: [[t('perspective(1600px) rotateY(0deg)'), t(`perspective(1600px) rotateY(${sign * 90}deg)`)],
        [t(`perspective(1600px) rotateY(${-sign * 90}deg)`), t('perspective(1600px) rotateY(0deg)')]]
    }
    const plan = plans[kind === 'curl' ? 'flip' : kind] || plans.slide
    const swing = kind === 'curl' || kind === 'flip'
    viewer.style.transformOrigin = swing ? (sign > 0 ? 'left center' : 'right center') : ''
    const a = viewer.animate(plan[0], { duration: half, easing: 'cubic-bezier(.5,0,.75,0)', fill: 'forwards' })
    await a.finished.catch(() => {})
    await go()
    await liveReady(pictures.here)
    a.cancel()
    if (swing) viewer.style.transformOrigin = sign > 0 ? 'right center' : 'left center'
    await viewer.animate(plan[1], { duration: half, easing: 'cubic-bezier(.25,.8,.25,1)' }).finished.catch(() => {})
    viewer.style.transformOrigin = ''
  }

  // ---------- leaf turns (WebGL) ----------
  // Which part turns, and what is printed on each side:
  //   spread forward  – the right page turns onto the left; its back is the
  //                     next spread's left page; underneath is the next spread
  //   spread back     – the left page turns onto the right; its back is the
  //                     previous spread's right page
  //   single forward  – the page turns away from its left edge
  //   single back     – the previous page comes back down over this one
  function leafSetup (s, sign, n) {
    const L = b.layout
    const spread = L?.cols === 2
    const W = s.W; const H = s.H
    const spine = spread ? Math.round(L.padX + L.width / 2) : 0
    const st = b.el.stage.getBoundingClientRect(); const ov = b.el.over.getBoundingClientRect()
    const area = { W: Math.round(ov.width), H: Math.round(ov.height), x: Math.round(st.left - ov.left), y: Math.round(st.top - ov.top) }
    const base = { image: s.bitmap, W, H, area, cap: { x: 0, y: 0, w: W, h: H }, radius: b.radius || 0, hingeRound: !spread, ...themeColors() }
    if (spread && sign > 0) return { ...base, back: n?.bitmap, under: n, hinge: spine, side: 1, leaf: { w: W - spine, top: 0, h: H }, still: [0, spine], landsOnPage: true }
    if (spread) return { ...base, back: n?.bitmap, under: n, hinge: spine, side: -1, leaf: { w: spine, top: 0, h: H }, still: [spine, W], landsOnPage: true }
    if (sign > 0) return { ...base, under: n, hinge: 0, side: 1, leaf: { w: W, top: 0, h: H }, still: null, landsOnPage: false }
    if (n) {
      // the previous page is known: it is the leaf, coming down over the old
      // page, which stays in place underneath
      return { ...base, image: n.bitmap, hinge: 0, side: 1, leaf: { w: W, top: 0, h: H }, still: [0, W], reverse: true }
    }
    // previous page unknown: drawn as blank paper landing, cut through to the
    // live page (all in WebGL)
    return { ...base, hinge: 0, side: 1, leaf: { w: W, top: 0, h: H }, still: null, stillInGL: [0, W], frontLive: true, reverse: true }
  }

  const clipFor = (still, W) => (still ? `inset(0 ${W - still[1]}px 0 ${still[0]}px)` : 'inset(0 0 0 100%)')

  // The back of the leaf gives way to the real page underneath as it lands
  // (the back of the sheet *is* that page).
  function backAlpha (setup, t) {
    if (setup.reverse || setup.back) return 1
    return 1 - smooth(setup.landsOnPage ? 0.86 : 0.9, 1, t)
  }

  // Without a picture of the arriving page, the leaf lands as plain paper and
  // gives way to the live page — and so must the old page it lands on.
  function fadeStill (setup, a) {
    if (setup.still && !setup.back && !setup.reverse && snap.el) snap.el.style.opacity = a < 1 ? String(a) : ''
  }

  // Which corner leads the curl (Settings → Pages): the fold line's tilt.
  // 'auto' curls from the corner nearest where the page was clicked (the
  // bottom one for keys and other turns).
  function curlAngle () {
    let from = b.s.curlFrom
    if (from === 'auto') from = clickedAt == null ? 'bottom' : clickedAt < 0.36 ? 'top' : clickedAt > 0.64 ? 'bottom' : 'middle'
    return from === 'top' ? -0.26 : from === 'middle' ? 0 : 0.26
  }

  // Shadows grow in as the page lifts and fade away as it lands, so nothing
  // is left to vanish at once when the turn ends. x: progress, 0..1.
  const shadowFor = (x) => smooth(0, 0.08, x) * (1 - smooth(0.68, 1, x))

  async function leafTurn (kind, sign, ms, go, s, ctx) {
    const e = curl()
    const rigid = kind === 'flip'
    const angle = rigid ? 0 : curlAngle()
    // first frame: just the old page, then the book moves underneath it
    snap.show(s)
    await nextFrame()
    await go()
    const n = arrivingNow(ctx)
    const setup = leafSetup(s, sign, n)
    if (!e.begin(setup)) { ctx.done = true; await liveReady(n?.cfi); snap.hide(); return }
    let t = 0
    const at = (x) => (setup.reverse ? 1 - x : x)
    const frame = (tt, x = setup.reverse ? 1 - tt : tt) => {
      t = tt
      const a = backAlpha(setup, tt)
      fadeStill(setup, a)
      e.draw(tt, angle, { backAlpha: a, rigid, shadow: shadowFor(x) })
    }
    if (setup.under) under.show(setup.under)
    if (setup.still) snap.show(s, clipFor(setup.still, s.W)); else snap.hide()
    frame(at(0))
    e.show(true)
    if (!n) {
      whenArrives(ctx, (p) => {
        // under the leaf it is invisible to swap; on the back only while the
        // back has not come into view yet
        if (setup.reverse) return
        setup.under = p
        under.show(p)
        if (setup.landsOnPage && t < 0.2) { setup.back = p.bitmap; e.setBack(p.bitmap) }
      })
    }
    const duration = T.paced(QUICK_LEAF, Math.min(1400, Math.max(420, ms * 2.2)))
    const ease = rigid ? flipEase : curlEase
    T.motion = true // (only now: waiting for pictures, nothing has moved yet)
    await run(duration, (x) => { const k = ease(x); frame(at(k), k) }, true, ease)
    ctx.done = true
    T.motion = false
    await finish(e, { exact: !!setup.under || !!setup.back, cfi: pictures.here })
  }

  // Once the book itself is ready underneath, the pictures go. If they were
  // exact pictures of that page, they just go; otherwise they fade quickly.
  async function finish (e, { leaf = !!e, exact = false, cfi = null } = {}) {
    await liveReady(cfi)
    // a landed leaf covers the old page it lies on
    if (leaf) snap.hide()
    const els = [e?.canvas, e?.shadowCanvas, snap.el, under.el].filter((x) => x && !x.hidden)
    if (!exact && !T.hurry && !T.handover) await Promise.all(els.map((el) => el.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 90, easing: 'linear', fill: 'forwards' }).finished.catch(() => {})))
    e?.end()
    snap.hide()
    under.hide()
    els.forEach((el) => el.getAnimations().forEach((a) => a.cancel()))
  }

  function adapt (intervals) {
    if (intervals.length < 6 || !engine) return
    const s = [...intervals].sort((a, b) => a - b)
    const median = s[Math.floor(s.length / 2)]
    if (median > 26 && qualityStep < QUALITY.length - 1) qualityStep++
    else if (median < 18 && qualityStep > 0) qualityStep--
    engine.quality = QUALITY[qualityStep]
  }

  function run (duration, frame, measure = false, ease = null) {
    return new Promise((resolve) => {
      const start = performance.now()
      T.clock = { start, dur: duration, rushAt: null, ease }
      const gaps = []
      let last = start
      const tick = (now) => {
        gaps.push(now - last)
        last = now
        const x = T.hurry ? 1 : T.clockAt(now)
        frame(x)
        if (x < 1) requestAnimationFrame(tick)
        else { const rushed = T.clock?.rushAt != null; T.clock = null; if (measure && !T.hurry && !rushed) adapt(gaps.slice(1)); resolve() }
      }
      requestAnimationFrame(tick)
    })
  }

  // ---------- dragging the corner ----------
  // Returns a controller, or null if the curl can't run. The book moves to the
  // new page as soon as the drag starts (under the snapshot); if the reader
  // lets go without turning, it moves back.
  async function startDrag ({ sign, dir = sign, x: startX, y: startY, go, undo }) {
    if (!curl().ok) return null
    if ((dir > 0 && b.location?.atEnd) || (dir < 0 && b.location?.atStart)) return null
    T.hurry = false
    let release
    const done = new Promise((r) => { release = r })
    animation(() => done) // background work waits until the drag is over
    const cfi = pictures.here
    const s = await pictures.current()
    const e = curl()
    if (!s) { release(); return null }
    const ctx = { which: dir > 0 ? 'next' : 'prev', cfi, n: null }
    ctx.n = pictures.known(cfi, ctx.which)
    if (!ctx.n) ctx.coming = pictures.neighbour(cfi, ctx.which)
    snap.show(s)
    await nextFrame()
    await go()
    const setup = leafSetup(s, sign, arrivingNow(ctx))
    if (!e.begin(setup)) { await undo(); snap.hide(); release(); return null }
    // The page follows the pointer: it is held at the point of its free edge
    // where it was grabbed, and folds along whatever line brings that point
    // under the pointer — so moving up or down tilts the fold, like paper.
    const stage = b.el.stage.getBoundingClientRect()
    const w = setup.leaf.w; const h = setup.leaf.h
    const toLeaf = (px, py) => [(px - stage.left - setup.hinge) * setup.side, py - stage.top - setup.leaf.top]
    const [x0, y0] = toLeaf(startX ?? stage.left + setup.hinge + setup.side * w, startY ?? stage.top + h / 2)
    const G = [w, Math.min(h, Math.max(0, y0))]
    // going back on a single page, the previous page comes in from the left:
    // the pointer holds its fold, so its corner travels twice as far
    const pointAt = (lx, ly) => e.constrain(G, setup.reverse ? [-w + 2 * (lx - x0), ly] : [w + (lx - x0), ly])
    let P = setup.reverse ? [-w, G[1]] : [G[0], G[1]]
    let turned = setup.reverse ? 1 : 0 // how far over the page is, 0..1
    const draw = () => {
      const f = e.foldFor(G, P)
      turned = f.q
      const progress = setup.reverse ? 1 - turned : turned
      const a = backAlpha(setup, turned)
      fadeStill(setup, a)
      e.draw(turned, 0, { backAlpha: a, shadow: shadowFor(progress), fold: f })
    }
    const progressNow = () => (setup.reverse ? 1 - turned : turned)
    if (setup.under) under.show(setup.under)
    if (setup.still) snap.show(s, clipFor(setup.still, s.W)); else snap.hide()
    draw()
    e.show(true)
    whenArrives(ctx, (p) => {
      if (setup.reverse) return
      setup.under = p
      under.show(p)
      if (setup.landsOnPage && turned < 0.2) { setup.back = p.bitmap; e.setBack(p.bitmap) }
    })
    let last = { x: 0, time: performance.now() }; let vel = 0
    let pending = null; let p0 = null
    const flushMove = () => {
      if (!pending) return
      const [px, py] = pending
      pending = null
      P = pointAt(...toLeaf(px, py))
      draw()
      if (p0 == null) p0 = progressNow()
    }
    return {
      move (px, py) {
        const now = performance.now()
        vel = (((last.x - px) * sign) / Math.max(1, now - last.time)) * 0.6 + vel * 0.4
        last = { x: px, time: now }
        // draw at most once per frame however fast the pointer reports
        if (!pending) requestAnimationFrame(flushMove)
        pending = [px, py]
      },
      async release () {
        flushMove()
        const q = progressNow()
        const moved = q - (p0 ?? 0)
        // In a spread the page has to be brought over the spine; a single
        // page is turned once its corner is past the middle of the page.
        const enough = setup.landsOnPage ? 0.5 : 0.3
        const finishTurn = q > enough || moved > enough * 0.55 || (vel > 0.35 && moved > 0.03)
        // the held point glides to where the page comes to rest
        const over = [-w, G[1]]; const flat = [G[0], G[1]]
        const target = finishTurn === !setup.reverse ? over : flat
        const from = P.slice()
        const left = Math.hypot(target[0] - from[0], target[1] - from[1]) / (2 * w)
        const duration = Math.max(180, left * 700)
        await run(duration, (x) => {
          const k = releaseEase(x)
          P = [from[0] + (target[0] - from[0]) * k, from[1] + (target[1] - from[1]) * k]
          draw()
        })
        ctx.done = true
        if (!finishTurn) { await undo(); await liveReady(cfi); under.hide() }
        await finish(e, { leaf: finishTurn, exact: finishTurn ? !!(setup.under || setup.back) : true, cfi: finishTurn ? ctx.n?.cfi || pictures.here : cfi })
        release()
        pictures.prepareSoon()
        return finishTurn
      }
    }
  }

  // ---------- sheet turns ----------
  // Only the snapshot (and, for some, the live book) move, by transform and
  // opacity — the compositor handles that without repainting anything.
  async function sheetTurn (kind, sign, ms, go, s, ctx) {
    const c = snap.show(s)
    await nextFrame()
    await go()
    // the arriving page: its picture if there is one, else the live book —
    // swapped for the picture if it turns up during the turn
    const n = arrivingNow(ctx)
    const incoming = n ? under.show(n) : b.el.viewer
    if (!n) await settled()
    const d = T.paced(QUICK_SHEET, Math.max(180, ms * 1.25))
    const ease = 'cubic-bezier(.25,.8,.25,1)'
    const plans = {
      fade: { out: [{ opacity: 1 }, { opacity: 0 }] },
      slide: {
        out: [{ transform: 'translateX(0)', opacity: 1 }, { transform: `translateX(${-sign * 4}%)`, opacity: 0 }],
        in: [{ transform: `translateX(${sign * 4}%)`, opacity: 0 }, { transform: 'translateX(0)', opacity: 1 }]
      },
      push: {
        out: [{ transform: 'translateX(0)' }, { transform: `translateX(${-sign * 100}%)` }],
        in: [{ transform: `translateX(${sign * 100}%)` }, { transform: 'translateX(0)' }],
        k: 1.3
      },
      zoom: {
        out: [{ transform: 'scale(1)', opacity: 1 }, { transform: 'scale(1.05)', opacity: 0 }],
        in: [{ transform: 'scale(.98)', opacity: 0.4 }, { transform: 'scale(1)', opacity: 1 }]
      },
      rise: {
        out: [{ transform: 'translateY(0)', opacity: 1 }, { transform: `translateY(${-sign * 3}%)`, opacity: 0 }],
        in: [{ transform: `translateY(${sign * 3}%)`, opacity: 0 }, { transform: 'translateY(0)', opacity: 1 }]
      },
      cover: sign > 0
        ? { out: [{ transform: 'translateX(0)' }, { transform: 'translateX(-102%)' }], k: 1.3, cls: 'shadowed' }
        // going back, the previous page slides in over this one: the old page
        // is uncovered from the left behind a moving shadowed edge
        : { out: [{ clipPath: 'inset(0 0 0 0)' }, { clipPath: 'inset(0 0 0 100%)' }], k: 1.3, edge: true }
    }
    const plan = plans[kind] || plans.slide
    const dur = d * (plan.k || 1)
    const anims = []
    if (plan.cls) c.classList.add(plan.cls)
    anims.push(c.animate(plan.out, { duration: dur, easing: ease, fill: 'forwards' }))
    const inAnim = plan.in ? incoming.animate(plan.in, { duration: dur, easing: ease, fill: 'forwards' }) : null
    if (inAnim) anims.push(inAnim)
    if (!n) {
      whenArrives(ctx, (p) => {
        // the picture takes over from the live book in the same place
        const u = under.show(p)
        if (inAnim) {
          const a = u.animate(plan.in, { duration: dur, easing: ease, fill: 'forwards' })
          a.currentTime = inAnim.currentTime
          anims.push(a)
          a.finished.catch(() => {})
        }
      })
    }
    let edge = null
    if (plan.edge) {
      edge = document.createElement('div')
      edge.className = 'turn-edge-line'
      b.el.stage.append(edge)
      anims.push(edge.animate([{ transform: 'translateX(0)' }, { transform: `translateX(${s.W}px)` }], { duration: dur, easing: ease, fill: 'forwards' }))
    }
    T.motion = true
    T.liveAnims = anims
    const watch = setInterval(() => { if (T.hurry) anims.forEach((a) => a.finish()) }, 16)
    await Promise.all(anims.map((a) => a.finished.catch(() => {})))
    clearInterval(watch)
    T.liveAnims = null
    ctx.done = true
    T.motion = false
    c.classList.remove('shadowed')
    edge?.remove()
    snap.hide()
    if (ctx.n) {
      // the picture stays, still, until the book under it is ready
      await finish(null, { exact: true, cfi: ctx.n.cfi })
      b.el.viewer.getAnimations().forEach((a) => a.cancel())
    } else {
      await liveReady(pictures.here)
      b.el.viewer.getAnimations().forEach((a) => a.cancel())
      under.hide()
    }
    anims.forEach((a) => a.cancel())
  }

  // ---- what the book uses ---------------------------------------------------------

  return {
    pictures,
    turn,
    coverTurn: coverTurning(b, T, pictures, settled),
    drag: startDrag,
    get moving () { return T.motion },
    chain: () => T.chain(), // another turn is waiting: how fast it should go
    stop: () => T.stop(),
    waiting (on) { T.handover = on },
    destroy () { T.stop(); pictures.destroy(); engine?.destroy(); under.el?.remove(); snap.el?.remove() }
  }
}
