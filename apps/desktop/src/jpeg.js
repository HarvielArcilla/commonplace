// What a camera wrote in a picture besides the picture (when, where, with
// what), carried over to an edited one.

// fresh: the edited picture's bytes; original: the file it was made from.
// Returns fresh with the original's Exif, if both are JPEGs. (It's already
// the right way up, so the Exif no longer says to turn it.)
export function jpegLike (original, fresh) {
  const jpeg = (b) => b.length > 4 && b[0] === 0xff && b[1] === 0xd8
  if (!jpeg(original) || !jpeg(fresh)) return fresh
  const exif = segment(original)
  if (!exif) return fresh
  const out = Buffer.from(exif)
  upright(out.subarray(10))
  // (Its own small picture would be of the original: left out of reach.)
  return Buffer.concat([fresh.subarray(0, 2), out, fresh.subarray(2)])
}

function segment (b) {
  let at = 2
  while (at + 4 < b.length && b[at] === 0xff) {
    const kind = b[at + 1]
    if (kind === 0xda) return null
    const size = b.readUInt16BE(at + 2)
    if (kind === 0xe1 && b.toString('latin1', at + 4, at + 10) === 'Exif\0\0') return b.subarray(at, at + 2 + size)
    at += 2 + size
  }
  return null
}

// The TIFF inside: orientation 1, and no second directory (the thumbnail).
function upright (t) {
  if (t.length < 14) return
  const le = t.toString('latin1', 0, 2) === 'II'
  const u16 = (o) => (le ? t.readUInt16LE(o) : t.readUInt16BE(o))
  const u32 = (o) => (le ? t.readUInt32LE(o) : t.readUInt32BE(o))
  const dir = u32(4)
  if (dir + 2 > t.length) return
  const n = u16(dir)
  if (dir + 2 + n * 12 + 4 > t.length) return
  for (let i = 0; i < n; i++) {
    const at = dir + 2 + i * 12
    if (u16(at) === 0x0112) { if (le) t.writeUInt16LE(1, at + 8); else t.writeUInt16BE(1, at + 8) }
  }
  t.writeUInt32LE(0, dir + 2 + n * 12)
}
