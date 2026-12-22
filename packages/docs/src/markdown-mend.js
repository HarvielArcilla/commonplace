// A Markdown file edited here, written back with as little changed as can
// be: someone's file says *this* or _this_, wraps its lines or doesn't,
// and an edit to one paragraph is no reason to rewrite the rest in our own
// way. The file's own text is kept, block by block and line by line,
// wherever what it says hasn't changed. (What it says is known by how
// we'd write it.)

import { diffArrays } from 'diff'
import { splitBlocks } from './markdown-in.js'
import { parseFrontMatter } from './wiki.js'

// raw: the file's text. base: the Markdown we'd have written for it, and
// now: what we'd write for the document as it is. plain(md) is how we'd
// write a piece of Markdown on its own.
export function mendMarkdown (raw, base, now, plain) {
  if (base === now) return raw
  const [r, b, n] = [raw, base, now].map(cut)
  const head = b.head === n.head ? r.head : n.head
  const was = splitBlocks(b.body)
  const next = splitBlocks(n.body)
  const own = groups(r.body, was, plain)
  const at = [] // for each of ours, the file's block it came from
  const said = own.map((g) => was.slice(g.from, g.to))
  said.forEach((list, i) => list.forEach(() => at.push(i)))

  // Set beside each other: blocks that stayed, and places that changed.
  const out = [] // { text, own: index | null }
  let i = 0
  let j = 0
  const parts = diffArrays(was, next)
  const kept = new Map() // the file's block -> how many of its own are still there, in a row
  for (const p of parts) { if (p.added) { j += p.count; continue } if (!p.removed) for (let k = 0; k < p.count; k++) kept.set(at[i + k], (kept.get(at[i + k]) || 0) + 1); i += p.count }
  const whole = (x) => kept.get(x) === said[x].length
  i = 0
  j = 0
  for (let q = 0; q < parts.length; q++) {
    const p = parts[q]
    if (!p.added && !p.removed) {
      for (let k = 0; k < p.count; k++, i++, j++) {
        const x = at[i]
        if (whole(x)) { if (out.at(-1)?.own !== x) out.push({ text: own[x].text, own: x }) } else out.push({ text: next[j], own: null })
      }
      continue
    }
    const gone = p.removed ? p.count : 0
    const come = p.added ? p : parts[q + 1]?.added ? parts[++q] : null
    for (let k = 0; k < (come?.count || 0); k++) {
      // One reworded: the lines that didn't change stay the file's.
      const x = k < gone && said[at[i + k]]?.length === 1 ? at[i + k] : null
      out.push({ text: x === null ? next[j + k] : reworded(own[x].text, was[i + k], next[j + k]), own: x })
    }
    i += gone
    j += come?.count || 0
  }
  // Things of the file's that aren't in the document (a comment) stay after
  // what they followed.
  said.forEach((list, x) => {
    if (list.length) return
    let k = out.length
    for (let y = x - 1; y >= -1; y--) { const f = y < 0 ? -1 : out.findLastIndex((o) => o.own === y); if (f >= 0 || y < 0) { k = f + 1; break } }
    out.splice(k, 0, { text: own[x].text, own: x })
  })
  let text = head
  out.forEach((o, k) => {
    const before = out[k - 1]
    const gap = !k ? own[0]?.before ?? '' : o.own !== null && before.own === o.own - 1 ? own[o.own].before : '\n\n'
    text += (k || text ? gap : gap.replace(/^\n+/, '')) + o.text
  })
  return text + (own.length ? r.body.slice(own.at(-1).end) || '' : '\n')
}

// Front matter and the rest, both as written.
function cut (text) {
  const m = /^---\n[\s\S]*?\n---(?:\n|$)/.exec(text)
  return m && Object.keys(parseFrontMatter(text).props).length ? { head: m[0], body: text.slice(m[0].length) } : { head: '', body: text }
}

// The file's own blocks, each with the ones we'd write for it (`from` to
// `to` in `was`): [{ text, before, end, from, to }]. Where it can't be told
// block by block which is which (two lists we'd make one), a few of them
// go together.
function groups (body, was, plain) {
  const parts = pieces(body)
  // (Links by reference are written where they're used.)
  const refs = body.split('\n').filter((l) => /^ {0,3}\[[^\]]+\]:\s*\S/.test(l)).join('\n')
  const cache = new Map()
  const said = parts.map(({ text }) => {
    if (!cache.has(text)) cache.set(text, splitBlocks(cut(plain(refs && /\]/.test(text) ? `${text}\n\n${refs}` : text)).body))
    return cache.get(text)
  })
  const starts = [] // where each piece begins, counted in what we'd write
  let sum = 0
  for (const list of said) { starts.push(sum); sum += list.length }
  // The places both sides agree on.
  const clean = new Map([[0, 0], [sum, was.length]])
  let i = 0
  let j = 0
  for (const p of diffArrays(said.flat(), was)) {
    if (p.removed) i += p.count
    else if (p.added) j += p.count
    else for (let k = 0; k <= p.count; k++) { if (!clean.has(i + k)) clean.set(i + k, j + k); if (k === p.count) { i += k; j += k } }
  }
  const out = []
  let first = 0
  for (let k = 0; k < parts.length; k++) {
    const end = starts[k] + said[k].length
    if (!clean.has(end)) continue
    if (said[k].length || first < k) {
      out.push({ text: body.slice(parts[first].end - parts[first].text.length, parts[k].end), before: parts[first].before, end: parts[k].end, from: clean.get(starts[first]) ?? 0, to: clean.get(end) })
    } else out.push({ ...parts[k], from: clean.get(end), to: clean.get(end) })
    first = k + 1
  }
  // (In order, with nothing left out.)
  let last = 0
  for (const g of out) { g.from = last; g.to = Math.max(last, g.to); last = g.to }
  if (out.length) out.at(-1).to = was.length
  return out
}

// The blocks of a body with what was between them: [{ text, before, end }].
function pieces (body) {
  const out = []
  let at = 0
  for (const block of splitBlocks(body)) {
    const i = body.indexOf(block, at)
    if (i < 0) return []
    out.push({ text: block, before: body.slice(at, i), end: i + block.length })
    at = i + block.length
  }
  return out
}

function reworded (raw, base, now) {
  const [r, b, n] = [raw, base, now].map((s) => s.split('\n'))
  if (r.length !== b.length) return now
  const out = []
  let i = 0
  const parts = diffArrays(b, n)
  for (let q = 0; q < parts.length; q++) {
    const p = parts[q]
    if (!p.added && !p.removed) { for (let k = 0; k < p.count; k++) out.push(r[i++]); continue }
    const gone = p.removed ? p.count : 0
    const come = p.added ? p : parts[q + 1]?.added ? parts[++q] : null
    ;(come?.value || []).forEach((l, k) => out.push(k < gone ? line(r[i + k], b[i + k], l) : like(l, r, b)))
    i += gone
  }
  return out.join('\n')
}

// One line, with the file's own way of starting and ending it.
function line (r, b, n) {
  let end = 0
  while (end < r.length && end < b.length && r[r.length - 1 - end] === b[b.length - 1 - end]) end++
  const [rs, bs] = [r.slice(0, r.length - end), b.slice(0, b.length - end)]
  if (n.startsWith(bs)) return rs + n.slice(bs.length)
  let start = 0
  while (start < r.length && start < b.length && r[start] === b[start]) start++
  const [re, be] = [r.slice(start), b.slice(start)]
  return n.endsWith(be) && n.length >= start + be.length ? n.slice(0, n.length - be.length) + re : like(n, [r], [b])
}

// A new item in a list with the file's own bullets.
function like (l, r, b) {
  const mark = /^(\s*)([-*+]|\d+[.)])(\s+)/
  const k = b.findIndex((x) => mark.test(x))
  const [mine, theirs, new_] = [k >= 0 && mark.exec(b[k]), k >= 0 && mark.exec(r[k]), mark.exec(l)]
  if (!mine || !theirs || !new_ || /\d/.test(theirs[2]) !== /\d/.test(new_[2])) return l
  return new_[1] + (/\d/.test(new_[2]) ? new_[2].slice(0, -1) + theirs[2].slice(-1) : theirs[2]) + theirs[3] + l.slice(new_[0].length)
}
