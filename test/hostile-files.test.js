// Files made to do harm, or damaged so badly they might: reading one ends in
// words, soon, and with no more memory than it's worth. And files from
// someone who means harm: whatever kinds of values are in one, it opens,
// and nothing in it becomes part of the page it's drawn on.

import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import zlib from 'node:zlib'
import JSZip from 'jszip'
import * as Y from 'yjs'
import { DOMParser } from '@xmldom/xmldom'
import { APPS } from '@commonplace/server/apps'
import { readData } from '@commonplace/formats/data'
import { readDxf } from '@commonplace/formats/drawing'
import { readPlaces } from '@commonplace/formats/geo'
import { parseSubtitles } from '@commonplace/formats/subtitles'
import { parseXml } from '@commonplace/formats/ooxml'
import { parseMessage } from '@commonplace/mail/parse'
import { importIcs } from '@commonplace/calendar/ics'
import { parseVcf } from '@commonplace/contacts/vcard'
import { importExcalidraw } from '@commonplace/whiteboard/excalidraw'
import { importRtf, exportDocx, openDocx } from '@commonplace/docs/convert'
import { wildcard } from '@commonplace/sheets/formula'
import { globMatch } from '@commonplace/core'
import { allShapes } from '@commonplace/whiteboard/model'
import { boardSvg } from '@commonplace/whiteboard/render'
import { readyShapes } from '@commonplace/design/model'
import { designSvg } from '@commonplace/design/render'
import { chartSvg } from '@commonplace/sheets/charts'
import * as T from '@commonplace/tables/model'
import { reader, showNumber } from '@commonplace/tables/values'
import { formatValue } from '@commonplace/sheets/model'
import { markdownBlocks } from '@commonplace/docs/markdown-out'
import { applyMarkdown } from '@commonplace/docs/markdown-in'
import { PAINT, LAYERS, addLayer, readLayers, unpackPoints } from '@commonplace/paint/model'
import { eachRun, push } from '@commonplace/paint/pixels'
import { readMidi } from '@commonplace/music/midi'
import { readSoundFont } from '@commonplace/music/sf2'
import { readAiff } from '@commonplace/music/wav'

const random = (seed) => () => (seed = (seed * 48271) % 2147483647) / 2147483647
const quietly = (fn) => { const was = [console.warn, console.error]; console.warn = console.error = () => {}; const done = () => { [console.warn, console.error] = was }; const r = fn(); return r?.then ? r.finally(done) : (done(), r) }
// (Generous: what this catches takes minutes, or never ends.)
async function soon (what, fn, ms = 3000) {
  const start = performance.now()
  try { await quietly(fn) } catch (err) { assert.ok(err instanceof Error, what) }
  const took = performance.now() - start
  assert.ok(took < ms, `${what} took ${Math.round(took)} ms`)
}

test('Small files that ask for a lot', async () => {
  const many = (s, n = 100000) => s.repeat(Math.ceil(n / s.length))
  const text = { mail: (s) => parseMessage(Buffer.from(`Content-Type: text/html\r\n\r\n${s}`)), 'plain mail': (s) => parseMessage(Buffer.from(s)), calendar: (s) => importIcs(new Y.Doc(), s), contacts: parseVcf, subtitles: (s) => parseSubtitles(`1\n00:00:01,000 --> 00:00:02,000\n${s}`, 'srt'), xml: parseXml, rtf: (s) => importRtf(Buffer.from(`{\\rtf1 ${s}`)) }
  for (const [what, read] of Object.entries(text)) for (const s of ['<', '<a ', '<!--', '<style>', '<?', '<![CDATA[', '"', ';', 'A;B=', ':', '\n', '\r\n', ' ', '=\n', '{', '{\\b ', '&#x']) await soon(`${what} of ${JSON.stringify(s)}`, () => read(many(s)))
  await soon('a vCard line that never ends', () => parseVcf(`BEGIN:VCARD\nFN;ENCODING=QUOTED-PRINTABLE:${many('=\n', 400000)}`))
  await soon('a repeat of nothing', () => importIcs(new Y.Doc(), 'BEGIN:VCALENDAR\nBEGIN:VEVENT\nDTSTART:19000101T000000Z\nRRULE:FREQ=DAILY;INTERVAL=0;COUNT=99999999999\nEND:VEVENT\nEND:VCALENDAR'))
  await soon('a deep map', () => readPlaces(Buffer.from('['.repeat(3e5)), 'geojson'))
  // A block made of four of another, thirty deep.
  let dxf = '0\nSECTION\n2\nBLOCKS\n'
  for (let i = 0; i < 30; i++) dxf += `0\nBLOCK\n2\nB${i}\n10\n0\n20\n0\n${i ? `0\nINSERT\n2\nB${i - 1}\n10\n0\n20\n0\n`.repeat(4) : ''}0\nENDBLK\n`
  await soon('a drawing of drawings', () => readDxf(`${dxf}0\nENDSEC\n0\nSECTION\n2\nENTITIES\n0\nINSERT\n2\nB29\n10\n0\n20\n0\n0\nENDSEC\n0\nEOF\n`))
  await soon('a board of 20,000 shapes', () => importExcalidraw(new Y.Doc(), JSON.stringify({ elements: Array.from({ length: 20000 }, (_, i) => ({ id: `a${i}`, type: 'rectangle', x: i, y: i, width: 1e300, height: -1 })) })), 8000)
  await soon('a pattern of stars', () => { assert.equal(wildcard(many('*a', 60) + 'b').test(many('a', 5000)), false); assert.equal(globMatch(many('*a', 60) + 'b', many('a', 200)), false) })
})

test('Markdown with thousands of marks and nothing closing them', async () => {
  for (const s of ['*', '_', '**a', '~~a', '[', '[a](', '![', '`', '> ', '<a', '|a', 'a@', '\\\\*', '***a ', '_a*', '- ']) await soon(`Markdown of ${JSON.stringify(s)}`, () => applyMarkdown(new Y.Doc(), s.repeat(Math.ceil(30000 / s.length))), 8000)
})

test('A painting’s marks can be drawn, whatever numbers they were given', async () => {
  const ydoc = new Y.Doc()
  const bad = [NaN, Infinity, -1e300, 1e300, '5', null, {}, 0]
  const marks = bad.flatMap((n) => [
    { t: 'stroke', brush: 'brush', color: '#000000', size: n, alpha: n, points: [n, n, n, 5, 5, 5] },
    { t: 'fill', color: '#000000', x: n, y: n, w: n, h: n, runs: btoa('\x00\xff\xff\xff\x7f') },
    { t: 'retouch', how: 'push', size: n, points: [0, 0, 50, n, n, 50], strength: n },
    { t: 'move', area: [0, 0, n, 0, n, n], dx: n, dy: n, turn: n, grow: n }, { t: 'text', text: 'hi', x: n, y: n }, { t: 'shape', x0: n, clip: [n], mirror: { x: n } }])
  addLayer(ydoc, { marks: [...marks, { t: 'fill', x: 0, y: 0, w: 1, h: 1e9, runs: btoa('\x00\xff\xff\xff\x7f') }] })
  assert.ok(ydoc.getMap(LAYERS).size && !ydoc.getMap(PAINT).size)
  await soon('paint marks', () => {
    for (const m of readLayers(ydoc)[0].marks) {
      for (const [k, v] of Object.entries(m)) if (['size', 'alpha', 'x', 'y', 'w', 'h', 'x0', 'y0', 'x1', 'y1', 'dx', 'dy', 'turn', 'grow', 'strength'].includes(k)) assert.ok(Number.isFinite(v) && Math.abs(v) <= 1e6, `${m.t} ${k} ${v}`)
      for (const v of [...unpackPoints(m.points).flat(), ...(m.area || []), ...(m.clip || [])]) assert.ok(Number.isFinite(v))
      if (m.t === 'fill') eachRun(m, () => {})
    }
  })
  // (Back and forth across the page, thousands of times.)
  await soon('a very long push', () => push(new Uint8ClampedArray(400 * 400 * 4), 400, 400, Array.from({ length: 20000 }, (_, i) => [i % 2 ? 1e4 : -1e4, i % 400]), 300), 15000)
})

test('A Word table that says it’s two billion columns wide', async () => {
  const made = await exportDocx({ type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Hi' }] }] }).catch(() => null)
  if (!made) return assert.fail('no Word file to change')
  const zip = await JSZip.loadAsync(made)
  const at = 'word/document.xml'
  const cell = (props) => `<w:tc><w:tcPr>${props}</w:tcPr><w:p/></w:tc>`
  for (const row of [`<w:tr>${cell('<w:gridSpan w:val="2000000000"/>')}</w:tr>`, `<w:tr><w:trPr><w:gridBefore w:val="2000000000"/></w:trPr>${cell('')}</w:tr>`]) {
    zip.file(at, (await JSZip.loadAsync(made).then((z) => z.file(at).async('string'))).replace(/<w:p[ >]/, (m) => `<w:tbl>${row}</w:tbl>${m}`))
    const bytes = await zip.generateAsync({ type: 'nodebuffer' })
    const ydoc = new Y.Doc()
    await soon('a wide table', () => openDocx(ydoc, bytes))
    assert.match(ydoc.getXmlFragment('content').toString(), /table/i)
  }
})

test('Data and music files with bytes changed end in words', async () => {
  const files = Object.entries(JSON.parse(fs.readFileSync(new URL('./fixtures/data-files.json', import.meta.url), 'utf8'))).map(([name, b64]) => [name.split('.').pop(), zlib.gunzipSync(Buffer.from(b64, 'base64'))])
  const read = { npy: 1, sav: 1, dta: 1, avro: 1, mat: 1 }
  const midi = Buffer.from('4d546864000000060001000101e04d54726b0000001400ff510307a12000903c64836080 3c4000ff2f00'.replace(/\s/g, ''), 'hex')
  const readers = [...files.filter(([ext]) => read[ext]).map(([ext, b]) => [ext, b, (x) => readData(x, ext)]), ['mid', midi, readMidi], ['sf2', Buffer.concat([Buffer.from('RIFF'), Buffer.alloc(60, 1)]), readSoundFont], ['aif', Buffer.concat([Buffer.from('FORM\0\0\0\x40AIFFCOMM\0\0\0\x12'), Buffer.alloc(60, 3)]), readAiff]]
  const rnd = random(9)
  for (const [ext, good, reader] of readers) {
    for (let i = 0; i < 150; i++) {
      let bad = Buffer.from(good)
      for (let k = 0; k < 1 + rnd() * 3; k++) { const at = Math.floor(rnd() * (bad.length - 4)); if (rnd() < 0.5) bad[at] = Math.floor(rnd() * 256); else bad.writeUInt32LE([0xffffffff, 0x7fffffff, 0][Math.floor(rnd() * 3)], at) }
      if (rnd() < 0.2) bad = bad.subarray(0, Math.floor(rnd() * bad.length))
      await soon(ext, () => reader(bad), 2000)
    }
  }
})

const BAD = '"><script>alert(1)</script><img src=x onerror=alert(1)>'
const KEYS = 'id type kind name text title x y w h z color parent ref src value start end order points from to rows cols cells fields marks elements layout r c options status assignee due sprint visible opacity blend paper track source in out length'.split(' ')

test('Every app opens a file whose values are of the wrong kinds', () => quietly(() => {
  const rnd = random(5)
  const pick = (a) => a[Math.floor(rnd() * a.length)]
  const junk = (d = 0) => pick([() => NaN, () => -1e300, () => 1e300, () => 0, () => BAD, () => '', () => null, () => true, () => [], () => ({}), () => '__proto__', () => (d < 2 ? [junk(d + 1), junk(d + 1)] : 1), () => (d < 2 ? { a: junk(d + 1), id: junk(d + 1), type: junk(d + 1) } : 2)])()
  const map = (d = 0) => { const m = new Y.Map(); for (const k of KEYS) if (rnd() < 0.5) m.set(k, d < 2 && rnd() < 0.15 ? pick([map, list, () => new Y.Text(BAD)])(d + 1) : junk()); return m }
  const list = (d = 0) => { const a = new Y.Array(); a.push(Array.from({ length: 4 }, () => (d < 2 && rnd() < 0.3 ? map(d + 1) : junk()))); return a }
  for (const app of APPS) {
    for (let i = 0; i < 60; i++) {
      const ydoc = new Y.Doc()
      if (rnd() < 0.5) app.initContent?.(ydoc)
      ydoc.transact(() => {
        for (const { name, type } of app.history?.roots || []) {
          try {
            if (type === 'map') for (let k = 0; k < 4; k++) ydoc.getMap(name).set(pick([pick(KEYS), `id${k}.${pick(KEYS)}`, `id${k}`, 'constructor']), rnd() < 0.5 ? map() : junk())
            else if (type === 'array') ydoc.getArray(name).push([rnd() < 0.4 ? map() : junk(), junk()])
            else if (type === 'text') ydoc.getText(name).insert(0, BAD)
          } catch (err) { if (!/type/i.test(err.message)) throw err }
        }
      })
      for (const what of ['preview', 'thumbnail']) assert.doesNotThrow(() => JSON.stringify(app[what]?.(ydoc)), `${app.type} ${what}`)
    }
  }
}))

test('Numbers styled in ways that can’t be, headings of no level, and tables named by each other', () => {
  for (const decimals of [-1, 1.5, 1e9, 'x', NaN]) for (const format of ['money', 'percent', 'number']) assert.match(showNumber(12, { decimals, format, currency: 'XX' }), /1,?2/)
  for (const nf of ['number', 'percent', 'currency']) assert.match(formatValue(0.12, { nf, dp: -3, cur: 'nope' }), /0\.12/)
  for (const level of [-1, 0, 99, 'x']) {
    const frag = new Y.Doc().getXmlFragment('content')
    const h = new Y.XmlElement('heading')
    h.setAttribute('level', level)
    h.insert(0, [new Y.XmlText('Hi')])
    frag.insert(0, [h])
    assert.match(markdownBlocks(frag)[0].md, /^#{1,6} Hi/)
  }
  const ydoc = new Y.Doc()
  const a = T.addTable(ydoc, { name: 'A', fields: [{ name: 'Name', type: 'text' }] })
  const b = T.addTable(ydoc, { name: 'B', fields: [{ name: 'Name', type: 'link', table: a }] })
  const main = (t) => T.mainField(ydoc, t).id
  T.updateField(ydoc, a, main(a), { type: 'link', table: b })
  const ra = T.addRecord(ydoc, a, {})
  const rb = T.addRecord(ydoc, b, { [main(b)]: [ra] })
  T.setCell(ydoc, a, ra, main(a), [rb])
  assert.equal(typeof reader(ydoc).nameOf(a, ra), 'string')
})

test('Nothing in a drawing or a chart becomes markup', () => {
  const values = [BAD, '" onload="alert(1)', 'url(https://evil.example/x)', '</style><script>1</script>', '#fff" onclick="x', NaN, -1e300, null, {}, [BAD]]
  const fields = 'x y w h color color2 fillStyle fillTurn stroke strokeWidth dash radius opacity blend shadow shadowColor font weight size align ink leading track text name src points turn sides ref group from to head tail icon label'.split(' ')
  const safe = (svg, where) => {
    const root = new DOMParser({ onError (level, message) { if (level !== 'warning') throw new Error(`${where}: ${message}`) } }).parseFromString(svg.startsWith('<svg') ? svg : `<svg xmlns="http://www.w3.org/2000/svg">${svg}</svg>`, 'text/xml').documentElement
    const walk = (n) => {
      if (n.nodeType !== 1) return
      assert.ok(!/^(script|img|iframe|object|embed)$/i.test(n.nodeName), `${where}: <${n.nodeName}>`)
      for (const a of Array.from(n.attributes)) if (a.name !== 'aria-label') assert.ok(!/^on/i.test(a.name) && !/url\(\s*['"]?\s*(?!#)/i.test(a.value) && !(/href$/.test(a.name) && !/^(#|data:image\/|$)/.test(a.value)), `${where}: ${a.name}=${a.value}`)
      Array.from(n.childNodes).forEach(walk)
    }
    walk(root)
  }
  const measure = (t) => String(t).length * 8
  for (const type of ['rect', 'ellipse', 'text', 'line', 'pen', 'sticky', 'connector', 'path', 'polygon', 'frame', 'image']) {
    for (const f of fields) {
      for (const bad of values) {
        const ydoc = new Y.Doc()
        ydoc.transact(() => { const m = new Y.Map(); ydoc.getMap('shapes').set('s1', m); for (const [k, v] of Object.entries({ type, x: 1, y: 1, w: 90, h: 50, text: 'hi', color: '#ffffff', z: 1, src: 'data:image/png;base64,AA==', points: [0, 0, 5, 5], [f]: bad })) m.set(k, v) })
        safe(boardSvg(allShapes(ydoc), { measure }), `board ${type}.${f}`)
        safe(designSvg(readyShapes(ydoc), { measure }), `design ${type}.${f}`)
      }
    }
  }
  for (const type of ['bar', 'line', 'pie']) for (const bad of values) for (const f of ['label', 'name', 'color', 'title']) safe(chartSvg({ labels: ['a', f === 'label' ? bad : 'b'], series: [{ name: f === 'name' ? bad : 's', values: [1, 2], color: f === 'color' ? bad : undefined }] }, { type, title: f === 'title' ? bad : 't' }), `chart ${type} ${f}`)
})
