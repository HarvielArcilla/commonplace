import { test } from 'node:test'
import assert from 'node:assert/strict'
import zlib from 'node:zlib'
import JSZip from 'jszip'
import CFB from 'cfb'
import { readXls } from '@commonplace/formats/old-office'
import { readDxf } from '@commonplace/formats/drawing'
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

// A FIT file: definitions and the records laid out by them, as a device
// writes them. fields: [number, bytes, base type].
function fit (big = false) {
  const parts = []
  const u16 = (n) => { const b = Buffer.alloc(2); b[big ? 'writeUInt16BE' : 'writeUInt16LE'](n); return b }
  const i32 = (n) => { const b = Buffer.alloc(4); b[big ? 'writeInt32BE' : 'writeInt32LE'](n | 0); return b }
  const text = (s, n) => Buffer.concat([Buffer.from(s), Buffer.alloc(n)]).subarray(0, n)
  const define = (id, message, fields, own = []) => parts.push(Buffer.from([0x40 | (own.length ? 0x20 : 0) | id, 0, big ? 1 : 0]), u16(message), Buffer.from([fields.length, ...fields.flat(), ...(own.length ? [own.length, ...own.flat()] : [])]))
  const at = (deg) => i32(Math.round(deg / 180 * 2 ** 31))
  define(0, 31, [[5, 8, 7]])
  parts.push(Buffer.from([0]), text('Ridge', 8))
  define(1, 20, [[253, 4, 0x86], [0, 4, 0x85], [1, 4, 0x85], [2, 2, 0x84]], [[0, 3, 0]])
  for (const [t, lat, lon, up] of [[1000, 47.37, 8.54, 408], [1060, 47.38, 8.55, 468]]) parts.push(Buffer.from([1]), i32(t), at(lat), at(lon), u16((up + 500) * 5), Buffer.alloc(3, 9))
  parts.push(Buffer.from([1]), i32(1090), i32(0x7fffffff), i32(0x7fffffff), u16(0xffff), Buffer.alloc(3)) // (no fix)
  define(2, 20, [[0, 4, 0x85], [1, 4, 0x85]])
  parts.push(Buffer.from([0x80 | (2 << 5) | 5]), at(47.39), at(8.56)) // (its time in the header)
  define(3, 32, [[2, 4, 0x85], [3, 4, 0x85], [6, 6, 7]])
  parts.push(Buffer.from([3]), at(47.38), at(8.55), text('Left', 6))
  const data = Buffer.concat(parts)
  const head = Buffer.concat([Buffer.from([14, 0x20, 0, 0]), Buffer.alloc(4), Buffer.from('.FIT'), Buffer.alloc(2)])
  head.writeUInt32LE(data.length, 4)
  return Buffer.concat([head, data, Buffer.alloc(2)])
}

test('Maps: rides and courses as Garmin, Strava and Komoot save them (TCX and FIT)', async () => {
  const trackpoint = (lat, lon, up, time) => `<Trackpoint><Time>${time}</Time>${lat == null ? '' : `<Position><LatitudeDegrees>${lat}</LatitudeDegrees><LongitudeDegrees>${lon}</LongitudeDegrees></Position>`}<AltitudeMeters>${up}</AltitudeMeters></Trackpoint>`
  const tcx = `<TrainingCenterDatabase xmlns="http://www.garmin.com/xmlschemas/TrainingCenterDatabase/v2"><Activities><Activity Sport="Biking"><Lap><Track>${trackpoint(1, 2, 10, '2026-01-01T10:00:00Z')}${trackpoint(null, null, 11, '2026-01-01T10:01:00Z')}</Track></Lap><Lap><Track>${trackpoint(1.01, 2, 30, '2026-01-01T10:05:00Z')}</Track></Lap></Activity></Activities><Courses><Course><Name>Home</Name><Track>${trackpoint(1, 2, 5, '')}${trackpoint(1, 2.1, 5, '')}</Track><CoursePoint><Name>Right</Name><Position><LatitudeDegrees>1</LatitudeDegrees><LongitudeDegrees>2.05</LongitudeDegrees></Position></CoursePoint></Course></Courses></TrainingCenterDatabase>`
  const t = await readPlaces(Buffer.from(tcx), 'tcx')
  assert.deepEqual(t.shapes.map((s) => [s.kind, s.name, s.points.length]), [['line', 'Biking', 2], ['line', 'Home', 2], ['point', 'Right', 1]])
  assert.equal(t.stats.time, 5 * 60000)
  for (const big of [false, true]) {
    const f = await readPlaces(fit(big), 'fit')
    assert.deepEqual(f.shapes.map((s) => [s.kind, s.name, s.points.map((p) => p.map((n) => Math.round(n * 1e4) / 1e4))]), [['line', 'Ridge', [[8.54, 47.37, 408], [8.55, 47.38, 468], [8.56, 47.39]]], ['point', 'Left', [[8.55, 47.38]]]])
    assert.equal(f.stats.time, 60000)
    assert.equal(f.stats.climb, 60)
  }
  // (Cut short, it shows as far as it got; and an astronomer's .fit isn't one.)
  assert.equal((await readPlaces(fit().subarray(0, 130), 'fit').catch((e) => e)).shapes?.length ?? 0, 1)
  await assert.rejects(readPlaces(Buffer.from('SIMPLE  =                    T'.padEnd(2880)), 'fit'))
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
  await assert.rejects(readEntry(zip, 'zip', 'big.txt', 1000), /too large/) // (counted as it comes out)
  await assert.rejects(readEntry(zip, 'zip', 'nope', 1000), /isn’t in/)

  const tar = Buffer.concat([tarFile('../../etc/notes.txt', 'water'), Buffer.alloc(1024)])
  for (const [bytes, ext] of [[tar, 'tar'], [zlib.gzipSync(tar), 'tar'], [zlib.gzipSync(tar), 'gz']]) {
    assert.deepEqual((await listArchive(bytes, ext)).map((f) => f.path), ['etc/notes.txt']) // (never climbs out)
    assert.equal((await readEntry(bytes, ext, 'etc/notes.txt', 100)).toString(), 'water')
  }
  const gz = zlib.gzipSync(Buffer.from('hello'))
  assert.deepEqual((await listArchive(gz, 'gz', 'notes.txt.gz')).map((f) => [f.path, f.size]), [['notes.txt', 5]])
  // The same, as .bz2 and .xz.
  for (const [b64, ext] of [['QlpoOTFBWSZTWRkxZT0AAACBAAJEoAAhmmgzTQczi7kinChIDJiynoA=', 'bz2'], ['/Td6WFoAAATm1rRGAgAhARYAAAB0L+WjAQAEaGVsbG8AAAAAsTe52+XaHpsAAR0FuC2Arx+2830BAAAAAARZWg==', 'xz']]) {
    const bytes = Buffer.from(b64, 'base64')
    assert.deepEqual((await listArchive(bytes, ext, `notes.txt.${ext}`)).map((f) => [f.path, f.size]), [['notes.txt', 5]])
    assert.equal((await readEntry(bytes, ext, 'notes.txt', 100)).toString(), 'hello')
    await assert.rejects(listArchive(bytes.subarray(0, 20), ext), /couldn’t be read/)
  }
  await assert.rejects(listArchive(Buffer.from('not a zip'), 'zip'), /couldn’t be read/)
})

test('Subtitles: .srt, .vtt and .ass, and which go with a video', () => {
  assert.deepEqual(parseSubtitles('1\r\n00:00:01,500 --> 00:00:03,000\r\n<i>Hello</i>\r\nthere\r\n\r\n', 'srt'), [{ start: 1.5, end: 3, text: 'Hello\nthere' }])
  assert.deepEqual(parseSubtitles('WEBVTT\n\n00:01.000 --> 00:02.000 align:start\nTom &amp; Ana', 'vtt'), [{ start: 1, end: 2, text: 'Tom & Ana' }])
  assert.deepEqual(parseSubtitles('[Events]\nFormat: Layer, Start, End, Style, Text\nDialogue: 0,0:00:01.00,0:00:02.50,Default,{\\i1}Yes, really\\Nyes', 'ass'), [{ start: 1, end: 2.5, text: 'Yes, really\nyes' }])
  assert.deepEqual(subtitlesFor('Film.mp4', ['film.srt', 'film.en.vtt', 'filming.srt', 'film.txt']), [{ name: 'film.srt', label: 'Subtitles' }, { name: 'film.en.vtt', label: 'en' }])
})

test('Old Office: an .xls’s values, kinds and long shared text', () => {
  const rec = (type, ...parts) => { const d = Buffer.concat(parts); const h = Buffer.alloc(4); h.writeUInt16LE(type, 0); h.writeUInt16LE(d.length, 2); return Buffer.concat([h, d]) }
  const u16 = (...v) => { const b = Buffer.alloc(v.length * 2); v.forEach((x, i) => b.writeUInt16LE(x, i * 2)); return b }
  const u32 = (...v) => { const b = Buffer.alloc(v.length * 4); v.forEach((x, i) => b.writeUInt32LE(x >>> 0, i * 4)); return b }
  const f64 = (v) => { const b = Buffer.alloc(8); b.writeDoubleLE(v); return b }
  const bof = rec(0x809, u16(0x600, 5, 0, 0), u32(0, 0))
  const eof = rec(0x0a)
  const xf = (format) => rec(0xe0, u16(0, format), Buffer.alloc(16))
  const globals = (at) => [bof, xf(0), xf(14), xf(10), rec(0x85, u32(at), Buffer.from([0, 0, 4, 0]), Buffer.from('Beds')),
    // One string split across a CONTINUE, going from narrow letters to wide.
    rec(0xfc, u32(1, 1), u16(6), Buffer.from([0]), Buffer.from('Kal')), rec(0x3c, Buffer.from([1]), Buffer.from('é ø', 'utf16le')), eof]
  const start = Buffer.concat(globals(0)).length
  const sheet = [bof, rec(0xfd, u16(0, 0, 0), u32(0)), rec(0x203, u16(1, 0, 1), f64(39304)), rec(0x27e, u16(1, 1, 2), u32((25 << 2) | 3)),
    rec(0x06, u16(2, 0, 0), Buffer.from([0, 0, 0, 0, 0, 0, 0xff, 0xff]), Buffer.alloc(6)), rec(0x207, u16(2), Buffer.from([0]), Buffer.from('ok')), eof]
  const cfb = CFB.utils.cfb_new()
  CFB.utils.cfb_add(cfb, 'Workbook', Buffer.concat([...globals(start), ...sheet]))
  const got = readXls(Buffer.from(CFB.write(cfb, { type: 'buffer' })))
  assert.equal(got.formulas, 1)
  assert.equal(got.sheets[0].name, 'Beds')
  assert.deepEqual(got.sheets[0].cells.map((c) => [c.r, c.c, c.input, c.style?.nf || null]), [[0, 0, 'Kalé ø', null], [1, 0, '39304', 'date'], [1, 1, '0.25', 'percent'], [2, 0, 'ok', null]])
  assert.throws(() => readXls(Buffer.from('nope')), /couldn’t be read/)
})

test('Drawings: lines, arcs, blocks turned and placed, words', () => {
  const dxf = (...pairs) => pairs.join('\n')
  const d = readDxf(dxf(0, 'SECTION', 2, 'BLOCKS', 0, 'BLOCK', 2, 'POST', 10, 0, 20, 0, 0, 'LINE', 10, 0, 20, 0, 11, 2, 21, 0, 0, 'ENDBLK', 0, 'ENDSEC',
    0, 'SECTION', 2, 'ENTITIES', 0, 'LINE', 10, 0, 20, 0, 11, 10, 21, 0, 0, 'CIRCLE', 10, 5, 20, 5, 40, 1,
    0, 'INSERT', 2, 'POST', 10, 4, 20, 4, 50, 90, 0, 'TEXT', 10, 1, 20, 8, 40, 0.5, 1, 'Shed %%c5', 0, 'ENDSEC', 0, 'EOF'))
  assert.equal(d.lines.length, 3)
  assert.deepEqual(d.lines[2].map((p) => p.map((n) => Math.round(n * 1e6) / 1e6)), [[4, 4], [4, 6]])
  assert.equal(d.words[0].text, 'Shed ø5')
  assert.deepEqual(d.bounds.map(Math.round), [0, 0, 10, 8])
  assert.throws(() => readDxf('nope'), /couldn’t be read|nothing to show/)
})
