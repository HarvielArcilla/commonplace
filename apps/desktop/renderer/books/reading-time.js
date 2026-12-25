// How long you've been reading: only while you are (the window in front, and
// something done in the last little while, or being read to), with the pages
// turned and the words on them. Told now and then, and when the book closes.

import { countWords } from './book-text.js'

const EVERY = 60 // seconds read, between tellings

export function readingTime (b, { onRead }) {
  let last = Date.now() // when you last did something
  let tick = Date.now()
  let now = { seconds: 0, pages: 0, words: 0 }
  const seen = new Set()
  const tell = () => {
    const { seconds, pages, words } = now
    if (seconds < 1) return
    now = { seconds: 0, pages: 0, words: 0 }
    onRead({ seconds: Math.round(seconds), pages, words })
  }
  const timer = b.plain
    ? 0
    : setInterval(() => {
      const t = Date.now()
      const passed = Math.min(5, (t - tick) / 1000) // (not a computer's sleep)
      tick = t
      const reading = !document.hidden && window.top.document.hasFocus() && t - last < b.s.idleSeconds * 1000
      if (reading || window.speechSynthesis?.speaking) now.seconds += passed
      if (now.seconds >= EVERY) tell()
    }, 1000)
  return {
    touched () { last = Date.now() },
    // Another page. (Its words count once, however often it's turned to.)
    page (cfi, visible) {
      last = Date.now()
      now.pages++
      if (seen.has(cfi) || b.plain) return
      seen.add(cfi)
      setTimeout(() => { const page = !b.gone && visible(); if (page) now.words += countWords(page.range.toString()) }, 200)
    },
    destroy () { clearInterval(timer); if (!b.plain) tell() }
  }
}
