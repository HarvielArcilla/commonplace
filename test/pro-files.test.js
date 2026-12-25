// Files other professional programs open and save: Photoshop's layers, and a
// film's cut for Final Cut, Resolve and the rest.
import test from 'node:test'
import assert from 'node:assert/strict'
import { DOMParser } from '@xmldom/xmldom'
import { readPsd, writePsdUint8Array, initializeCanvas } from 'ag-psd'
import { layersOf, theirs } from '@commonplace/paint/psd'
import { BLENDS } from '@commonplace/paint/model'
import { writeFcpxml, writeEdl } from '@commonplace/video/interchange'

const pixels = (w, h, [r, g, b, a]) => { const data = new Uint8ClampedArray(w * h * 4); for (let i = 0; i < data.length; i += 4) data.set([r, g, b, a], i); return { width: w, height: h, data } }

test('a Photoshop file: its layers, groups opened, a mask taken out of its picture', () => {
  initializeCanvas(() => { throw new Error('No canvas here') }, (width, height) => ({ width, height, data: new Uint8ClampedArray(width * height * 4) }))
  const mask = { left: 2, top: 2, defaultColor: 0, imageData: pixels(2, 4, [255, 255, 255, 255]) }
  const bytes = writePsdUint8Array({
    width: 20, height: 10, imageData: pixels(20, 10, [255, 0, 0, 255]),
    children: [
      { name: 'Back', left: 0, top: 0, imageData: pixels(20, 10, [255, 0, 0, 255]) },
      { name: 'Group', opacity: 0.5, hidden: true, children: [{ name: 'In it', left: 5, top: 3, opacity: 0.5, blendMode: 'soft light', imageData: pixels(4, 4, [0, 0, 255, 255]) }] },
      { name: 'Masked', left: 2, top: 2, blendMode: 'vivid light', imageData: pixels(4, 4, [0, 255, 0, 255]), mask }
    ]
  })
  const { layers, left } = layersOf(readPsd(bytes, { useImageData: true }))
  assert.deepEqual(layers.map((l) => [l.name, l.visible, Math.round(l.opacity * 100) / 100, l.blend, l.x, l.y, l.width]), [['Back', true, 1, 'normal', 0, 0, 20], ['In it', false, 0.25, 'soft-light', 5, 3, 4], ['Masked', true, 1, 'normal', 2, 2, 4]])
  assert.equal(left, 1, 'a way of blending we don’t have is counted')
  assert.deepEqual([layers[2].data[3], layers[2].data[2 * 4 + 3]], [255, 0])
  for (const [b] of BLENDS) assert.equal(layersOf({ children: [{ name: 'x', blendMode: theirs(b), imageData: pixels(1, 1, [0, 0, 0, 255]) }] }).layers[0].blend, b)
})

const clip = (is) => ({ source: '', name: 'a.mp4', in: 0, out: 4e6, speed: 1, volume: 1, dissolve: 0, size: 1, x: 0.5, y: 0.5, turn: 0, ...is })
const all = {
  clips: [clip({ start: 0, end: 4e6 }), clip({ source: 'b', name: 'b & c.mov', start: 3e6, end: 5e6, in: 1e6, out: 5e6, speed: 2, dissolve: 1e6, volume: 0.5 })],
  overs: [clip({ over: true, kind: 'video', source: 'b', start: 1e6, end: 2e6, out: 1e6, lane: 0, size: 0.4, x: 0.8 }), { kind: 'grade', start: 0, end: 1e6 }],
  sounds: [{ source: 's', name: 's.mp3', start: 2e6, end: 4e6, in: 0, out: 2e6, volume: 1, speed: 1 }]
}
const files = new Map([['', { name: 'a.mp4', seconds: 10, picture: true, sound: true }], ['b', { name: 'b & c.mov', seconds: 8, picture: true, sound: false }], ['s', { name: 's.mp3', seconds: 9, picture: false, sound: true }]])

test('FCPXML: clips in order without gaps, each on a whole frame, with what’s over and under them', () => {
  for (const fps of [25, 29.97, 60]) {
    const xml = writeFcpxml({ all, files, name: 'A film', fps, width: 1920, height: 1080 })
    const root = new DOMParser().parseFromString(xml, 'text/xml').documentElement
    const list = (n) => Array.from(root.getElementsByTagName(n))
    const value = (s) => { const [a, b = '1'] = s.replace('s', '').split('/'); return Number(a) / Number(b) }
    const spine = Array.from(list('spine')[0].childNodes)
    const main = spine.filter((n) => n.nodeName === 'asset-clip')
    let at = 0
    for (const c of main) { assert.ok(Math.abs(value(c.getAttribute('offset')) - at) < 1e-9); at += value(c.getAttribute('duration')) }
    assert.ok(Math.abs(at - 5) < 0.05)
    assert.equal(spine.filter((n) => n.nodeName === 'transition').length, 1)
    assert.deepEqual(list('asset').map((a) => a.getAttribute('name')), ['a.mp4', 'b & c.mov', 's.mp3'])
    const lanes = list('asset-clip').filter((c) => c.hasAttribute('lane')).map((c) => c.getAttribute('lane'))
    assert.deepEqual(lanes.sort(), ['-1', '1'])
    const [n, d] = list('format')[0].getAttribute('frameDuration').replace('s', '').split('/').map(Number)
    for (const c of list('asset-clip')) for (const k of ['offset', 'start', 'duration']) { const f = value(c.getAttribute(k)) / (n / d); assert.ok(Math.abs(f - Math.round(f)) < 1e-6, `${k} ${c.getAttribute(k)}`) }
  }
})

test('an EDL: a line for each cut, from one hour', () => {
  const edl = writeEdl({ all, files, name: 'A film', fps: 25 })
  const events = edl.split('\r\n').filter((l) => /^\d{3} /.test(l))
  assert.equal(events.length, 4)
  assert.match(events[0], /^001 {2}AX {7}B {5}C {8}00:00:00:00 00:00:04:00 01:00:00:00 01:00:04:00$/)
  assert.match(events[1], /V {5}D {4}025 00:00:01:00 00:00:05:00 01:00:03:00 01:00:05:00$/)
  assert.ok(edl.includes('M2   AX             050.0'))
})
