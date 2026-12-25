// The words in a part of a book, with where each is on the page: for finding
// them, reading them aloud, and counting them. Only reads the page. (No
// window needed: a parsed page is enough.)

const SKIP = 'script,style,rt,rp,noscript,template'
const BLOCK = 'p,li,h1,h2,h3,h4,h5,h6,blockquote,div,dd,dt,td,th,figcaption,pre'

// { text, parts: [{ node, from (in the node), at (in the text), length }] }.
// range: only what's in it.
export function wordsIn (root, range = null) {
  const doc = root.ownerDocument || root
  const walker = doc.createTreeWalker(root, 4) // text
  const parts = []
  const text = []
  let at = 0
  let block = null
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    if (range && !range.intersectsNode(node)) continue
    if (node.parentElement?.closest(SKIP)) continue
    const from = node === range?.startContainer ? range.startOffset : 0
    const to = node === range?.endContainer ? range.endOffset : node.data.length
    if (to <= from) continue
    // (Two paragraphs aren't one word.)
    const now = node.parentElement?.closest(BLOCK)
    if (block && now !== block) { text.push('\n'); at++ }
    block = now
    parts.push({ node, from, at, length: to - from })
    text.push(node.data.slice(from, to))
    at += to - from
  }
  return { text: text.join(''), parts }
}

// A range over text[from..to) of those words.
export function rangeOf ({ parts }, from, to) {
  const holding = (i) => { let lo = 0; let hi = parts.length - 1; while (lo < hi) { const m = (lo + hi + 1) >> 1; if (parts[m].at <= i) lo = m; else hi = m - 1 } return parts[lo] }
  if (!parts.length) return null
  const a = holding(from)
  const z = holding(Math.max(from, to - 1))
  const range = a.node.ownerDocument.createRange()
  range.setStart(a.node, a.from + Math.min(a.length, from - a.at))
  range.setEnd(z.node, z.from + Math.min(z.length, to - z.at))
  return range
}

export const countWords = (text) => (text.match(/[\p{L}\p{N}][\p{L}\p{N}'’-]*/gu) || []).length

// The same length, without capitals or accents, and with every space a space:
// so what's found is found whichever way it's typed.
const plainOf = new Map()
export function plain (text) {
  let out = ''
  for (let i = 0; i < text.length; i++) {
    const c = text[i]
    const code = text.charCodeAt(i)
    if (code < 128) { out += code >= 65 && code <= 90 ? String.fromCharCode(code + 32) : code <= 32 ? ' ' : c; continue }
    let p = plainOf.get(c)
    if (p === undefined) {
      p = c.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()
      if (/[‘’‚‛]/.test(c)) p = "'"; else if (/[“”„]/.test(c)) p = '"'; else if (/\s/.test(c)) p = ' '
      if (p.length !== 1) p = c
      plainOf.set(c, p)
    }
    out += p
  }
  return out
}

// Where a phrase is: [[from, to]]. Any run of spaces in the text matches one.
export function findIn (text, phrase, most = 500) {
  const want = plain(phrase).trim().split(/ +/)
  if (!want[0]) return []
  const hay = plain(text)
  const out = []
  for (let i = hay.indexOf(want[0]); i >= 0 && out.length < most; i = hay.indexOf(want[0], i + 1)) {
    let at = i + want[0].length
    let ok = true
    for (let w = 1; w < want.length; w++) {
      const gap = at
      while (hay[at] === ' ') at++
      if (at === gap || !hay.startsWith(want[w], at)) { ok = false; break }
      at += want[w].length
    }
    if (ok) out.push([i, at])
  }
  return out
}

// The sentences in some text, for a voice: [{ text, at }], none too long to
// be said in one go.
export function sentences (text, longest = 280) {
  const out = []
  for (const { segment, index } of new Intl.Segmenter(undefined, { granularity: 'sentence' }).segment(text)) {
    let from = 0
    while (from < segment.length) {
      const rest = segment.slice(from, from + longest)
      const n = segment.length - from > longest ? pause(rest) : rest.length
      if (rest.slice(0, n).trim()) out.push({ text: rest.slice(0, n), at: index + from })
      from += n
    }
  }
  return out
}
// (At a comma or the like if there's one past the first third, or a space.)
function pause (text) {
  for (const c of [', ', '; ', ': ', '— ', ' ']) { const i = text.lastIndexOf(c); if (i > text.length / 3) return i + c.length }
  return text.length
}
