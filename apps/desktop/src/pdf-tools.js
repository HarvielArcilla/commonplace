// Working on PDFs (pdf-lib): putting pages in order, turning and taking
// them out, splitting and merging, filling in forms, placing a signature,
// and writing highlights into the file as real PDF annotations that other
// readers show. Every function takes the file's bytes and returns new ones;
// what to do with them (a new version, a new file) is up to the caller.

import { PDFDocument, PDFName, PDFString, PDFNumber, PDFArray, PDFHexString, degrees, PDFTextField, PDFCheckBox, PDFRadioGroup, PDFDropdown, PDFOptionList } from 'pdf-lib'

const MAX_PAGES = 5000
async function load (bytes) {
  try { return await PDFDocument.load(bytes, { ignoreEncryption: false, updateMetadata: false }) } catch (err) {
    if (/encrypted/i.test(err.message)) throw new Error('This PDF is locked, so it can’t be changed here.')
    throw err
  }
}

// Whether it has a digital signature, which any change would break.
export const isSigned = (bytes) => { const b = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength); return b.includes('/ByteRange') && /\/Type\s*\/Sig\b|\/SubFilter\s*\/(adbe|ETSI)/.test(b.toString('latin1')) }

export async function pageCount (bytes) {
  return (await load(bytes)).getPageCount()
}

// The pages, in a new order: [{ page (1-based), rotate? (0, 90, 180, 270)
// added to the page's own }]. Pages left out are taken out; a page may
// appear more than once.
export async function arrangePages (bytes, order) {
  const src = await load(bytes)
  const n = src.getPageCount()
  if (!Array.isArray(order) || !order.length) throw new Error('A PDF needs at least one page.')
  if (order.length > MAX_PAGES) throw new Error('That’s too many pages.')
  const out = await PDFDocument.create()
  copyInfo(src, out)
  const indices = order.map((o) => {
    const i = Number(o.page) - 1
    if (!Number.isInteger(i) || i < 0 || i >= n) throw new Error(`There’s no page ${o.page}.`)
    return i
  })
  const pages = await out.copyPages(src, indices)
  pages.forEach((p, k) => {
    const turn = ((Number(order[k].rotate) || 0) % 360 + 360) % 360
    if (turn % 90) throw new Error('Pages turn by quarter turns.')
    if (turn) p.setRotation(degrees((p.getRotation().angle + turn) % 360))
    out.addPage(p)
  })
  return Buffer.from(await out.save())
}

// Splits into several files: ranges like [[1, 3], [4, 4], [5, 9]] (1-based,
// inclusive). Returns one set of bytes per range.
export async function splitPages (bytes, ranges) {
  const src = await load(bytes)
  const n = src.getPageCount()
  if (!Array.isArray(ranges) || !ranges.length) throw new Error('Say which pages go in each file.')
  const out = []
  for (const [from, to] of ranges) {
    if (!(from >= 1 && to >= from && to <= n)) throw new Error(`Pages ${from}–${to} aren’t in this PDF (it has ${n}).`)
    const doc = await PDFDocument.create()
    copyInfo(src, doc)
    for (const p of await doc.copyPages(src, Array.from({ length: to - from + 1 }, (_, k) => from - 1 + k))) doc.addPage(p)
    out.push(Buffer.from(await doc.save()))
  }
  return out
}

// One PDF from several, in order.
export async function mergePdfs (list) {
  if (!Array.isArray(list) || list.length < 2) throw new Error('Pick at least two PDFs to put together.')
  const out = await PDFDocument.create()
  let first = true
  for (const bytes of list) {
    const src = await load(bytes)
    if (first) { copyInfo(src, out); first = false }
    for (const p of await out.copyPages(src, src.getPageIndices())) {
      out.addPage(p)
      if (out.getPageCount() > MAX_PAGES) throw new Error('That’s too many pages.')
    }
  }
  return Buffer.from(await out.save())
}

function copyInfo (src, out) {
  try {
    const title = src.getTitle()
    if (title) out.setTitle(title)
    const author = src.getAuthor()
    if (author) out.setAuthor(author)
  } catch {}
  out.setProducer('commonplace')
}

// ---- forms --------------------------------------------------------------------

// The fields to fill in: [{ name, kind: text|check|choice|radio, value,
// options?, multiline?, readOnly? }].
export async function formFields (bytes) {
  const doc = await load(bytes)
  let form
  try { form = doc.getForm() } catch { return [] }
  return form.getFields().map((f) => {
    const base = { name: f.getName(), readOnly: f.isReadOnly() }
    if (f instanceof PDFTextField) return { ...base, kind: 'text', value: f.getText() || '', multiline: f.isMultiline() }
    if (f instanceof PDFCheckBox) return { ...base, kind: 'check', value: f.isChecked() }
    if (f instanceof PDFRadioGroup) return { ...base, kind: 'radio', value: f.getSelected() || '', options: f.getOptions() }
    if (f instanceof PDFDropdown || f instanceof PDFOptionList) return { ...base, kind: 'choice', value: f.getSelected()[0] || '', options: f.getOptions() }
    return null
  }).filter(Boolean)
}

// Fills in fields ({ name: value }); flatten makes them part of the page
// (no longer editable), as when sending a finished form.
export async function fillForm (bytes, values, { flatten = false } = {}) {
  const doc = await load(bytes)
  const form = doc.getForm()
  for (const [name, value] of Object.entries(values || {})) {
    let f
    try { f = form.getField(name) } catch { throw new Error(`There’s no field called “${name}”.`) }
    if (f.isReadOnly()) continue
    if (f instanceof PDFTextField) {
      const text = String(value ?? '')
      const max = f.getMaxLength()
      f.setText(max ? text.slice(0, max) : text)
    } else if (f instanceof PDFCheckBox) value ? f.check() : f.uncheck()
    else if (f instanceof PDFRadioGroup) { if (value) f.select(String(value)); else f.clear() } else if (f instanceof PDFDropdown || f instanceof PDFOptionList) { if (value) f.select(String(value)); else f.clear() }
  }
  if (flatten) form.flatten()
  return Buffer.from(await doc.save())
}

// ---- signatures ---------------------------------------------------------------

// Places a signature (a PNG of it, drawn by hand) on a page. x, y, width
// are fractions of the page (from its top left, as seen), so it lands
// where it was put whatever the page's size and turn. This is a picture of
// a signature, as on paper: not a digital signature.
export async function placeSignature (bytes, { page, x, y, width, png }) {
  const doc = await load(bytes)
  const p = doc.getPage(Number(page) - 1)
  if (!p) throw new Error(`There’s no page ${page}.`)
  const image = await doc.embedPng(png)
  const { width: pw, height: ph } = p.getSize()
  const turn = p.getRotation().angle % 360
  // The page as seen (turned) and as stored.
  const seenW = turn % 180 ? ph : pw
  const seenH = turn % 180 ? pw : ph
  const w = Math.max(10, Math.min(1, width) * seenW)
  const h = w * image.height / image.width
  const sx = x * seenW
  const sy = y * seenH
  // From "as seen, from the top left" to the page's own coordinates.
  const at = {
    0: { x: sx, y: ph - sy - h, rotate: 0 },
    90: { x: sy + h, y: sx, rotate: 90 },
    180: { x: pw - sx, y: sy + h, rotate: 180 },
    270: { x: pw - sy - h, y: ph - sx, rotate: 270 }
  }[turn] || { x: sx, y: ph - sy - h, rotate: 0 }
  p.drawImage(image, { x: at.x, y: at.y, width: w, height: h, rotate: degrees(at.rotate) })
  return Buffer.from(await doc.save())
}

// ---- highlights -----------------------------------------------------------------

const RGB = { yellow: [1, 0.85, 0.3], green: [0.56, 0.86, 0.48], blue: [0.55, 0.77, 1], pink: [1, 0.61, 0.81] }

// Writes highlights into the PDF as Highlight annotations (with their
// notes as the annotation's text), which other PDF readers show:
// [{ page, rects: [[x1, y1, x2, y2]] in PDF points, color, text, author, at }].
export async function addHighlights (bytes, highlights) {
  const doc = await load(bytes)
  const ctx = doc.context
  for (const h of highlights || []) {
    const p = doc.getPage(Number(h.page) - 1)
    if (!p || !h.rects?.length) continue
    const quads = []
    let x1 = Infinity
    let y1 = Infinity
    let x2 = -Infinity
    let y2 = -Infinity
    for (const [a, b, c, d] of h.rects) {
      const [l, r] = [Math.min(a, c), Math.max(a, c)]
      const [bot, top] = [Math.min(b, d), Math.max(b, d)]
      // (Top left, top right, bottom left, bottom right.)
      quads.push(l, top, r, top, l, bot, r, bot)
      x1 = Math.min(x1, l); y1 = Math.min(y1, bot); x2 = Math.max(x2, r); y2 = Math.max(y2, top)
    }
    const annot = ctx.obj({
      Type: 'Annot',
      Subtype: 'Highlight',
      Rect: [x1, y1, x2, y2],
      QuadPoints: quads,
      C: RGB[h.color] || RGB.yellow,
      CA: 0.45,
      F: 4,
      T: PDFHexString.fromText(String(h.author || '').slice(0, 100)),
      Contents: PDFHexString.fromText(String(h.text || '').slice(0, 4000)),
      M: PDFString.fromDate(new Date(h.at || Date.now()))
    })
    const ref = ctx.register(annot)
    const annots = p.node.lookupMaybe(PDFName.of('Annots'), PDFArray)
    if (annots) annots.push(ref)
    else p.node.set(PDFName.of('Annots'), ctx.obj([ref]))
  }
  return Buffer.from(await doc.save())
}

const highlightsOn = (p) => {
  const annots = p.node.lookupMaybe(PDFName.of('Annots'), PDFArray)
  if (!annots) return []
  return Array.from({ length: annots.size() }, (_, k) => ({ annots, k, a: annots.lookup(k) })).filter(({ a }) => a?.get?.(PDFName.of('Subtype'))?.toString() === '/Highlight')
}

// Highlights already in a PDF, whoever made them: [{ page, index (among
// the page's), rects, color, text, author }].
export async function readHighlights (bytes) {
  const doc = await load(bytes)
  const out = []
  doc.getPages().forEach((p, i) => {
    highlightsOn(p).forEach(({ a }, index) => {
      const q = a.lookupMaybe(PDFName.of('QuadPoints'), PDFArray)?.asArray().map((n) => (n instanceof PDFNumber ? n.asNumber() : 0)) || []
      const rects = []
      for (let j = 0; j + 7 < q.length; j += 8) rects.push([q[j], q[j + 5], q[j + 2], q[j + 1]])
      const text = (x) => { const v = a.lookup(PDFName.of(x)); return v?.decodeText ? v.decodeText() : '' }
      const c = a.lookupMaybe(PDFName.of('C'), PDFArray)?.asArray().map((n) => n.asNumber?.() ?? 0)
      out.push({ page: i + 1, index, rects, color: c?.length === 3 ? nearest(c) : 'yellow', text: text('Contents'), author: text('T') })
    })
  })
  return out
}
const nearest = (c) => Object.entries(RGB).map(([name, v]) => [name, v.reduce((n, x, i) => n + (x - c[i]) ** 2, 0)]).sort((a, b) => a[1] - b[1])[0][0]

// One of them changed ({ text, color }) or, with null, taken out.
export async function changeHighlight (bytes, { page, index }, patch) {
  const doc = await load(bytes)
  const h = highlightsOn(doc.getPage(Number(page) - 1))[Number(index)]
  if (!h) throw new Error('That highlight isn’t there any more.')
  if (!patch) h.annots.remove(h.k)
  else {
    if ('text' in patch) h.a.set(PDFName.of('Contents'), PDFHexString.fromText(String(patch.text || '').slice(0, 4000)))
    if (RGB[patch.color]) { h.a.set(PDFName.of('C'), doc.context.obj(RGB[patch.color])); h.a.delete(PDFName.of('AP')) }
    h.a.set(PDFName.of('M'), PDFString.fromDate(new Date()))
  }
  return Buffer.from(await doc.save())
}
