import { test } from 'node:test'
import assert from 'node:assert/strict'
import * as Y from 'yjs'
import JSZip from 'jszip'
import { importVsdx } from '@commonplace/whiteboard/visio'
import { allShapes } from '@commonplace/whiteboard/model'

const NS = 'xmlns="http://schemas.microsoft.com/office/visio/2012/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"'
const rels = (list) => `<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${list.map(([id, t]) => `<Relationship Id="${id}" Target="${t}" Type="x"/>`).join('')}</Relationships>`
const cells = (o) => Object.entries(o).map(([k, v]) => `<Cell N="${k}" V="${v}"/>`).join('')

// A small Visio file: a process box and a decision joined by a dynamic
// connector, a group of two boxes, a free line, and a picture.
export async function sampleVsdx () {
  const zip = new JSZip()
  zip.file('visio/document.xml', `<VisioDocument ${NS}/>`)
  zip.file('visio/pages/pages.xml', `<Pages ${NS}><Page ID="0" NameU="Page-1"><PageSheet>${cells({ PageWidth: 8.5, PageHeight: 11 })}</PageSheet><Rel r:id="rId1"/></Page></Pages>`)
  zip.file('visio/pages/_rels/pages.xml.rels', rels([['rId1', 'page1.xml']]))
  zip.file('visio/masters/masters.xml', `<Masters ${NS}><Master ID="2" NameU="Process"><Rel r:id="rId1"/></Master><Master ID="3" NameU="Decision"><Rel r:id="rId2"/></Master><Master ID="4" NameU="Dynamic connector"><Rel r:id="rId3"/></Master></Masters>`)
  zip.file('visio/masters/_rels/masters.xml.rels', rels([['rId1', 'master1.xml'], ['rId2', 'master2.xml'], ['rId3', 'master3.xml']]))
  zip.file('visio/masters/master1.xml', `<MasterContents ${NS}><Shapes><Shape ID="5" Type="Shape">${cells({ Width: 1.5, Height: 0.75, LocPinX: 0.75, LocPinY: 0.375, FillForegnd: '#dbe9f6' })}</Shape></Shapes></MasterContents>`)
  zip.file('visio/masters/master2.xml', `<MasterContents ${NS}><Shapes><Shape ID="5" Type="Shape">${cells({ Width: 1.5, Height: 1, LocPinX: 0.75, LocPinY: 0.5 })}</Shape></Shapes></MasterContents>`)
  zip.file('visio/masters/master3.xml', `<MasterContents ${NS}><Shapes><Shape ID="5" Type="Shape">${cells({ BeginX: 0, BeginY: 0, EndX: 1, EndY: 0, EndArrow: 13 })}</Shape></Shapes></MasterContents>`)
  zip.file('visio/pages/page1.xml', `<PageContents ${NS}><Shapes>
    <Shape ID="1" Master="2" Type="Shape">${cells({ PinX: 2, PinY: 10 })}<Text>Water the beds</Text></Shape>
    <Shape ID="2" Master="3" Type="Shape">${cells({ PinX: 5, PinY: 10 })}<Text>Dry?</Text></Shape>
    <Shape ID="3" Master="4" Type="Shape">${cells({ BeginX: 2.75, BeginY: 10, EndX: 4.25, EndY: 10 })}<Text>check</Text></Shape>
    <Shape ID="4" Type="Group">${cells({ PinX: 3, PinY: 7, Width: 4, Height: 1, LocPinX: 2, LocPinY: 0.5 })}<Shapes>
      <Shape ID="5" Type="Shape">${cells({ PinX: 0.5, PinY: 0.5, Width: 1, Height: 1 })}<Text>Bed A</Text></Shape>
      <Shape ID="6" Type="Shape">${cells({ PinX: 3.5, PinY: 0.5, Width: 1, Height: 1, FillForegnd: '#c9f2d9' })}<Text>Bed B</Text></Shape>
    </Shapes></Shape>
    <Shape ID="7" Type="Shape" NameU="Line">${cells({ BeginX: 1, BeginY: 5, EndX: 6, EndY: 5, LineColor: '#c03a5b' })}</Shape>
    <Shape ID="8" Type="Foreign">${cells({ PinX: 1, PinY: 1, Width: 1, Height: 1 })}</Shape>
  </Shapes><Connects><Connect FromSheet="3" FromCell="BeginX" ToSheet="1" ToCell="PinX"/><Connect FromSheet="3" FromCell="EndX" ToSheet="2" ToCell="PinX"/></Connects></PageContents>`)
  return zip.generateAsync({ type: 'nodebuffer' })
}

test('Visio: boxes in their places, joined connectors, groups, lines', async () => {
  const ydoc = new Y.Doc()
  const { pages, added, left } = await importVsdx(ydoc, await sampleVsdx())
  assert.equal(pages, 1)
  assert.equal(left, 1) // (the picture)
  assert.equal(added, 6)
  const shapes = allShapes(ydoc)
  const process = shapes.find((s) => s.text === 'Water the beds')
  assert.equal(process.type, 'rect')
  assert.equal(process.color, '#dbe9f6') // (from its master)
  assert.deepEqual([process.x, process.y, process.w, process.h], [Math.round(1.25 * 96), Math.round(0.625 * 96), 144, 72])
  const decision = shapes.find((s) => s.text === 'Dry?')
  assert.equal(decision.type, 'diamond')
  const joined = shapes.find((s) => s.type === 'connector' && s.text === 'check')
  assert.equal(joined.from, process.id)
  assert.equal(joined.to, decision.id)
  assert.equal(joined.head, 'arrow')
  assert.equal(joined.route, 'elbow')
  const bedB = shapes.find((s) => s.text === 'Bed B')
  assert.equal(bedB.color, '#c9f2d9')
  assert.deepEqual([bedB.x, bedB.y], [Math.round(4 * 96), Math.round(3.5 * 96)]) // (inside its group)
  const line = shapes.find((s) => s.type === 'connector' && !s.from && !s.to)
  assert.equal(line.color, '#c03a5b')
  assert.equal(line.head, 'none')
  assert.equal(line.w, 480)
})

test('Visio: not a drawing', async () => {
  await assert.rejects(() => importVsdx(new Y.Doc(), Buffer.from('nope')), /isn’t a Visio drawing/)
})
