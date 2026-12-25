// Files that are damaged, or made to do harm: said in words, quickly, and
// without taking the computer's memory.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import JSZip from 'jszip'
import * as Y from 'yjs'
import { openZip } from '@commonplace/formats/zip'
import { exportOds, openOds } from '@commonplace/sheets/ods'
import { importCsv } from '@commonplace/sheets/convert'
import { exportXlsx, openXlsx } from '@commonplace/sheets/xlsx'

test('a part that unpacks to more than it says stops there', async () => {
  const zip = new JSZip()
  zip.file('a.txt', 'x'.repeat(5000000))
  const bytes = await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' })
  assert.equal((await (await openZip(bytes)).file('a.txt').async('string')).length, 5000000)
  assert.ok(Buffer.isBuffer(await (await openZip(bytes)).file('a.txt').async('nodebuffer')))
  // Its size as the zip's list has it (and as its own header does): 10.
  const lying = Buffer.from(bytes)
  for (let i = lying.indexOf(Buffer.from('4b4c40', 'hex')); i >= 0; i = lying.indexOf(Buffer.from('4b4c40', 'hex'), i + 1)) lying.set([10, 0, 0], i - 0)
  const size = Buffer.alloc(4); size.writeUInt32LE(5000000)
  for (let i = lying.indexOf(size); i >= 0; i = lying.indexOf(size, i + 1)) lying.writeUInt32LE(10, i)
  await assert.rejects(async () => (await openZip(lying)).file('a.txt').async('string'), /damaged/)
  await assert.rejects(openZip(bytes, { max: 1000 }), /too large/)
})

test('a workbook with damaged parts says so in words', async () => {
  const d = new Y.Doc()
  importCsv(d, 'a,b\n1,2\n')
  for (const [out, open] of [[exportXlsx, openXlsx], [exportOds, openOds]]) {
    const good = await out(d)
    for (let i = 0; i < 60; i++) {
      const bad = Buffer.from(good)
      for (let k = 0; k < 4; k++) bad[Math.floor((good.length * ((i * 37 + k * 101) % 997)) / 997)] ^= 0x5a
      try { await open(new Y.Doc(), bad) } catch (err) { assert.match(err.message, /’|password/, err.message) }
    }
  }
})

test('a number format asking for a hundred million digits', async () => {
  const d = new Y.Doc()
  importCsv(d, 'a\n1\n')
  const zip = await JSZip.loadAsync(await exportOds(d))
  const xml = await zip.file('content.xml').async('string')
  const styles = '<number:number-style style:name="N9"><number:number number:min-integer-digits="99999999" number:decimal-places="-1" number:min-decimal-places="99999999"/></number:number-style><style:style style:name="ce9" style:family="table-cell" style:data-style-name="N9"/>'
  zip.file('content.xml', xml.replace(/<\/office:automatic-styles>/, `${styles}</office:automatic-styles>`).replace('<table:table-cell ', '<table:table-cell table:style-name="ce9" '))
  const before = process.memoryUsage().rss
  await openOds(new Y.Doc(), await zip.generateAsync({ type: 'nodebuffer' }))
  assert.ok(process.memoryUsage().rss - before < 150e6)
})
