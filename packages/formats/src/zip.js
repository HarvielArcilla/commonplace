// Opening a zip (most file kinds are one inside) that may be damaged, or
// made to do harm: each part is unpacked to no more than it says it is, all
// of them together to no more than `max`, and what goes wrong is said in
// words. Throws what JSZip does if it isn't a zip at all.

import { $t } from '@commonplace/words'
import JSZip from 'jszip'

// (said: already in words, to be passed on as it is.)
const inWords = (message) => Object.assign(new Error(message), { said: true })
const damaged = () => inWords($t('Part of this file is damaged, so it can’t be opened.'))

export async function openZip (bytes, { max = Infinity, tooBig = $t('This file is too large to open here.') } = {}) {
  const zip = await JSZip.loadAsync(bytes)
  const parts = Object.values(zip.files).filter((f) => !f.dir)
  if (parts.reduce((n, f) => n + (f._data?.uncompressedSize || 0), 0) > max) throw inWords(tooBig)
  for (const f of parts) {
    const says = f._data?.uncompressedSize ?? 0
    f.async = async (type) => {
      const got = await unpack(f, says)
      return type === 'string' || type === 'text' ? got.toString('utf8') : type === 'uint8array' ? new Uint8Array(got.buffer, got.byteOffset, got.length) : type === 'arraybuffer' ? got.buffer.slice(got.byteOffset, got.byteOffset + got.length) : type === 'base64' ? got.toString('base64') : got
    }
  }
  return zip
}

const unpack = (f, says) => new Promise((resolve, reject) => {
  const out = []
  let n = 0
  const from = f.internalStream('uint8array')
  from.on('data', (piece) => {
    n += piece.length
    if (n > says) { from.pause(); reject(damaged()) } else out.push(piece)
  })
  from.on('error', () => reject(damaged()))
  from.on('end', () => resolve(Buffer.concat(out)))
  from.resume()
})
