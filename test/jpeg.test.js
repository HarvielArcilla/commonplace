import { test } from 'node:test'
import assert from 'node:assert/strict'
import { jpegLike } from '../apps/desktop/src/jpeg.js'

test('an edited photo keeps what the camera wrote, and is the right way up', () => {
  // Little-endian TIFF: one entry (orientation 6), then a second directory.
  const tiff = Buffer.from('49492a0008000000' + '0100' + '120103000100000006000000' + '1a000000', 'hex')
  const body = Buffer.concat([Buffer.from('Exif\0\0', 'latin1'), tiff])
  const size = Buffer.alloc(2)
  size.writeUInt16BE(body.length + 2)
  const original = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe1]), size, body, Buffer.from([0xff, 0xda, 0, 2, 1, 2, 3])])
  const fresh = Buffer.from([0xff, 0xd8, 0xff, 0xda, 0, 2, 9, 9])
  const out = jpegLike(original, fresh)
  const at = out.indexOf('Exif')
  assert.equal(out.readUInt16LE(at + 6 + 8 + 2 + 8), 1)
  assert.equal(out.readUInt32LE(at + 6 + 8 + 2 + 12), 0)
  assert.deepEqual([...out.subarray(-6)], [...fresh.subarray(2)])
  assert.equal(jpegLike(Buffer.from('png?'), fresh), fresh)
})
