import { test } from 'node:test'
import assert from 'node:assert/strict'
import zlib from 'node:zlib'
import JSZip from 'jszip'
import { rawPreview } from '@commonplace/formats/raw'
import { readPlaces } from '@commonplace/formats/geo'
import { listArchive, readEntry } from '@commonplace/formats/archive'
import { parseSubtitles, subtitlesFor } from '@commonplace/formats/subtitles'

// A JPEG's bones: a frame header with a size, one scan, an end.
const jpeg = (w, h, sof = 0xc0) => Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 4, 0, 0, 0xff, sof, 0, 11, 8, h >> 8, h & 255, w >> 8, w & 255, 1, 1, 0x11, 0, 0xff, 0xda, 0, 2, 1, 2, 0xff, 0, 3, 0xff, 0xd9])

test('Camera RAW: the largest picture inside, the right way up', () => {
  // A little-endian TIFF whose first directory says orientation 6.
  const tiff = Buffer.alloc(26)
  tiff.write('II*\0', 'latin1'); tiff.writeUInt32LE(8, 4); tiff.writeUInt16LE(1, 8)
  tiff.writeUInt16LE(0x0112, 10); tiff.writeUInt16LE(3, 12); tiff.writeUInt32LE(1, 14); tiff.writeUInt16LE(6, 18)
  const raw = Buffer.concat([tiff, jpeg(160, 120), Buffer.alloc(50, 7), jpeg(4000, 3000), jpeg(6000, 4000, 0xc3)])
  const p = rawPreview(raw)
  assert.deepEqual([p.width, p.height, p.orientation], [4000, 3000, 6]) // (not the lossless sensor data)
  assert.deepEqual(p.jpeg, jpeg(4000, 3000))
  assert.equal(rawPreview(Buffer.alloc(1000)), null)
})

test('Maps: GPX, KML, KMZ and GeoJSON', async () => {
  const gpx = '<gpx xmlns="http://www.topografix.com/GPX/1/1"><wpt lat="1" lon="2"><name>Tap</name></wpt><trk><name>Loop</name><trkseg><trkpt lat="0" lon="0"><ele>10</ele><time>2026-01-01T10:00:00Z</time></trkpt><trkpt lat="0" lon="0.01"><ele>30</ele></trkpt><trkpt lat="0" lon="0.02"><ele>28</ele><time>2026-01-01T10:30:00Z</time></trkpt></trkseg></trk></gpx>'
  const g = await readPlaces(Buffer.from(gpx), 'gpx')
  assert.deepEqual(g.shapes.map((s) => [s.kind, s.name, s.points.length]), [['line', 'Loop', 3], ['point', 'Tap', 1]])
  assert.equal(Math.round(g.stats.distance), 2224)
  assert.equal(g.stats.climb, 20)
  assert.equal(g.stats.time, 30 * 60000)
  assert.deepEqual(g.bounds, [0, 0, 2, 1])

  const kml = '<kml xmlns="http://www.opengis.net/kml/2.2"><Placemark><name>Bed</name><Polygon><outerBoundaryIs><LinearRing><coordinates>0,0 4,0 4,4 0,0</coordinates></LinearRing></outerBoundaryIs><innerBoundaryIs><LinearRing><coordinates>1,1 2,1 2,2 1,1</coordinates></LinearRing></innerBoundaryIs></Polygon></Placemark></kml>'
  const zip = new JSZip()
  zip.file('doc.kml', kml)
  for (const k of [await readPlaces(Buffer.from(kml), 'kml'), await readPlaces(await zip.generateAsync({ type: 'nodebuffer' }), 'kmz')]) {
    assert.equal(k.shapes[0].kind, 'area')
    assert.equal(k.shapes[0].holes[0].length, 4)
  }

  const geo = { type: 'FeatureCollection', features: [{ type: 'Feature', properties: { name: 'Gate' }, geometry: { type: 'Point', coordinates: [5, 6] } }, { type: 'Feature', properties: {}, geometry: { type: 'MultiLineString', coordinates: [[[0, 0], [1, 1]], [[2, 2], ['x', 95]]] } }] }
  assert.deepEqual((await readPlaces(Buffer.from(JSON.stringify(geo)), 'geojson')).shapes.map((s) => s.kind), ['point', 'line']) // (a line with one real point isn't one)
  await assert.rejects(readPlaces(Buffer.from('{}'), 'geojson'), /no places/)
})

const tarFile = (path, text) => {
  const h = Buffer.alloc(512)
  h.write(path); h.write(text.length.toString(8).padStart(11, '0'), 124); h.write('0', 156); h.write('ustar', 257)
  return Buffer.concat([h, Buffer.from(text), Buffer.alloc((512 - text.length % 512) % 512)])
}

test('Archives: what’s in them, and one file out', async () => {
  const z = new JSZip()
  z.file('plans/beds.txt', 'kale')
  z.file('__MACOSX/._x', 'junk')
  z.file('big.txt', 'a'.repeat(5000))
  const zip = await z.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' })
  assert.deepEqual((await listArchive(zip, 'zip')).map((f) => [f.path, f.size]), [['plans/beds.txt', 4], ['big.txt', 5000]])
  assert.equal((await readEntry(zip, 'zip', 'plans/beds.txt', 100)).toString(), 'kale')
  await assert.rejects(readEntry(zip, 'zip', 'big.txt', 1000), /too big/) // (counted as it comes out)
  await assert.rejects(readEntry(zip, 'zip', 'nope', 1000), /isn’t in/)

  const tar = Buffer.concat([tarFile('../../etc/notes.txt', 'water'), Buffer.alloc(1024)])
  for (const [bytes, ext] of [[tar, 'tar'], [zlib.gzipSync(tar), 'tar'], [zlib.gzipSync(tar), 'gz']]) {
    assert.deepEqual((await listArchive(bytes, ext)).map((f) => f.path), ['etc/notes.txt']) // (never climbs out)
    assert.equal((await readEntry(bytes, ext, 'etc/notes.txt', 100)).toString(), 'water')
  }
  const gz = zlib.gzipSync(Buffer.from('hello'))
  assert.deepEqual((await listArchive(gz, 'gz', 'notes.txt.gz')).map((f) => [f.path, f.size]), [['notes.txt', 5]])
  await assert.rejects(listArchive(Buffer.from('not a zip'), 'zip'), /couldn’t be read/)
})

test('Subtitles: .srt, .vtt and .ass, and which go with a video', () => {
  assert.deepEqual(parseSubtitles('1\r\n00:00:01,500 --> 00:00:03,000\r\n<i>Hello</i>\r\nthere\r\n\r\n', 'srt'), [{ start: 1.5, end: 3, text: 'Hello\nthere' }])
  assert.deepEqual(parseSubtitles('WEBVTT\n\n00:01.000 --> 00:02.000 align:start\nTom &amp; Ana', 'vtt'), [{ start: 1, end: 2, text: 'Tom & Ana' }])
  assert.deepEqual(parseSubtitles('[Events]\nFormat: Layer, Start, End, Style, Text\nDialogue: 0,0:00:01.00,0:00:02.50,Default,{\\i1}Yes, really\\Nyes', 'ass'), [{ start: 1, end: 2.5, text: 'Yes, really\nyes' }])
  assert.deepEqual(subtitlesFor('Film.mp4', ['film.srt', 'film.en.vtt', 'filming.srt', 'film.txt']), [{ name: 'film.srt', label: 'Subtitles' }, { name: 'film.en.vtt', label: 'en' }])
})
