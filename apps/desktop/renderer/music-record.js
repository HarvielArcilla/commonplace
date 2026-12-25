// Recording: from a microphone or an instrument plugged in, or notes from a
// MIDI keyboard or this one.

// The things to record from: [{ id, name }].
import { $t } from '@commonplace/words'

export async function inputs () {
  const list = await navigator.mediaDevices.enumerateDevices()
  return list.filter((d) => d.kind === 'audioinput' && d.deviceId !== 'communications').map((d, i) => ({ id: d.deviceId, name: d.label || $t('Input {i}', { i: i + 1 }) }))
}

// Begins listening; `stop()` gives { channels, rate, at }, where `at` is the
// audio clock's time of the first sample. level(): how loud it is now.
export async function recordSound (ctx, deviceId = null) {
  // (As it is: a call's cleaning up would spoil an instrument.)
  const stream = await navigator.mediaDevices.getUserMedia({ audio: { deviceId: deviceId ? { exact: deviceId } : undefined, echoCancellation: false, noiseSuppression: false, autoGainControl: false } })
  try { await (ctx.capture ||= ctx.audioWorklet.addModule('./dist/music-capture.js')) } catch (err) { for (const t of stream.getTracks()) t.stop(); ctx.capture = null; throw err }
  const from = ctx.createMediaStreamSource(stream)
  const node = new AudioWorkletNode(ctx, 'capture', { numberOfOutputs: 0 })
  const meter = ctx.createAnalyser()
  meter.fftSize = 1024
  from.connect(node)
  from.connect(meter)
  const pieces = []
  let begun = null
  let finish = null
  node.port.onmessage = ({ data }) => {
    if (data.done) { finish?.(); return }
    if (begun === null) begun = data.at - (data.pieces.length - 1) * 128 / ctx.sampleRate
    pieces.push(...data.pieces)
  }
  const wave = new Float32Array(1024)
  return {
    level () { meter.getFloatTimeDomainData(wave); let top = 0; for (const x of wave) if (Math.abs(x) > top) top = Math.abs(x); return top },
    async stop () {
      await new Promise((resolve) => { finish = resolve; node.port.postMessage('stop'); setTimeout(resolve, 500) })
      from.disconnect()
      node.disconnect()
      // (How long the sound takes to get in, as far as the computer says.)
      const late = stream.getAudioTracks()[0]?.getSettings().latency || 0
      for (const t of stream.getTracks()) t.stop()
      const count = Math.max(0, ...pieces.map((p) => p.length))
      const n = pieces.reduce((sum, p) => sum + p[0].length, 0)
      if (!n) return null
      const channels = Array.from({ length: Math.min(2, count) }, () => new Float32Array(n))
      let at = 0
      for (const p of pieces) { channels.forEach((c, i) => c.set(p[i] || p[0], at)); at += p[0].length }
      return { channels, rate: ctx.sampleRate, at: begun - late }
    }
  }
}

// The letters as a piano: A is the C, W the one above it, and so on.
const LETTERS = 'awsedftgyhujkolp;'
export const keyPitch = (e, octave) => { const i = LETTERS.indexOf(e.key.toLowerCase()); return i < 0 || e.metaKey || e.ctrlKey || e.altKey ? null : 12 * (octave + 1) + i }

// MIDI keyboards: on(pitch, velocity) as a key goes down, off(pitch) up.
export async function midiKeys ({ on, off, turned = () => {} }) {
  if (!navigator.requestMIDIAccess) return null
  let access = null
  try { access = await navigator.requestMIDIAccess() } catch { return null }
  const hear = ({ data: [status, a, b] }) => {
    const kind = status >> 4
    if (kind === 9 && b) on(a, b / 127)
    else if (kind === 8 || kind === 9) off(a)
    else if (kind === 11) turned(a, b / 127)
  }
  const wire = () => { for (const i of access.inputs.values()) i.onmessage = hear }
  wire()
  access.onstatechange = wire
  return { names: () => [...access.inputs.values()].filter((i) => i.state === 'connected').map((i) => i.name), close () { access.onstatechange = null; for (const i of access.inputs.values()) i.onmessage = null } }
}
