// A film's cut, for other editing programs: which part of which file, where.
// FCPXML (Final Cut Pro, DaVinci Resolve) carries clips, what's over them,
// sound, speed, levels and dissolves; an EDL (CMX 3600, read nearly
// everywhere) only the cuts. Color, titles and effects are each program's
// own, so they stay behind. Times are the model's, in microseconds.

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c])

// Frames as fractions of a second that programs agree on: 29.97 is 30000/1001.
const RATES = [[24000, 1001], [24, 1], [25, 1], [30000, 1001], [30, 1], [50, 1], [60000, 1001], [60, 1]]
const rateOf = (fps) => RATES.reduce((a, b) => (Math.abs(b[0] / b[1] - fps) < Math.abs(a[0] / a[1] - fps) ? b : a))
const framer = ([n, d]) => (us) => Math.round((us / 1e6) * (n / d))

// all: { clips, overs, sounds } as the model reads them; files: source ->
// { name, seconds, picture, sound, still }.
export function writeFcpxml ({ all, files, name, fps, width, height }) {
  const rate = rateOf(fps)
  const frames = framer(rate)
  const at = (f) => (f === 0 ? '0s' : `${f * rate[1]}/${rate[0]}s`)
  const t = (us) => at(frames(us))
  const ids = new Map([...files.keys()].map((s, i) => [s, `r${i + 2}`]))
  const asset = ([source, f]) => `<asset id="${ids.get(source)}" name="${esc(f.name)}" start="0s" duration="${f.still ? '0s' : t(f.seconds * 1e6)}"${f.picture ? ' hasVideo="1" videoSources="1" format="r1"' : ''}${f.sound ? ' hasAudio="1" audioSources="1" audioChannels="2" audioRate="48000"' : ''}><media-rep kind="original-media" src="./${encodeURIComponent(f.name)}"/></asset>`
  const level = (c) => (c.volume !== 1 && c.volume !== undefined ? `<adjust-volume amount="${c.volume > 0 ? (20 * Math.log10(c.volume)).toFixed(1) : '-96'}dB"/>` : '')
  const speed = (c) => (c.speed && c.speed !== 1 ? `<timeMap><timept time="0s" value="0s" interp="linear"/><timept time="${t((c.out) / c.speed)}" value="${t(c.out)}" interp="linear"/></timeMap>` : '')
  const place = (c) => (c.over && (c.size !== 1 || c.x !== 0.5 || c.y !== 0.5 || c.turn) ? `<adjust-transform position="${((c.x - 0.5) * 100 * (width / height)).toFixed(2)} ${((0.5 - c.y) * 100).toFixed(2)}" scale="${c.size} ${c.size}"${c.turn ? ` rotation="${-c.turn}"` : ''}/>` : '')
  const element = (c, offset, length, lane, inside = '') => {
    const f = files.get(c.source)
    const tag = f.still ? 'video' : 'asset-clip'
    return `<${tag} ref="${ids.get(c.source)}" name="${esc(c.name || f.name)}"${lane ? ` lane="${lane}"` : ''} offset="${at(offset)}" start="${f.still ? '0s' : t(c.in / (c.speed || 1))}" duration="${at(length)}"${lane < 0 ? ' audioRole="music"' : ''}>${speed(c)}${place(c)}${level(c)}${inside}</${tag}>`
  }
  // Clips that overlap for a dissolve meet in the middle of it.
  const cuts = all.clips.map((c, i) => { const next = all.clips[i + 1]; const from = c.start + (c.dissolve ? c.dissolve / 2 : 0); return { c: { ...c, in: c.in + (from - c.start) * c.speed }, from: frames(from), to: frames(next?.dissolve ? c.end - next.dissolve / 2 : c.end) } })
  const over = [...all.overs.filter((o) => o.kind !== 'grade').map((o) => [o, 1 + Math.max(0, Math.round(o.lane))]), ...all.sounds.map((s, i) => [s, -1 - i])].filter(([o]) => files.has(o.source))
  const spine = cuts.filter(({ c }) => files.has(c.source)).map(({ c, from, to }, i, list) => {
    const start = files.get(c.source).still ? 0 : frames(c.in / c.speed)
    const mine = over.filter(([o]) => { const f = frames(o.start); return f >= from && (f < to || i === list.length - 1) })
    const inside = mine.map(([o, lane]) => element(o, start + frames(o.start) - from, frames(o.end) - frames(o.start), lane)).join('')
    const long = c.dissolve ? frames(c.dissolve) : 0
    return `${long > 1 && i ? `<transition name="Cross Dissolve" offset="${at(from - Math.floor(long / 2))}" duration="${at(long)}"/>` : ''}${element(c, from, to - from, 0, inside)}`
  }).join('')
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE fcpxml>
<fcpxml version="1.9"><resources><format id="r1" frameDuration="${rate[1]}/${rate[0]}s" width="${width}" height="${height}"/>${[...files].map(asset).join('')}</resources><library><event name="${esc(name)}"><project name="${esc(name)}"><sequence format="r1" duration="${at(cuts.at(-1).to)}" tcStart="0s" tcFormat="NDF" audioLayout="stereo" audioRate="48k"><spine>${spine}</spine></sequence></project></event></library></fcpxml>
`
}

export function writeEdl ({ all, files, name, fps }) {
  const rate = rateOf(fps)
  const frames = framer(rate)
  const whole = Math.round(rate[0] / rate[1])
  const two = (n) => String(n).padStart(2, '0')
  const code = (f) => `${two(Math.floor(f / whole / 3600))}:${two(Math.floor(f / whole / 60) % 60)}:${two(Math.floor(f / whole) % 60)}:${two(f % whole)}`
  const lines = [`TITLE: ${name.toUpperCase().slice(0, 70)}`, 'FCM: NON-DROP FRAME', '']
  let n = 0
  const hour = 3600 * whole // (a program starts at one hour, by custom)
  const event = (c, track, start, long) => {
    const f = files.get(c.source)
    if (!f) return
    const [from, length] = [frames(c.in), frames(c.end) - frames(c.start)]
    const used = Math.round(length * (c.speed || 1))
    lines.push(`${String(++n).padStart(3, '0')}  AX       ${track.padEnd(4)}  ${long ? `D    ${String(long).padStart(3, '0')}` : 'C       '} ${code(from)} ${code(from + used)} ${code(hour + start)} ${code(hour + start + length)}`)
    if (c.speed && c.speed !== 1) lines.push(`M2   AX             ${(whole * c.speed).toFixed(1).padStart(5, '0')}                ${code(from)}`)
    lines.push(`* FROM CLIP NAME: ${f.name}`, '')
  }
  for (const c of all.clips) event(c, files.get(c.source)?.sound ? 'B' : 'V', frames(c.start), c.dissolve ? frames(c.dissolve) : 0)
  for (const o of all.overs) if (o.kind !== 'grade') event(o, 'V2', frames(o.start), 0)
  for (const s of all.sounds) event(s, 'A', frames(s.start), 0)
  return `${lines.join('\r\n')}\r\n`
}
