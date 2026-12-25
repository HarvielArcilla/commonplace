// The slow parts of working with recordings, off the window's own thread:
// changing their speed and pitch, their shape on the timeline, their tempo,
// how loud a mix is, and writing .wav files.

import { reshape, tempoOf } from '@commonplace/music/stretch'
import { writeWav, loudnessOf } from '@commonplace/music/wav'

const DO = {
  reshape: ({ channels, rate, ...how }) => reshape(channels, rate, how).map((x) => (x.byteOffset || x.length * 4 !== x.buffer.byteLength ? x.slice() : x)),
  tempo: ({ channels, rate }) => tempoOf(channels[0], rate),
  loudness: ({ channels, rate }) => loudnessOf(channels, rate),
  wav: ({ channels, rate, bits }) => writeWav(channels, rate, bits)
}

self.onmessage = ({ data: { id, what, ...task } }) => {
  try {
    const result = DO[what](task)
    const moved = [result].flat().map((x) => x?.buffer).filter((b) => b instanceof ArrayBuffer)
    self.postMessage({ id, result }, [...new Set(moved)])
  } catch (err) { self.postMessage({ id, error: err.message }) }
}
