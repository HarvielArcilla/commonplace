// Text files as they're written: their encoding, their byte order mark and
// how their lines end, so a file saved back keeps its own (a Windows file
// stays one, and nothing is changed by only being opened).

import { diffArrays } from 'diff'

// Windows-1252, for older files that aren't Unicode: what the bytes 80 to
// 9F are (the rest are their own numbers).
const HIGH = [0x20AC, 0x81, 0x201A, 0x0192, 0x201E, 0x2026, 0x2020, 0x2021, 0x02C6, 0x2030, 0x0160, 0x2039, 0x0152, 0x8D, 0x017D, 0x8F, 0x90, 0x2018, 0x2019, 0x201C, 0x201D, 0x2022, 0x2013, 0x2014, 0x02DC, 0x2122, 0x0161, 0x203A, 0x0153, 0x9D, 0x017E, 0x0178]
const BYTE = new Map(HIGH.map((c, i) => [c, 0x80 + i]))

// { text, like }: the words with plain line ends, and what the file is
// like (for encodeFile).
export function decodeFile (bytes) {
  const b = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  let encoding = 'utf-8'
  let bom = 0
  if (b[0] === 0xff && b[1] === 0xfe) { encoding = 'utf-16le'; bom = 2 } else if (b[0] === 0xfe && b[1] === 0xff) { encoding = 'utf-16be'; bom = 2 } else if (b[0] === 0xef && b[1] === 0xbb && b[2] === 0xbf) bom = 3
  let raw
  try { raw = new TextDecoder(encoding, { fatal: encoding === 'utf-8', ignoreBOM: true }).decode(b.subarray(bom)) } catch {
    encoding = 'windows-1252'
    raw = Array.from(b, (x) => String.fromCharCode(x >= 0x80 && x < 0xa0 ? HIGH[x - 0x80] : x)).join('')
  }
  const text = raw.replace(/\r\n?/g, '\n')
  return { text, like: { encoding, bom: bom > 0, raw, text } }
}

// Text as the file `like` was: its encoding and its line ends, each line
// that didn't change keeping the one it had.
export function encodeFile (text, like) {
  const { encoding, bom } = like
  const out = withEnds(text, like)
  if (encoding === 'windows-1252') {
    const bytes = []
    for (const ch of out) {
      const c = ch.codePointAt(0)
      if (BYTE.has(c)) bytes.push(BYTE.get(c)); else if (c < 0x80 || (c >= 0xa0 && c <= 0xff)) bytes.push(c)
      else return Buffer.from(out, 'utf8') // (something it can't say: Unicode from now on)
    }
    return Buffer.from(bytes)
  }
  if (encoding === 'utf-8') return Buffer.from((bom ? '\uFEFF' : '') + out, 'utf8')
  const le = Buffer.from('\uFEFF' + out, 'utf16le')
  return encoding === 'utf-16be' ? le.swap16() : le
}

function withEnds (text, { raw }) {
  const ends = raw.match(/\r\n|\r|\n/g) || []
  const kinds = new Set(ends)
  if (!ends.length || (kinds.size === 1 && kinds.has('\n'))) return text
  if (kinds.size === 1) return text.replace(/\n/g, ends[0])
  // Mixed: line by line.
  const count = (e) => ends.filter((x) => x === e).length
  const usual = ['\n', '\r\n', '\r'].sort((a, b) => count(b) - count(a))[0]
  const was = raw.split(/\r\n|\r|\n/)
  const now = text.split('\n')
  let out = ''
  let i = 0
  let n = 0
  for (const p of diffArrays(was, now)) {
    if (p.removed) { i += p.count; continue }
    for (let k = 0; k < p.count; k++, n++) { out += now[n] + (n < now.length - 1 ? (p.added ? usual : ends[i] ?? usual) : ''); if (!p.added) i++ }
  }
  return out
}
