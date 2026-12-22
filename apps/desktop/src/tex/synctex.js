// Which line of a LaTeX document each place on its pages came from, both
// ways, out of the file TeX writes beside the PDF (.synctex.gz). Places are
// in PDF points from a page's top left.

import zlib from 'node:zlib'

const PER_POINT = 65781.76 // of TeX's units, in one of a PDF's points

export function readSync (gz) {
  const text = zlib.gunzipSync(gz).toString('utf8')
  const files = new Map() // tag -> path
  const pages = [] // [{ boxes: [{ tag, line, x, y, w, h, d }], marks: [{ tag, line, x, y }] }]
  let [unit, dx, dy] = [1, 0, 0]
  let page = null
  const open = []
  for (const l of text.split('\n')) {
    const c = l[0]
    if (c === 'I' && l.startsWith('Input:')) { const m = /^Input:(\d+):(.*)$/.exec(l); if (m) files.set(Number(m[1]), m[2].replace(/\/\.\//g, '/')); continue }
    if (!page) {
      if (l.startsWith('Unit:')) unit = Number(l.slice(5)) || 1
      else if (l.startsWith('X Offset:')) dx = Number(l.slice(9)) || 0
      else if (l.startsWith('Y Offset:')) dy = Number(l.slice(9)) || 0
    }
    if (c === '{') { page = { boxes: [], marks: [] }; pages[Number(l.slice(1)) - 1] = page; open.length = 0; continue }
    if (c === '}') { page = null; continue }
    if (!page) continue
    const m = /^([[(hvxkg$])(\d+),(-?\d+)(?:,-?\d+)?:(-?\d+),(-?\d+)(?::(-?\d+),(-?\d+),(-?\d+))?/.exec(l)
    if (!m) { if (c === ']' || c === ')') open.pop(); continue }
    const at = (n, off = 0) => (Number(n) * unit + off * unit) / PER_POINT
    const r = { tag: Number(m[2]), line: Number(m[3]), x: at(m[4], dx), y: at(m[5], dy) }
    if (m[6] !== undefined) Object.assign(r, { w: at(m[6]), h: at(m[7]), d: at(m[8]) })
    if (c === '(' || c === 'h') { page.boxes.push(r); r.marks = [] }
    else if (c !== '[' && c !== 'v') { page.marks.push(r); open.at(-1)?.marks?.push(r) }
    if (c === '[' || c === '(') open.push(r)
  }
  return { files, pages }
}

// Where a click on a page is in the text: { file, line } or null.
export function toLine (sync, page, x, y) {
  const p = sync.pages[page - 1]
  if (!p) return null
  // The smallest line of type around it, or the nearest; then the nearest thing in it.
  const off = (b) => Math.max(b.x - x, 0, x - b.x - b.w) + 4 * Math.max(b.y - b.h - y, 0, y - b.y - b.d)
  let best = null
  for (const b of p.boxes) {
    const score = [Math.round(off(b)), b.w * (b.h + b.d)]
    if (!best || score[0] < best.score[0] || (score[0] === best.score[0] && score[1] < best.score[1])) best = { b, score }
  }
  if (!best) return null
  const near = best.b.marks.filter((m) => m.line > 0).sort((m, n) => Math.abs(m.x - x) - Math.abs(n.x - x))[0] || best.b
  return { file: sync.files.get(near.tag) || null, line: near.line }
}

// Where a line of the text is on the pages: { page, x, y, w, h } or null.
export function toPlace (sync, isFile, line) {
  const tags = new Set([...sync.files].filter(([, f]) => isFile(f)).map(([t]) => t))
  let best = null
  sync.pages.forEach((p, i) => {
    if (!p) return
    for (const b of p.boxes) {
      for (const m of [b, ...b.marks]) {
        if (!tags.has(m.tag)) continue
        const off = m.line >= line ? m.line - line : (line - m.line) * 3
        if (!best || off < best.off) best = { off, page: i + 1, x: b.x, y: b.y - b.h, w: b.w, h: b.h + b.d }
      }
    }
  })
  return best && { page: best.page, x: best.x, y: best.y, w: best.w, h: best.h }
}
