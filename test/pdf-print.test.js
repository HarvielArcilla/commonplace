// A publication's PDF for a print shop, as a booklet, and side by side.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { PDFDocument, PDFName, PDFRawStream, decodePDFRawStream, rgb } from 'pdf-lib'
import { booklet, foldedOrder, forShop, inBlack, sideBySide } from '../apps/desktop/src/pdf-print.js'

async function pdf (n, size = [300, 400]) {
  const doc = await PDFDocument.create()
  for (let i = 0; i < n; i++) { const p = doc.addPage(size); p.drawText(`p${i + 1}`, { x: 20, y: 20, color: rgb(0.12, 0.14, 0.19) }); p.drawRectangle({ x: 0, y: 0, width: 50, height: 50, color: rgb(0.2, 0.5, 0.3) }) }
  return doc.save()
}
const contents = (doc, i) => { const c = doc.getPage(i).node.Contents(); const list = c.size ? Array.from({ length: c.size() }, (_, k) => c.lookup(k)) : [c]; return list.map((s) => Buffer.from(s instanceof PDFRawStream ? decodePDFRawStream(s).decode() : s.getUnencodedContents()).toString('latin1')).join('\n') }

test('folded sheets come out in order', () => {
  assert.deepEqual(foldedOrder(4), [[3, 0], [1, 2]])
  assert.deepEqual(foldedOrder(6), [[null, 0], [1, null], [5, 2], [3, 4]])
  // Fold any book and turn its pages: 1, 2, 3...
  for (let n = 1; n < 70; n++) {
    const sides = foldedOrder(n)
    const leaves = Array.from({ length: sides.length / 2 }, (_, s) => ({ front: sides[s * 2], back: sides[s * 2 + 1] }))
    const read = [...leaves.flatMap((l) => [l.front[1], l.back[0]]), ...leaves.reverse().flatMap((l) => [l.back[1], l.front[0]])]
    assert.deepEqual(read.filter((x) => x != null), Array.from({ length: n }, (_, i) => i))
  }
})

test('for a print shop: boxes to trim to, marks clear of the bleed, black in one ink', async () => {
  const doc = await PDFDocument.load(await forShop(await pdf(2), { bleed: 8 }))
  const p = doc.getPage(0)
  assert.deepEqual(p.getTrimBox(), { x: 8, y: 8, width: 284, height: 384 })
  assert.deepEqual(p.getBleedBox(), { x: 0, y: 0, width: 300, height: 400 })
  assert.equal(p.getMediaBox().x < -20, true)
  const said = contents(doc, 0)
  assert.match(said, /0 0 0 1 k/)
  assert.match(said, /0\.2 0\.5 0\.3 rg/, 'other colors are left for the shop')
  assert.ok(!/0\.12 0\.14 0\.19 rg/.test(said))
  assert.match(said, /1 1 1 1 K/)
  assert.ok(doc.getPage(0).node.get(PDFName.of('TrimBox')))
})

test('only colors are changed, never words or pictures that look like them', () => {
  assert.equal(inBlack('0 0 0 rg (0 0 0 rg \\) 0 0 0 rg) Tj 1 1 1 RG'), '0 0 0 1 k (0 0 0 rg \\) 0 0 0 rg) Tj 0 0 0 0 K')
  assert.equal(inBlack('BI /W 1 ID 0 0 0 rg EI 0.5 0.5 0.5 rg'), 'BI /W 1 ID 0 0 0 rg EI 0 0 0 0.5 k')
  assert.equal(inBlack('10.0 0 0 rg 1 0 0 rg'), '10.0 0 0 rg 1 0 0 rg')
})

test('a booklet, and pages side by side', async () => {
  const b = await PDFDocument.load(await booklet(await pdf(6)))
  assert.equal(b.getPageCount(), 4)
  assert.deepEqual(b.getPage(0).getSize(), { width: 600, height: 400 })
  const s = await PDFDocument.load(await sideBySide(await pdf(5)))
  assert.equal(s.getPageCount(), 3)
})
