// The panel beside a song: the whole song's settings, a track's sound and
// effects, or a clip.

import { $t, decimal } from '@commonplace/words'
import { BAR } from '@commonplace/music/time'
import { setSong, setTrack, setParam, setSound, setEffect, removeEffect, moveEffect, setClip, setCurvePoint, removeCurve, CURVE_OF, MASTER, COLORS, SILENT } from '@commonplace/music/model'
import { SOUNDS, PARAMS, EFFECTS, homeOf, effectHome } from '@commonplace/music/sounds'
import { NOTES, SCALES, noteName } from '@commonplace/music/theory'
import { el, svg, toast, cleanError } from './ui.js'
import { icons } from './icons.js'
import { section, slider, choice, press, note } from './studio.js'
import { effectMenu } from './music-mixer.js'

const db = (x) => (x <= SILENT ? '−∞' : `${x > 0 ? '+' : ''}${Math.round(x * 10) / 10} dB`)
const secs = (x) => `${decimal(x / 1e6, 2)} s`
const number = (label, value, onSet, ro) => el('label', { class: 'photo-slider photo-choice' }, el('span', {}, label), el('input', { type: 'text', class: 'num', inputmode: 'decimal', value: String(value), disabled: ro || null, onfocus: (e) => e.target.select(), onkeydown: (e) => { if (e.key === 'Enter') e.target.blur() }, onchange: (e) => { const x = parseFloat(e.target.value.replace(',', '.')); if (Number.isFinite(x)) onSet(x) } }))

// Rows for a set of settings, as sounds.js describes them.
function rows (defs, is, home, set, ro, others = []) {
  return Object.entries(defs).map(([name, def]) => (def[1] === null
    ? choice(def[0], [['', $t('None yet')], ...others], is[name], (x) => set(name, x || null), ro)
    : Array.isArray(def[1])
      ? choice(def[0], def[1], is[name], (x) => set(name, def[1].find(([y]) => String(y) === x)[0]), ro)
      : slider(def[0], is[name], def[1], def[2], def[4], (x) => set(name, x), ro, def[5], home(name, def))))
}

export function songTab (v) {
  const { song, ydoc, ro } = v
  const set = (fields) => { v.step(); setSong(ydoc, fields) }
  return [
    el('div', { class: 'studio-head' }, svg(icons.music), el('h2', {}, $t('Song'))),
    number($t('Tempo'), song.tempo, (x) => set({ tempo: Math.max(20, Math.min(400, Math.round(x * 100) / 100)) }), ro),
    el('div', { class: 'photo-buttons' }, press($t('Tap tempo'), () => v.tap(), { disabled: ro || null, title: $t('Click repeatedly on the beat') })),
    choice($t('Beats per bar'), Array.from({ length: 12 }, (_, i) => [i + 1, String(i + 1)]), song.beats, (x) => set({ beats: Number(x) }), ro),
    choice($t('Beat value'), [[2, $t('Half')], [4, $t('note|Quarter')], [8, $t('Eighth')], [16, $t('Sixteenth')]], song.beat, (x) => set({ beat: Number(x) }), ro),
    choice($t('music|Key'), NOTES.map((n, i) => [i, n]), song.key, (x) => set({ key: Number(x) }), ro),
    choice($t('music|Scale'), Object.entries(SCALES).map(([id, [name]]) => [id, name]), song.scale, (x) => set({ scale: x }), ro),
    slider($t('Swing'), song.swing, 0, 1, 0.01, (x) => setSong(ydoc, { swing: x }), ro, (x) => `${Math.round(x * 100)}%`),
    note(song.tracks.length ? $t('Select a track or clip to edit it. Right-click the ruler to add section markers or tempo changes.') : $t('Add a track to begin.'))
  ]
}

// ---- a track -----------------------------------------------------------------------------------------------

export function trackTab (v, t) {
  const { ydoc, ro } = v
  const master = t.id === MASTER
  const set = (fields) => { v.step(); setTrack(ydoc, t.id, fields) }
  return [
    el('div', { class: 'studio-head' }, svg(v.iconOf(t)[1]), el('h2', {}, t.name), v.closeButton()),
    ...(t.sound ? [soundPart(v, t)] : []),
    ...(t.sound ? PARAMS[t.sound.how].map(([title, defs], i) => {
      const changed = Object.entries(t.params).some(([k, x]) => k in defs && x !== homeOf(t.sound, k))
      return section(i ? `mu-${title}` : 'mu-first', title, () => [
        ...rows(defs, t.params, (name) => homeOf(t.sound, name), (name, x) => setParam(ydoc, t.id, name, x), ro),
        t.sound.how === 'file' && defs.root ? note(t.params.root !== undefined && t.source && v.files.file(t.source).font ? $t('This SoundFont defines the note for each recording.') : $t('Its root note is {noteName}. That key plays it as recorded.', { noteName: noteName(t.params.root) })) : null
      ], { changed, reset: ro ? null : () => { v.step(); ydoc.transact(() => { for (const k of Object.keys(defs)) setParam(ydoc, t.id, k, null) }) } })
    }) : []),
    section('mu-level', $t('Level'), () => [
      slider($t('Volume'), t.volume, SILENT, 6, 0.1, (x) => setTrack(ydoc, t.id, { volume: x }), ro, db),
      slider($t('sound|Pan'), t.pan, -1, 1, 0.01, (x) => setTrack(ydoc, t.id, { pan: x }), ro, (x) => (Math.abs(x) < 0.01 ? $t('Middle') : `${x < 0 ? 'L' : 'R'} ${Math.round(Math.abs(x) * 100)}`)),
      ...(master ? [] : [slider($t('Reverb send'), t.room, 0, 1, 0.01, (x) => setTrack(ydoc, t.id, { room: x }), ro, (x) => `${Math.round(x * 100)}%`), slider($t('Delay send'), t.echo, 0, 1, 0.01, (x) => setTrack(ydoc, t.id, { echo: x }), ro, (x) => `${Math.round(x * 100)}%`)])
    ], { changed: t.volume !== 0 || t.pan !== 0 || t.room > 0 || t.echo > 0, reset: ro ? null : () => set({ volume: null, pan: null, room: null, echo: null }) }),
    ...t.effects.map((e, i) => effectPart(v, t, e, i)),
    ro ? null : el('div', { class: 'photo-buttons mu-add-fx' }, press($t('Add an effect'), (e) => effectMenu(v, t.id, e.currentTarget))),
    master ? null : curvesPart(v, t),
    master ? null : section('mu-look', $t('Color'), () => [el('div', { class: 'mu-colors' }, ...COLORS.map((c) => el('button', { type: 'button', style: `--c:${c}`, 'aria-label': $t('Color {indexOf}', { indexOf: COLORS.indexOf(c) + 1 }), 'aria-pressed': String(c === t.color), disabled: ro || null, onclick: () => set({ color: c }) })))])
  ].filter(Boolean)
}

function soundPart (v, t) {
  const groups = new Map()
  for (const [id, s] of Object.entries(SOUNDS)) if ((s.how === 'drums') === (t.kind === 'drums')) { if (!groups.has(s.group)) groups.set(s.group, []); groups.get(s.group).push([id, s.name]) }
  const file = t.sound.how === 'file'
  const f = file && t.source ? v.files.file(t.source) : null
  const pick = el('select', { class: 'tool-select', 'aria-label': $t('Sound'), disabled: v.ro || null, onchange: () => { if (pick.value === '+') v.pickSample(t.id); else if (pick.value !== 'file') { v.step(); setSound(v.ydoc, t.id, pick.value) } pick.value = t.soundId || 'file' } },
    ...[...groups].map(([name, list]) => el('optgroup', { label: name }, ...list.map(([id, label]) => el('option', { value: id, selected: !file && id === t.soundId ? '' : null }, label)))),
    t.kind === 'drums' ? null : el('optgroup', { label: $t('Files') }, file ? el('option', { value: 'file', selected: '' }, v.nameOf(t.source) || $t('File')) : null, el('option', { value: '+' }, $t('From a recording or SoundFont…'))))
  return el('div', { class: 'mu-sound' },
    el('label', { class: 'photo-slider photo-choice' }, el('span', {}, $t('Sound')), pick),
    f?.font ? choice($t('Preset'), f.font.presets.map((p, i) => [i, $t('{isBank, select, true {Drums: } other {}}{name}', { isBank: p.bank === 128, name: p.name })]), t.preset, (x) => { v.step(); setTrack(v.ydoc, t.id, { preset: Number(x) }) }, v.ro) : null,
    f && f.state !== 'here' ? note({ coming: $t('Loading…'), away: $t('Its file isn’t on this computer yet.'), broken: $t('Its file can’t be read.') }[f.state]) : null,
    v.keyboard(t))
}

function effectPart (v, t, e, i) {
  const [name, defs] = EFFECTS[e.type]
  const { ydoc, ro } = v
  const others = v.song.tracks.filter((x) => x.id !== t.id).map((x) => [x.id, x.name])
  if (v.picked.effect === e.id) v.openParts.add(e.id)
  const part = el('details', { class: `studio-part mu-effect${e.off ? ' off' : ''}`, open: v.openParts.has(e.id) ? '' : null, ontoggle: () => { part.open ? v.openParts.add(e.id) : v.openParts.delete(e.id); fill() } },
    el('summary', {}, el('span', {}, name),
      ro ? null : el('button', { type: 'button', class: 'mu-power', title: e.off ? $t('Turn on') : $t('Bypass'), 'aria-label': e.off ? $t('Turn on') : $t('Bypass'), 'aria-pressed': String(!e.off), onclick: (ev) => { ev.preventDefault(); v.step(); setEffect(ydoc, e.id, { off: e.off ? null : true }) } })))
  const inside = el('div', { class: 'studio-part-body' })
  part.append(inside)
  const fill = () => {
    if (!part.open || inside.firstChild) return
    inside.append(...[
      e.type === 'eq' ? eqGraph(v, t.id, e, defs) : null,
      e.type === 'squeeze' || e.type === 'limit' ? v.reduction(t.id, e.id) : null,
      ...rows(defs, e.is, (_n, def) => effectHome(def), (field, x) => setEffect(ydoc, e.id, { [field]: x }), ro, others),
      ro ? null : el('div', { class: 'photo-buttons' },
        i > 0 ? press($t('Move earlier'), () => { v.step(); moveEffect(ydoc, t, e.id, t.effects[i - 1].id) }) : null,
        i < t.effects.length - 1 ? press($t('Move later'), () => { v.step(); moveEffect(ydoc, t, e.id, t.effects[i + 2]?.id || null) }) : null,
        press($t('Remove'), () => { v.step(); removeEffect(ydoc, e.id) }))
    ].filter(Boolean))
  }
  fill()
  return part
}

// The equalizer as a line, over what's sounding, with its bands to drag.
const POINTS = [['low', 'lowAt'], ['mid', 'midAt'], ['high', 'highAt']]
function eqGraph (v, track, e, defs) {
  const canvas = el('canvas', { class: 'mu-eq', 'aria-hidden': 'true' })
  const c = canvas.getContext('2d')
  const [W, H] = [276, 116]
  const x = (hz) => (Math.log(hz / 20) / Math.log(1000)) * W
  const hzAt = (px) => 20 * 1000 ** (px / W)
  const y = (gain) => H / 2 - (gain / 20) * (H / 2)
  const dpr = window.devicePixelRatio || 1
  canvas.width = W * dpr
  canvas.height = H * dpr
  const at = Float32Array.from({ length: W / 2 }, (_, i) => hzAt(i * 2))
  const heard = new Float32Array(512)
  const now = () => v.read().by(track)?.effects.find((k) => k.id === e.id)?.is || e.is
  function draw () {
    const is = now()
    const look = getComputedStyle(canvas)
    c.setTransform(dpr, 0, 0, dpr, 0, 0)
    c.clearRect(0, 0, W, H)
    c.strokeStyle = look.getPropertyValue('--rule')
    c.lineWidth = 1
    c.beginPath()
    for (const hz of [100, 1000, 10000]) { c.moveTo(x(hz), 0); c.lineTo(x(hz), H) }
    for (const g of [-12, 0, 12]) { c.moveTo(0, y(g)); c.lineTo(W, y(g)) }
    c.stroke()
    if (v.playing) {
      v.engine.spectrum(track, heard)
      const each = v.engine.ctx.sampleRate / 1024
      c.globalAlpha = 0.22
      c.fillStyle = look.getPropertyValue('--accent')
      c.beginPath(); c.moveTo(0, H)
      for (let i = 1; i < 512; i++) c.lineTo(x(i * each), H - Math.max(0, Math.min(1, (heard[i] + 100) / 80)) * H)
      c.lineTo(W, H); c.fill(); c.globalAlpha = 1
    }
    const bands = v.engine.bands(track, e.id)
    if (bands) {
      const total = new Float32Array(at.length).fill(0)
      const [mag, phase] = [new Float32Array(at.length), new Float32Array(at.length)]
      for (const b of bands) { b.getFrequencyResponse(at, mag, phase); for (let i = 0; i < at.length; i++) total[i] += 20 * Math.log10(Math.max(1e-5, mag[i])) }
      c.strokeStyle = look.getPropertyValue('--accent')
      c.lineWidth = 2
      c.beginPath(); total.forEach((g, i) => c.lineTo(i * 2, y(g))); c.stroke()
    }
    for (const [gain, hz] of POINTS) { c.fillStyle = look.getPropertyValue('--ink'); c.beginPath(); c.arc(x(is[hz]), y(is[gain]), 5, 0, 7); c.fill() }
  }
  canvas.addEventListener('pointerdown', (ev) => {
    if (v.ro) return
    const r = canvas.getBoundingClientRect()
    const place = (m) => [Math.max(0, Math.min(W, m.clientX - r.left)), Math.max(0, Math.min(H, m.clientY - r.top))]
    const [px, py] = place(ev)
    const is = now()
    const [gain, hz] = POINTS.reduce((a, b) => (Math.hypot(x(is[b[1]]) - px, (y(is[b[0]]) - py) / 2) < Math.hypot(x(is[a[1]]) - px, (y(is[a[0]]) - py) / 2) ? b : a))
    canvas.setPointerCapture(ev.pointerId)
    v.step()
    const move = (m) => {
      const [qx, qy] = place(m)
      const fits = (name, val) => Math.max(defs[name][1], Math.min(defs[name][2], val))
      setEffect(v.ydoc, e.id, { [hz]: Math.round(fits(hz, hzAt(qx))), [gain]: Math.round(fits(gain, ((H / 2 - qy) / (H / 2)) * 20) * 2) / 2 })
    }
    canvas.addEventListener('pointermove', move)
    canvas.addEventListener('lostpointercapture', () => { canvas.removeEventListener('pointermove', move); v.step(); v.redrawPanel() }, { once: true })
  })
  v.live.set(canvas, draw)
  requestAnimationFrame(draw)
  return canvas
}

function curvesPart (v, t) {
  return section('mu-curves', $t('Automation'), () => [
    choice($t('Draw'), [['', $t('None')], ...Object.entries(CURVE_OF).map(([id, [name]]) => [id, name])], v.curve || '', (x) => { v.curve = x || null; v.draw() }),
    v.curve ? note($t('Click the line above the track to add a point, drag a point to move it, or double-click a point to remove it.')) : note($t('Select a parameter to show its automation line on every track.')),
    v.curve && !v.ro ? el('div', { class: 'photo-buttons' },
      press($t('Fade in'), () => { v.step(); fade(v, t, false) }), press($t('Fade out'), () => { v.step(); fade(v, t, true) }),
      t.curves[v.curve] ? press($t('Clear automation'), () => { v.step(); removeCurve(v.ydoc, t.id, v.curve) }) : null) : null
  ], { changed: Object.keys(t.curves).length > 0 })
}
function fade (v, t, out) {
  const [first, last] = [t.clips[0]?.start ?? 0, Math.max(...t.clips.map((c) => c.start + c.length), BAR(v.song))]
  const long = Math.min(BAR(v.song) * 2, last - first)
  const [, lo, , home] = CURVE_OF[v.curve]
  const full = v.curve === 'volume' ? t.volume : v.curve === 'cutoff' ? home : t[v.curve] || 1
  const points = out ? [[last - long, full], [last, lo]] : [[first, lo], [first + long, full]]
  v.ydoc.transact(() => { for (const [at, value] of points) setCurvePoint(v.ydoc, t.id, v.curve, at, value) })
}

// ---- a clip ------------------------------------------------------------------------------------------------------

export function clipTab (v, clip, track) {
  const { ydoc, ro } = v
  const many = v.picked.clips.size > 1
  const set = (fields) => { v.step(); ydoc.transact(() => { for (const id of v.picked.clips) setClip(ydoc, id, fields) }) }
  const live = (fields) => setClip(ydoc, clip.id, fields)
  const head = el('div', { class: 'studio-head' }, svg(v.iconOf(track)[1]), el('h2', {}, many ? $t('{size} clips', { size: v.picked.clips.size }) : clip.name || track.name), v.closeButton())
  const name = many ? null : el('label', { class: 'photo-slider photo-choice' }, el('span', {}, $t('Name')), el('input', { type: 'text', class: 'num', value: clip.name, placeholder: track.name, disabled: ro || null, onkeydown: (e) => { if (e.key === 'Enter') e.target.blur() }, onchange: (e) => set({ name: e.target.value.trim() || null }) }))
  const common = [
    el('label', { class: 'check' }, el('input', { type: 'checkbox', checked: clip.mute ? '' : null, disabled: ro || null, onchange: (e) => set({ mute: e.target.checked || null }) }), $t('Muted')),
    el('div', { class: 'mu-colors' }, ...COLORS.map((c) => el('button', { type: 'button', style: `--c:${c}`, 'aria-label': $t('Color {indexOf}', { indexOf: COLORS.indexOf(c) + 1 }), 'aria-pressed': String(c === clip.color), disabled: ro || null, onclick: () => set({ color: c === clip.color ? null : c }) }))),
    ro ? null : el('div', { class: 'photo-buttons' }, press($t('Duplicate after'), () => v.repeat()), press($t('Split here'), () => v.cut(), { title: $t('At the playhead (S)') }), press($t('Delete'), () => v.arrange.remove()))
  ]
  if (many) return [head, ...common].filter(Boolean)
  if (!clip.source) {
    const bars = clip.every ? clip.every / BAR(v.song) : 0
    return [head, name,
      choice($t('Repeats'), [[0, $t('No')], ...[0.25, 0.5, 1, 2, 4, 8].map((n) => [n, n < 1 ? $t('Every {n, plural, one {# beat} other {# beats}}', { n: n * v.song.beats }) : $t('Every {n, plural, one {bar} other {{n} bars}}', { n })]), ...(bars && ![0.25, 0.5, 1, 2, 4, 8].includes(bars) ? [[bars, $t('Custom')]] : [])], bars, (x) => set({ every: Number(x) ? Math.round(Number(x) * BAR(v.song)) : null }), ro),
      ...common, note($t('Double-click a clip to edit its notes. Drag its upper right corner to loop it.'))].filter(Boolean)
  }
  const f = v.files.file(clip.source)
  const lasts = clip.lasts
  const takes = v.takesOf(clip)
  const which = takes.length > 1
    ? [
      el('p', { class: 'margin-heading' }, $t('Takes')),
      el('ul', { class: 'mu-takes' }, ...takes.map((t) => el('li', {}, el('button', { type: 'button', 'aria-pressed': String(t.id === clip.take), disabled: ro || null, onclick: () => v.hearTake(clip, t.id) }, t.name)))),
      note($t('To combine takes, split the clip where you want to switch (S), then choose another take for that part.'))
    ]
    : []
  return [head, name, ...which,
    slider($t('Volume'), clip.gain, SILENT, 12, 0.5, (x) => live({ gain: x }), ro, db),
    slider($t('Fade in'), clip.fadeIn, 0, Math.round(lasts / 2), 10000, (x) => live({ fadeIn: x || null }), ro, secs),
    slider($t('Fade out'), clip.fadeOut, 0, Math.round(lasts / 2), 10000, (x) => live({ fadeOut: x || null }), ro, secs),
    slider($t('sound|Pitch'), clip.pitch, -24, 24, 1, (x) => live({ pitch: x || null }), ro, (x) => `${x > 0 ? '+' : ''}${x} st`),
    section('mu-time', $t('sound|Time'), () => [
      note(clip.bpm ? $t('Recorded at {bpm} BPM and played at the song’s {bpm2} BPM: {speed}% speed, with the original pitch.', { bpm: clip.bpm, bpm2: Math.round(v.song.clock.bpm(clip.start) * 100) / 100, speed: Math.round(clip.speed * 100) }) : $t('Plays at its recorded speed, regardless of the song’s tempo.')),
      number($t('Original tempo'), clip.bpm || '', (x) => set({ bpm: x >= 20 && x <= 400 ? Math.round(x * 100) / 100 : null }), ro),
      ro ? null : el('div', { class: 'photo-buttons' },
        press($t('Detect'), async (e) => {
          const b = e.currentTarget
          if (!f.buffer) return
          b.disabled = true
          try { const bpm = await v.tempoOf(f.buffer); if (bpm) set({ bpm }); else toast($t('No clear beat was detected.')) } catch (err) { toast(cleanError(err)) } finally { b.disabled = false }
        }, { title: $t('Detects the recording’s beat so it can follow the song’s tempo') }),
        clip.bpm ? press($t('Match song tempo'), () => { v.step(); setSong(ydoc, { tempo: clip.bpm }) }) : null, clip.bpm ? press($t('Original speed'), () => set({ bpm: null })) : null),
      el('label', { class: 'check' }, el('input', { type: 'checkbox', checked: clip.backwards ? '' : null, disabled: ro || null, onchange: (e) => set({ backwards: e.target.checked || null }) }), $t('Reverse'))
    ].filter(Boolean), { changed: Boolean(clip.bpm || clip.backwards) }),
    ...common,
    f.state === 'here' && f.buffer ? note(`${v.nameOf(clip.source)}: ${decimal(f.buffer.duration)} s, ${decimal(f.buffer.sampleRate / 1000)} kHz`) : note({ coming: $t('Loading…'), away: $t('This recording isn’t on this computer yet.'), broken: $t('This recording can’t be read.'), here: $t('This isn’t an audio file.') }[f.state])
  ].filter(Boolean)
}
