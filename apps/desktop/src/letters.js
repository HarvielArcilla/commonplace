// The outlines of some words, in one of the typefaces commonplace comes with
// (packages/type): for cutting them into a solid, or making a design's text
// into shapes. As curves (@commonplace/solids/curves) from where the words
// start, one unit to the letter size.

import fs from 'node:fs/promises'
import path from 'node:path'
import decompress from 'woff2-encoder/decompress'
import { FACES, faceNamed } from '@commonplace/type'
import { filesOf } from '@commonplace/type/files'

const MOST = 500 // letters
const read = new Map()

async function facesFor (hb, dir, name, weight, size) {
  const face = faceNamed(name) || FACES[0]
  const key = `${face.id}|${weight}|${size}`
  if (!read.has(key)) {
    if (read.size > 40) read.clear()
    read.set(key, Promise.all(filesOf(face.id).filter((f) => f.style === 'normal' && (f.weight.includes(' ') || Number(f.weight) === (weight >= 600 ? 700 : 400))).map(async (f) => {
      const bytes = await decompress(await fs.readFile(path.join(dir, f.file)))
      const whole = new hb.Face(new hb.Blob(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength)))
      const font = new hb.Font(whole)
      if (f.weight.includes(' ')) font.setVariations([new hb.Variation('wght', weight), ...(size ? [new hb.Variation('opsz', size)] : [])])
      return { font, em: whole.upem }
    })))
  }
  return read.get(key)
}

// size: how large they'll be, for a typeface that's drawn differently large
// and small.
export async function letters (dir, name, text, { weight = 400, size = null } = {}) {
  // (HarfBuzz: it starts itself up as it's loaded, so only when it's wanted.)
  const hb = await import('harfbuzzjs')
  const fonts = await facesFor(hb, dir, name, weight, size)
  const out = []
  let y = 0
  for (const line of String(text).slice(0, MOST).split('\n')) {
    let x = 0
    for (const { face, glyphs } of runs(hb, line, fonts)) {
      const k = 1 / face.em
      for (const { g, p } of glyphs) {
        outline(hb, face.font, g, x + p.xOffset * k, y + p.yOffset * k, k, out)
        x += p.xAdvance * k
      }
    }
    y -= 1.3
  }
  return out
}

// (A letter the first file hasn't got may be in the second.)
function runs (hb, text, faces) {
  const shaped = (face, part) => {
    const buffer = new hb.Buffer()
    buffer.addText(part)
    buffer.guessSegmentProperties()
    hb.shape(face.font, buffer)
    const at = buffer.getGlyphPositions()
    return buffer.getGlyphInfos().map((g, i) => ({ g: g.codepoint, p: at[i] }))
  }
  const parts = []
  for (const c of text) {
    const face = faces.find((f) => shaped(f, c).every((x) => x.g)) || faces[0]
    if (parts.at(-1)?.face === face) parts.at(-1).text += c; else parts.push({ face, text: c })
  }
  return parts.map((p) => ({ face: p.face, glyphs: shaped(p.face, p.text) }))
}

function outline (hb, font, glyph, dx, dy, k, out) {
  let at = [0, 0]
  let start = at
  const to = (a, b) => [dx + a * k, dy + b * k]
  const line = (p) => {
    if (Math.hypot(p[0] - at[0], p[1] - at[1]) > 1e-7) out.push({ k: 'line', a: at, b: p })
    at = p
  }
  const bend = (c, d, e) => {
    out.push({ k: 'bend', p: [at, c, d, e] })
    at = e
  }
  const mix = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]
  const pen = new hb.DrawFuncs()
  pen.setMoveToFunc((x, y) => { at = start = to(x, y) })
  pen.setLineToFunc((x, y) => line(to(x, y)))
  pen.setQuadraticToFunc((cx, cy, x, y) => { const [c, e] = [to(cx, cy), to(x, y)]; bend(mix(at, c, 2 / 3), mix(e, c, 2 / 3), e) })
  pen.setCubicToFunc((ax, ay, bx, by, x, y) => bend(to(ax, ay), to(bx, by), to(x, y)))
  pen.setClosePathFunc(() => line(start))
  font.drawGlyph(glyph, pen)
}
