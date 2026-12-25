// A book's covers while it's read: whether the next turn opens or closes it,
// and going there. (Which parts they are, and drawing them: cover.js.)

import { findCover, findBackCover, showCover, coverPlan } from './cover.js'

const NONE = { front: -1, frontSrc: null, back: -1, backSrc: null, virtualBack: false }

export class BookCovers {
  constructor (b) {
    this.b = b
    Object.assign(this, NONE)
    this.atBack = false // (on a plain back cover, which isn't a part of the book)
  }

  async find () { Object.assign(this, this.b.s.covers ? await coverPlan(this.b.book) : NONE) }

  get _on () { return Boolean(this.b.location) && this.b.s.covers && this.b.s.flow === 'paginated' }

  // Shown as a cover, if that's where the book is.
  show (contents = this.b.contents()[0]) {
    const { b } = this
    const face = !b.s.covers || b.s.flow !== 'paginated' ? null : this.atBack && this.backSrc ? { src: this.backSrc, side: 'back' } : findCover(contents) || findBackCover(contents, this.back)
    b.cover = Boolean(face)
    showCover(b.el.stage, face, b.cols).catch(() => {})
  }

  isCover (contents) { return this.b.s.covers && Boolean(findCover(contents) || findBackCover(contents, this.back)) }

  // Is the next turn onto a cover, or off one? { side, toCover } or null.
  turnAt (dir) {
    if (!this._on) return null
    const { start, end = start } = this.b.location
    if (this.front >= 0) {
      if (dir > 0 && start.index === this.front) return { side: 'front', toCover: false }
      if (dir < 0 && start.index === this.front + 1 && (start.displayed?.page ?? 1) <= 1) return { side: 'front', toCover: true }
    }
    if (this.back >= 0) {
      if (dir > 0 && end.index === this.back - 1 && (end.displayed?.page ?? 0) >= (end.displayed?.total ?? 1) && !this.atBack) return { side: 'back', toCover: true }
      if (dir < 0 && (this.atBack || start.index === this.back)) return { side: 'back', toCover: false }
    }
    return null
  }

  // Nothing lies past them.
  past (dir) {
    if (!this._on) return false
    const at = this.b.location.start.index
    if (dir < 0) return this.front >= 0 && at <= this.front
    return this.atBack || (this.back >= 0 && !this.virtualBack && at >= this.back)
  }

  // (Straight to the cover's own part, or the page beside it: a cover's page
  // can run on to an empty one, which must never be a stop of its own.)
  async go ({ side, toCover }) {
    const { b } = this
    const part = (i) => b.rendition.display(b.book.spine.get(i).href)
    if (side === 'front') return part(toCover ? this.front : this.front + 1)
    if (!this.virtualBack) return toCover ? part(this.back) : b.rendition.prev()
    this.atBack = toCover
    this.show()
    b.told()
  }

  destroy () { for (const src of [this.frontSrc, this.backSrc]) if (src?.startsWith('blob:')) URL.revokeObjectURL(src) }
}
