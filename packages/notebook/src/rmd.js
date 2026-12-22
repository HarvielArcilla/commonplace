// R Markdown and Quarto (.Rmd, .qmd): Markdown with code in it, opened as a
// notebook and saved back into its own text, a changed cell at a time. What
// the code gives back is shown while it's open, and isn't in the file
// (that's what knitting it is for).

import { decodeFile, encodeFile } from '@commonplace/formats/text-file'
import { splice } from '@commonplace/formats/ooxml'
import { changedRecords } from '@commonplace/core/records'
import { CELLS, NOTEBOOK, allCells, language } from './model.js'
import { takeCells } from './align.js'

// A file's cells: [{ type, text, lang, head, start, end, from, to, tick }]:
// from and to are around what a cell says, start and end around all of it.
function read (text) {
  const out = []
  let at = 0
  const front = /^---[ \t]*\n(?:[\s\S]*?\n)?(?:---|\.\.\.)[ \t]*(?=\n|$)/.exec(text)
  if (front) { out.push({ type: 'front', text: front[0], start: 0, end: front[0].length, from: 0, to: front[0].length }); at = front[0].length }
  const words = (to) => {
    const s = text.slice(at, to)
    if (!s.trim()) return
    const from = at + /^(?:[ \t]*\n)*/.exec(s)[0].length
    const end = at + s.trimEnd().length
    out.push({ type: 'markdown', text: text.slice(from, end), start: from, end, from, to: end })
  }
  const lines = /[^\n]*(?:\n|$)/g
  lines.lastIndex = at
  let open = null // the code being read, or a plain block of code to pass by
  for (let m; (m = lines.exec(text)) && m[0];) {
    const line = m[0].replace(/\s+$/, '')
    if (!open) {
      const f = /^([ \t]*)(`{3,}|~{3,})(.*)$/.exec(line)
      if (!f || (f[2][0] === '`' && f[3].includes('`'))) continue
      const head = /^\s*\{\s*([A-Za-z][\w.+-]*)((?:[\s,][\s\S]*)?)\}$/.exec(f[3])
      open = { tick: f[2], plain: !head || Boolean(f[1]), head: head && (head[1] + head[2]).trimEnd(), lang: head?.[1].toLowerCase(), start: m.index, from: m.index + m[0].length }
      if (!open.plain) words(m.index)
      continue
    }
    const close = /^[ \t]*(`{3,}|~{3,})$/.exec(line)?.[1]
    if (!close || close[0] !== open.tick[0] || close.length < open.tick.length) continue
    if (!open.plain) {
      const to = Math.max(open.from, m.index - 1)
      at = m.index + line.length
      out.push({ type: 'code', text: text.slice(open.from, to), lang: open.lang, head: open.head, tick: open.tick, start: open.start, end: at, from: open.from, to, bare: m.index === open.from })
    }
    open = null
  }
  words(text.length)
  return out
}

function usual (cells) {
  const by = {}
  for (const c of cells) if (c.type === 'code') by[c.lang] = (by[c.lang] || 0) + 1
  return Object.entries(by).sort((a, b) => b[1] - a[1])[0]?.[0] || 'r'
}

function take (ydoc, bytes) {
  const cells = read(decodeFile(bytes).text)
  const lang = usual(cells)
  ydoc.transact(() => {
    takeCells(ydoc, cells.map((c) => ({ type: c.type, text: c.text, ...(c.type === 'code' ? { head: c.head, ...(c.lang !== lang ? { lang: c.lang } : {}) } : {}) })))
    if (ydoc.getMap(NOTEBOOK).get('lang') !== lang) ydoc.getMap(NOTEBOOK).set('lang', lang)
  })
}
export async function openRmd (ydoc, bytes) { take(ydoc, bytes); return { left: [] } }
export async function updateFromRmd (ydoc, bytes) { take(ydoc, bytes) }

const longest = (text) => Math.max(0, ...[...text.matchAll(/^[ \t]*(`{3,})/gm)].map((m) => m[1].length))
function written (c, lang, tick = '```') {
  if (c.type !== 'code') return c.text
  const fence = tick[0] === '`' ? '`'.repeat(Math.max(tick.length, longest(c.text) + 1)) : tick
  return `${fence}{${c.head || c.lang || lang}}\n${c.text}${c.text ? '\n' : ''}${fence}`
}

// (What a cell gave back isn't in the file, so isn't a change to it.)
const SAID = ['type', 'text', 'head', 'lang']

export async function saveRmd (bytes, base, now) {
  const was = allCells(base)
  const next = allCells(now)
  const { gone, fresh, changed } = changedRecords(base.getMap(CELLS), now.getMap(CELLS))
  const fields = new Map(changed.map((c) => [c.id, c.fields.filter((f) => SAID.includes(f))]).filter(([, f]) => f.length))
  const stay = next.filter((c) => base.getMap(CELLS).has(c.id)).map((c) => c.id)
  const moved = stay.join() !== was.filter((c) => !gone.includes(c.id)).map((c) => c.id).join()
  if (!gone.length && !fresh.length && !fields.size && !moved) return bytes
  const { text, like } = decodeFile(bytes)
  const lang = language(now)
  const file = read(text)
  const at = new Map(was.map((c, i) => [c.id, file[i]]))
  const says = (c) => {
    const s = at.get(c.id)
    if (!s) return written(c, lang)
    const f = fields.get(c.id)
    if (!f) return text.slice(s.start, s.end)
    if (f.some((x) => x !== 'text') || (c.type === 'code' && (s.bare || !c.text || longest(c.text) >= s.tick.length))) return written(c, lang, s.tick)
    return splice(text, [{ from: s.from, to: s.to, text: c.text }], s.start, s.end)
  }
  // Moved about: put together again, a line apart.
  if (moved) return encodeFile(`${next.map(says).filter((s) => s.trim()).join('\n\n')}\n`, like)
  const edits = []
  for (const id of gone) { const s = at.get(id); edits.push({ from: s.start, to: s.end + /^\n{0,2}/.exec(text.slice(s.end))[0].length, text: '' }) }
  let last = null
  for (const c of next) {
    const s = at.get(c.id)
    if (s) { last = s; if (fields.has(c.id)) edits.push({ from: s.start, to: s.end, text: says(c) }); continue }
    if (!c.text.trim() && c.type !== 'code') continue
    edits.push(last ? { from: last.end, to: last.end, text: `\n\n${says(c)}${last.end === text.length || text[last.end] === '\n' ? '' : '\n'}` } : { from: 0, to: 0, text: `${says(c)}\n\n` })
  }
  return encodeFile(splice(text, edits), like)
}
