// A finished song as a small file (Mediabunny over the browser's encoders).

import { Output, BufferTarget, Mp4OutputFormat, OggOutputFormat, AudioBufferSource, Quality, canEncodeAudio } from 'mediabunny'

export async function encodeSound (sound, format) {
  const [Format, codec] = format === 'ogg' ? [OggOutputFormat, 'opus'] : [Mp4OutputFormat, (await canEncodeAudio('aac')) ? 'aac' : 'opus']
  const output = new Output({ format: new Format(), target: new BufferTarget() })
  const track = new AudioBufferSource({ codec, quality: new Quality({ bitrate: format === 'ogg' ? 160e3 : 256e3 }) })
  output.addAudioTrack(track)
  await output.start()
  await track.add(sound)
  await output.finalize()
  return new Uint8Array(output.target.buffer)
}
