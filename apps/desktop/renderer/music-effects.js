// commonMusic's effects. Each is { input, output, set(values) }, and close()
// where something in it runs by itself. bpm: the song's tempo, for what
// keeps to the beat.

import { cutoffHz } from '@commonplace/music/sounds'

const db = (x) => 10 ** (x / 20)
// (A little at a time, so a knob being turned doesn't click.)
const ease = (ctx, param, value) => { if (ctx instanceof OfflineAudioContext) param.value = value; else param.setTargetAtTime(value, ctx.currentTime, 0.015) }

const nodes = (ctx) => ({
  gain: (x = 1) => { const g = ctx.createGain(); g.gain.value = x; return g },
  filter: (type, hz = 1000, q = 0.7) => { const f = ctx.createBiquadFilter(); f.type = type; f.frequency.value = Math.min(ctx.sampleRate / 2.2, hz); f.Q.value = q; return f },
  delay: (x, most = 4) => { const d = ctx.createDelay(most); d.delayTime.value = x; return d },
  wave: (rate) => { const o = ctx.createOscillator(); o.frequency.value = rate; o.start(); return o }
})

// (Panned, one channel would be quieter than two the same: so always two.)
export const twoSided = (node) => Object.assign(node, { channelCount: 2, channelCountMode: 'explicit' })

// Some of it as it came, some of it changed: { input, output, wet, set }.
function blend (ctx) {
  const n = nodes(ctx)
  const [input, output, dry, wet] = [n.gain(), n.gain(), n.gain(), n.gain()]
  input.connect(dry).connect(output)
  wet.connect(output)
  return { input, output, wet, set: (mix, both = false) => { ease(ctx, dry.gain, both ? 1 : Math.cos((mix * Math.PI) / 2)); ease(ctx, wet.gain, both ? mix : Math.sin((mix * Math.PI) / 2)) } }
}

const curves = new Map()
const curve = (key, fn) => { if (!curves.has(key)) curves.set(key, Float32Array.from({ length: 4097 }, (_, i) => fn(i / 2048 - 1))); return curves.get(key) }

// A room, made of noise that fades and gets duller.
const rooms = new WeakMap()
export function roomSound (ctx, size, tone) {
  if (!rooms.has(ctx)) rooms.set(ctx, new Map())
  const made = rooms.get(ctx)
  const key = `${size.toFixed(1)}|${tone.toFixed(2)}`
  if (made.has(key)) return made.get(key)
  if (made.size > 12) made.delete(made.keys().next().value)
  const rate = ctx.sampleRate
  const n = Math.round(rate * Math.min(12, size * 1.15))
  const b = ctx.createBuffer(2, n, rate)
  let seed = 12345
  let power = 0
  for (let c = 0; c < 2; c++) {
    const x = b.getChannelData(c)
    let low = 0
    for (let i = 0; i < n; i++) {
      seed = (seed * 16807) % 2147483647
      const t = i / rate
      const open = Math.min(1, 0.04 + tone * tone * Math.exp((-t * 2) / size))
      low += open * (seed / 1073741823.5 - 1 - low)
      x[i] = low * Math.exp((-6.9 * t) / size) * Math.min(1, t / 0.006)
    }
    // A few walls close by, first.
    for (let k = 1; k < 7; k++) { const at = Math.round(rate * (0.004 + 0.0053 * k * (1 + c * 0.13) * Math.min(1.6, 0.6 + size / 4))); if (at < n) x[at] += (k % 2 ? 0.5 : -0.5) / k }
    for (let i = 0; i < n; i++) power += x[i] * x[i]
  }
  // (As loud whatever its size.)
  const k = 0.8 / Math.sqrt(power / 2)
  for (let c = 0; c < 2; c++) { const x = b.getChannelData(c); for (let i = 0; i < n; i++) x[i] *= k }
  made.set(key, b)
  return b
}

export const MAKE = {
  eq (ctx) {
    const n = nodes(ctx)
    const [cut, low, mid, high, top] = [n.filter('highpass', 20), n.filter('lowshelf'), n.filter('peaking'), n.filter('highshelf'), n.filter('lowpass', 20000)]
    cut.connect(low).connect(mid).connect(high).connect(top)
    return {
      input: cut,
      output: top,
      bands: [cut, low, mid, high, top],
      set (v) {
        const to = [[cut.frequency, v.cut], [low.frequency, v.lowAt], [low.gain, v.low], [mid.frequency, v.midAt], [mid.Q, 1 / v.midWide], [mid.gain, v.mid], [high.frequency, v.highAt], [high.gain, v.high], [top.frequency, Math.min(ctx.sampleRate / 2.2, v.top)]]
        for (const [param, x] of to) ease(ctx, param, x)
      }
    }
  },
  squeeze (ctx) {
    const [c, g] = [ctx.createDynamicsCompressor(), ctx.createGain()]
    c.connect(g)
    // (The browser's makes up for itself by a rule of its own; that's taken
    // off again, so “make up” means what it says.)
    return { input: c, output: g, squeeze: c, set (v) { for (const k of ['threshold', 'ratio', 'attack', 'release', 'knee']) c[k].value = v[k]; ease(ctx, g.gain, db(v.gain) / madeUp(v)) } }
  },
  limit (ctx) {
    const [push, c, g, clip, hold] = [ctx.createGain(), ctx.createDynamicsCompressor(), ctx.createGain(), ctx.createWaveShaper(), ctx.createGain()]
    push.connect(c).connect(g).connect(clip).connect(hold)
    Object.assign(c.knee, { value: 0 })
    c.ratio.value = 20
    c.attack.value = 0.002
    c.release.value = 0.08
    // What still gets past is rounded off, never over the ceiling.
    clip.curve = curve('limit', (x) => (Math.abs(x) < 0.9 ? x : Math.sign(x) * (0.9 + 0.1 * Math.tanh((Math.abs(x) - 0.9) / 0.1))))
    return { input: push, output: hold, squeeze: c, set (v) { c.threshold.value = -1.5; ease(ctx, push.gain, db(v.push)); ease(ctx, g.gain, 1 / madeUp({ threshold: -1.5, ratio: 20, knee: 0 })); ease(ctx, hold.gain, db(v.ceiling)) } }
  },
  drive (ctx) {
    const n = nodes(ctx)
    const b = blend(ctx)
    const [pre, shape, tone, post] = [n.gain(), ctx.createWaveShaper(), n.filter('lowpass'), n.gain()]
    shape.curve = curve('drive', (x) => Math.tanh(x * 3) * 0.95 + 0.05 * Math.sin(x * Math.PI))
    shape.oversample = '4x'
    b.input.connect(pre).connect(shape).connect(tone).connect(post).connect(b.wet)
    return { ...b, set (v) { ease(ctx, pre.gain, 0.4 + v.amount ** 2 * 14); ease(ctx, post.gain, 0.42 / (1 + v.amount * 1.6)); ease(ctx, tone.frequency, cutoffHz(v.tone)); b.set(v.mix) } }
  },
  crush (ctx) {
    const n = nodes(ctx)
    const b = blend(ctx)
    const [shape, tone] = [ctx.createWaveShaper(), n.filter('lowpass')]
    b.input.connect(shape).connect(tone).connect(b.wet)
    return { ...b, set (v) { const steps = 2 ** (v.bits - 1); shape.curve = curve(`crush${v.bits}`, (x) => Math.round(x * steps) / steps); ease(ctx, tone.frequency, cutoffHz(v.tone)); b.set(v.mix) } }
  },
  filter (ctx) {
    const n = nodes(ctx)
    const [f, wave, by] = [n.filter('lowpass'), n.wave(1), n.gain(0)]
    wave.connect(by).connect(f.detune)
    return { input: f, output: f, set (v) { f.type = v.shape; ease(ctx, f.frequency, cutoffHz(v.cutoff)); f.Q.value = v.reso * 20 + (v.shape === 'bandpass' ? 0.6 : 0); wave.frequency.value = v.rate; by.gain.value = v.rate ? v.depth * 3600 : 0 }, close: () => wave.stop() }
  },
  chorus (ctx) {
    const n = nodes(ctx)
    const b = blend(ctx)
    const wave = n.wave(1)
    const sides = [-1, 1].map((side) => { const [d, by, pan] = [n.delay(0.018 + side * 0.003, 0.1), n.gain(), ctx.createStereoPanner()]; pan.pan.value = side * 0.8; b.input.connect(d).connect(pan).connect(b.wet); wave.connect(by).connect(d.delayTime); return [by, side] })
    return { ...b, set (v) { wave.frequency.value = v.rate; for (const [by, side] of sides) by.gain.value = side * v.depth * 0.007; b.set(v.mix) }, close: () => wave.stop() }
  },
  phaser (ctx) {
    const n = nodes(ctx)
    const b = blend(ctx)
    const [wave, by, back] = [n.wave(1), n.gain(), n.gain()]
    const chain = [400, 700, 1100, 1800, 2900, 4500].map((hz) => n.filter('allpass', hz, 0.6))
    chain.reduce((a, f) => a.connect(f))
    for (const f of chain) by.connect(f.detune)
    wave.connect(by)
    b.input.connect(chain[0])
    chain.at(-1).connect(b.wet)
    const wait = n.delay(0.003, 0.1) // (a loop has to have one)
    chain.at(-1).connect(back).connect(wait).connect(chain[0])
    return { ...b, set (v) { wave.frequency.value = v.rate; by.gain.value = v.depth * 2400; ease(ctx, back.gain, v.back); b.set(v.mix) }, close: () => wave.stop() }
  },
  shake (ctx) {
    const n = nodes(ctx)
    const [g, pan, wave, up, across] = [n.gain(), ctx.createStereoPanner(), n.wave(5), n.gain(0), n.gain(0)]
    twoSided(g)
    g.connect(pan)
    wave.connect(up).connect(g.gain)
    wave.connect(across).connect(pan.pan)
    return { input: g, output: pan, set (v) { const sides = v.sides === 'yes'; wave.frequency.value = v.rate; up.gain.value = sides ? 0 : v.depth / 2; g.gain.value = sides ? 1 : 1 - v.depth / 2; across.gain.value = sides ? v.depth : 0 }, close: () => wave.stop() }
  },
  echo (ctx, env) {
    const n = nodes(ctx)
    const b = blend(ctx)
    const [left, right, back, tone, cross, straight, merge] = [n.delay(0.3, 6), n.delay(0.3, 6), n.gain(), n.filter('lowpass'), n.gain(), n.gain(), ctx.createChannelMerger(2)]
    const pull = n.filter('highpass', 90)
    b.input.connect(left)
    b.input.connect(straight).connect(right)
    left.connect(cross).connect(right)
    left.connect(merge, 0, 0)
    right.connect(merge, 0, 1)
    merge.connect(b.wet)
    const [fromLeft, fromRight] = [n.gain(), n.gain()]
    left.connect(fromLeft).connect(tone)
    right.connect(fromRight).connect(tone)
    tone.connect(pull).connect(back).connect(left)
    const backRight = n.gain(0)
    tone.connect(backRight).connect(right)
    return {
      ...b,
      set (v) {
        const sides = v.sides === 'yes'
        const time = Math.min(5.9, (v.time * 240) / env.bpm)
        ease(ctx, left.delayTime, time)
        ease(ctx, right.delayTime, time)
        cross.gain.value = sides ? 1 : 0
        straight.gain.value = sides ? 0 : 1
        fromLeft.gain.value = sides ? 0 : 0.5
        fromRight.gain.value = sides ? 1 : 0.5
        ease(ctx, back.gain, v.back)
        backRight.gain.value = sides ? 0 : v.back
        ease(ctx, tone.frequency, cutoffHz(v.tone))
        b.set(v.mix, true)
      }
    }
  },
  room (ctx) {
    const n = nodes(ctx)
    const b = blend(ctx)
    const [before, room] = [n.delay(0.01, 0.5), ctx.createConvolver()]
    room.normalize = false
    b.input.connect(before).connect(room).connect(b.wet)
    return { ...b, set (v) { const sound = roomSound(ctx, v.size, v.tone); if (room.buffer !== sound) room.buffer = sound; ease(ctx, before.delayTime, v.before); b.set(v.mix) } }
  },
  // The middle and the sides, each louder or quieter.
  width (ctx) {
    const n = nodes(ctx)
    const [input, output, split, merge, same, other] = [n.gain(), n.gain(), ctx.createChannelSplitter(2), ctx.createChannelMerger(2), [n.gain(), n.gain()], [n.gain(), n.gain()]]
    twoSided(input)
    input.connect(split)
    for (const c of [0, 1]) { split.connect(same[c], c); same[c].connect(merge, 0, c); split.connect(other[c], c); other[c].connect(merge, 0, 1 - c) }
    merge.connect(output)
    return { input, output, set (v) { for (const c of [0, 1]) { ease(ctx, same[c].gain, (1 + v.wide) / 2); ease(ctx, other[c].gain, (1 - v.wide) / 2) } } }
  },
  // Out of the way each time another track plays (dip, from the engine).
  duck (ctx) {
    const g = ctx.createGain()
    let is = null
    return { input: g, output: g, under: () => is.under, set (v) { is = v }, dip (at) { const floor = 1 - is.amount; g.gain.cancelScheduledValues(at); g.gain.setTargetAtTime(floor, at, 0.004); g.gain.setTargetAtTime(1, at + 0.03, is.release / 3) } }
  }
}

// How much the browser's compressor makes up by itself, from its settings
// (as Chromium works it out: the level of the loudest sound squeezed, to the
// power 0.6).
function madeUp ({ threshold, ratio, knee }) {
  const [t, top] = [threshold, threshold + knee]
  // Within the knee it bends; k is found so that it leaves at the ratio.
  const at = (x, k) => (x < db(t) ? x : db(t) + (1 - Math.exp(-k * (x - db(t)))) / k)
  const slope = (x, k) => { const x2 = x * 1.001; return (20 * Math.log10(at(x2, k)) - 20 * Math.log10(at(x, k))) / (20 * Math.log10(x2) - 20 * Math.log10(x)) }
  let [lo, hi, k] = [0.1, 10000, 5]
  if (knee > 0) for (let i = 0; i < 15; i++) { slope(db(top), k) < 1 / ratio ? (hi = k) : (lo = k); k = Math.sqrt(lo * hi) }
  const full = knee > 0 ? (1 < db(top) ? at(1, k) : db(20 * Math.log10(at(db(top), k)) + (0 - top) / ratio)) : db(t + (0 - t) / ratio)
  return (1 / full) ** 0.6
}
