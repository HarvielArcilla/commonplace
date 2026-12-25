// Recordings made faster or slower without changing their pitch, and higher
// or lower without changing their speed. Short pieces of the sound are laid
// over each other closer together or further apart, each moved a little to
// where it fits the one before best (WSOLA). Pure numbers: no DOM code.

const lerp = (x, at) => { const i = Math.floor(at); const a = x[i] || 0; return a + ((x[i + 1] || 0) - a) * (at - i) }

export function resample (x, step) {
  const out = new Float32Array(Math.max(1, Math.floor(x.length / step)))
  for (let i = 0; i < out.length; i++) out[i] = lerp(x, i * step)
  return out
}

// channels: [Float32Array]; speed: how many times faster.
export function stretch (channels, rate, speed) {
  if (Math.abs(speed - 1) < 1e-4) return channels
  const size = Math.round(rate * 0.05) & ~1
  const hop = size / 2
  const reach = Math.round(rate * 0.012)
  const length = channels[0].length
  const total = Math.max(1, Math.round(length / speed))
  const out = channels.map(() => new Float32Array(total + size))
  const window = Float32Array.from({ length: size }, (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / size))
  // (Compared on one channel, every fourth sample: enough to find the fit.)
  const x = channels[0]
  let was = 0
  for (let k = 0; k * hop < total; k++) {
    const want = Math.round(k * hop * speed)
    let at = want
    if (k) {
      const next = was + hop // what would have followed the piece before
      let best = -Infinity
      for (let d = -reach; d <= reach; d += 2) {
        const from = want + d
        if (from < 0 || from + hop > length) continue
        let [dot, power] = [0, 1e-9]
        for (let i = 0; i < hop; i += 4) { const b = x[from + i]; dot += (x[next + i] || 0) * b; power += b * b }
        const fit = dot / Math.sqrt(power)
        if (fit > best) { best = fit; at = from }
      }
    }
    was = at
    for (let c = 0; c < channels.length; c++) {
      const [from, to] = [channels[c], out[c]]
      for (let i = 0; i < size; i++) to[k * hop + i] += (from[at + i] || 0) * (k === 0 && i < hop ? 1 : window[i])
    }
  }
  return out.map((o) => o.subarray(0, total))
}

// Both at once. semitones: how much higher.
export function reshape (channels, rate, { speed = 1, semitones = 0, backwards = false } = {}) {
  const up = 2 ** (semitones / 12)
  let out = semitones ? channels.map((x) => resample(x, up)) : channels
  out = stretch(out, rate, speed / up)
  return backwards ? out.map((x) => Float32Array.from(x).reverse()) : out
}

// About how fast a recording's beat is, from where it gets louder, or 0 when
// there's no telling. Looks between 70 and 160 beats a minute.
export function tempoOf (x, rate) {
  const hop = Math.round(rate / 200)
  const n = Math.floor(Math.min(x.length, rate * 60) / hop)
  if (n < 600) return 0
  const loud = new Float32Array(n)
  for (let i = 0; i < n; i++) { let sum = 0; for (let j = 0; j < hop; j++) { const v = x[i * hop + j]; sum += v * v } loud[i] = Math.log(1e-6 + sum / hop) }
  const rise = loud.map((v, i) => (i ? Math.max(0, v - loud[i - 1]) : 0))
  const mean = rise.reduce((a, b) => a + b, 0) / n
  for (let i = 0; i < n; i++) rise[i] -= mean
  const per = rate / hop
  const score = (lag) => { let s = 0; const k = Math.floor(lag); const f = lag - k; for (let i = 0; i + k + 1 < n; i++) s += rise[i] * (rise[i + k] * (1 - f) + rise[i + k + 1] * f); return s / (n - k) }
  let [best, top] = [0, 0]
  for (let bpm = 70; bpm <= 160; bpm += 0.5) {
    const beat = (60 / bpm) * per
    const s = score(beat) + 0.6 * score(beat * 2) + 0.5 * score(beat * 4)
    if (s > top) { top = s; best = bpm }
  }
  return top > 0.05 * (rise.reduce((a, v) => a + v * v, 0) / n) ? best : 0
}
