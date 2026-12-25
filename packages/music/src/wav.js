// Sound as plain numbers in a file: writing .wav, and reading .aif, which
// browsers can't. No DOM code.

const text = (v, at, s) => { for (let i = 0; i < s.length; i++) v.setUint8(at + i, s.charCodeAt(i)) }

// channels: [Float32Array]; bits: 16, 24, or 32 (as fractions: never clips).
export function writeWav (channels, rate, bits = 24) {
  const [n, wide, count] = [channels[0].length, bits / 8, channels.length]
  const size = n * wide * count
  const v = new DataView(new ArrayBuffer(44 + size))
  text(v, 0, 'RIFF'); v.setUint32(4, 36 + size, true); text(v, 8, 'WAVEfmt ')
  v.setUint32(16, 16, true); v.setUint16(20, bits === 32 ? 3 : 1, true); v.setUint16(22, count, true)
  v.setUint32(24, rate, true); v.setUint32(28, rate * wide * count, true); v.setUint16(32, wide * count, true); v.setUint16(34, bits, true)
  text(v, 36, 'data'); v.setUint32(40, size, true)
  let at = 44
  for (let i = 0; i < n; i++) {
    for (const c of channels) {
      const x = c[i]
      if (bits === 32) v.setFloat32(at, x, true)
      else {
        const y = Math.max(-1, Math.min(1, x))
        // (A little noise under the last bit, so quiet sounds don't crackle.)
        if (bits === 16) v.setInt16(at, Math.max(-32768, Math.min(32767, Math.round(y * 32767 + (Math.random() - Math.random()) * 0.5))), true)
        else { const s = Math.round(y * 8388607); v.setUint8(at, s & 255); v.setUint8(at + 1, (s >> 8) & 255); v.setUint8(at + 2, (s >> 16) & 255) }
      }
      at += wide
    }
  }
  return new Uint8Array(v.buffer)
}

// An 80-bit number, as .aif gives its rate.
function extended (v, at) {
  const e = (v.getUint16(at) & 0x7fff) - 16383
  return v.getUint32(at + 2) * 2 ** (e - 31) + v.getUint32(at + 6) * 2 ** (e - 63)
}

// { rate, channels }, or null when it isn't one we can read.
export function readAiff (bytes) {
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const tag = (at) => (at + 4 <= v.byteLength ? String.fromCharCode(v.getUint8(at), v.getUint8(at + 1), v.getUint8(at + 2), v.getUint8(at + 3)) : '')
  if (tag(0) !== 'FORM' || !['AIFF', 'AIFC'].includes(tag(8))) return null
  let fmt = null
  let data = null
  for (let at = 12; at + 8 <= v.byteLength;) {
    const size = v.getUint32(at + 4)
    if (tag(at) === 'COMM' && at + 26 <= v.byteLength) fmt = { count: v.getUint16(at + 8), frames: v.getUint32(at + 10), bits: v.getUint16(at + 14), rate: Math.round(extended(v, at + 16)), how: tag(8) === 'AIFC' ? tag(at + 26) : 'NONE' }
    if (tag(at) === 'SSND') data = [at + 16 + v.getUint32(at + 8), Math.min(v.byteLength, at + 8 + size)]
    at += 8 + size + (size & 1)
  }
  if (!fmt || !data || !fmt.count || fmt.count > 32 || !(fmt.rate > 0 && fmt.rate <= 384000)) return null
  const little = fmt.how === 'sowt'
  const float = ['fl32', 'FL32'].includes(fmt.how)
  if (!little && !float && fmt.how !== 'NONE' && fmt.how !== 'twos') return null
  const wide = Math.ceil((float ? 32 : fmt.bits) / 8)
  const read = float
    ? (at) => v.getFloat32(at)
    : { 1: (at) => v.getInt8(at) / 128, 2: (at) => v.getInt16(at, little) / 32768, 3: (at) => (little ? v.getInt8(at + 2) * 65536 + v.getUint16(at, true) : v.getInt8(at) * 65536 + v.getUint16(at + 1)) / 8388608, 4: (at) => v.getInt32(at, little) / 2147483648 }[wide]
  if (!read) return null
  const frames = Math.max(0, Math.min(fmt.frames, Math.floor((data[1] - data[0]) / (wide * fmt.count))))
  const channels = Array.from({ length: fmt.count }, () => new Float32Array(frames))
  for (let i = 0, at = data[0]; i < frames; i++) for (let c = 0; c < fmt.count; c++, at += wide) channels[c][i] = read(at)
  return { rate: fmt.rate, channels }
}

// ---- how loud --------------------------------------------------------------------------------------

// Loudness as streaming services measure it (ITU-R BS.1770), in LUFS, and the
// highest peak, in dB.
export function loudnessOf (channels, rate) {
  // Its two filters, for any rate.
  const shelf = () => { const [f, g, q] = [1681.974450955533, 3.999843853973347, 0.7071752369554196]; const k = Math.tan((Math.PI * f) / rate); const vh = 10 ** (g / 20); const vb = vh ** 0.4996667741545416; const a = 1 + k / q + k * k; return [(vh + (vb * k) / q + k * k) / a, (2 * (k * k - vh)) / a, (vh - (vb * k) / q + k * k) / a, (2 * (k * k - 1)) / a, (1 - k / q + k * k) / a] }
  const pass = () => { const [f, q] = [38.13547087602444, 0.5003270373238773]; const k = Math.tan((Math.PI * f) / rate); const a = 1 + k / q + k * k; return [1, -2, 1, (2 * (k * k - 1)) / a, (1 - k / q + k * k) / a] }
  const run = (x, [b0, b1, b2, a1, a2]) => { const out = new Float64Array(x.length); let [x1, x2, y1, y2] = [0, 0, 0, 0]; for (let i = 0; i < x.length; i++) { const y = b0 * x[i] + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2; x2 = x1; x1 = x[i]; y2 = y1; y1 = y; out[i] = y } return out }
  const hop = Math.round(rate * 0.1)
  const heard = channels.slice(0, 2).map((x) => run(run(x, shelf()), pass()))
  const n = Math.max(0, Math.floor(channels[0].length / hop))
  const power = Array.from({ length: n }, (_, i) => heard.reduce((sum, x) => { let s = 0; for (let j = i * hop; j < (i + 1) * hop; j++) s += x[j] * x[j]; return sum + s / hop }, 0))
  const blocks = power.slice(3).map((_, i) => (power[i] + power[i + 1] + power[i + 2] + power[i + 3]) / 4)
  const lufs = (p) => -0.691 + 10 * Math.log10(p)
  const mean = (list) => list.reduce((a, b) => a + b, 0) / list.length
  const loud = blocks.filter((p) => lufs(p) > -70)
  const kept = loud.length ? loud.filter((p) => lufs(p) > lufs(mean(loud)) - 10) : []
  let peak = 0
  for (const x of channels) for (let i = 0; i < x.length; i++) if (Math.abs(x[i]) > peak) peak = Math.abs(x[i])
  return { lufs: kept.length ? lufs(mean(kept)) : -Infinity, peak: 20 * Math.log10(peak || 1e-9) }
}
