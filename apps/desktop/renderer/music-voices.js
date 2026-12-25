// commonMusic's instruments, made of the browser's own oscillators, filters
// and buffers, so they sound the same live and in a finished file. One set
// for each track: play(note) for a note whose end is known, press(pitch) for
// one being held, set(params) while a knob is turned.

import { hertz, drumOf } from '@commonplace/music/theory'
import { cutoffHz } from '@commonplace/music/sounds'

const MOST = 40 // voices at once on a track; the oldest makes way
const db = (x) => 10 ** (x / 20)

export function createVoices (ctx, out, how, params, sampler = null) {
  const make = MAKERS[how]
  const s = { ctx, out, p: params, last: null, shared: null, playing: new Set(), sampler }
  s.shared = SHARED[how]?.(s) || null
  const begin = (at, pitch, velocity, length) => {
    const hard = 1 - (s.p.touch ?? 0.7) * (1 - velocity)
    const voice = make(s, Math.max(at, ctx.currentTime), pitch, hard * hard, length)
    if (!voice) return null
    if (s.playing.size >= MOST) { const [oldest] = s.playing; oldest.end(at, 0.01) }
    s.playing.add(voice)
    voice.source.onended = () => { s.playing.delete(voice); voice.out.disconnect() }
    return voice
  }
  return {
    play: ({ at, length, pitch, velocity }) => { const v = begin(at, pitch, velocity, length); if (v && how !== 'drums') v.end(at + length) },
    press (pitch, velocity = 0.8) { const v = begin(ctx.currentTime + 0.003, pitch, velocity, 30); return () => { if (v && how !== 'drums') v.end(ctx.currentTime) } },
    set (next) { s.p = next; s.shared?.set?.(next) },
    use (next) { s.sampler = next },
    quiet (at = ctx.currentTime) { for (const v of s.playing) v.end(at, 0.012) },
    close () { this.quiet(); s.shared?.stop?.() }
  }
}

// ---- how loud over a note -------------------------------------------------------------------------

// A gain that rises, falls to where it stays, and ends when told.
function envelope (ctx, at, peak, { attack, decay, sustain, release }) {
  const g = ctx.createGain()
  g.gain.setValueAtTime(0, at)
  g.gain.linearRampToValueAtTime(peak, at + attack)
  g.gain.setTargetAtTime(peak * sustain, at + attack, decay / 3)
  return {
    node: g,
    // When it's silent again.
    end (when, quick) {
      const [t, r] = [Math.max(when, at + 0.002), quick || release]
      g.gain.cancelAndHoldAtTime(t)
      g.gain.setTargetAtTime(0, t, r / 4)
      return t + r * 1.6
    }
  }
}

const noises = new WeakMap()
function noise (ctx) {
  if (!noises.has(ctx)) {
    const b = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate)
    const x = b.getChannelData(0)
    let seed = 1
    for (let i = 0; i < x.length; i++) { seed = (seed * 16807) % 2147483647; x[i] = seed / 1073741823.5 - 1 }
    noises.set(ctx, b)
  }
  return noises.get(ctx)
}

const source = (ctx, node, voice, at) => { node.start(at); voice.push(node); return node }
const voiceOf = (list, first, out, env) => ({
  source: first,
  out,
  end (at, quick) { const done = env.end(at, quick); for (const n of list) try { n.stop(done) } catch {} }
})

// ---- the synthesizer ---------------------------------------------------------------------------------

function synth (s, at, pitch, level) {
  const { ctx, p } = s
  const hz = hertz(pitch) * 2 ** (p.tune / 1200)
  const list = []
  const mix = ctx.createGain()
  const n = Math.round(p.voices)
  const glide = p.glide > 0 && s.last && s.last !== hz ? s.last : null
  s.last = hz
  const osc = (type, freq, cents, gain, pan) => {
    const o = ctx.createOscillator()
    o.type = type
    if (glide) { o.frequency.setValueAtTime((glide * freq) / hz, at); o.frequency.exponentialRampToValueAtTime(freq, at + p.glide) } else o.frequency.value = freq
    o.detune.value = cents
    if (p.lfoTo === 'pitch') s.shared.pitch.connect(o.detune)
    const g = ctx.createGain()
    g.gain.value = gain
    o.connect(g)
    if (pan) { const w = ctx.createStereoPanner(); w.pan.value = pan; g.connect(w).connect(mix) } else g.connect(mix)
    return source(ctx, o, list, at)
  }
  const each = 0.5 / Math.sqrt(n)
  for (let i = 0; i < n; i++) {
    const side = n > 1 ? (i / (n - 1)) * 2 - 1 : 0
    osc(p.wave, hz, side * p.spread, each * (1 - p.blend * 0.5) * WAVE[p.wave], side * 0.6)
    if (p.blend > 0.01) osc(p.wave2, hz * 2 ** (p.up2 / 12), -side * p.spread, each * p.blend * WAVE[p.wave2], -side * 0.6)
  }
  if (p.sub > 0.01) osc('sine', hz / 2, 0, p.sub * 0.6, 0)
  if (p.noise > 0.01) { const w = ctx.createBufferSource(); w.buffer = noise(ctx); w.loop = true; const g = ctx.createGain(); g.gain.value = p.noise * 0.4; w.connect(g).connect(mix); source(ctx, w, list, at) }

  const filter = ctx.createBiquadFilter()
  filter.type = 'lowpass'
  filter.frequency.value = Math.min(ctx.sampleRate / 2.2, cutoffHz(p.cutoff) * 2 ** ((pitch - 60) / 36)) // (higher notes a little brighter)
  filter.Q.value = p.reso * 22
  s.shared.filters.connect(filter.detune)
  if (p.lfoTo === 'cutoff') s.shared.cutoff.connect(filter.detune)
  if (p.sweep) {
    filter.detune.setValueAtTime(0, at)
    filter.detune.linearRampToValueAtTime(p.sweep * 6000, at + p.fAttack)
    filter.detune.setTargetAtTime(0, at + p.fAttack, p.fDecay / 3)
  }
  const env = envelope(ctx, at, level, p)
  mix.connect(filter).connect(env.node)
  let last = env.node
  if (p.lfoTo === 'volume') { const g = ctx.createGain(); g.gain.value = 1 - p.lfoDepth / 2; s.shared.volume.connect(g.gain); last = last.connect(g) }
  last.connect(s.out)
  return voiceOf(list, list[0], last, env)
}
// (A square is far louder than a sine as high.)
const WAVE = { sawtooth: 0.7, square: 0.5, triangle: 1.1, sine: 1.2 }

// What all the voices on a track share: what moves them, and a filter curve.
function movement (s) {
  const { ctx } = s
  const lfo = ctx.createOscillator()
  const make = () => { const g = ctx.createGain(); lfo.connect(g); return g }
  const it = { pitch: make(), cutoff: make(), volume: make(), filters: ctx.createConstantSource() }
  it.filters.offset.value = 0
  it.set = (p) => {
    lfo.frequency.value = p.lfoRate || 1
    it.pitch.gain.value = (p.lfoDepth || 0) * 200
    it.cutoff.gain.value = (p.lfoDepth || 0) * 3600
    it.volume.gain.value = (p.lfoDepth || 0) / 2
  }
  it.stop = () => { lfo.stop(); it.filters.stop() }
  it.set(s.p)
  lfo.start()
  it.filters.start()
  return it
}

// ---- two sines, one bending the other --------------------------------------------------------------------

function fm (s, at, pitch, level) {
  const { ctx, p } = s
  const hz = hertz(pitch) * 2 ** (p.tune / 1200)
  const list = []
  const env = envelope(ctx, at, level * 0.55, { ...p, decay: p.decay * 2 ** ((60 - pitch) / 24) }) // (low notes ring longer)
  const pair = (ratio, depth, gain) => {
    const [carrier, bend, amount, g] = [ctx.createOscillator(), ctx.createOscillator(), ctx.createGain(), ctx.createGain()]
    carrier.frequency.value = hz
    bend.frequency.value = Math.min(ctx.sampleRate / 2.2, hz * ratio)
    const most = depth * hz * ratio * 6 * (0.4 + level * 0.6)
    amount.gain.setValueAtTime(most, at)
    amount.gain.setTargetAtTime(most * 0.12, at, p.bell / 3)
    g.gain.value = gain
    bend.connect(amount).connect(carrier.frequency)
    carrier.connect(g).connect(env.node)
    source(ctx, carrier, list, at)
    source(ctx, bend, list, at)
  }
  pair(p.ratio, p.depth, 1)
  if (p.second > 0.01) pair(p.ratio * 7, p.second * 0.05, p.second * 0.5)
  env.node.connect(s.out)
  return voiceOf(list, list[0], env.node, env)
}

// ---- a plucked string ----------------------------------------------------------------------------------------

// (Karplus and Strong's: a burst of noise going round a loop as long as the
// note's wave, a little duller each time. Made once for each note.)
const strings = new WeakMap()
function string (ctx, pitch, bright, ring) {
  if (!strings.has(ctx)) strings.set(ctx, new Map())
  const made = strings.get(ctx)
  const key = `${pitch}|${bright.toFixed(2)}|${ring.toFixed(1)}`
  if (made.has(key)) return made.get(key)
  if (made.size > 240) made.delete(made.keys().next().value)
  const rate = ctx.sampleRate
  const period = rate / hertz(pitch)
  const n = Math.floor(period - 0.5)
  const b = ctx.createBuffer(1, Math.round(rate * Math.min(8, ring * 1.4)), rate)
  const x = b.getChannelData(0)
  const line = new Float32Array(n)
  let seed = 7 + pitch
  let was = 0
  for (let i = 0; i < n; i++) { seed = (seed * 16807) % 2147483647; const w = seed / 1073741823.5 - 1; was += (0.15 + bright * 0.85) * (w - was); line[i] = was }
  const mean = line.reduce((a, v) => a + v, 0) / n
  for (let i = 0; i < n; i++) line[i] -= mean
  const keep = 0.001 ** (period / rate / ring)
  const mild = 0.5 + bright * 0.42
  // The loop is a whole number of samples; what's left over is a filter's.
  const over = period - n - (1 - mild)
  const c = (1 - over) / (1 + over)
  let [i, low, ax, ay] = [0, 0, 0, 0]
  let top = 0
  for (let k = 0; k < x.length; k++) {
    const v = line[i]
    x[k] = v
    if (Math.abs(v) > top) top = Math.abs(v)
    const y = keep * (mild * v + (1 - mild) * low)
    low = v
    ay = c * y + ax - c * ay
    ax = y
    line[i] = ay
    if (++i === n) i = 0
  }
  const k = 0.7 / (top || 1)
  const fade = Math.min(x.length, Math.round(rate * 0.05))
  for (let j = 0; j < x.length; j++) x[j] *= k * (j > x.length - fade ? (x.length - j) / fade : 1)
  made.set(key, b)
  return b
}
function pluck (s, at, pitch, level) {
  const { ctx, p } = s
  const node = ctx.createBufferSource()
  node.buffer = string(ctx, pitch, p.bright * (0.6 + 0.4 * level), p.ring)
  node.detune.value = p.tune
  const env = envelope(ctx, at, level, { attack: 0.001, decay: 1, sustain: 1, release: p.release })
  const body = ctx.createBiquadFilter()
  body.type = 'peaking'
  body.frequency.value = 190
  body.Q.value = 1.2
  body.gain.value = p.body * 12
  node.connect(body).connect(env.node).connect(s.out)
  node.start(at)
  return voiceOf([node], node, env.node, env)
}

// ---- drums ------------------------------------------------------------------------------------------------------

// Each drum of each kit is worked out once, sample by sample.
const KITS = {
  round: { kick: [52, 150, 0.032, 0.42], tone: 190, wires: 0.17, hat: 0.055, dirt: 0 },
  club: { kick: [48, 260, 0.022, 0.5], tone: 210, wires: 0.13, hat: 0.045, dirt: 0.25 },
  dust: { kick: [58, 120, 0.04, 0.3], tone: 170, wires: 0.2, hat: 0.04, dirt: 0.5 },
  box: { kick: [46, 90, 0.05, 0.8], tone: 180, wires: 0.12, hat: 0.05, dirt: 0 }
}
const TONES = [205.3, 304.4, 369.6, 522.7, 800, 540]
function drum (ctx, style, pitch, up, long, snap) {
  if (!strings.has(ctx)) strings.set(ctx, new Map())
  const made = strings.get(ctx)
  const key = `d|${style}|${pitch}|${up}|${long.toFixed(2)}|${snap.toFixed(2)}`
  if (made.has(key)) return made.get(key)
  const rate = ctx.sampleRate
  const kit = KITS[style] || KITS.round
  const k = 2 ** (up / 12)
  let seed = 99 + pitch
  const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 1073741823.5 - 1 }
  const fall = (t, len) => Math.exp((-t * 5) / (len * long))
  let phase = 0
  const sine = (hz) => { phase += (2 * Math.PI * hz) / rate; return Math.sin(phase) }
  let [h1, h2, l1] = [0, 0, 0]
  const high = (x, c) => { h1 += c * (x - h1); const y = x - h1; h2 += c * (y - h2); return y - h2 }
  const low = (x, c) => { l1 += c * (x - l1); return l1 }
  const metal = (t, base) => TONES.reduce((sum, f) => sum + (((t * f * base * k) % 1) < 0.5 ? 1 : -1), 0) / 6
  const blip = (hz, len, bend = 0, grit = 0) => [len * 1.4, (t) => (sine(hz * k * (1 + bend * Math.exp(-t * 40))) + grit * rnd()) * fall(t, len)]
  const [seconds, at] = ({
    36: () => { const [hz, from, speed, len] = kit.kick; return [len * 1.3, (t) => Math.tanh((sine(hz * k + from * k * Math.exp(-t / speed)) * fall(t, len) + (t < 0.004 ? rnd() * snap * 0.5 : 0)) * (1.1 + kit.dirt * 2))] },
    38: () => [0.4, (t) => (sine(kit.tone * k * (1 + 0.5 * Math.exp(-t * 60))) * fall(t, 0.14) * 0.6 + high(rnd(), 0.18) * fall(t, kit.wires * 1.6) * (0.5 + snap * 0.7))],
    37: () => [0.09, (t) => (sine(1700 * k) * 0.5 + metal(t, 3) * 0.4) * fall(t, 0.04)],
    39: () => [0.42, (t) => { const burst = t < 0.03 ? Math.exp(-((t % 0.011) * 260)) : Math.exp((-(t - 0.03) * 5) / (0.16 * long)); return high(low(rnd(), 0.35), 0.1) * burst * 2.4 }],
    42: () => [0.16, (t) => high(metal(t, 2) + rnd() * 0.5, 0.45) * fall(t, kit.hat) * 1.6],
    46: () => [0.7, (t) => high(metal(t, 2) + rnd() * 0.5, 0.45) * fall(t, 0.42) * 1.5],
    51: () => [1.8, (t) => (high(metal(t, 2.6), 0.5) * 0.6 + Math.sin(2 * Math.PI * 3200 * k * t) * 0.12 * Math.exp(-t * 12)) * fall(t, 1.4)],
    49: () => [2.4, (t) => high(metal(t, 1.7) * 0.6 + rnd() * 0.7, 0.3) * fall(t, 1.9)],
    41: () => blip(88, 0.5, 0.8, 0.03),
    45: () => blip(125, 0.42, 0.8, 0.03),
    48: () => blip(175, 0.36, 0.8, 0.03),
    56: () => [0.4, (t) => (((t * 562 * k) % 1 < 0.5 ? 1 : -1) + ((t * 845 * k) % 1 < 0.5 ? 1 : -1)) * 0.3 * fall(t, 0.22)],
    70: () => [0.14, (t) => high(rnd(), 0.4) * Math.min(1, t * 90) * fall(t, 0.07) * 1.3],
    54: () => [0.36, (t) => high(metal(t, 4) + rnd() * 0.3, 0.5) * fall(t, 0.2) * 1.3],
    62: () => blip(310, 0.22, 0.25, 0.02),
    75: () => blip(2500, 0.05)
  }[pitch])()
  const n = Math.round(rate * Math.min(4, seconds * Math.max(1, long)))
  const b = ctx.createBuffer(1, n, rate)
  const x = b.getChannelData(0)
  let top = 0
  for (let i = 0; i < n; i++) { x[i] = at(i / rate); if (Math.abs(x[i]) > top) top = Math.abs(x[i]) }
  // (Fewer steps, for the kit that sounds like an old sampler.)
  const dust = style === 'dust'
  const g = 0.85 / (top || 1)
  const fade = Math.round(rate * 0.01)
  for (let i = 0; i < n; i++) x[i] = (dust ? Math.round(x[i - (i % 2)] * g * 90) / 90 : x[i] * g) * Math.min(1, (n - i) / fade)
  made.set(key, b)
  return b
}
const PART = { 36: 'kick', 38: 'snare', 39: 'snare', 37: 'snare', 42: 'hats', 46: 'hats', 51: 'hats', 49: 'hats' }
const LEVEL = { 36: 1, 38: 0.75, 39: 0.6, 37: 0.45, 42: 0.32, 46: 0.34, 51: 0.3, 49: 0.42, 56: 0.35, 70: 0.3, 54: 0.35, 75: 0.4 }
const SIDE = { 42: 0.15, 46: 0.15, 51: 0.35, 49: -0.3, 41: 0.3, 45: 0.1, 48: -0.15, 70: -0.35, 54: 0.3, 62: -0.25, 56: 0.25 }
function drums (s, at, played, level) {
  const { ctx, p } = s
  const pitch = drumOf(played)
  const node = ctx.createBufferSource()
  node.buffer = drum(ctx, p.style, pitch, p.pitch, p.length, p.snap)
  const g = ctx.createGain()
  g.gain.value = level * (LEVEL[pitch] || 0.5) * db(p[PART[pitch] || 'others'])
  const w = ctx.createStereoPanner()
  w.pan.value = SIDE[pitch] || 0
  node.connect(g).connect(w).connect(s.out)
  node.start(at)
  // A closed hat stops an open one.
  if (pitch === 42 || pitch === 46) { s.hat?.gain.setTargetAtTime(0, at, 0.008); s.hat = pitch === 46 ? g : null }
  return { source: node, out: w, end (when, quick) { if (quick) { g.gain.setTargetAtTime(0, when, 0.004); node.stop(when + 0.03) } } }
}

// ---- from a file: one recording, or a SoundFont's zones ------------------------------------------------------------

function sampled (s, at, pitch, level) {
  const { ctx, p, sampler } = s
  const v = Math.round(Math.sqrt(level) * 127)
  const zones = (sampler?.zones || []).filter((z) => pitch >= z.keys[0] && pitch <= z.keys[1] && v >= z.velocities[0] && v <= z.velocities[1]).slice(0, 4)
  if (!zones.length) return null
  const list = []
  const mix = ctx.createGain()
  let end = 0
  const envs = zones.map((z) => {
    const node = ctx.createBufferSource()
    node.buffer = z.buffer
    const root = z.whole ? p.root : z.root
    node.playbackRate.value = 2 ** ((((pitch - root) * z.perKey) + z.cents + p.tune) / 1200)
    const loop = z.whole ? (p.loop === 'yes' ? [0, z.buffer.duration] : null) : z.loop
    if (loop) { node.loop = true; [node.loopStart, node.loopEnd] = loop }
    // (A SoundFont says how each of its notes goes; ours shapes all of it.)
    const env = z.whole ? envelope(ctx, at, level, p) : envelope(ctx, at + 0, level * z.gain, { attack: Math.max(z.attack, p.attack), decay: z.decay, sustain: z.sustain * p.sustain, release: Math.max(z.release, p.release) })
    let last = node
    if (z.cutoff) { const f = ctx.createBiquadFilter(); f.frequency.value = Math.min(ctx.sampleRate / 2.2, z.cutoff); f.Q.value = z.reso; last = last.connect(f) }
    last = last.connect(env.node)
    if (z.pan) { const w = ctx.createStereoPanner(); w.pan.value = z.pan; last = last.connect(w) }
    last.connect(mix)
    node.start(at)
    list.push(node)
    if (!loop) end = Math.max(end, z.buffer.duration / node.playbackRate.value)
    return env
  })
  const filter = ctx.createBiquadFilter()
  filter.frequency.value = Math.min(ctx.sampleRate / 2.2, cutoffHz(p.cutoff))
  filter.Q.value = p.reso * 22
  s.shared.filters.connect(filter.detune)
  mix.connect(filter).connect(s.out)
  const longest = list.reduce((a, b) => (b.loop || b.buffer.duration > a.buffer.duration ? b : a))
  return { source: longest, out: filter, end (when, quick) { const done = Math.max(...envs.map((e) => e.end(when, quick))); for (const n of list) n.stop(done) } }
}

const MAKERS = { synth, fm, pluck, drums, file: sampled }
const SHARED = { synth: movement, file: movement }
