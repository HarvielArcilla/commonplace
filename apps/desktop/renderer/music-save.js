// A finished song as a small file (Mediabunny over the browser's encoders).

import { Output, BufferTarget, Mp4OutputFormat, OggOutputFormat, AudioBufferSource, Quality, canEncodeAudio } from 'mediabunny'

// flows: it can be played while it's still arriving (web-media.js).
export async function encodeSound (sound, format, { flows = false } = {}) {
  const codec = format !== 'ogg' && (await canEncodeAudio('aac')) ? 'aac' : 'opus'
  const output = new Output({ format: format === 'ogg' ? new OggOutputFormat() : new Mp4OutputFormat(flows ? { fastStart: 'fragmented' } : {}), target: new BufferTarget() })
  const track = new AudioBufferSource({ codec, quality: new Quality({ bitrate: format === 'ogg' ? 160e3 : 256e3 }) })
  output.addAudioTrack(track)
  await output.start()
  await track.add(sound)
  await output.finalize()
  return new Uint8Array(output.target.buffer)
}
