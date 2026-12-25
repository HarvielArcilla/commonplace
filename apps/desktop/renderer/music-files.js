// The recordings, samples and SoundFonts a song uses: read once, kept as
// sound, with their shape for the timeline.

import { $t } from '@commonplace/words'
import { readAiff } from '@commonplace/music/wav'
import { readSoundFont } from '@commonplace/music/sf2'

const PEAKS = 200 // a second, on the timeline

let worker = null
const asked = new Map()
let next = 1
// Asks the worker (music-worker.js) for something.
export function work (what, task, moved = []) {
  if (!worker) {
    worker = new Worker('./dist/music-worker.bundle.js', { type: 'module' })
    worker.onmessage = ({ data }) => { const [yes, no] = asked.get(data.id); asked.delete(data.id); data.error ? no(new Error(data.error)) : yes(data.result) }
    worker.onerror = (e) => { for (const [, no] of asked.values()) no(new Error(e.message || $t('Analysis failed.'))); asked.clear(); worker = null }
  }
  return new Promise((resolve, reject) => { const id = next++; asked.set(id, [resolve, reject]); worker.postMessage({ id, what, ...task }, moved) })
}

export const channelsOf = (b) => Array.from({ length: b.numberOfChannels }, (_, c) => b.getChannelData(c))
export function bufferOf (ctx, channels, rate) {
  const b = ctx.createBuffer(channels.length, Math.max(1, channels[0].length), rate)
  channels.forEach((x, c) => b.copyToChannel(x, c))
  return b
}

function peaksOf (buffer) {
  const x = buffer.getChannelData(0)
  const y = buffer.numberOfChannels > 1 ? buffer.getChannelData(1) : x
  const step = buffer.sampleRate / PEAKS
  const out = new Float32Array(Math.ceil(x.length / step))
  for (let i = 0; i < out.length; i++) {
    let top = 0
    for (let j = Math.floor(i * step), to = Math.min(x.length, (i + 1) * step); j < to; j++) { const v = Math.max(Math.abs(x[j]), Math.abs(y[j])); if (v > top) top = v }
    out[i] = top
  }
  return out
}

// url(source): its address, or null when it isn't on this computer.
// changed(): something asked for is here now.
export function createFiles ({ ctx, url, changed }) {
  const files = new Map() // source -> { state, buffer, peaks, font }
  const shaped = new Map() // a clip's speed, pitch and part -> its sound
  let gone = false

  async function load (source, f) {
    try {
      const src = await url(source)
      if (!src) { f.state = 'away'; return }
      const res = await fetch(src)
      if (!res.ok) throw new Error($t('The file couldn’t be read.'))
      const bytes = new Uint8Array(await res.arrayBuffer())
      const head = String.fromCharCode(...bytes.subarray(0, 12))
      if (head.startsWith('RIFF') && head.endsWith('sfbk')) f.font = readSoundFont(bytes)
      else {
        const aiff = readAiff(bytes)
        f.buffer = aiff ? bufferOf(ctx, aiff.channels.slice(0, 2), aiff.rate) : await ctx.decodeAudioData(bytes.buffer)
        f.peaks = peaksOf(f.buffer)
      }
      f.state = 'here'
    } catch { f.state = 'broken' } finally { if (!gone) changed() }
  }
  const file = (source) => {
    if (!files.has(source)) { const f = { state: 'coming' }; files.set(source, f); f.loaded = load(source, f) }
    return files.get(source)
  }

  // A SoundFont's preset, or one recording for every key.
  function zones (t) {
    if (t.sound?.how !== 'file' || !t.source) return null
    const f = file(t.source)
    if (f.state !== 'here') return null
    if (!f.font) return (f.whole ||= { zones: [{ whole: true, buffer: f.buffer, keys: [0, 127], velocities: [0, 127], perKey: 100, cents: 0, gain: 1 }] })
    f.sets ||= new Map()
    if (!f.sets.has(t.preset)) {
      const buffers = new Map()
      f.sets.set(t.preset, { zones: f.font.zones(t.preset).map((z) => {
        if (!buffers.has(z.sample)) buffers.set(z.sample, bufferOf(ctx, [z.sample.data], Math.max(3000, Math.min(192000, z.sample.rate))))
        return { ...z, buffer: buffers.get(z.sample), loop: z.loop && z.loop.map((n) => n / z.sample.rate) }
      }) })
    }
    return f.sets.get(t.preset)
  }

  // What a clip plays, and where in it it starts: { sound, from (seconds) }.
  function buffer (clip) {
    const f = file(clip.source)
    if (f.state !== 'here' || !f.buffer) return null
    if (clip.speed === 1 && !clip.pitch && !clip.backwards) return { sound: f.buffer, from: clip.in / 1e6 }
    const key = `${clip.source}|${clip.speed.toFixed(4)}|${clip.pitch}|${clip.backwards}`
    const made = shaped.get(key)
    if (made) {
      if (!made.sound) return null
      const whole = f.buffer.duration
      return { sound: made.sound, from: (clip.backwards ? whole - clip.out / 1e6 : clip.in / 1e6) / clip.speed }
    }
    const m = { sound: null }
    shaped.set(key, m)
    while (shaped.size > 24) shaped.delete(shaped.keys().next().value)
    m.ready = work('reshape', { channels: channelsOf(f.buffer), rate: f.buffer.sampleRate, speed: clip.speed, semitones: clip.pitch, backwards: clip.backwards })
      .then((channels) => { if (!gone) { m.sound = bufferOf(ctx, channels, f.buffer.sampleRate); changed() } }).catch(() => shaped.delete(key))
    return null
  }

  return {
    file,
    zones,
    buffer,
    PEAKS,
    // Everything a song needs, read and worked out. Throws, naming it, when
    // something isn't here.
    async ready (song) {
      for (const t of song.tracks) {
        const all = [...(t.sound?.how === 'file' && t.source ? [[t.source, t.name]] : []), ...t.clips.filter((c) => c.source && !c.mute).map((c) => [c.source, c.name || t.name])]
        for (const [source, name] of all) {
          const f = file(source)
          await f.loaded
          if (f.state !== 'here') throw new Error(f.state === 'away' ? $t('“{name}” isn’t on this computer yet, so the song can’t be exported.', { name }) : $t('“{name}” can’t be read.', { name }))
        }
        for (const c of t.clips) if (c.source && !c.mute && !buffer(c)) await Promise.all([...shaped.values()].map((m) => m.ready))
      }
    },
    // Files that weren't on this computer may be now.
    lookAgain () { for (const [source, f] of files) if (f.state === 'away') { files.delete(source); file(source) } },
    destroy () { gone = true; files.clear(); shaped.clear() }
  }
}
