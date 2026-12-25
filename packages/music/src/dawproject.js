// DAWproject files (.dawproject): the open format Bitwig, Studio One, Cubase
// and others share whole songs in. Tracks, clips, notes, recordings, levels,
// tempo and marks go across; instruments and effects are each program's own,
// so they stay behind. (github.com/bitwig/dawproject)

import { $t } from '@commonplace/words'
import { DOMParser } from '@xmldom/xmldom'
import JSZip from 'jszip'
import { openZip } from '@commonplace/formats/zip'
import { TPQ, clockOf } from './time.js'
import { MASTER, gainOf } from './model.js'

const kids = (n, name) => Array.from(n?.childNodes || []).filter((c) => c.nodeType === 1 && (!name || c.nodeName === name))
const kid = (n, name) => kids(n, name)[0]
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c])
const round = (x) => Math.round(x * 1e6) / 1e6
const MAX = 4e9

// files: source -> { name, bytes, rate, channels, seconds }, for each recording.
export async function writeDawProject (song, files) {
  const zip = new JSZip()
  let n = 0
  const id = () => `id${n++}`
  const beats = (t) => round(t / TPQ)
  const track = new Map([...song.tracks, song.master].map((t) => [t.id, { track: id(), channel: id() }]))
  const paths = new Map()
  for (const [source, f] of files) {
    let path = `audio/${f.name.replace(/[/\\:*?"<>|]+/g, '-')}`
    while ([...paths.values()].includes(path)) path = path.replace(/(\.\w+)?$/, ' 2$1')
    paths.set(source, path)
    zip.file(path, f.bytes, { compression: 'STORE' })
  }
  const channel = (t) => `<Channel audioChannels="2"${t.id === MASTER ? '' : ` destination="${track.get(t.out).channel}"`} role="${t.id === MASTER ? 'master' : t.kind === 'bus' ? 'submix' : 'regular'}" solo="${t.solo}" id="${track.get(t.id).channel}"><Mute value="${t.mute}" id="${id()}" name="Mute"/><Pan max="1.0" min="0.0" unit="normalized" value="${round((t.pan + 1) / 2)}" id="${id()}" name="Pan"/><Volume max="2.0" min="0.0" unit="linear" value="${round(gainOf(t.volume))}" id="${id()}" name="Volume"/></Channel>`
  const clip = (c) => {
    const head = `time="${beats(c.start)}" duration="${beats(c.length)}"${c.name ? ` name="${esc(c.name)}"` : ''}${c.mute ? ' enable="false"' : ''}`
    if (!c.source) return `<Clip ${head} playStart="${beats(c.from)}"${c.every ? ` loopStart="0.0" loopEnd="${beats(c.every)}"` : ''}><Notes id="${id()}">${c.notes.map((x) => `<Note time="${beats(x.at)}" duration="${beats(x.length)}" channel="0" key="${x.pitch}" vel="${round(x.velocity / 127)}" rel="${round(x.velocity / 127)}"/>`).join('')}</Notes></Clip>`
    const f = files.get(c.source)
    if (!f) return ''
    return `<Clip ${head} contentTimeUnit="seconds" playStart="${round(c.in / 1e6)}" fadeTimeUnit="seconds" fadeInTime="${round(c.fadeIn / 1e6)}" fadeOutTime="${round(c.fadeOut / 1e6)}"><Audio channels="${f.channels}" duration="${round(f.seconds)}" sampleRate="${f.rate}" id="${id()}"><File path="${esc(paths.get(c.source))}"/></Audio></Clip>`
  }
  const tempo = id()
  const xml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Project version="1.0"><Application name="commonplace" version="1.0"/><Transport><Tempo max="666.0" min="20.0" unit="bpm" value="${song.tempo}" id="${tempo}" name="Tempo"/><TimeSignature denominator="${song.beat}" numerator="${song.beats}" id="${id()}"/></Transport><Structure>${[...song.tracks, song.master].map((t) => `<Track contentType="${t.kind === 'audio' ? 'audio' : t.kind === 'bus' ? 'audio notes' : 'notes'}" loaded="true" id="${track.get(t.id).track}" name="${esc(t.name)}" color="${t.color}">${channel(t)}</Track>`).join('')}</Structure><Arrangement id="${id()}"><Lanes timeUnit="beats" id="${id()}">${song.tracks.filter((t) => t.clips.length).map((t) => `<Lanes track="${track.get(t.id).track}" id="${id()}"><Clips id="${id()}">${t.clips.map(clip).join('')}</Clips></Lanes>`).join('')}</Lanes>${song.marks.length ? `<Markers id="${id()}">${song.marks.map((m) => `<Marker time="${beats(m.at)}" name="${esc(m.name)}"/>`).join('')}</Markers>` : ''}${song.tempos.length ? `<TempoAutomation unit="bpm" id="${id()}"><Target parameter="${tempo}"/>${[{ at: 0, bpm: song.tempo }, ...song.tempos].map((c) => `<RealPoint time="${beats(c.at)}" value="${c.bpm}" interpolation="hold"/>`).join('')}</TempoAutomation>` : ''}</Arrangement></Project>`
  zip.file('project.xml', xml)
  zip.file('metadata.xml', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<MetaData/>')
  return zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' })
}

// { song, files: [{ path, bytes }] }: its recordings, for whoever's opening
// it to keep; a clip's source is the path till then.
export async function readDawProject (bytes) {
  const zip = await openZip(bytes, { max: MAX })
  const part = zip.file('project.xml')
  if (!part) throw new Error($t('This isn’t a DAWproject file.'))
  let root = null
  try { root = new DOMParser({ onError () {} }).parseFromString((await part.async('text')).replace(/^\uFEFF/, ''), 'text/xml')?.documentElement } catch {}
  if (root?.nodeName !== 'Project') throw new Error($t('This isn’t a DAWproject file.'))
  const num = (el, name, or = 0) => { const x = parseFloat(el?.getAttribute(name)); return Number.isFinite(x) ? x : or }
  const transport = kid(root, 'Transport')
  const beat = num(kid(transport, 'TimeSignature'), 'denominator', 4)
  const song = { tempo: num(kid(transport, 'Tempo'), 'value', 120), beats: Math.max(1, Math.min(16, num(kid(transport, 'TimeSignature'), 'numerator', 4))), beat: [2, 4, 8, 16].includes(beat) ? beat : 4, key: 0, scale: 'major', tempos: [], marks: [], tracks: [] }
  const arrangement = kid(root, 'Arrangement')
  const at = (el, name) => Math.max(0, Math.round(num(el, name) * TPQ))
  for (const p of kids(kid(arrangement, 'TempoAutomation'), 'RealPoint')) { if (at(p, 'time') === 0) song.tempo = num(p, 'value', song.tempo); else song.tempos.push({ at: at(p, 'time'), bpm: num(p, 'value', song.tempo) }) }
  for (const m of kids(kid(arrangement, 'Markers'), 'Marker')) song.marks.push({ at: at(m, 'time'), name: m.getAttribute('name') || '' })
  const clock = clockOf(song.tempo, song.tempos)

  const tracks = new Map()
  const channels = new Map()
  const walk = (box) => {
    for (const t of kids(box, 'Track')) {
      const c = kid(t, 'Channel')
      const role = c?.getAttribute('role')
      const linear = num(kid(c, 'Volume'), 'value', 1)
      const what = {
        id: t.getAttribute('id'), name: t.getAttribute('name') || '', kind: role === 'master' ? 'master' : role === 'submix' || role === 'effect' ? 'bus' : /^\s*audio\s*$/.test(t.getAttribute('contentType') || '') ? 'audio' : 'notes',
        volume: linear > 0.001 ? Math.max(-60, Math.min(6, Math.round(200 * Math.log10(linear)) / 10)) : -60, pan: Math.max(-1, Math.min(1, round(num(kid(c, 'Pan'), 'value', 0.5) * 2 - 1))),
        mute: kid(c, 'Mute')?.getAttribute('value') === 'true', solo: c?.getAttribute('solo') === 'true', to: c?.getAttribute('destination'), clips: []
      }
      const color = (t.getAttribute('color') || '').slice(0, 7)
      if (/^#[0-9a-f]{6}$/i.test(color)) what.color = color.toLowerCase()
      if (c) channels.set(c.getAttribute('id'), what)
      tracks.set(what.id, what)
      walk(t)
    }
  }
  walk(kid(root, 'Structure'))

  const wanted = new Set()
  // unit: what times inside are in, 'beats' or 'seconds'.
  const clips = (box, t, unit) => {
    for (const c of kids(box, 'Clip')) {
      const time = num(c, 'time')
      const start = Math.max(0, Math.round(unit === 'seconds' ? clock.ticks(time) : time * TPQ))
      const inside = c.getAttribute('contentTimeUnit') || kid(c, 'Clips')?.getAttribute('timeUnit') || unit
      const lasts = num(c, 'duration', 4)
      const end = unit === 'seconds' ? clock.ticks(time + lasts) : start + lasts * TPQ
      const made = { name: c.getAttribute('name') || '', start, mute: c.getAttribute('enable') === 'false' }
      const notes = kid(c, 'Notes') || Array.from(c.getElementsByTagName('Notes'))[0]
      const audio = Array.from(c.getElementsByTagName('Audio'))[0]
      if (notes) {
        const k = inside === 'seconds' ? (TPQ * song.tempo) / 60 : TPQ
        const every = c.hasAttribute('loopEnd') ? Math.round((num(c, 'loopEnd') - num(c, 'loopStart')) * k) : 0
        const length = Math.max(1, Math.round(end - start))
        t.clips.push({ ...made, length, from: Math.round(num(c, 'playStart') * k), ...(every > 0 && every < length ? { every } : {}), notes: kids(notes, 'Note').map((x) => ({ at: Math.max(0, Math.round(num(x, 'time') * k)), length: Math.max(1, Math.round(num(x, 'duration') * k)), pitch: Math.max(0, Math.min(127, num(x, 'key', 60))), velocity: Math.max(1, Math.min(127, Math.round(num(x, 'vel', 0.8) * 127))) })) })
      } else if (audio) {
        const file = kid(audio, 'File')
        const path = file?.getAttribute('path')
        if (!path || file.getAttribute('external') === 'true') continue
        const inner = Array.from(c.getElementsByTagName('Clip')).at(-1) || c
        const starts = (inner.getAttribute('contentTimeUnit') || inside) === 'seconds' ? num(inner, 'playStart') : (num(inner, 'playStart') * 60) / song.tempo
        const seconds = Math.min(clock.seconds(end) - clock.seconds(start), Math.max(0.01, num(audio, 'duration', 1e9) - starts))
        const fade = (name) => Math.round(1e6 * (c.getAttribute('fadeTimeUnit') === 'seconds' ? num(c, name) : (num(c, name) * 60) / song.tempo))
        wanted.add(path)
        t.kind = 'audio'
        t.clips.push({ ...made, source: path, in: Math.round(starts * 1e6), out: Math.round((starts + seconds) * 1e6), ...(c.hasAttribute('fadeInTime') ? { fadeIn: fade('fadeInTime') } : {}), ...(c.hasAttribute('fadeOutTime') ? { fadeOut: fade('fadeOutTime') } : {}) })
      }
    }
  }
  const lanes = (box, t, unit) => {
    for (const l of kids(box)) {
      if (l.nodeName === 'Lanes') lanes(l, tracks.get(l.getAttribute('track')) || t, l.getAttribute('timeUnit') || unit)
      if (l.nodeName === 'Clips') { const on = tracks.get(l.getAttribute('track')) || t; if (on) clips(l, on, l.getAttribute('timeUnit') || unit) }
    }
  }
  lanes(arrangement, null, 'beats')

  const files = []
  for (const path of wanted) { const f = zip.file(path); if (f) files.push({ path, bytes: await f.async('uint8array') }) }
  const here = new Set(files.map((f) => f.path))
  for (const t of tracks.values()) {
    const { to, ...track } = t
    track.clips = track.clips.filter((c) => !c.source || here.has(c.source))
    if (t.kind === 'master') { song.master = { volume: t.volume }; continue }
    const out = channels.get(to)
    if (out?.kind === 'bus') track.out = out.id
    if (!t.color) delete track.color
    song.tracks.push(track)
  }
  return { song, files, missing: wanted.size - files.length }
}
