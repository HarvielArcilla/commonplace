// SoundFonts (.sf2, .sf3 without its compression): many instruments in one
// file, each a set of recordings and which notes they're for. Read here into
// { presets: [{ name, bank, program }], zones(index) } — only what's asked
// for, since these files are large. (SoundFont 2.04 specification.)

import { $t } from '@commonplace/words'

const GEN = { startOffs: 0, endOffs: 1, loopStartOffs: 2, loopEndOffs: 3, startCoarse: 4, cutoff: 8, reso: 9, endCoarse: 12, pan: 17, attack: 34, hold: 35, decay: 36, sustain: 37, release: 38, instrument: 41, keys: 43, velocities: 44, loopStartCoarse: 45, quieter: 48, loopEndCoarse: 50, coarse: 51, fine: 52, sample: 53, modes: 54, perKey: 56, root: 58 }
const NAME = Object.fromEntries(Object.entries(GEN).map(([k, n]) => [n, k]))
const RANGES = new Set(['keys', 'velocities'])
// What a preset adds to its instrument's own (the rest replaces nothing).
const ADDS = ['pan', 'attack', 'hold', 'decay', 'sustain', 'release', 'quieter', 'coarse', 'fine', 'cutoff', 'reso']
const seconds = (cents, or) => (cents == null ? or : cents <= -12000 ? 0.001 : Math.min(20, 2 ** (cents / 1200)))

export function readSoundFont (bytes) {
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const tag = (at) => (at + 4 <= v.byteLength ? String.fromCharCode(...bytes.subarray(at, at + 4)) : '')
  if (tag(0) !== 'RIFF' || tag(8) !== 'sfbk') throw new Error($t('This isn’t a SoundFont.'))
  const parts = new Map()
  const walk = (at, end) => {
    while (at + 8 <= end) {
      const size = v.getUint32(at + 4, true)
      if (tag(at) === 'LIST') walk(at + 12, Math.min(end, at + 8 + size))
      else parts.set(tag(at), [at + 8, Math.min(end, at + 8 + size)])
      at += 8 + size + (size & 1)
    }
  }
  walk(12, v.byteLength)
  const table = (name, size, read) => { const [a, b] = parts.get(name) || [0, 0]; const out = []; for (let at = a; at + size <= b; at += size) out.push(read(at)); return out }
  const text = (at, n) => { const s = String.fromCharCode(...bytes.subarray(at, at + n)); return s.split('\0')[0].trim() }
  const u16 = (at) => v.getUint16(at, true)
  const u32 = (at) => v.getUint32(at, true)
  const heads = table('phdr', 38, (at) => ({ name: text(at, 20), program: u16(at + 20), bank: u16(at + 22), bag: u16(at + 24) }))
  const [pbag, ibag] = ['pbag', 'ibag'].map((n) => table(n, 4, (at) => u16(at)))
  const gen = (at) => { const what = NAME[u16(at)]; return [what, RANGES.has(what) ? [bytes[at + 2], bytes[at + 3]] : v.getInt16(at + 2, true)] }
  const [pgen, igen] = ['pgen', 'igen'].map((n) => table(n, 4, gen))
  const inst = table('inst', 22, (at) => ({ name: text(at, 20), bag: u16(at + 20) }))
  const shdr = table('shdr', 46, (at) => ({ name: text(at, 20), start: u32(at + 20), end: u32(at + 24), loopStart: u32(at + 28), loopEnd: u32(at + 32), rate: u32(at + 36), root: bytes[at + 40], fine: v.getInt8(at + 41), type: u16(at + 44) }))
  const smpl = parts.get('smpl')
  if (!smpl || heads.length < 2) throw new Error($t('This SoundFont contains no sounds.'))

  // The zones of one: [{ gen: value }], each with what's said for all of them.
  const zones = (bags, gens, from, to, ends) => {
    const out = []
    let common = {}
    for (let b = from; b < to; b++) {
      const z = Object.fromEntries(gens.slice(bags[b], bags[b + 1] ?? gens.length).filter(([what]) => what))
      if (z[ends] == null) { if (b === from) common = z } else out.push({ ...common, ...z })
    }
    return out
  }
  const presets = heads.slice(0, -1).map((h, i) => ({ ...h, to: heads[i + 1].bag }))
  const order = presets.map((_, i) => i).sort((a, b) => presets[a].bank - presets[b].bank || presets[a].program - presets[b].program)

  return {
    presets: order.map((i) => ({ name: presets[i].name || $t('Sound {program}', { program: presets[i].program + 1 }), bank: presets[i].bank, program: presets[i].program })),
    // What a preset plays: [{ keys, velocities, root, cents, sample: { data,
    // rate, loop }, ...its envelope }]. Each recording is there once.
    zones (index) {
      const p = presets[order[index]]
      if (!p) return []
      const samples = new Map()
      const out = []
      const meet = (a = [0, 127], b = [0, 127]) => [Math.max(a[0], b[0]), Math.min(a[1], b[1])]
      for (const pz of zones(pbag, pgen, p.bag, p.to, 'instrument')) {
        const ins = inst[pz.instrument]
        if (!ins) continue
        for (const iz of zones(ibag, igen, ins.bag, inst[pz.instrument + 1]?.bag ?? ins.bag, 'sample')) {
          const s = shdr[iz.sample]
          // (0x8000: in a chip's own memory; 0x10: compressed, as .sf3 has.)
          if (!s || s.type & 0x8010 || s.end <= s.start) continue
          const [keys, velocities] = [meet(pz.keys, iz.keys), meet(pz.velocities, iz.velocities)]
          if (keys[0] > keys[1] || velocities[0] > velocities[1]) continue
          const g = { ...iz }
          for (const k of ADDS) if (pz[k] != null) g[k] = (g[k] ?? (['attack', 'hold', 'decay', 'release'].includes(k) ? -12000 : k === 'cutoff' ? 13500 : 0)) + pz[k]
          const off = (fine, coarse) => (g[fine] || 0) + 32768 * (g[coarse] || 0)
          const [from, to] = [s.start + off('startOffs', 'startCoarse'), s.end + off('endOffs', 'endCoarse')]
          const key = `${from}-${to}`
          if (!samples.has(key)) {
            const n = Math.max(0, Math.min(to, (smpl[1] - smpl[0]) / 2) - from)
            const data = new Float32Array(n)
            for (let i = 0; i < n; i++) data[i] = v.getInt16(smpl[0] + (from + i) * 2, true) / 32768
            samples.set(key, { data, rate: s.rate || 44100 })
          }
          const sample = samples.get(key)
          const loops = (g.modes & 1) === 1
          const loop = [s.loopStart + off('loopStartOffs', 'loopStartCoarse') - from, s.loopEnd + off('loopEndOffs', 'loopEndCoarse') - from]
          out.push({
            keys, velocities, sample, loop: loops && loop[1] > loop[0] && loop[0] >= 0 && loop[1] <= sample.data.length ? loop : null,
            root: g.root >= 0 ? g.root : s.root > 127 ? 60 : s.root, cents: (g.coarse || 0) * 100 + (g.fine || 0) + s.fine, perKey: g.perKey ?? 100,
            gain: 10 ** (-(g.quieter || 0) * 0.4 / 200), pan: Math.max(-1, Math.min(1, (g.pan || 0) / 500)),
            cutoff: g.cutoff == null || g.cutoff >= 13500 ? null : 8.176 * 2 ** (g.cutoff / 1200), reso: (g.reso || 0) / 10,
            attack: seconds(g.attack, 0.001), hold: seconds(g.hold, 0), decay: seconds(g.decay, 0.001), sustain: 10 ** (-Math.max(0, Math.min(1000, g.sustain || 0)) / 200), release: seconds(g.release, 0.05)
          })
        }
      }
      return out
    }
  }
}
