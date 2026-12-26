// Stories: words that run through frames, from one to the next, over as many
// pages as they need. And the paragraph styles they're set in. No DOM code.
//
//   ydoc.getMap('design.stories')       story -> Y.Text
//   ydoc.getMap('design.stories.from')  story -> { file, name, at }, for one
//                                       that came from a document
//   ydoc.getMap('design.styles')        '<style>.<field>' (core/fields.js)
//   on a story frame: story, at (its place among the story's frames), cols,
//     gutter, lined ('top', 'center', 'bottom')
//   on anything: around: how far a story's words keep from it
//
// The words are Markdown's: # for a title, ## and ### for headings, > for a
// quote, - and 1. for lists, **bold**, *italic*. Where each line goes is
// worked out here from the words, the frames and the styles, so it's the
// same for everyone and nothing about it is kept.

import { $t } from '@commonplace/words'
import * as Y from 'yjs'
import { gather, put } from '@commonplace/core/fields'
import { newId } from '@commonplace/core/ids'
import { addShape, allShapes, bounds, updateShape } from '@commonplace/whiteboard/model'
import { colored } from './colors.js'
import { columnsOf, inBook } from './book.js'

export const STORIES = 'design.stories'
export const FROM = 'design.stories.from'
export const STYLES = 'design.styles'

// Sizes in canvas units (96 to the inch: 13.33 is 10 points).
const SERIF = 'Source Serif 4'
export const STYLE_NAMES = { body: $t('text|Body'), title: $t('Title'), heading: $t('Heading'), subheading: $t('Subheading'), quote: $t('Quote'), list: $t('List') }
const USUAL = {
  body: { font: SERIF, size: 13.5, leading: 1.4, weight: 400, align: 'left', indent: 14, after: 0 },
  title: { font: SERIF, size: 44, leading: 1.08, weight: 400, align: 'left', before: 24, after: 18, track: -0.01 },
  heading: { font: SERIF, size: 20, leading: 1.2, weight: 600, align: 'left', before: 16, after: 6 },
  subheading: { font: SERIF, size: 14, leading: 1.3, weight: 600, align: 'left', before: 12, after: 3 },
  quote: { font: SERIF, size: 17, leading: 1.4, weight: 400, italic: true, align: 'left', before: 12, after: 12, left: 16 },
  list: { font: SERIF, size: 13.5, leading: 1.4, weight: 400, align: 'left', after: 2, left: 16 }
}
export const ALIGNS = [['left', $t('Left')], ['justify', $t('Both sides')], ['center', $t('Center')], ['right', $t('Right')]]
const NUMBERS = { size: [3, 1000], leading: [0.5, 4], weight: [100, 1000], indent: [-400, 400], left: [0, 400], before: [0, 400], after: [0, 400], track: [-0.2, 2], drop: [0, 9] }
const HEX = /^#[0-9a-f]{6}$/i

export function readStyles (ydoc) {
  const kept = gather(ydoc.getMap(STYLES))
  const out = {}
  for (const k of Object.keys(STYLE_NAMES)) {
    const s = { indent: 0, left: 0, before: 0, after: 0, track: 0, drop: 0, italic: false, caps: false, color: '#1f2430', ...USUAL[k] }
    for (const [f, v] of Object.entries(kept.get(k) || {})) {
      if (NUMBERS[f]) { if (Number.isFinite(v)) s[f] = Math.max(NUMBERS[f][0], Math.min(NUMBERS[f][1], v)) } else if (f === 'font') s.font = String(v).slice(0, 80)
      else if (f === 'align') { if (ALIGNS.some(([a]) => a === v)) s.align = v } else if (f === 'color') { if (HEX.test(v) || /^use:[\w-]+$/.test(v)) s.color = v } else if (f === 'italic' || f === 'caps') s[f] = v === true
    }
    out[k] = s
  }
  return out
}
export const setStyle = (ydoc, name, patch) => ydoc.transact(() => put(ydoc.getMap(STYLES), name, patch))

// ---- stories -----------------------------------------------------------------------------

export const storyText = (ydoc, id) => { const t = ydoc.getMap(STORIES).get(id); return t instanceof Y.Text ? t : null }
export const storyFrom = (ydoc, id) => { const f = ydoc.getMap(FROM).get(id); return f && typeof f.file === 'string' ? { file: f.file, name: String(f.name || $t('Document')).slice(0, 200), at: Number(f.at) || 0 } : null }

export function newStory (ydoc, words = '', from = null) {
  const id = newId()
  ydoc.transact(() => {
    const t = new Y.Text()
    t.insert(0, words)
    ydoc.getMap(STORIES).set(id, t)
    if (from) ydoc.getMap(FROM).set(id, from)
  })
  return id
}
export function setWords (ydoc, id, words, from = null) {
  ydoc.transact(() => {
    const t = storyText(ydoc, id)
    if (!t) return
    t.delete(0, t.length)
    t.insert(0, words)
    if (from) ydoc.getMap(FROM).set(id, from)
  })
}

const isStory = (s) => s.type === 'story' && typeof s.story === 'string'
// A story's frames, in the order it runs through them.
export const framesOf = (shapes, story) => shapes.filter((s) => isStory(s) && s.story === story).sort((a, b) => (Number(a.at) || 0) - (Number(b.at) || 0) || (a.id < b.id ? -1 : 1))

// Stories none of whose frames are left go with them.
export function dropStories (ydoc, stories) {
  const left = new Set(allShapes(ydoc).filter(isStory).map((s) => s.story))
  for (const id of new Set(stories)) if (!left.has(id)) { ydoc.getMap(STORIES).delete(id); ydoc.getMap(FROM).delete(id) }
}

// ---- reading the words ----------------------------------------------------------------------

const LEADS = [[/^###+\s+/, 'subheading'], [/^##\s+/, 'heading'], [/^#\s+/, 'title'], [/^>\s?/, 'quote'], [/^[-*+]\s+(?:\[[ x]\]\s+)?/i, 'list'], [/^\d{1,4}[.)]\s+/, 'list']]
// [{ style, words: [[{ t, b, i }]], mark }]: a word is pieces, as part of it
// can be bold. known: a Map of lines read before, so that what hasn't changed
// is the very same thing as it was.
export function paragraphs (text, known = null) {
  const out = []
  let code = false
  for (const raw of String(text).slice(0, 2e6).split('\n')) {
    const line = raw.trim()
    const had = code ? null : known?.get(line)
    if (had) { out.push(had); continue }
    const n = out.length
    if (/^(```|~~~)/.test(line)) { code = !code; continue }
    if (!line || (!code && /^([-*_])(\s*\1){2,}$/.test(line)) || /^\|?[\s:|-]+\|[\s:|-]*$/.test(line)) continue
    if (/^\{(next column|next page|contents)\}$/i.test(line)) { out.push({ [line.slice(1, -1).toLowerCase().replace(' ', '')]: true, words: [], style: 'body' }); continue }
    const lead = code ? null : LEADS.find(([re]) => re.test(line))
    const mark = lead?.[1] === 'list' ? (/^\d/.test(line) ? /^\d+/.exec(line)[0] + '.' : '•') : null
    const words = inline(lead ? line.replace(lead[0], '') : line.startsWith('|') ? line.split('|').map((x) => x.trim()).filter(Boolean).join('   ') : line)
    if (words.length) out.push({ style: lead?.[1] || 'body', words, mark })
    if (!code && out.length > n) known?.set(line, out[n])
  }
  return out
}

function inline (line) {
  const words = [[]]
  let [b, i] = [false, false]
  const s = line.replace(/!\[[^\]]{0,500}\]\([^)]{0,2000}\)/g, '').replace(/\[([^\]]{1,500})\]\([^)]{0,2000}\)/g, '$1').replace(/<\/?[a-z][^<>]{0,300}>/gi, '')
  const add = (t) => { const w = words.at(-1); const p = w.at(-1); if (p && p.b === b && p.i === i) p.t += t; else w.push({ t, b, i }) }
  for (let k = 0; k < s.length; k++) {
    const c = s[k]
    if (c === '\\' && /[\\`*_{}[\]()#+.!>~-]/.test(s[k + 1] || '')) add(s[++k])
    else if (c === '`') continue
    else if (c === '*' || (c === '_' && (!/\w/.test(s[k - 1] || ' ') || !/\w/.test(s[k + 1] || ' ')))) {
      // (One opens where a word begins and closes where one ends: 2 * 3 is neither.)
      const two = s[k + 1] === c
      const on = two ? b : i
      const fits = on ? /\S/.test(s[k - 1] || ' ') : /\S/.test(s[k + (two ? 2 : 1)] || ' ') && s.indexOf(two ? c + c : c, k + 2) > 0
      if (!fits) { add(c); if (two) { add(c); k++ } } else if (two) { b = !b; k++ } else i = !i
    } else if (/\s/.test(c) && c !== '\u00a0') { if (words.at(-1).length) words.push([]) } else add(c)
  }
  if (!words.at(-1).length) words.pop()
  return words
}

const plain = (p) => p.words.map((w) => w.map((x) => x.t).join('')).join(' ')

// ---- setting them ----------------------------------------------------------------------------------

// What's been worked out for one frame. Drawing asks whether a shape is as
// it was by writing it out: this writes a number, not a page of words.
let count = 0
class Laid {
  constructor (lines, over, styles) { Object.assign(this, { lines, over, styles, n: ++count }) }
  toJSON () { return this.n }
}

const HEADS = new Set(['title', 'heading', 'subheading'])

// Sets paragraphs into frames: [{ cols: [{ x, y, w, h }], avoid: [boxes],
// grid: { from, step } | null, lined }]. Returns { frames: [lines], over:
// how many words there was no room for, heads: [{ text, style, frame }] }.
// A line is { x, y (its baseline), style, words' runs: [[t, b, i]], gap
// (between words, beyond a space) }; one with a size is a large first letter.
//
// was: what this gave for the same frames, styles and contents and other
// words. What comes before the first change is as it was, since it never
// depends on what comes after (proofs/Flow.lean, `first_frames_stay`); and as
// soon as a paragraph begins where it did before, so is all that follows. So
// a letter typed in a long book sets one paragraph, not the book.
export function setStory (paras, frames, styles, measure, { contents = [], was = null } = {}) {
  const widths = was?.widths || new Map()
  const marks = [] // how things stood before each paragraph
  const wide = (t, st, b, i) => {
    const key = `${st.key}|${b ? 1 : 0}${i ? 1 : 0}|${t}`
    let w = widths.get(key)
    if (w === undefined) { w = measure(t, st.size, st.font, `${i !== st.italic ? 'italic ' : ''}${b ? Math.max(700, st.weight) : st.weight}`) + st.track * st.size * t.length; widths.set(key, w) }
    return w
  }
  const cols = frames.flatMap((f, n) => f.cols.map((c) => ({ ...c, frame: n, avoid: f.avoid || [], grid: f.grid || null })))
  const out = frames.map(() => [])
  const heads = []
  const at = { c: 0, y: cols[0]?.y ?? 0 }
  let lettered = false

  // Room on a line: the widest stretch between what's to be kept clear of.
  const room = (c, y, h, least) => {
    let free = [[c.x, c.x + c.w]]
    let below = Infinity
    for (const o of c.avoid) {
      if (o.y >= y + h || o.y + o.h <= y) continue
      below = Math.min(below, o.y + o.h)
      free = free.flatMap(([a, b]) => (o.x >= b || o.x + o.w <= a ? [[a, b]] : [[a, o.x], [o.x + o.w, b]].filter(([p, q]) => q > p)))
    }
    const best = free.reduce((m, f) => (f[1] - f[0] > m[1] - m[0] + 0.01 ? f : m), [0, 0])
    return best[1] - best[0] >= Math.min(least, c.w) ? { x: best[0], w: best[1] - best[0] } : { below }
  }
  // Where the next line of a height goes, or null when there's nowhere left.
  // only: not past this column.
  const next = (lh, size, only = false) => {
    while (at.c < cols.length) {
      const c = cols[at.c]
      let y = at.y
      if (c.grid) { const base = y + size * 0.8 + (lh - size * 1.3) / 2; y += Math.ceil((base - c.grid.from) / c.grid.step - 1e-6) * c.grid.step - (base - c.grid.from) }
      if (y + lh > c.y + c.h + 0.5) { if (only) return null; at.c++; at.y = cols[at.c]?.y ?? 0; continue }
      const r = room(c, y, lh, size * 4)
      if (r.w) return { c, y, ...r }
      at.y = Number.isFinite(r.below) ? Math.max(r.below, y + 1) : y + lh
    }
    return null
  }

  // One paragraph from where things are; false when it ran out of room.
  // stop: how many lines may go in the column it begins in.
  function set (p, first, stop = Infinity) {
    const st = styles[p.style]
    const lh = st.size * st.leading
    const began = at.c
    const made = []
    if (at.y > (cols[at.c]?.y ?? 0) + 0.5) at.y += first ? 0 : st.before
    let k = 0
    const space = wide(' ', st, false, false)
    let indent = p.style === 'body' && !p.lead ? st.indent : 0
    if (st.drop > 1 && p.style === 'body' && !lettered && p.words.length) {
      const from = next(lh * st.drop, st.size)
      if (from) {
        lettered = true
        const letter = [...p.words[0][0].t][0]
        const size = ((st.drop - 1) * lh + st.size * 0.68) / 0.68
        const w = measure(letter, size, st.font, `${st.weight}`) + st.size * 0.3
        made.push({ frame: from.c.frame, x: from.x, y: from.y + st.size * 0.8 + (lh - st.size * 1.3) / 2 + (st.drop - 1) * lh, style: p.style, runs: [[letter, false, false]], size })
        cols[at.c].avoid = [...cols[at.c].avoid, { x: from.x - 1, y: from.y, w: w + 1, h: st.drop * lh - 1 }]
        p = { ...p, words: [[{ ...p.words[0][0], t: p.words[0][0].t.slice(letter.length) }, ...p.words[0].slice(1)].filter((x) => x.t), ...p.words.slice(1)].filter((w) => w.length) }
        indent = 0
      }
    }
    while (k < p.words.length) {
      if (made.length >= stop && at.c === began) { at.c++; at.y = cols[at.c]?.y ?? 0 }
      const spot = next(lh, st.size)
      if (!spot) return { made, left: p.words.slice(k), began }
      const left = st.left + (k === 0 ? indent : 0)
      const [x, w] = [spot.x + left, Math.max(st.size, spot.w - left)]
      const y = spot.y + st.size * 0.8 + (lh - st.size * 1.3) / 2
      let used = 0
      const line = []
      while (k < p.words.length) {
        const ww = p.words[k].reduce((n, r) => n + wide(st.caps ? r.t.toLocaleUpperCase() : r.t, st, r.b, r.i), 0)
        if (line.length && used + space + ww > w) break
        // (A word longer than the line is cut where it has to be.)
        if (!line.length && ww > w) {
          const t = p.words[k].map((r) => r.t).join('')
          const { b, i } = p.words[k][0]
          let n = t.length
          while (n > 1 && wide(t.slice(0, n), st, b, i) > w) n = Math.min(n - 1, Math.max(1, Math.floor(n * w / wide(t.slice(0, n), st, b, i))))
          if (n < t.length) p = { ...p, words: [...p.words.slice(0, k), [{ t: t.slice(0, n), b, i }], [{ t: t.slice(n), b, i }], ...p.words.slice(k + 1)] }
          line.push(p.words[k++])
          used = w
          break
        }
        used += (line.length ? space : 0) + ww
        line.push(p.words[k++])
      }
      const ends = k >= p.words.length
      const gap = st.align === 'justify' && !ends && line.length > 1 ? Math.min((w - used) / (line.length - 1), st.size * 0.9) : 0
      const over = w - used
      made.push({ frame: spot.c.frame, x: st.align === 'center' ? x + over / 2 : st.align === 'right' ? x + over : x, y, style: p.style, runs: runsOf(line, st.caps), gap, ...(p.mark && !made.length ? { mark: p.mark, markX: spot.x } : {}), ...(p.row && ends ? { row: p.row, end: x + w } : {}) })
      at.y = spot.y + lh
    }
    at.y += st.after
    return { made, left: null, began }
  }

  const keep = (r) => { for (const { frame, ...l } of r.made) out[frame].push(l) }
  const save = () => ({ ...at, avoid: cols[at.c]?.avoid, lettered, sizes: out.map((l) => l.length), heads: heads.length })
  const back = (s) => { Object.assign(at, { c: s.c, y: s.y }); lettered = s.lettered; if (cols[s.c]) cols[s.c].avoid = s.avoid; s.sizes.forEach((n, i) => { out[i].length = n }); heads.length = s.heads }
  let over = 0
  let headed = null // where a run of headings began: it goes with what follows
  let lead = true
  const mark = () => { const frame = cols[at.c]?.frame ?? frames.length; return { c: at.c, y: at.y, frame, count: out[frame]?.length ?? 0, avoid: cols[at.c]?.avoid, lettered, lead, headed: Boolean(headed), heads: heads.length, over } }
  let same = 0 // how many paragraphs at the end are as they were
  let first = 0
  if (was) {
    const [a, b] = [paras, was.paras]
    while (first < a.length && first < b.length && a[first] === b[first]) first++
    while (same < a.length - first && same < b.length - first && a[a.length - 1 - same] === b[b.length - 1 - same]) same++
    while (first > 0 && (!was.marks[first] || was.marks[first].headed)) first--
    const m = first ? was.marks[first] : null
    if (m) {
      for (let f = 0; f < m.frame && f < frames.length; f++) out[f] = was.frames[f]
      if (out[m.frame]) out[m.frame] = was.frames[m.frame].slice(0, m.count)
      heads.push(...was.heads.slice(0, m.heads))
      Object.assign(at, { c: m.c, y: m.y })
      if (cols[m.c]) cols[m.c].avoid = m.avoid
      ;({ lettered, lead, over } = m)
      for (let i = 0; i < first; i++) marks[i] = was.marks[i]
    }
  }
  for (let n = first; n < paras.length; n++) {
    const p = paras[n]
    // (As it was the first time here, if headings are being taken further on.)
    const now = mark()
    marks[n] ??= now
    if (same && paras.length - n <= same) {
      const k = n - paras.length + was.paras.length
      const [m, x] = [was.marks[k], now]
      if (m && !m.headed && !x.headed && m.c === x.c && m.y === x.y && m.lettered === x.lettered && m.lead === x.lead && (m.avoid === x.avoid || JSON.stringify(m.avoid) === JSON.stringify(x.avoid))) {
        if (out[x.frame]) out[x.frame] = [...out[x.frame], ...was.frames[x.frame].slice(m.count)]
        for (let f = x.frame + 1; f < frames.length; f++) out[f] = was.frames[f]
        const [h, o] = [heads.length - m.heads, over - m.over]
        heads.push(...was.heads.slice(m.heads))
        for (let i = k; i < was.marks.length; i++) { const y = was.marks[i]; marks[i - k + n] = y && { ...y, heads: y.heads + h, over: y.over + o, ...(y.frame === x.frame ? { count: y.count + x.count - m.count } : {}) } }
        return { paras, marks, widths, frames: out, over: was.over + o, heads }
      }
    }
    if (at.c >= cols.length) { over += p.words.length; continue }
    if (p.nextcolumn || p.nextpage) {
      const { frame } = cols[at.c]
      do { at.c++ } while (p.nextpage && cols[at.c]?.frame === frame)
      at.y = cols[at.c]?.y ?? 0
      lead = true
      headed = null
      continue
    }
    if (p.contents) {
      headed = null
      for (const h of contents) keep(set({ style: 'list', words: inline(h.text), row: h.no ?? ' ' }, false))
      continue
    }
    const before = save()
    const q = { ...p, lead }
    let r = set(q, n === 0)
    // Neither its first line alone at the foot of a column, nor its last
    // alone at the head of the next.
    const here = r.made.filter((l) => l.runs && !l.size)
    const cut = here.findIndex((l, i) => i && (l.y < here[i - 1].y || l.frame !== here[i - 1].frame))
    if (cut > 0 && !p.row) {
      const [a, b] = [cut, here.length - cut]
      if (a === 1 && here.length > 1) { back(before); at.c++; at.y = cols[at.c]?.y ?? 0; r = set(q, true) } else if (b === 1 && !r.left && a > 2) { back(before); r = set(q, n === 0, a - 1) }
    }
    // A heading that would be left behind goes along.
    if (headed && !HEADS.has(p.style) && at.c < cols.length && r.made.length && (r.made[0].frame !== headed.frame || r.made[0].y < headed.y)) {
      const s = headed.save
      headed = null
      if (s.y > cols[s.c].y + 1) {
        n = headedAt(n)
        back(s)
        at.c++
        at.y = cols[at.c]?.y ?? 0
        continue
      }
    }
    if (HEADS.has(p.style) && r.made.length) {
      if (!headed) headed = { save: before }
      Object.assign(headed, { frame: r.made.at(-1).frame, y: r.made.at(-1).y })
      heads.push({ text: plain(p), style: p.style, frame: r.made[0].frame })
    } else headed = null
    keep(r)
    if (r.left) { over += r.left.length; at.c = cols.length }
    lead = p.style !== 'body'
  }
  // The heading (or the first of several) just before the nth paragraph.
  function headedAt (n) { let k = n - 1; while (k > 0 && HEADS.has(paras[k - 1]?.style)) k--; return k - 1 }
  return { paras, marks, widths, frames: out, over, heads }
}

// Words side by side with the same look as one run.
function runsOf (line, caps) {
  const out = []
  line.forEach((word, n) => word.forEach((x, k) => {
    const t = (n && !k ? ' ' : '') + (caps ? x.t.toLocaleUpperCase() : x.t)
    const p = out.at(-1)
    if (p && p[1] === x.b && p[2] === x.i) p[0] += t
    else out.push([t, x.b, x.i])
  }))
  return out
}

// ---- a design's stories, in its frames ------------------------------------------------------------------

const known = new WeakMap() // ydoc -> Map(story -> { key, laid, heads })

// The shapes with each story frame's lines worked out (`laid`), and the
// numbers and headings that words on a page ask for ({page}, {pages},
// {heading}) filled in. shapes: where they're drawn. measure: how wide words
// are; measure.version changes when it does (a typeface has loaded).
export function told (ydoc, shapes, book, colors, measure) {
  const stories = new Set(shapes.filter(isStory).map((s) => s.story))
  const pages = shapes.filter((s) => s.type === 'frame' && Number.isFinite(s.no))
  if (!stories.size && !pages.length) return shapes
  const byId = new Map(shapes.map((s) => [s.id, s]))
  const pageOf = (s) => { for (let p = byId.get(s.parent), n = 0; p && n < 40; p = byId.get(p.parent), n++) if (inBook(p)) return p; return null }
  const laid = new Map()
  const heads = [] // { text, style, page }
  if (stories.size && measure) {
    const styles = readStyles(ydoc)
    for (const [k, s] of Object.entries(styles)) { styles[k] = colored([s], colors)[0]; styles[k].key = k }
    const look = JSON.stringify([styles, measure.version || 0])
    const clear = shapes.filter((s) => Number.isFinite(s.around) && s.type !== 'story' && !s.hidden).map((s) => { const b = bounds(s); const m = Math.max(0, Math.min(200, s.around)); return { x: b.x - m, y: b.y - m, w: b.w + m * 2, h: b.h + m * 2 } })
    if (!known.has(ydoc)) known.set(ydoc, new Map())
    const was = known.get(ydoc)
    for (const id of was.keys()) if (!stories.has(id)) was.delete(id)
    const texts = new Map([...stories].map((id) => [id, storyText(ydoc, id)?.toString() ?? '']))
    const places = new Map([...stories].map((id) => [id, framesOf(shapes, id).map((s) => {
      const page = pageOf(s)
      const n = Math.round(Math.max(1, Math.min(12, Number(s.cols) || 1)))
      const inside = { x: s.x, y: s.y, w: s.w, h: s.h }
      return { id: s.id, page, cols: columnsOf(inside, n, Math.max(0, Math.min(200, Number(s.gutter) || 0))), avoid: clear.filter((o) => o.x < s.x + s.w && o.x + o.w > s.x && o.y < s.y + s.h && o.y + o.h > s.y), grid: book?.grid && page ? { from: page.y + book.top, step: book.grid } : null, lined: s.lined }
    })]))
    // Contents come after everything else, as they say where it went.
    const asks = (id) => /^\{contents\}$/im.test(texts.get(id))
    const run = (id, contents) => {
      const frames = places.get(id)
      const key = JSON.stringify([look, frames.map(({ page, ...f }) => [f, page?.no]), contents])
      const text = texts.get(id)
      const had = was.get(id)
      if (had?.key === key && had.text === text) return had
      const lines = had?.lines?.size < 20000 ? had.lines : new Map()
      const r = setStory(paragraphs(text, lines), frames, had?.key === key ? had.r.st : styles, measure, { contents, was: had?.key === key ? had.r : null })
      r.st = had?.key === key ? had.r.st : styles
      // (A frame with the same lines as before is drawn as it was.)
      const now = { key, text, lines, r, heads: r.heads, laid: r.frames.map((x, i) => { const more = i === frames.length - 1 ? r.over : 0; const old = had?.key === key && had.r.frames[i] === x ? had.laid[i] : null; return old?.over === more ? old : new Laid(linedUp(x, frames[i], r.st), more, r.st) }) }
      was.set(id, now)
      return now
    }
    const listed = (ids) => ids.flatMap((id) => run(id, []).heads.map((h) => ({ ...h, page: places.get(id)[h.frame]?.page })))
    const first = [...stories].filter((id) => !asks(id))
    heads.push(...listed(first))
    const order = (h) => h.page?.no ?? Infinity
    const contents = heads.filter((h) => h.style !== 'subheading' && Number.isFinite(order(h))).sort((a, b) => order(a) - order(b)).map((h) => ({ text: h.text, no: String(h.page.no) }))
    for (const id of stories) {
      const now = run(id, asks(id) ? contents : [])
      if (asks(id)) heads.push(...now.heads.map((h) => ({ ...h, page: places.get(id)[h.frame]?.page })))
      places.get(id).forEach((f, i) => laid.set(f.id, now.laid[i]))
    }
    heads.sort((a, b) => order(a) - order(b))
  }
  const last = pages.reduce((n, p) => Math.max(n, p.no), 0)
  const titles = heads.filter((h) => h.style === 'title')
  const chapters = titles.length ? titles : heads.filter((h) => h.style === 'heading')
  const fill = (s, page) => {
    if (!s.text?.includes('{') || !Number.isFinite(page?.no)) return s
    const text = s.text.replace(/\{(page|pages|heading)\}/gi, (_a, w) => (w === 'page' ? page.no : w === 'pages' ? last : chapters.filter((h) => h.page?.no <= page.no).at(-1)?.text || ''))
    return text === s.text ? s : { ...s, text }
  }
  return shapes.map((s) => (laid.has(s.id) ? { ...s, laid: laid.get(s.id) } : s.under ? { ...s, under: s.under.map((c) => fill(c, s)) } : s.text && pages.length ? fill(s, pageOf(s)) : s))
}

// Words lined up with the middle or the foot of their frame.
function linedUp (lines, frame, styles) {
  if (!lines.length || !['center', 'bottom'].includes(frame.lined) || frame.cols.length > 1) return lines
  const [c] = frame.cols
  const last = lines.at(-1)
  const st = styles[last.style]
  const left = c.y + c.h - (last.y + st.size * (st.leading - 1) / 2 + st.size * 0.35)
  const by = left > 0 ? (frame.lined === 'center' ? left / 2 : left) : 0
  return by ? lines.map((l) => ({ ...l, y: l.y + by })) : lines
}

// Another frame for a story, after its last (or after one of them).
export function continueIn (ydoc, story, box) {
  const list = framesOf(allShapes(ydoc), story)
  return addShape(ydoc, { type: 'story', color: 'none', cols: 1, gutter: 16, ...box, story, at: (Number(list.at(-1)?.at) || 0) + 1 })
}
// Which story a frame shows. (Joined to another's end, its own words follow.)
export function joinTo (ydoc, frame, story) {
  const list = framesOf(allShapes(ydoc), story)
  updateShape(ydoc, frame, { story, at: (Number(list.at(-1)?.at) || 0) + 1 })
}
