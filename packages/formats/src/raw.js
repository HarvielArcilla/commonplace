// Camera RAW files (.cr2, .cr3, .nef, .arw, .dng, .raf and the rest) keep
// a finished JPEG inside: what the camera's own screen shows. This finds
// the largest one, and which way up the picture goes. (What the
// sensor measured is developed by the window: raw.js there.)

// The JPEG that starts at `i`: where it ends and how big its picture is,
// or null when it isn't one a browser can show (a raw file's sensor data
// can be a lossless JPEG, which it can't).
function jpegAt (b, i) {
  let p = i + 2
  let size = null
  while (p + 4 <= b.length) {
    if (b[p] !== 0xff) return null
    const m = b[p + 1]
    if (m === 0xff) { p++; continue }
    if (m === 0xd9) return null
    const len = b.readUInt16BE(p + 2)
    if (len < 2) return null
    if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) {
      if (m > 0xc2 || b[p + 4] !== 8 || p + 9 > b.length) return null // (lossless, or not 8-bit)
      size = { height: b.readUInt16BE(p + 5), width: b.readUInt16BE(p + 7) }
    }
    p += 2 + len
    if (m === 0xda) break
  }
  if (!size?.width || !size.height) return null
  // The picture's data: up to the end marker, passing restarts, stuffed
  // bytes and (in a progressive one) further scans.
  for (;;) {
    p = b.indexOf(0xff, p)
    if (p < 0 || p + 1 >= b.length) return null
    const m = b[p + 1]
    if (m === 0xd9) return { start: i, end: p + 2, ...size }
    if (m === 0 || m === 0xff || (m >= 0xd0 && m <= 0xd7)) { p += m === 0xff ? 1 : 2; continue }
    if (p + 4 > b.length) return null
    p += 2 + b.readUInt16BE(p + 2)
  }
}

// EXIF orientation (1-8) from the file's first TIFF directory.
export function orientationOf (b) {
  let at = 0
  let little = b.toString('latin1', 0, 2) === 'II'
  if (!little && b.toString('latin1', 0, 2) !== 'MM') {
    // (.cr3 and .raf aren't TIFFs, but hold one.)
    at = b.subarray(0, 1 << 20).findIndex((_, i, a) => (a[i] === 0x49 && a[i + 1] === 0x49 && a[i + 2] === 0x2a && a[i + 3] === 0) || (a[i] === 0x4d && a[i + 1] === 0x4d && a[i + 2] === 0 && a[i + 3] === 0x2a))
    if (at < 0) return 1
    little = b[at] === 0x49
  }
  const u16 = (o) => (o + 2 <= b.length ? (little ? b.readUInt16LE(o) : b.readUInt16BE(o)) : 0)
  const u32 = (o) => (o + 4 <= b.length ? (little ? b.readUInt32LE(o) : b.readUInt32BE(o)) : 0)
  const dir = at + u32(at + 4)
  const n = u16(dir)
  for (let i = 0; i < Math.min(n, 200); i++) {
    const e = dir + 2 + i * 12
    if (u16(e) === 0x0112) { const v = u16(e + 8); return v >= 1 && v <= 8 ? v : 1 }
  }
  return 1
}

// -> { jpeg: Buffer, width, height, orientation } or null.
export function rawPreview (bytes) {
  const b = Buffer.isBuffer(bytes) ? bytes : Buffer.from(bytes)
  let best = null
  for (let i = b.indexOf('\xff\xd8\xff', 0, 'latin1'); i >= 0; i = b.indexOf('\xff\xd8\xff', i, 'latin1')) {
    const j = jpegAt(b, i)
    if (j && (!best || j.width * j.height > best.width * best.height)) best = j
    i = j ? j.end : i + 3
  }
  return best ? { jpeg: b.subarray(best.start, best.end), width: best.width, height: best.height, orientation: orientationOf(b) } : null
}
