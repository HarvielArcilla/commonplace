// commonMusic's mixer: a strip for each track, with its effects, how much
// goes to the shared room and echo, its place, and its level.

import { setTrack, addEffect, setEffect, removeEffect, moveEffect, MASTER, SILENT } from '@commonplace/music/model'
import { EFFECTS } from '@commonplace/music/sounds'
import { el, svg, openMenu } from './ui.js'

const dbName = (x) => (x <= SILENT ? '−∞' : `${x > 0 ? '+' : ''}${x.toFixed(1)}`)

export const effectMenu = (v, track, anchor) => openMenu(anchor, Object.entries(EFFECTS).filter(([type]) => type !== 'duck' || track !== MASTER).map(([type, [name]]) => ({
  label: name,
  hint: { eq: 'Louder or quieter by pitch', squeeze: 'Evens out loud and quiet', limit: 'Louder, and never over', drive: 'Warm to broken up', crush: 'Like an old machine', filter: 'Only lows, or only highs', chorus: 'Wider, as if several', phaser: 'Sweeping', shake: 'Louder and quieter, or side to side', echo: 'On the beat', room: 'A room of its own', width: 'Narrower or wider', duck: 'Out of the way of another track' }[type],
  onSelect: () => {
    v.step()
    const others = v.song.tracks.filter((t) => t.id !== track)
    const id = addEffect(v.ydoc, track, type, type === 'duck' ? { under: (others.find((t) => t.kind === 'drums') || others[0])?.id } : {})
    v.pick({ track, effect: id })
  }
})), { label: 'Add an effect' })

export function createMixer (v) {
  const root = el('div', { class: 'mu-mixer', role: 'group', 'aria-label': 'Mixer' })
  const strips = new Map()

  function strip (id) {
    const get = () => (id === MASTER ? v.song.master : v.song.tracks.find((t) => t.id === id))
    const name = el('span', { class: 'mu-strip-name' })
    const effects = el('div', { class: 'mu-strip-fx' })
    const knob = (label, field, lo, hi, home, fmt) => {
      const input = el('input', { type: 'range', min: String(lo), max: String(hi), step: '0.01', 'aria-label': label, title: `${label}. Double-click to put it back.`, oninput: () => { setTrack(v.ydoc, id, { [field]: Number(input.value) }); show(Number(input.value)) }, ondblclick: () => setTrack(v.ydoc, id, { [field]: home }) })
      const says = el('span', {})
      const show = (x) => { says.textContent = fmt(x); const u = (y) => ((y - lo) / (hi - lo)) * 100; const [a, b] = [u(home), u(x)].sort((m, n) => m - n); input.style.setProperty('--from', `${a}%`); input.style.setProperty('--to', `${b}%`) }
      return { node: el('label', { class: 'mu-knob' }, el('span', {}, label), input, says), set (x) { if (document.activeElement !== input) input.value = String(x); input.disabled = v.ro; show(x) } }
    }
    const pct = (x) => `${Math.round(x * 100)}`
    const pan = knob('Pan', 'pan', -1, 1, 0, (x) => (Math.abs(x) < 0.01 ? 'C' : `${x < 0 ? 'L' : 'R'}${Math.round(Math.abs(x) * 100)}`))
    const sends = id === MASTER ? [] : [knob('Room', 'room', 0, 1, 0, pct), knob('Echo', 'echo', 0, 1, 0, pct)]
    const fader = el('input', { type: 'range', class: 'mu-fader', min: '0', max: '1', step: '0.005', 'aria-label': 'Volume', oninput: () => { setTrack(v.ydoc, id, { volume: v.fromFader(Number(fader.value)) }) }, ondblclick: () => setTrack(v.ydoc, id, { volume: 0 }) })
    const level = el('span', { class: 'mu-db' })
    const [bar, peak] = [el('i', { class: 'mu-bar' }), el('span', { class: 'mu-peak', title: 'The highest it has been. Click to begin again.', onclick: () => { top = 0 } })]
    let top = 0
    const button = (what, letter, label) => el('button', { type: 'button', class: `mu-toggle ${what}`, title: label, 'aria-label': label, onclick: () => { v.step(); setTrack(v.ydoc, id, { [what]: !get()[what] || null }) } }, letter)
    const [mute, solo] = [button('mute', 'M', 'Mute'), button('solo', 'S', 'Only this one')]
    const out = el('select', { class: 'mu-out', 'aria-label': 'Goes through', title: 'Goes through', onchange: () => { v.step(); setTrack(v.ydoc, id, { out: out.value || null }) } })
    const node = el('div', { class: `mu-strip${id === MASTER ? ' master' : ''}`, onpointerdown: (e) => { if (!e.target.closest('input, button, select')) v.pick({ track: id }) } },
      effects, el('div', { class: 'mu-knobs' }, ...sends.map((s) => s.node), pan.node),
      el('div', { class: 'mu-level' }, fader, el('div', { class: 'mu-bars' }, bar), el('div', { class: 'mu-numbers-db' }, peak, level)),
      id === MASTER ? el('div', { class: 'mu-strip-buttons' }) : el('div', { class: 'mu-strip-buttons' }, mute, solo), id === MASTER ? null : out, name)
    return {
      node,
      draw () {
        const t = get()
        node.style.setProperty('--c', id === MASTER ? 'var(--ink-faint)' : t.color)
        node.classList.toggle('picked', v.picked.track === id)
        name.textContent = t.name
        name.title = t.name
        pan.set(t.pan)
        if (sends.length) { sends[0].set(t.room); sends[1].set(t.echo) }
        const volume = v.volumeOf(t)
        if (document.activeElement !== fader) fader.value = String(v.toFader(volume))
        fader.disabled = v.ro || Boolean(t.curves.volume)
        fader.title = t.curves.volume ? 'Its volume is drawn over the song' : ''
        level.textContent = dbName(volume)
        mute.setAttribute('aria-pressed', String(t.mute))
        solo.setAttribute('aria-pressed', String(t.solo))
        for (const b of [mute, solo, out]) b.disabled = v.ro
        const buses = v.song.tracks.filter((x) => x.kind === 'bus' && x.id !== id)
        out.hidden = t.kind === 'bus'
        out.replaceChildren(el('option', { value: '' }, buses.length ? 'Everything' : 'Out'), ...buses.map((b) => el('option', { value: b.id, selected: b.id === t.out ? '' : null }, b.name)))
        effects.replaceChildren(...t.effects.map((e) => {
          const n = el('button', { type: 'button', class: `mu-fx${e.off ? ' off' : ''}`, draggable: v.ro ? null : 'true', 'aria-pressed': String(v.picked.effect === e.id), title: 'Click to change it. Double-click to turn it off or on.', onclick: () => v.pick({ track: id, effect: e.id }), ondblclick: () => { if (!v.ro) setEffect(v.ydoc, e.id, { off: e.off ? null : true }) }, oncontextmenu: (ev) => { ev.preventDefault(); if (!v.ro) removeEffect(v.ydoc, e.id) } }, EFFECTS[e.type][0])
          n.addEventListener('dragstart', (ev) => { ev.dataTransfer.setData('application/x-commonplace-effect', JSON.stringify([id, e.id])) })
          n.addEventListener('dragover', (ev) => { if (ev.dataTransfer.types.includes('application/x-commonplace-effect')) ev.preventDefault() })
          n.addEventListener('drop', (ev) => { ev.preventDefault(); const [from, fx] = JSON.parse(ev.dataTransfer.getData('application/x-commonplace-effect')); if (fx === e.id) return; v.step(); if (from !== id) setEffect(v.ydoc, fx, { track: id }); moveEffect(v.ydoc, v.read().by(id), fx, e.id) })
          return n
        }), ...(v.ro ? [] : [el('button', { type: 'button', class: 'mu-fx add', title: 'Add an effect', 'aria-label': 'Add an effect', onclick: (e) => effectMenu(v, id, e.currentTarget) }, svg(v.plus))]))
      },
      meter (x) {
        top = Math.max(top, x)
        const u = v.toFader(20 * Math.log10(Math.max(1e-6, x)))
        bar.style.setProperty('--level', String(Math.min(1, u)))
        bar.classList.toggle('over', x > 1)
        const says = top > 1e-3 ? dbName(20 * Math.log10(top)) : ''
        if (peak.textContent !== says) { peak.textContent = says; peak.classList.toggle('over', top > 1) }
      },
      again () { top = 0 }
    }
  }

  return {
    root,
    draw () {
      const ids = [...v.song.tracks.map((t) => t.id), MASTER]
      ids.forEach((id, i) => {
        if (!strips.has(id)) strips.set(id, strip(id))
        const s = strips.get(id)
        if (root.children[i] !== s.node) root.insertBefore(s.node, root.children[i] || null)
        s.draw()
      })
      for (const [id, s] of strips) if (!ids.includes(id)) { s.node.remove(); strips.delete(id) }
    },
    meters (level) { for (const [id, s] of strips) s.meter(level(id)) },
    again () { for (const s of strips.values()) s.again() },
    tools: () => [],
    focus () {}
  }
}
