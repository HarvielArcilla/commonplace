// FIT, what Garmin's, Wahoo's and other devices keep a ride or a run in, and
// what Strava, Komoot and Garmin Connect give back. As much of it as a map
// needs: where, how high and when, and the turns along a course.
//
//   readFit(bytes) -> { points: [[lon, lat, height?], …], name, turns:
//                       [{ name, point }], time: ms or null }
//
// A file is records. A definition says how the data records of its kind that
// follow are laid out; each data record says which definition it's of.

const RECORD = 20 // the kinds of message with something for a map
const COURSE = 31
const COURSE_POINT = 32
const TIME = 253
const DEGREES = 180 / 2 ** 31 // whole circles in 32 bits
const NONE = 0x7fffffff // no fix

export const isFit = (bytes) => bytes.length > 14 && Buffer.from(bytes.subarray(8, 12)).toString('latin1') === '.FIT'

export function readFit (bytes) {
  const data = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.length)
  const found = { points: [], name: '', turns: [], times: [] }
  // (Several may follow one another in one file.)
  for (let at = 0; isFit(data.subarray(at));) {
    const start = at + data[at]
    const end = start + data.readUInt32LE(at + 4)
    readRecords(data.subarray(start, end), found)
    at = end + 2
  }
  const { points, name, turns, times } = found
  return { points, name, turns, time: times.at(-1) > times[0] ? (times.at(-1) - times[0]) * 1000 : null }
}

function readRecords (data, found) {
  const kinds = new Map()
  let at = 0
  while (at < data.length) {
    const head = data[at++]
    const squeezed = head & 0x80 // its time is in the header
    const id = squeezed ? (head >> 5) & 3 : head & 15
    if (!squeezed && head & 0x40) {
      if (at + 5 > data.length) return
      const big = data[at + 1] === 1
      const kind = { big, message: big ? data.readUInt16BE(at + 2) : data.readUInt16LE(at + 2), fields: [], size: 0 }
      const listed = data[at + 4]
      at += 5
      const list = (n, ours) => { for (let i = 0; i < n && at + 3 <= data.length; i++, at += 3) { if (ours) kind.fields.push({ field: data[at], at: kind.size, size: data[at + 1] }); kind.size += data[at + 1] } }
      list(listed, true)
      if (head & 0x20) list(data[at++], false) // (a developer's own)
      kinds.set(id, kind)
      continue
    }
    const kind = kinds.get(id)
    if (!kind || at + kind.size > data.length) return
    take(data.subarray(at, at + kind.size), kind, found)
    at += kind.size
  }
}

function take (data, { big, message, fields }, found) {
  if (![RECORD, COURSE, COURSE_POINT].includes(message)) return
  const of = (field, size) => { const f = fields.find((x) => x.field === field && (!size || x.size === size)); return f ? data.subarray(f.at, f.at + f.size) : null }
  const int32 = (field) => { const b = of(field, 4); return b ? b[big ? 'readInt32BE' : 'readInt32LE'](0) : null }
  const words = (field) => { const b = of(field); if (!b) return ''; const end = b.indexOf(0); return b.toString('utf8', 0, end < 0 ? b.length : end).trim() }
  const place = (lat, lon) => (lat == null || lon == null || lat === NONE || lon === NONE ? null : [lon * DEGREES, lat * DEGREES])
  if (message === COURSE) { found.name ||= words(5); return }
  if (message === COURSE_POINT) {
    const point = place(int32(2), int32(3))
    if (point) found.turns.push({ name: words(6), point })
    return
  }
  const point = place(int32(0), int32(1))
  if (!point) return
  // Height, in fifths of a metre from 500 m under the sea.
  const fine = of(78, 4)?.[big ? 'readUInt32BE' : 'readUInt32LE'](0)
  const plain = of(2, 2)?.[big ? 'readUInt16BE' : 'readUInt16LE'](0)
  const height = fine != null && fine !== 0xffffffff ? fine : plain != null && plain !== 0xffff ? plain : null
  if (height != null) point.push(Math.round((height / 5 - 500) * 10) / 10)
  found.points.push(point)
  const time = of(TIME, 4)?.[big ? 'readUInt32BE' : 'readUInt32LE'](0)
  if (time) found.times.push(time)
}
