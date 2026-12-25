// Opening and closing a book's covers, as a real book does, with the page
// under a cover there from the start. From Margins
// (github.com/HarvielArcilla/margins, MIT).
//
// - Two pages across: a cover swings about the spine. The front cover lies
//   right of the spine and comes down on the left as the inside of the
//   cover, the blank page facing page 1; the back cover lies left of it and
//   comes down on the right as the blank page facing the last page. Nothing
//   shows on that side until it lands.
// - One page: the cover lifts off the page, which lies under it at the
//   cover's size, then the page opens out to fill the view.
// Arriving at a cover runs the same way back. (A cover isn't page-shaped,
// so the page curl and flip don't suit it.)

import { coverBox, measure } from './cover.js'
import { animation, nextFrame } from './steady.js'

const QUICK = 300 // ms, when the next turn is waiting

// b: the open book; T: its Motion; pictures: its pages'; settled(): the page
// the book moved to has been drawn.
export function coverTurning (b, T, pictures, settled) {
  // (How long a part of it takes: hardly at all once it's hurried.)
  const within = (ms) => (T.hurry ? 1 : T.rushing ? 90 : ms)
  const coverFace = () => { const f = b.el.stage.querySelector(':scope.closed > .cover-face'); return f && !f.hidden ? f : null }

  function leafAt (rect, cls, origin) {
    const d = document.createElement('div')
    d.className = `cover-leaf ${cls}`
    Object.assign(d.style, { left: `${rect.left}px`, top: `${rect.top}px`, width: `${rect.width}px`, height: `${rect.height}px`, transformOrigin: origin })
    T.rig.append(d) // (in the view, so it takes the page's rounded corners)
    return d
  }
  // The light over the pages (book-frame.js): a leaf moves above it, so it
  // carries its own, matched to where it lies.
  function lit (d, rect) {
    const box = b.el.view.getBoundingClientRect()
    for (const [k, over] of Object.entries(b.el.light)) {
      if (over.hidden) continue
      const x = over.cloneNode()
      x.classList.add('leaf-light')
      if (k === 'vignette') Object.assign(x.style, { backgroundSize: `${box.width}px ${box.height}px`, backgroundPosition: `${box.left - rect.left}px ${box.top - rect.top}px` })
      d.append(x)
    }
    return d
  }
  function coverLeaf (rect, src, side) {
    const d = leafAt(rect, `cover-face${side === 'back' ? ' back' : ''}`, side === 'back' ? 'right center' : 'left center')
    const im = document.createElement('img')
    im.src = src
    im.alt = ''
    d.append(im)
    return lit(d, rect)
  }
  // the inside of a cover: a blank page, paper texture and all, like the page
  // it becomes
  function insideLeaf (rect, side) {
    const d = leafAt(rect, `cover-inside${side === 'back' ? ' back' : ''}`, side === 'back' ? 'left center' : 'right center')
    const paper = b.el.paper
    if (!paper.hidden) {
      const t = document.createElement('div')
      t.className = 'cover-inside-paper'
      // lined up with the texture on the page it becomes
      const off = rect.left - b.el.stage.getBoundingClientRect().left
      Object.assign(t.style, { backgroundImage: paper.style.backgroundImage, backgroundSize: paper.style.backgroundSize, opacity: paper.style.opacity, backgroundPosition: `${-off}px 0` })
      d.append(t)
    }
    return lit(d, rect)
  }

  // one quarter turn of a leaf about its hinge, darkening as it rises off
  // the page and lightening as it comes down (0 = flat, ±90 = upright)
  function quarter (el, from, to, dur, easing) {
    const tf = (a) => `perspective(2400px) rotateY(${a}deg)`
    const shade = (a) => `brightness(${1 - 0.28 * Math.abs(Math.sin((a * Math.PI) / 180))})`
    return el.animate([{ transform: tf(from), filter: shade(from) }, { transform: tf(to), filter: shade(to) }],
      { duration: within(dur), easing, fill: 'forwards' }).finished.catch(() => {})
  }
  const RISE = 'cubic-bezier(.45,0,.9,.6)'
  const LAND = 'cubic-bezier(.1,.4,.55,1)'

  // Turns onto or off a cover. go(): moves the book there.
  return async function coverTurn ({ side, toCover }, ms, go, { pace = 1 } = {}) {
    T.pace = pace
    T.hurry = false
    const stage = b.el.stage
    const rv = b.el.view
    const dur = T.paced(QUICK, Math.max(520, ms * 1.4))
    const spread = b.cols === 2
    const m = side === 'back' ? -1 : 1 // the back cover turns the other way
    const radius = b.radius
    const R3 = radius || 3
    const leaves = []
    const sr = () => stage.getBoundingClientRect()
    const screenRect = (box) => { const s = sr(); return { left: s.left + box.left, top: s.top + box.top, width: box.width, height: box.height } }
    // the half of the spread the cover lies on, and the other half
    const half = (which) => { const s = sr(); return { left: which === 'right' ? s.left + s.width / 2 : s.left, top: s.top, width: s.width / 2, height: s.height } }
    const insideHalf = side === 'back' ? 'right' : 'left'
    // the page area showing only the cover's half (corners rounded on the outside only)
    const onlyCoverHalf = () => {
      const w = Math.round(sr().width / 2)
      return side === 'back' ? `inset(0px ${w}px 0px 0px round ${radius}px 0px 0px ${radius}px)` : `inset(0px 0px 0px ${w}px round 0px ${radius}px ${radius}px 0px)`
    }
    const fullClip = `inset(0px 0px 0px 0px round ${radius}px)`
    // the page area cut to the cover's size and corners
    const toRect = (r) => {
      const s = sr()
      const corners = side === 'back' ? `${R3}px 2px 2px ${R3}px` : `2px ${R3}px ${R3}px 2px`
      return `inset(${r.top - s.top}px ${s.right - (r.left + r.width)}px ${s.bottom - (r.top + r.height)}px ${r.left - s.left}px round ${corners})`
    }

    // Two pages across, a closed book lies in the middle and an open one is
    // centered on its spine: the book slides over by half the cover's width as
    // it opens or closes, the moving cover with it. Where the open cover lies
    // (against the spine) and how far it is from the middle:
    const openRect = (size) => {
      const box = coverBox(stage, size, 2, side)
      const mid = Math.round(sr().width / 2)
      return screenRect({ ...box, left: side === 'back' ? mid - box.width : mid })
    }
    const slide = (from, to) => {
      const opts = { duration: within(dur), easing: 'cubic-bezier(.45,0,.35,1)', fill: 'forwards' }
      const kf = [{ transform: `translateX(${from}px)` }, { transform: `translateX(${to}px)` }]
      stage.animate(kf, opts)
      return T.rig.animate(kf, opts).finished.catch(() => {})
    }
    // The crease between the pages belongs to an open book: none while only
    // one side shows, then it deepens as the other side comes down (or fades
    // as it lifts).
    const crease = (on) => {
      b.el.spine.animate(on ? [{ opacity: 0 }, { opacity: 0, offset: 0.5 }, { opacity: 1 }] : [{ opacity: 1 }, { opacity: 0, offset: 0.5 }, { opacity: 0 }],
        { duration: within(dur), easing: 'linear', fill: 'forwards' })
    }

    // from the cover to the pages next to it
    async function leave () {
      const face = coverFace()
      if (!face) return go()
      const fr = face.getBoundingClientRect()
      const src = face.querySelector('img').src
      stage.style.opacity = '0'
      if (spread) {
        const size = { w: fr.width, h: fr.height }
        const or = openRect(size)
        const shift = fr.left - or.left // closed (middle) from open (at the spine)
        T.rig.style.transform = `translateX(${shift}px)`
        const front = coverLeaf(or, src, side)
        leaves.push(front)
        // (placed while the page area is where it rests, as it will be open)
        const inside = insideLeaf(half(insideHalf), side)
        leaves.push(inside)
        inside.style.transform = `perspective(2400px) rotateY(${90 * m}deg)`
        await go()
        await settled()
        stage.style.transform = `translateX(${shift}px)`
        stage.style.clipPath = onlyCoverHalf()
        stage.style.opacity = ''
        // (the page around a cover narrower than it shows as the cover lifts)
        stage.animate([{ opacity: 0 }, { opacity: 1 }], { duration: within(dur * 0.3), easing: 'ease-out' })
        crease(true)
        const slid = slide(shift, 0)
        await quarter(front, 0, -90 * m, dur / 2, RISE)
        front.style.visibility = 'hidden'
        await quarter(inside, 90 * m, 0, dur / 2, LAND)
        await slid
        // landed: the blank page takes over from it
        stage.style.clipPath = ''
        await inside.animate([{ opacity: 1 }, { opacity: 0 }], { duration: within(120), fill: 'forwards' }).finished.catch(() => {})
      } else {
        const front = coverLeaf(fr, src, side)
        leaves.push(front)
        await go()
        await settled()
        stage.style.clipPath = toRect(fr)
        stage.style.opacity = ''
        await quarter(front, 0, -90 * m, dur * 0.55, RISE)
        front.style.visibility = 'hidden'
        await stage.animate([{ clipPath: toRect(fr) }, { clipPath: fullClip }],
          { duration: within(dur * 0.45), easing: 'cubic-bezier(.2,.7,.3,1)', fill: 'forwards' }).finished.catch(() => {})
      }
    }

    // from the pages to the cover
    async function arrive () {
      const src = side === 'back' ? b.covers.backSrc : b.covers.frontSrc
      if (!src) {
        // the cover's picture isn't known: just let the pages go
        await stage.animate([{ opacity: 1 }, { opacity: 0 }], { duration: within(dur * 0.4), fill: 'forwards' }).finished.catch(() => {})
        await go()
        for (let i = 0; i < 40 && !coverFace(); i++) await nextFrame()
        return
      }
      const size = await measure(src)
      if (spread) {
        const or = openRect(size)
        const shift = screenRect(coverBox(stage, size, 2, side)).left - or.left
        const front = coverLeaf(or, src, side)
        leaves.push(front)
        front.style.transform = `perspective(2400px) rotateY(${-90 * m}deg)`
        // the blank page facing the text rises, then comes down as the cover,
        // and the book slides back to the middle
        const inside = insideLeaf(half(insideHalf), side)
        leaves.push(inside)
        stage.style.clipPath = onlyCoverHalf()
        crease(false)
        const slid = slide(0, shift)
        await quarter(inside, 0, 90 * m, dur / 2, RISE)
        inside.style.visibility = 'hidden'
        stage.animate([{ opacity: 1 }, { opacity: 0 }], { duration: within(dur / 2), easing: 'ease-in', fill: 'forwards' })
        await quarter(front, -90 * m, 0, dur / 2, LAND)
        await slid
      } else {
        const cr = screenRect(coverBox(stage, size, 1, side))
        const front = coverLeaf(cr, src, side)
        leaves.push(front)
        front.style.transform = `perspective(2400px) rotateY(${-90 * m}deg)`
        // the page closes in to the size of the book, and the cover comes down on it
        await stage.animate([{ clipPath: fullClip }, { clipPath: toRect(cr) }],
          { duration: within(dur * 0.45), easing: 'cubic-bezier(.6,0,.8,.4)', fill: 'forwards' }).finished.catch(() => {})
        await quarter(front, -90 * m, 0, dur * 0.55, LAND)
      }
      // the real cover goes in under the stand-in
      stage.getAnimations().forEach((x) => x.cancel())
      stage.style.opacity = '0'
      stage.style.transform = ''
      await go()
      for (let i = 0; i < 40 && !coverFace(); i++) await nextFrame()
    }

    T.motion = true
    T.rushing = false
    T.rigStart = performance.now()
    T.rigDur = dur
    T.rigged = () => [T.rig, ...(T.rig?.querySelectorAll('*') || []), stage, b.el.spine]
    return animation(async () => {
      rv.classList.add('cover-turning')
      T.rig = document.createElement('div')
      T.rig.className = 'cover-rig'
      rv.append(T.rig)
      try { await (toCover ? arrive() : leave()) } finally {
        stage.getAnimations().forEach((x) => x.cancel())
        b.el.spine.getAnimations().forEach((x) => x.cancel())
        Object.assign(stage.style, { opacity: '', clipPath: '', transform: '' })
        leaves.forEach((l) => l.remove())
        T.rig.remove()
        T.rig = null
        rv.classList.remove('cover-turning')
      }
    }).finally(() => { T.motion = false; pictures.prepareSoon() })
  }
}
