// How long a book is, and so how far through it you are and how long is
// left. Measured once, in quiet moments, and kept on this computer (kept.js):
// each part is read once, both for its places (epub.js's "locations", one
// every so many letters) and its words. No drawing.

import { $t } from '@commonplace/words'
import { idle } from './steady.js'
import { kept, keep } from './kept.js'
import { countWords } from './book-text.js'

const EVERY = 1200 // letters

export class BookLength {
  constructor (b) { this.b = b; this.words = null } // words: how many in each part

  async measure (name) {
    const { b } = this
    const { locations, spine } = b.book
    const was = name && await kept(`length:${name}`)
    if (was?.places?.length && was.words?.length === spine.spineItems.length) {
      if (b.gone) return
      locations.load(was.places)
      this.words = was.words
      return
    }
    const places = []
    const words = []
    for (const part of spine.spineItems) {
      await idle(1500)
      if (b.gone) return
      try {
        await part.load(b.book.load.bind(b.book))
        if (part.linear !== false) places.push(...locations.parse(part.contents, part.cfiBase, EVERY))
        words.push(countWords(part.document?.body?.textContent || part.contents?.textContent || ''))
      } catch { words.push(0) }
      // (Not the part on screen: that would take its page away.)
      if (!b.contents().some((c) => c.sectionIndex === part.index)) part.unload()
    }
    if (b.gone) return
    locations.load(places)
    this.words = words
    if (name) keep(`length:${name}`, { places, words })
  }

  get total () { return this.words?.reduce((a, n) => a + n, 0) || 0 }

  // 0..1: by the places measured, or until then by the parts gone by.
  at (loc = this.b.location) {
    if (!loc) return null
    const { locations, spine } = this.b.book
    if (this.b.covers.atBack || loc.atEnd) return 1
    if (locations.length()) { const p = locations.percentageFromCfi(loc.start.cfi); if (Number.isFinite(p)) return p }
    const { page = 1, total = 1 } = loc.start.displayed || {}
    return Math.max(0, Math.min(1, (loc.start.index + (page - 1) / Math.max(1, total)) / (spine.spineItems.length || 1)))
  }

  cfiAt (fraction) { const { locations } = this.b.book; return locations.length() ? locations.cfiFromPercentage(Math.max(0, Math.min(1, fraction))) : null }

  // Words left, in this chapter and in the book.
  left (chapterEnd) {
    const loc = this.b.location
    if (!this.words || !loc) return null
    const { page = 1, total = 1 } = loc.start.displayed || {}
    const here = (this.words[loc.start.index] || 0) * (1 - (page - 1) / Math.max(1, total))
    const from = (a, z) => this.words.slice(a, z).reduce((n, w) => n + w, 0)
    return { chapter: here + from(loc.start.index + 1, chapterEnd), book: here + from(loc.start.index + 1) }
  }
}

export function minutes (m) {
  if (m < 1) return $t('under a minute')
  if (m < 60) return `${Math.round(m)} min`
  const [h, r] = [Math.floor(m / 60), Math.round(m % 60)]
  return r ? `${h} h ${r} min` : `${h} h`
}
