// A video, recording or song as one a browser can play while it's still
// arriving (weblink/page/media.js): MP4 in short pieces, or MP3 as it is.
// What browsers already play goes in untouched; anything else, or bigger than
// a link should carry, is encoded. Made once, and kept with the other lighter
// copies (src/light-copies.js). What a file says about itself (where a phone
// filmed it, say) is left out.

import { $t } from '@commonplace/words'
import * as Y from 'yjs'
import { Conversion, Mp3OutputFormat, Mp4OutputFormat, Output, Quality, StreamTarget } from 'mediabunny'
import { isEdited } from '@commonplace/video/model'
import { STROKES } from '@commonplace/photos/layers'
import { choose, durationOf, make, openMedia, plan } from './video-media.js'
import { cp } from './state.js'

const LONG = 1280 // the longer side of one that's encoded
const PLAIN = { pixels: 1920 * 1088, bits: 8e6 } // the most that goes as it is
const BITS = 4e6
const MOST = 450e6 // bytes: a long video is encoded to fit
const SOUND_BITS = 160e3

const hashOf = async (text) => Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))), (b) => b.toString(16).padStart(2, '0')).join('')
const inPieces = () => new Mp4OutputFormat({ fastStart: 'fragmented' })
const bitsFor = (seconds) => Math.max(4e5, Math.min(BITS, (MOST * 8) / Math.max(1, seconds) - SOUND_BITS))
const smaller = ({ width, height }) => { const k = Math.min(1, LONG / Math.max(width, height)); return { width: Math.round((width * k) / 2) * 2, height: Math.round((height * k) / 2) * 2 } }

// f: the file. tell(0..1). Resolves to { id (of the copy), media: { mime,
// seconds, size, sound, flows, version } }.
export async function mediaOf (f, tell) {
  if (f.kind === 'music') return kept(await songOf(f, tell), true)
  const src = (await cp.previewFile(f.docId))?.src
  if (!src) throw new Error($t('This file isn’t on this computer yet.'))
  if (f.thumb.kind === 'audio') return kept({ key: `web|${src}`, make: (write) => convert(src, write, tell) }, true)
  const ydoc = new Y.Doc()
  try {
    Y.applyUpdate(ydoc, (await cp.docShown(f.docId)).state)
    if (!isEdited(ydoc)) return await kept({ key: `web|${src}`, make: (write) => convert(src, write, tell) })
    // (Only what's to do with the video: a comment doesn't make it again.)
    const duration = await durationOf(src)
    const url = async (source) => (source ? (await cp.previewFile(source))?.src || null : src)
    const edits = [...ydoc.share.keys()].filter((k) => /^video\.|\//.test(k)).sort().map((k) => [k, (k.startsWith(STROKES) ? ydoc.getArray(k) : ydoc.getMap(k)).toJSON()])
    return await kept({
      key: `web|${src}|${await hashOf(JSON.stringify(edits))}`,
      async make (write) {
        const p = await plan({ ydoc, duration, url })
        try {
          await make({ ...p, format: inPieces(), size: smaller(p.size), bits: Math.min(p.bits, bitsFor(p.all.length / 1e6)) }, { write, tell })
        } finally { p.close() }
      }
    })
  } finally { ydoc.destroy() }
}

// The copy by this key, made if it isn't there yet.
async function kept ({ key, make }, sound = false) {
  let src = await cp.lightFind(key)
  if (!src) {
    const id = await cp.lightBegin(key, 0)
    try { await make((at, bytes) => cp.lightWrite(id, at, bytes)) } catch (err) { cp.lightCancel(id).catch(() => {}); throw err }
    src = await cp.lightFinish(id)
  }
  const input = openMedia(src)
  try {
    const size = Number((await fetch(src, { headers: { Range: 'bytes=0-0' } })).headers.get('content-range').split('/')[1])
    return { id: src.split('/').pop(), media: { mime: await input.getMimeType(), seconds: await input.computeDuration(), size, sound: sound || !(await input.getPrimaryVideoTrack()), flows: true, version: (await hashOf(key)).slice(0, 20) } }
  } finally { input.dispose() }
}

async function convert (src, write, tell) {
  const input = openMedia(src)
  try {
    const [video, audio] = [await input.getPrimaryVideoTrack(), await input.getPrimaryAudioTrack()]
    const seconds = await input.computeDuration()
    const codec = audio && await audio.getCodec()
    const mp3 = !video && codec === 'mp3'
    const encoder = await choose('mp4', { width: 640, height: 360 })
    let picture = {}
    if (video) {
      const size = { width: await video.getDisplayWidth(), height: await video.getDisplayHeight() }
      const { averageBitrate } = await video.computePacketStats(300)
      const asItIs = ['avc', 'vp9', 'av1'].includes(await video.getCodec()) && size.width * size.height <= PLAIN.pixels && averageBitrate <= Math.min(PLAIN.bits, (MOST * 8) / seconds)
      if (!asItIs) picture = { ...smaller(size), fit: 'fill', codec: encoder.video, quality: new Quality({ bitrate: bitsFor(seconds) }), keyFrameInterval: 2, forceTranscode: true }
    }
    const sound = !audio ? { discard: true } : mp3 || ['aac', 'opus'].includes(codec) ? {} : { codec: encoder.audio, quality: new Quality({ bitrate: SOUND_BITS }), forceTranscode: true }
    const output = new Output({ format: mp3 ? new Mp3OutputFormat() : inPieces(), target: new StreamTarget(new WritableStream({ write: (c) => write(c.position, c.data) }), { chunked: true, chunkSize: 4 * 1024 * 1024 }) })
    const work = await Conversion.init({ input, output, tracks: 'primary', showWarnings: false, tags: {}, copy: { shiftTolerance: Infinity }, video: picture, audio: sound })
    if (!work.isValid) throw new Error($t('This computer can’t prepare this file for browsers.'))
    work.onProgress = tell
    await work.execute()
  } finally { input.dispose() }
}

async function songOf (f, tell) {
  const [{ readSong }, { createFiles }, { render }, { encodeSound }] = await Promise.all([import('@commonplace/music/model'), import('./music-files.js'), import('./music-engine.js'), import('./music-save.js')])
  const ydoc = new Y.Doc()
  Y.applyUpdate(ydoc, (await cp.docShown(f.docId)).state)
  const song = readSong(ydoc)
  ydoc.destroy()
  if (!song.end) throw new Error($t('This song is empty.'))
  return {
    key: `web|${f.docId}|${await hashOf(JSON.stringify(song))}`,
    async make (write) {
      const files = createFiles({ ctx: new OfflineAudioContext(2, 1, 48000), url: async (source) => (await cp.previewFile(source))?.src || null, changed: () => {} })
      try {
        await files.ready(song)
        await write(0, await encodeSound(await render(song, files, { tell }), 'm4a', { flows: true }))
      } finally { files.destroy() }
    }
  }
}
