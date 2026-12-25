// A publication's PDF, for where it's going (pdf-lib): a print shop, with
// marks to cut by and black in black ink alone; a booklet to print at home
// and fold; or pages side by side, as they face each other. Each takes the
// file's bytes, a page to a page, and returns new ones.

import { PDFDocument, PDFName, PDFArray, PDFDict, PDFRawStream, decodePDFRawStream, pushGraphicsState, popGraphicsState, setLineWidth, setStrokingCmykColor, moveTo, lineTo, stroke } from 'pdf-lib'

const SLUG = 26 // points around the bleed, for the marks
const MARK = 16

// bleed: points past the edge that each page already has on every side.
export async function forShop (bytes, { bleed = 0, marks = true, black = true } = {}) {
  const doc = await PDFDocument.load(bytes, { updateMetadata: false })
  if (black) blackAlone(doc)
  for (const page of doc.getPages()) {
    const { width: w, height: h } = page.getSize()
    const trim = [bleed, bleed, w - bleed * 2, h - bleed * 2]
    page.setBleedBox(0, 0, w, h)
    page.setTrimBox(...trim)
    if (!marks) continue
    page.setMediaBox(-SLUG, -SLUG, w + SLUG * 2, h + SLUG * 2)
    page.setCropBox(-SLUG, -SLUG, w + SLUG * 2, h + SLUG * 2)
    const [x0, y0, x1, y1] = [bleed, bleed, w - bleed, h - bleed]
    const out = 5 // (clear of the bleed)
    const lines = [x0, x1].flatMap((x) => [[x, -out, x, -out - MARK], [x, h + out, x, h + out + MARK]]).concat([y0, y1].flatMap((y) => [[-out, y, -out - MARK, y], [w + out, y, w + out + MARK, y]]))
    // (In every ink, so they show on every plate.)
    page.pushOperators(pushGraphicsState(), setLineWidth(0.25), setStrokingCmykColor(1, 1, 1, 1), ...lines.flatMap(([a, b, c, d]) => [moveTo(a, b), lineTo(c, d), stroke()]), popGraphicsState())
  }
  return Buffer.from(await doc.save())
}

// Grays, and darks as near gray as makes no difference, in black ink alone:
// small words in four inks blur as soon as one plate slips. Other colors
// stay as they are, for the print shop to turn into inks its own way.
const r3 = (n) => Math.round(n * 1000) / 1000
const COLOR = /\((?:\\[\s\S]|[^\\()])*\)|<[0-9a-fA-F\s]*>|\bBI\b[\s\S]*?\bEI\b|(?<![\w.])([\d.]+)\s+([\d.]+)\s+([\d.]+)\s+(rg|RG)\b/g
export function inBlack (text) {
  return text.replace(COLOR, (all, r, g, b, op) => {
    if (!op) return all // (words and pictures)
    const c = [r, g, b].map(Number)
    const [lo, hi] = [Math.min(...c), Math.max(...c)]
    const dark = hi < 0.25 && hi - lo < 0.1
    if (!dark && hi - lo > 0.012) return all
    return `0 0 0 ${dark ? 1 : r3(1 - (lo + hi) / 2)} ${op === 'rg' ? 'k' : 'K'}`
  })
}
function blackAlone (doc) {
  const { context } = doc
  const said = (s) => Buffer.from(s instanceof PDFRawStream ? decodePDFRawStream(s).decode() : s.getUnencodedContents()).toString('latin1')
  const again = (words, dict = {}) => context.register(context.flateStream(Buffer.from(words, 'latin1'), dict))
  const seen = new Map() // a drawing used by others -> as it is now
  const inside = (holder) => {
    const res = holder.lookup(PDFName.of('Resources'))
    const all = res instanceof PDFDict ? res.lookupMaybe(PDFName.of('XObject'), PDFDict) : null
    for (const name of all?.keys() || []) {
      const ref = all.get(name)
      const x = context.lookup(ref)
      if (x?.dict?.lookup(PDFName.of('Subtype'))?.toString() !== '/Form') continue
      if (!seen.has(ref)) {
        seen.set(ref, ref)
        inside(x.dict)
        const keep = Object.fromEntries(x.dict.entries().filter(([k]) => !['/Length', '/Filter', '/DecodeParms'].includes(k.toString())).map(([k, v]) => [k.decodeText(), v]))
        seen.set(ref, again(inBlack(said(x)), keep))
      }
      all.set(name, seen.get(ref))
    }
  }
  for (const page of doc.getPages()) {
    const contents = page.node.Contents()
    const list = contents instanceof PDFArray ? Array.from({ length: contents.size() }, (_, i) => contents.lookup(i)) : contents ? [contents] : []
    inside(page.node)
    page.node.set(PDFName.of('Contents'), again(inBlack(list.map(said).join('\n'))))
  }
}

// Pages put onto sheets: [[page or null, page or null]], from 0.
async function sheets (bytes, pairs) {
  const src = await PDFDocument.load(bytes, { updateMetadata: false })
  const out = await PDFDocument.create()
  const n = src.getPageCount()
  const pages = await out.embedPages(src.getPages())
  for (const pair of pairs) {
    const there = pair.map((i) => (i != null && i >= 0 && i < n ? pages[i] : null))
    const { width: w, height: h } = there.find(Boolean) || pages[0]
    const sheet = out.addPage([pair.length * w, h])
    there.forEach((p, k) => { if (p) sheet.drawPage(p, { x: k * w, y: 0 }) })
  }
  return Buffer.from(await out.save())
}

// The order that makes a book of sheets printed on both sides, stacked and
// folded down the middle.
export function foldedOrder (count) {
  const n = Math.ceil(count / 4) * 4
  const out = []
  for (let s = 0; s < n / 2; s++) out.push(s % 2 ? [s, n - 1 - s] : [n - 1 - s, s])
  return out.map((pair) => pair.map((i) => (i < count ? i : null)))
}
export const booklet = async (bytes) => sheets(bytes, foldedOrder((await PDFDocument.load(bytes, { updateMetadata: false })).getPageCount()))
export async function sideBySide (bytes) {
  const n = (await PDFDocument.load(bytes, { updateMetadata: false })).getPageCount()
  return sheets(bytes, [[null, 0], ...Array.from({ length: Math.floor(n / 2) }, (_, i) => [i * 2 + 1, i * 2 + 2])])
}
