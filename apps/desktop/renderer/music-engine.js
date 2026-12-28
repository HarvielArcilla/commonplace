// Plays a song (@commonplace/music): each track's instrument or recordings
// through its effects, its level and place, to the buses and out. The same
// engine plays live and makes the finished file (`render`), so what's saved
// is what was heard.
//
// Live, it looks a little ahead: what starts in the next moments is given to
// the audio clock, and everything else can still change.

import { BEAT, BAR } from '@commonplace/music/time'
import { MASTER, gainOf, valueAt } from '@commonplace/music/model'
import { eventsOf, between, heard } from '@commonplace/music/play'
import { cutoffHz } from '@commonplace/music/sounds'
import { createVoices } from './music-voices.js'
import { MAKE, twoSided } from './music-effects.js'

const AHEAD = 0.16 // seconds
const STEP = 0.04 // how often a curve is followed
const ROOM = { size: 2.4, before: 0.02, tone: 0.62, mix: 1 }
const ECHO = { time: 3 / 16, back: 0.36, tone: 0.6, sides: 'yes', mix: 1 }

// files: { buffer(clip) -> AudioBuffer or null while it isn't here,
// zones(track) -> what a sound from a file plays, or null }.
export function createEngine (ctx, files) {
  const offline = ctx instanceof OfflineAudioContext
  const strips = new Map()
  const env = { bpm: 120 }
  const out = ctx.createGain()
  out.connect(ctx.destination)
  const room = MAKE.room(ctx, env)
  const echo = MAKE.echo(ctx, env)
  room.set(ROOM)
  echo.set(ECHO)
  let song = null
  let audible = new Set()
  let playing = null // { clock, song, timer, loop } while it is
  let click = false
  const ease = (param, value) => { if (offline || !playing) param.value = value; else param.setTargetAtTime(value, ctx.currentTime, 0.012) }

  // ---- a track's way out: sound, effects, level, place -----------------------------------------

  function strip (t) {
    const s = { id: t.id, input: ctx.createGain(), sweep: ctx.createBiquadFilter(), fader: ctx.createGain(), pan: ctx.createStereoPanner(), gate: ctx.createGain(), meter: ctx.createAnalyser(), toRoom: ctx.createGain(), toEcho: ctx.createGain(), effects: new Map(), order: '', voices: null, how: '', events: [], sounding: new Set() }
    s.sweep.frequency.value = 20000
    s.meter.fftSize = 1024
    twoSided(s.fader)
    s.fader.connect(s.pan).connect(s.gate).connect(s.meter)
    s.gate.connect(s.toRoom).connect(room.input)
    s.gate.connect(s.toEcho).connect(echo.input)
    for (const g of [s.toRoom, s.toEcho]) g.gain.value = 0
    strips.set(t.id, s)
    return s
  }

  function setEffects (s, t) {
    const list = t.effects.filter((e) => !e.off)
    const order = list.map((e) => `${e.id}:${e.type}`).join()
    if (order !== s.order || !s.wired) {
      const keep = new Set(list.map((e) => e.id))
      for (const [id, fx] of s.effects) if (!keep.has(id)) { fx.close?.(); fx.output.disconnect(); s.effects.delete(id) }
      s.input.disconnect()
      let last = s.input
      for (const e of list) {
        if (!s.effects.has(e.id)) s.effects.set(e.id, Object.assign(MAKE[e.type](ctx, env), { type: e.type }))
        const fx = s.effects.get(e.id)
        fx.output.disconnect()
        last.connect(fx.input)
        last = fx.output
      }
      last.connect(s.sweep)
      s.sweep.disconnect()
      s.sweep.connect(s.fader)
      s.order = order
      s.wired = true
    }
    for (const e of list) { const fx = s.effects.get(e.id); const sig = JSON.stringify([e.is, env.bpm]); if (fx.sig !== sig) { fx.sig = sig; fx.set(e.is) } }
  }

  function setTrack (t) {
    const s = strips.get(t.id) || strip(t)
    s.track = t
    setEffects(s, t)
    if (!t.curves.volume) ease(s.fader.gain, gainOf(t.volume))
    if (!t.curves.pan) ease(s.pan.pan, t.pan)
    if (!t.curves.room) ease(s.toRoom.gain, t.room ** 1.5)
    if (!t.curves.echo) ease(s.toEcho.gain, t.echo ** 1.5)
    if (!t.curves.cutoff) ease(s.sweep.frequency, Math.min(20000, ctx.sampleRate / 2.2))
    ease(s.gate.gain, audible.has(t.id) ? 1 : 0)
    if (t.sound) {
      const how = t.sound.how
      if (s.how !== how) { s.voices?.close(); s.voices = createVoices(ctx, s.input, how, t.params, files.zones(t)); s.how = how; s.params = '' }
      const params = JSON.stringify(t.params)
      if (params !== s.params) { s.params = params; s.voices.set(t.params) }
      if (how === 'file') s.voices.use(files.zones(t))
    }
    s.events = eventsOf(t, song)
    return s
  }

  function set (next) {
    song = next
    env.bpm = song.tempo
    audible = heard(song)
    const all = [...song.tracks, song.master]
    const ids = new Set(all.map((t) => t.id))
    for (const [id, s] of strips) if (!ids.has(id)) { s.voices?.close(); for (const fx of s.effects.values()) fx.close?.(); for (const p of s.sounding) p.node.stop(); s.meter.disconnect(); s.gate.disconnect(); strips.delete(id) }
    for (const t of all) setTrack(t)
    for (const s of strips.values()) {
      const to = s.id === MASTER ? out : strips.get(s.track.out).input
      if (s.to !== to) { s.meter.disconnect(); s.meter.connect(to); s.to = to }
    }
    const master = strips.get(MASTER)
    if (room.to !== master.input) { for (const r of [room, echo]) { r.output.disconnect(); r.output.connect(master.input); r.to = master.input } }
    const sig = String(env.bpm)
    if (echo.sig !== sig) { echo.sig = sig; echo.set(ECHO) }
    if (playing) fit()
  }

  // ---- what starts when ----------------------------------------------------------------------------

  // A recording, from `skip` seconds into what's heard of it.
  function sound (s, e, when, skip, until) {
    const c = e.clip
    const buffer = files.buffer(c)
    if (!buffer) return
    const node = ctx.createBufferSource()
    node.buffer = buffer.sound
    const g = ctx.createGain()
    const level = gainOf(c.gain)
    const [length, fadeIn, fadeOut] = [e.length, c.fadeIn / 1e6, c.fadeOut / 1e6]
    // (A hair of a fade at a cut, so it doesn't click.)
    const [a, z] = [Math.max(fadeIn, 0.002), Math.max(fadeOut, 0.004)]
    const at = (t) => level * Math.max(0, Math.min(1, t / a, (length - t) / z))
    g.gain.setValueAtTime(skip ? at(skip) : 0, when)
    if (skip < a) g.gain.linearRampToValueAtTime(level, when + a - skip)
    if (length - z > skip) g.gain.setValueAtTime(level, when + length - z - skip)
    g.gain.linearRampToValueAtTime(0, when + Math.max(0.001, length - skip))
    node.connect(g).connect(s.input)
    node.start(when, buffer.from + skip, Math.max(0.001, Math.min(length, until) - skip))
    const p = { node, clip: c.id }
    s.sounding.add(p)
    node.onended = () => { s.sounding.delete(p); g.disconnect() }
  }

  // Gives the audio clock what's between two moments of the song. shift:
  // what to add to the song's time for the audio clock's. first: from here
  // on, so also what's in the middle of sounding.
  function plan (from, to, shift, { first = false, until = Infinity } = {}) {
    for (const s of strips.values()) {
      const t = s.track
      if (offline && !audible.has(t.id)) continue // (never heard, so never made)
      const starting = between(s.events, from, to)
      if (t.kind === 'audio') {
        for (const e of starting) sound(s, e, e.at + shift, 0, until - e.at)
        if (first) for (const e of s.events) { if (e.at >= from) break; if (e.at + e.length > from + 0.005) sound(s, e, from + shift, from - e.at, until - e.at) }
      } else if (s.voices) {
        for (const e of starting) s.voices.play({ ...e, at: e.at + shift, length: Math.min(e.length, until - e.at) })
        if (first && t.kind === 'notes') for (const e of s.events) { if (e.at >= from) break; if (e.at + e.length > from + 0.08) s.voices.play({ ...e, at: from + shift, length: Math.min(e.length - (from - e.at), until - from) }) }
      }
      for (const fx of s.effects.values()) {
        const under = fx.type === 'duck' && strips.get(fx.under())
        if (under && audible.has(under.id)) { let last = -1; for (const e of between(under.events, from, to)) if (e.at !== last) { fx.dip(e.at + shift); last = e.at } }
      }
      const params = { volume: [s.fader.gain, gainOf], pan: [s.pan.pan, (x) => x], cutoff: [s.sweep.frequency, (x) => Math.min(ctx.sampleRate / 2.2, cutoffHz(x) * 1.1)], room: [s.toRoom.gain, (x) => x ** 1.5], echo: [s.toEcho.gain, (x) => x ** 1.5] }
      for (const what of Object.keys(t.curves)) {
        const [param, as] = params[what]
        const now = (x) => as(valueAt(t.curves[what], song.clock.ticks(x)))
        if (first) param.setValueAtTime(now(from), Math.max(0, from + shift))
        for (let x = from + STEP; x < to + STEP; x += STEP) param.linearRampToValueAtTime(now(Math.min(x, to)), Math.max(0, Math.min(x, to) + shift))
      }
    }
  }

  // ---- live ----------------------------------------------------------------------------------------------

  let ticks = null
  function tick (at, loud) {
    ticks ||= ctx.createBuffer(1, ctx.sampleRate * 0.04, ctx.sampleRate)
    const x = ticks.getChannelData(0)
    if (!x[1]) for (let i = 0; i < x.length; i++) x[i] = Math.sin((2 * Math.PI * 1500 * i) / ctx.sampleRate) * Math.exp(-i / (ctx.sampleRate * 0.006))
    const [n, g] = [ctx.createBufferSource(), ctx.createGain()]
    n.buffer = ticks
    n.playbackRate.value = loud ? 1.5 : 1
    g.gain.value = loud ? 0.5 : 0.28
    n.connect(g).connect(ctx.destination)
    n.start(at)
  }
  function clicks (from, to, shift) {
    const [beat, bar] = [BEAT(song), BAR(song)]
    for (let t = Math.ceil(song.clock.ticks(from) / beat - 1e-6) * beat; song.clock.seconds(t) < to; t += beat) tick(song.clock.seconds(t) + shift, Math.abs(t % bar) < 1)
  }

  function pump () {
    const p = playing
    const until = ctx.currentTime + AHEAD
    while (p.planned + p.shift < until) {
      const loop = song.loop ? [song.clock.seconds(song.loopFrom), song.clock.seconds(song.loopTo)] : null
      // (Started after the loop's end, it goes on past it.)
      const turns = loop && p.planned < loop[1] - 1e-6
      const to = Math.min(until - p.shift, turns ? loop[1] : Infinity)
      plan(p.planned, to, p.shift, { first: p.first, until: turns ? loop[1] : Infinity })
      if (click) clicks(p.planned, to, p.shift)
      p.first = false
      p.planned = to
      if (turns && to >= loop[1] - 1e-9) {
        p.shift += loop[1] - loop[0]
        p.planned = loop[0]
        p.first = true
        p.turns.push([loop[0] + p.shift, p.shift])
        if (p.turns.length > 8) p.turns.shift()
      }
    }
  }

  // Something changed while playing: a recording that's sounding and isn't
  // as it was starts again from here (notes just end when they do).
  function fit () {
    const { shift } = playing
    const now = ctx.currentTime + 0.01 - shift
    for (const s of strips.values()) {
      if (s.track.kind !== 'audio') continue
      const sig = JSON.stringify(s.track.clips.map((c) => [c.id, c.start, c.in, c.out, c.speed, c.pitch, c.backwards, c.gain, c.fadeIn, c.fadeOut, c.mute]))
      if (s.clipSig !== undefined && s.clipSig !== sig) {
        for (const p of s.sounding) { try { p.node.stop() } catch {} }
        for (const e of s.events) { if (e.at >= playing.planned) break; if (e.at + e.length > now + 0.02) sound(s, e, Math.max(now, e.at) + shift, Math.max(0, now - e.at), Infinity) }
      }
      s.clipSig = sig
    }
  }

  // Seconds into the song, as it's heard now.
  function where () {
    if (!playing) return 0
    const now = ctx.currentTime - (offline ? 0 : ctx.outputLatency || 0)
    const turn = playing.turns.findLast(([from]) => from <= now) || playing.turns[0]
    return Math.max(playing.from, now - turn[1])
  }

  function quiet () {
    for (const s of strips.values()) {
      s.voices?.quiet()
      for (const p of s.sounding) { try { p.node.stop() } catch {} }
      for (const param of [s.fader.gain, s.pan.pan, s.sweep.frequency, s.toRoom.gain, s.toEcho.gain]) param.cancelScheduledValues(0)
    }
  }

  return {
    ctx,
    set,
    get playing () { return Boolean(playing) },
    set click (on) { click = on },
    // from: a tick. before: seconds of clicks first, for recording.
    async play (from, { before = 0 } = {}) {
      this.stop()
      if (ctx.state === 'suspended') await ctx.resume()
      const at = song.clock.seconds(from)
      const start = ctx.currentTime + 0.06 + before
      playing = { from: at, planned: at, shift: start - at, first: true, turns: [[-Infinity, start - at]], timer: 0 }
      if (before) clicks(at - before, at, playing.shift)
      for (const s of strips.values()) s.clipSig = undefined
      pump()
      playing.timer = setInterval(pump, 30)
      return start
    },
    stop () {
      if (!playing) return
      clearInterval(playing.timer)
      playing = null
      quiet()
      if (song) set(song)
    },
    at: () => song.clock.ticks(where()),
    // A key held down, from a screen, a keyboard or a MIDI one: returns what lets go.
    press (id, pitch, velocity) { if (ctx.state === 'suspended') ctx.resume(); return strips.get(id)?.voices?.press(pitch, velocity) || (() => {}) },
    // How loud a track is right now, 0..1 and past it: [peak].
    level (id) {
      const m = strips.get(id)?.meter
      if (!m) return 0
      const x = (m.data ||= new Float32Array(m.fftSize))
      m.getFloatTimeDomainData(x)
      let top = 0
      for (let i = 0; i < x.length; i++) if (Math.abs(x[i]) > top) top = Math.abs(x[i])
      return top
    },
    // The sound of a track now, by how high (for its equalizer).
    spectrum (id, into) { strips.get(id)?.meter.getFloatFrequencyData(into) },
    bands: (id, effect) => strips.get(id)?.effects.get(effect)?.bands || null,
    // How much a compressor or limiter is taking off, in dB.
    squeezed: (id, effect) => strips.get(id)?.effects.get(effect)?.squeeze?.reduction || 0,
    plan,
    close () { this.stop(); for (const s of strips.values()) { s.voices?.close(); for (const fx of s.effects.values()) fx.close?.() } }
  }
}

// The song, or part of it, as finished sound: an AudioBuffer. only: one
// track by itself (a stem). tail: seconds left to ring out. tell(0..1).
export async function render (song, files, { from = 0, to = song.end, rate = 48000, tail = 3, only = null, tell = () => {} } = {}) {
  const [a, b] = [song.clock.seconds(from), song.clock.seconds(to)]
  const ctx = new OfflineAudioContext(2, Math.ceil((b - a + tail) * rate), rate)
  const engine = createEngine(ctx, files)
  const chosen = only ? { ...song, tracks: song.tracks.map((t) => ({ ...t, solo: t.id === only, mute: t.id === only ? false : t.mute })) } : song
  engine.set(chosen)
  // A little at a time, as when it's played: thousands of notes all waiting
  // their turn would each cost something at every moment.
  const each = 1
  const next = (from) => { if (from < b) engine.plan(from, Math.min(b, from + each), -a, { first: from === a, until: b }) }
  next(a)
  for (let at = a + each; at < b; at += each) { const from = at; ctx.suspend(from - a - 0.1).then(() => { tell((from - a) / (b - a)); next(from); ctx.resume() }) }
  return ctx.startRendering()
}

