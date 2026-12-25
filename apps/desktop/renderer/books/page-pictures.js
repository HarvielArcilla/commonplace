// Pictures of a book's pages, for turning them (turning.js): the one on
// screen, and the ones either side, made ahead of time as soon as a page has
// settled. So a turn starts on the next frame, and the page arriving is there
// from the start. From Margins (github.com/HarvielArcilla/margins, MIT).
//
// The page on screen is a picture of the window. The others are drawn by a
// hidden window (book-page.js) with the same settings and size.

import { cp } from '../state.js'
import { animating, idle, nextPaint } from './steady.js'

const MOST = 9 // (each is a few megabytes)
const THINGS_OVER = '.menu, .toast.show, dialog[open], .book-pop, .book-panel:not([hidden])'

export class PagePictures {
  // b: the open book (book-view.js). onHere(picture): the page on screen's,
  // once there is one.
  constructor (b, { onHere = () => {} } = {}) {
    this.b = b
    this.onHere = onHere
    this.version = 0 // anything that changes how pages look makes a new one
    this.pics = new Map() // '<look>|<cfi>' -> { bitmap, W, H, cfi, used }
    this.links = new Map() // '<look>|<cfi>|next' (or prev) -> that page's cfi, or null at the ends
    this.coming = new Map() // the same names -> a promise of one
    this.failures = 0
    this.status = { screen: 'not tried', pages: 'not tried' }
    this.timer = 0
    this.busy = false
    this.soon = false
  }

  get look () { const { stage } = this.b.el; return `${this.version}|${stage.clientWidth}x${stage.clientHeight}` }
  get here () { return this.b.location?.start?.cfi || null }

  // Pages look different now: none of these is right any more.
  forget () {
    this.version++
    for (const m of [this.pics, this.links, this.coming]) m.clear()
    this.prepareSoon()
  }

  _keep (cfi, shot) {
    if (!cfi || !shot) return shot
    const p = { ...shot, cfi, used: performance.now() }
    this.pics.set(`${this.look}|${cfi}`, p)
    if (this.pics.size > MOST) {
      // The one longest unused goes; never the page on screen.
      const stays = `${this.look}|${this.here}`
      let oldest = null
      for (const [k, v] of this.pics) if (k !== stays && (!oldest || v.used < oldest[1])) oldest = [k, v.used]
      this.pics.delete(oldest[0])
    }
    return p
  }

  of (cfi) {
    const p = cfi && this.pics.get(`${this.look}|${cfi}`)
    if (p) p.used = performance.now()
    return p || null
  }

  // ---- the page on screen ---------------------------------------------------------

  _stage () {
    const r = this.b.el.stage.getBoundingClientRect()
    return { left: Math.round(r.left), top: Math.round(r.top), W: Math.round(r.width), H: Math.round(r.height) }
  }

  // Anything over the page would be in the picture.
  _covered () {
    if (document.querySelector(THINGS_OVER)) return true
    const frame = window.frameElement
    return Boolean(frame && window.parent.document.querySelector('.menu, .toast.show, dialog[open], .palette'))
  }

  async _ofScreen () {
    if (this.failures >= 2 || this._covered()) return null
    const r = this._stage()
    if (r.W < 10 || r.H < 10) return null
    // (This tab is a frame in the window.)
    const at = window.frameElement?.getBoundingClientRect() || { left: 0, top: 0 }
    const raw = await cp.pictureOfWindow({ x: Math.round(at.left + r.left), y: Math.round(at.top + r.top), width: r.W, height: r.H }).catch((err) => ({ error: err.message }))
    const shot = await toBitmap(raw, r.W, r.H)
    this.failures = shot ? 0 : this.failures + 1
    this.status.screen = shot ? 'working' : `failed: ${raw?.error || 'an unexpected size'}`
    return shot
  }

  async current () {
    const cfi = this.here
    const known = this.of(cfi)
    if (known) return known
    const shot = (await this._ofScreen()) || (await this._draw('current', cfi))
    if (!shot) return null
    return this.here === cfi ? this._keep(cfi, shot) : { ...shot, cfi }
  }

  // ---- the ones either side ---------------------------------------------------------

  async _draw (which, cfi) {
    const b = this.b
    if (b.gone || !cfi || !b.layout || b.s.flow !== 'paginated') return null
    const stage = this._stage()
    const view = b.el.view.getBoundingClientRect()
    const raw = await cp.drawBookPage({ which, cfi, src: b.src, convert: b.convert, s: b.s, theme: b.theme, room: b.room, stage: { ...stage, left: stage.left - Math.round(view.left), top: stage.top - Math.round(view.top) }, dpr: window.devicePixelRatio || 1, marks: b.marks, jumps: b.jumps }).catch((err) => ({ error: err.message }))
    if (raw?.stale) return null // (the reader has jumped somewhere else since)
    const shot = raw?.ok ? await toBitmap(raw, stage.W, stage.H) : null
    this.status.pages = shot ? 'working' : `failed: ${raw?.error || 'an unexpected size'}`
    return shot && { ...shot, cfi: raw.cfi }
  }

  // The page before or after one: from memory, or drawn now.
  neighbour (cfi, which) {
    const { look } = this
    const name = `${look}|${cfi}|${which}`
    if (this.links.has(name)) {
      const to = this.links.get(name)
      const p = this.of(to)
      if (p || !to) return Promise.resolve(p)
    }
    if (this.coming.has(name)) return this.coming.get(name)
    const job = this._draw(which, cfi).then((n) => {
      if (this.look !== look || !n) return null
      // (At either end of the book it stays where it was.)
      if (n.cfi === cfi) { this.links.set(name, null); return null }
      this.links.set(name, n.cfi)
      this.links.set(`${look}|${n.cfi}|${which === 'next' ? 'prev' : 'next'}`, cfi)
      return this._keep(n.cfi, n)
    }).finally(() => this.coming.delete(name))
    this.coming.set(name, job)
    return job
  }

  known (cfi, which) { return this.of(this.links.get(`${this.look}|${cfi}|${which}`)) }

  // ---- getting ready between turns ----------------------------------------------------

  prepareSoon (delay = 160, { soon = false } = {}) {
    clearTimeout(this.timer)
    this.soon ||= soon
    this.timer = setTimeout(() => this._prepare().catch(() => {}), delay)
  }

  // The page on screen, the ones either side, then one further each way, so
  // turning steadily never waits.
  async _prepare () {
    const b = this.b
    if (b.gone || b.s.flow !== 'paginated' || b.s.pageAnimation === 'none' || document.hidden) return
    if (this.busy || animating()) { this.prepareSoon(250); return }
    this.busy = true
    try {
      // (After a jump the next turn is likely soon: no waiting for quiet.)
      if (this.soon) this.soon = false; else await idle(300)
      const { here: cfi, look } = this
      const moved = () => b.gone || this.here !== cfi || this.look !== look
      if (!cfi) { this.prepareSoon(250); return }
      await document.fonts.ready
      if (!this.of(cfi)) { await nextPaint(); if (moved()) return; await this.current() }
      const cur = this.of(cfi)
      if (cur) this.onHere(cur)
      const steps = [!b.location?.atEnd && 'next', !b.location?.atStart && 'prev'].filter(Boolean)
      for (const from of [() => cfi, (which) => this.links.get(`${look}|${cfi}|${which}`)]) {
        for (const which of steps) {
          if (moved()) return
          if (animating()) { this.prepareSoon(250); return }
          const at = from(which)
          if (at) await this.neighbour(at, which)
        }
        await idle(300)
      }
    } finally { this.busy = false }
  }

  destroy () { clearTimeout(this.timer); this.forget(); clearTimeout(this.timer) }
}

// Pixels as the background process sends them, as something to draw.
async function toBitmap (raw, W, H) {
  if (!raw?.data?.length || raw.error) return null
  const px = new Uint8ClampedArray(raw.data.buffer, raw.data.byteOffset, raw.data.byteLength)
  if (px.length !== raw.width * raw.height * 4) return null
  try { return { bitmap: await createImageBitmap(new ImageData(px, raw.width, raw.height)), W, H } } catch { return null }
}
