// Working on PDFs (apps/desktop/src/pdf-tools.js).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import zlib from 'node:zlib'
import { PDFDocument, PDFArray, PDFName, StandardFonts, degrees } from 'pdf-lib'
import { arrangePages, splitPages, mergePdfs, formFields, fillForm, placeSignature, addHighlights, readHighlights, changeHighlight, pageCount, redactPages, stampPages } from '../apps/desktop/src/pdf-tools.js'

// A PDF whose pages say their number, at their own sizes.
async function pdf (pages, { form = false } = {}) {
  const doc = await PDFDocument.create()
  const font = await doc.embedFont(StandardFonts.Helvetica)
  for (let i = 1; i <= pages; i++) {
    const p = doc.addPage([400 + i, 600])
    p.drawText(`Page ${i}`, { x: 50, y: 500, size: 24, font })
  }
  if (form) {
    const f = doc.getForm()
    const name = f.createTextField('name')
    name.addToPage(doc.getPage(0), { x: 50, y: 400, width: 200, height: 24 })
    f.createCheckBox('agree').addToPage(doc.getPage(0), { x: 50, y: 360, width: 16, height: 16 })
    const pick = f.createDropdown('size')
    pick.addOptions(['Small', 'Large'])
    pick.addToPage(doc.getPage(0), { x: 50, y: 320, width: 120, height: 24 })
  }
  return Buffer.from(await doc.save())
}
// A page's drawing instructions, as text.
function pageContent (doc, page) {
  const c = page.node.get(PDFName.of('Contents'))
  const refs = doc.context.lookup(c) instanceof PDFArray ? doc.context.lookup(c).asArray() : [c]
  return refs.map((r) => {
    const stream = doc.context.lookup(r)
    const raw = Buffer.from(stream.getContents())
    return String(stream.dict.get(PDFName.of('Filter'))) === '/FlateDecode' ? zlib.inflateSync(raw).toString('latin1') : raw.toString('latin1')
  }).join('\n')
}
const widths = async (bytes) => (await PDFDocument.load(bytes)).getPages().map((p) => Math.round(p.getWidth()))
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAIAAAABCAYAAAD0In+KAAAAEUlEQVR4nGNgYGD4z8DAwMAAAA0AAQeA9e4AAAAASUVORK5CYII=', 'base64')

test('pages: reorder, turn, take out, repeat', async () => {
  const bytes = await pdf(4)
  const out = await arrangePages(bytes, [{ page: 3 }, { page: 1, rotate: 90 }, { page: 1 }])
  assert.deepEqual(await widths(out), [403, 401, 401])
  const doc = await PDFDocument.load(out)
  assert.equal(doc.getPage(1).getRotation().angle, 90)
  assert.equal(doc.getPage(0).getRotation().angle, 0)
  await assert.rejects(arrangePages(bytes, []), /at least one page/)
  await assert.rejects(arrangePages(bytes, [{ page: 9 }]), /no page 9/)
  await assert.rejects(arrangePages(bytes, [{ page: 1, rotate: 45 }]), /Pages can be rotated only in 90°/)
})

test('split and merge', async () => {
  const bytes = await pdf(5)
  const [a, b] = await splitPages(bytes, [[1, 2], [3, 5]])
  assert.deepEqual(await widths(a), [401, 402])
  assert.deepEqual(await widths(b), [403, 404, 405])
  await assert.rejects(splitPages(bytes, [[4, 7]]), /aren’t in this PDF/)
  const both = await mergePdfs([b, a])
  assert.deepEqual(await widths(both), [403, 404, 405, 401, 402])
  assert.equal(await pageCount(both), 5)
  await assert.rejects(mergePdfs([a]), /at least two/)
})

test('forms: what to fill, and filled in', async () => {
  const bytes = await pdf(1, { form: true })
  const fields = await formFields(bytes)
  assert.deepEqual(fields.map((f) => [f.name, f.kind]), [['name', 'text'], ['agree', 'check'], ['size', 'choice']])
  assert.deepEqual(fields[2].options, ['Small', 'Large'])
  const filled = await fillForm(bytes, { name: 'Maya Chen', agree: true, size: 'Large' })
  const after = Object.fromEntries((await formFields(filled)).map((f) => [f.name, f.value]))
  assert.deepEqual(after, { name: 'Maya Chen', agree: true, size: 'Large' })
  const flat = await fillForm(bytes, { name: 'Lee' }, { flatten: true })
  assert.deepEqual(await formFields(flat), [], 'flattened: part of the page now')
  await assert.rejects(fillForm(bytes, { nope: 'x' }), /There’s no field named “/)
  assert.deepEqual(await formFields(await pdf(1)), [])
})

test('a signature lands where it was put, on turned pages too', async () => {
  const doc = await PDFDocument.create()
  doc.addPage([400, 600])
  doc.addPage([400, 600]).setRotation(degrees(90))
  const bytes = Buffer.from(await doc.save())
  // Bottom right quarter, as seen.
  for (const page of [1, 2]) {
    const out = await PDFDocument.load(await placeSignature(bytes, { page, x: 0.5, y: 0.5, width: 0.25, png: PNG }))
    const p = out.getPage(page - 1)
    const content = pageContent(out, p)
    // (The transforms before the image, combined: each one applies first.)
    let m = [1, 0, 0, 1, 0, 0]
    for (const [, ...n] of content.matchAll(/([-\d.e]+) ([-\d.e]+) ([-\d.e]+) ([-\d.e]+) ([-\d.e]+) ([-\d.e]+) cm/g)) {
      const [a2, b2, c2, d2, e2, f2] = n.map(Number)
      const [a1, b1, c1, d1, e1, f1] = m
      m = [a2 * a1 + b2 * c1, a2 * b1 + b2 * d1, c2 * a1 + d2 * c1, c2 * b1 + d2 * d1, e2 * a1 + f2 * c1 + e1, e2 * b1 + f2 * d1 + f1]
    }
    assert.match(content, /Do/, 'drawn')
    const [a, b, c, d, e, f] = m
    // Where the image's corners land on the page, and so on screen.
    const corners = [[0, 0], [1, 0], [0, 1], [1, 1]].map(([u, v]) => [a * u + c * v + e, b * u + d * v + f])
    const seen = corners.map(([x, y]) => (page === 1 ? [x, 600 - y] : [y, x])) // turned 90°: as seen, (x, y) -> (y, x)
    const xs = seen.map((s) => s[0])
    const ys = seen.map((s) => s[1])
    const seenW = page === 1 ? 400 : 600
    const seenH = page === 1 ? 600 : 400
    assert.ok(Math.abs(Math.min(...xs) - seenW / 2) < 1, `page ${page}: left edge at the middle`)
    assert.ok(Math.abs(Math.min(...ys) - seenH / 2) < 1, `page ${page}: top edge at the middle`)
    assert.ok(Math.abs(Math.max(...xs) - Math.min(...xs) - seenW / 4) < 1, `page ${page}: a quarter wide`)
  }
})

test('highlights written in, as other readers see them', async () => {
  const bytes = await pdf(2)
  const out = await addHighlights(bytes, [
    { page: 2, rects: [[50, 500, 140, 524], [50, 470, 90, 494]], color: 'green', text: 'Check this', author: 'Maya', at: Date.UTC(2026, 11, 19) },
    { page: 1, rects: [[50, 500, 140, 524]], color: 'yellow', text: '', author: 'Lee' }
  ])
  const found = await readHighlights(out)
  assert.equal(found.length, 2)
  const h = found.find((x) => x.page === 2)
  assert.deepEqual(h.rects, [[50, 500, 140, 524], [50, 470, 90, 494]])
  assert.equal(h.text, 'Check this')
  assert.equal(h.author, 'Maya')
  assert.equal(h.color, 'green')
  // Reworded, then taken out: the others stay.
  const changed = await changeHighlight(out, h, { text: 'Checked', color: 'pink' })
  const again = (await readHighlights(changed)).find((x) => x.page === 2)
  assert.deepEqual([again.text, again.color, again.rects], ['Checked', 'pink', h.rects])
  assert.equal((await readHighlights(await changeHighlight(changed, h, null))).length, 1)
})

// Every word anywhere in a PDF's objects, compressed or not.
async function everything (bytes) {
  const doc = await PDFDocument.load(bytes)
  const out = []
  for (const [, obj] of doc.context.enumerateIndirectObjects()) {
    out.push(obj.toString())
    if (obj.getContents) { const raw = Buffer.from(obj.getContents()); try { out.push(zlib.inflateSync(raw).toString('latin1')) } catch { out.push(raw.toString('latin1')) } }
  }
  const all = out.join('\n') + Buffer.from(bytes).toString('latin1')
  return all + all.replace(/<([0-9A-Fa-f]{4,})>/g, (_m, hex) => Buffer.from(hex, 'hex').toString('latin1'))
}

test('redaction: what was hidden is nowhere in the file', async () => {
  const doc = await PDFDocument.create()
  const font = await doc.embedFont(StandardFonts.Helvetica)
  const [one, two, three] = [1, 2, 3].map(() => doc.addPage([400, 600]))
  one.drawText('Open words', { x: 50, y: 500, size: 20, font })
  two.drawText('SECRETNAME lives here', { x: 50, y: 500, size: 20, font })
  three.drawText('SECRETNAME', { x: 5000, y: 500, size: 20, font }) // (off the page, but there)
  const f = doc.getForm()
  const field = f.createTextField('who')
  field.setText('SECRETFIELD')
  field.addToPage(two, { x: 50, y: 400, width: 200, height: 24 })
  doc.setTitle('About SECRETTITLE')
  await doc.attach(Buffer.from('SECRETFILE'), 'SECRETFILE.txt')
  // A link from a page that stays to the one that's redacted.
  one.node.set(PDFName.of('Annots'), doc.context.obj([doc.context.register(doc.context.obj({ Type: 'Annot', Subtype: 'Link', Rect: [0, 0, 50, 50], Dest: [two.ref, PDFName.of('Fit')] }))]))
  const bytes = Buffer.from(await doc.save())
  assert.match(await everything(bytes), /SECRETNAME/)
  assert.match(await everything(bytes), /SECRETFIELD/)
  const image = { type: 'png', bytes: PNG }
  const out = await redactPages(bytes, [2, 3].map((page) => ({ page, width: 400, height: 600, image, text: [{ s: 'lives here', x: 180, y: 100, size: 20, width: 90 }, { s: '東京', x: 1, y: 1, size: 9, width: 9 }] })))
  const all = await everything(out)
  assert.doesNotMatch(all, /SECRET/)
  assert.match(all, /Open words/)
  assert.match(all, /lives here/)
  assert.equal(await pageCount(out), 3)
  await assert.rejects(redactPages(bytes, []), /Mark something/)
  await assert.rejects(redactPages(bytes, [{ page: 7 }]), /no page 7/)
})

test('redaction: a picture in a list every page shares goes too', async () => {
  const doc = await PDFDocument.create()
  const pages = [doc.addPage([200, 200]), doc.addPage([200, 200])]
  const ctx = doc.context
  const form = (text, more = {}) => ctx.register(ctx.stream(text, { Type: 'XObject', Subtype: 'Form', BBox: [0, 0, 9, 9], ...more }))
  const inner = form('% INNER')
  const shared = ctx.register(ctx.obj({ XObject: { Kept: form('/Inner Do % KEPT'), Inner: inner, Gone: form('% SECRETPICTURE') } }))
  pages.forEach((p, i) => { p.node.set(PDFName.of('Resources'), shared); p.node.set(PDFName.of('Contents'), ctx.register(ctx.flateStream(i ? 'q /Gone Do Q' : 'q /Kept Do Q'))) })
  const out = await redactPages(Buffer.from(await doc.save()), [{ page: 2, width: 200, height: 200, image: { type: 'png', bytes: PNG }, text: [] }])
  const all = await everything(out)
  assert.doesNotMatch(all, /SECRET/)
  assert.match(all, /KEPT/)
  assert.match(all, /INNER/)
})

test('page numbers and words across, on turned pages too', async () => {
  const src = await PDFDocument.load(await pdf(3))
  src.getPage(1).setRotation(degrees(90))
  const out = await stampPages(Buffer.from(await src.save()), { numbers: { style: 'of', place: 'bottom-right', start: 5, skipFirst: true }, across: 'Draft' })
  const doc = await PDFDocument.load(out)
  const said = doc.getPages().map((p) => [...pageContent(doc, p).matchAll(/<([0-9A-F]+)> Tj/g)].map((m) => Buffer.from(m[1], 'hex').toString('latin1')))
  assert.deepEqual(said, [['Page 1', 'Draft'], ['Page 2', 'Draft', 'Page 6 of 7'], ['Page 3', 'Draft', 'Page 7 of 7']])
  assert.match(pageContent(await PDFDocument.load(await stampPages(await pdf(1), { numbers: { style: 'bates', prefix: 'AB-' } })), (await PDFDocument.load(await stampPages(await pdf(1), { numbers: { style: 'bates', prefix: 'AB-' } }))).getPage(0)), new RegExp(Buffer.from('AB-000001').toString('hex'), 'i'))
  await assert.rejects(stampPages(await pdf(1), {}), /Choose a page number style, or enter/)
  await assert.rejects(stampPages(await pdf(1), { across: 'Черновик' }), /Western European/)
})
