// What a song can be made with, beside it: sounds, patterns, and the
// recordings in the same folder. Clicked, it's put in; dragged, it goes
// where it's dropped. Pointing at one and pressing its button plays it.

import { SOUNDS } from '@commonplace/music/sounds'
import { PATTERNS } from '@commonplace/music/patterns'
import { el, svg } from './ui.js'
import { icons } from './icons.js'
import { FOR } from './music-arrange.js'

export function createLibrary (v) {
  let [tab, find] = ['sounds', '']
  const box = el('div', { class: 'mu-shelf' })
  const search = el('input', { type: 'search', class: 'mu-find', placeholder: 'Find', 'aria-label': 'Find in the library', oninput: () => { find = search.value.trim().toLowerCase(); draw() }, onkeydown: (e) => e.stopPropagation() })
  const tabs = el('div', { class: 'studio-tabs', role: 'tablist' }, ...[['sounds', 'Sounds'], ['patterns', 'Patterns'], ['files', 'Files']].map(([id, name]) => el('button', { type: 'button', role: 'tab', 'data-tab': id, onclick: () => { tab = id; draw() } }, name)))
  const root = el('div', { class: 'mu-library' }, tabs, search, box)

  let stop = null // what's being tried
  const row = (name, icon, what, put, listen, more = null) => {
    const node = el('div', { class: 'mu-item', draggable: v.ro ? null : 'true' },
      el('button', { type: 'button', class: 'mu-try', title: `Hear ${name}`, 'aria-label': `Hear ${name}`, onclick: () => { const on = node.classList.contains('on'); stop?.(); if (on) return; node.classList.add('on'); const end = listen(() => done()); const done = () => { node.classList.remove('on'); if (stop === halt) stop = null }; const halt = () => { end?.(); done() }; stop = halt } }, svg(icons.play)),
      el('button', { type: 'button', class: 'mu-put', disabled: v.ro || null, title: `Put ${name} in the song`, onclick: put }, svg(icon), el('span', {}, name), more ? el('small', {}, more) : null))
    node.addEventListener('dragstart', (e) => { e.dataTransfer.setData(FOR, JSON.stringify(what)); e.dataTransfer.effectAllowed = 'copy' })
    return node
  }
  const group = (name, list) => (list.length ? [el('h3', {}, name), ...list] : [])

  async function draw () {
    for (const b of tabs.children) b.setAttribute('aria-selected', String(b.dataset.tab === tab))
    const wanted = (name) => !find || name.toLowerCase().includes(find)
    if (tab === 'sounds') {
      const groups = [...new Set(Object.values(SOUNDS).map((s) => s.group))]
      box.replaceChildren(...groups.flatMap((g) => group(g, Object.entries(SOUNDS).filter(([, s]) => s.group === g && wanted(`${s.name} ${g}`)).map(([id, s]) => row(s.name, s.how === 'drums' ? icons.drums : icons.keys, { sound: id }, () => v.dropped({ sound: id }), (done) => v.listenSound(id, done))))))
    } else if (tab === 'patterns') {
      const groups = [...new Set(PATTERNS.map((p) => p.group))]
      box.replaceChildren(...groups.flatMap((g) => group(g, PATTERNS.filter((p) => p.group === g && wanted(`${p.name} ${g}`)).map((p) => row(p.name, p.kind === 'drums' ? icons.drums : icons.keys, { pattern: p.name }, () => v.dropped({ pattern: p.name }), (done) => v.listenPattern(p, done), `${p.bars} bar${p.bars === 1 ? '' : 's'}`)))),
        el('p', { class: 'fineprint-plain' }, 'Bass lines, chords and melodies are put in the song’s own key.'))
    } else {
      const files = (await v.near()).filter((f) => wanted(f.name))
      if (tab !== 'files') return
      box.replaceChildren(...files.map((f) => row(f.name, f.font ? icons.keys : icons.sound, { source: f.source, name: f.name, font: f.font }, () => v.dropped({ source: f.source, name: f.name, font: f.font }), (done) => v.listenFile(f, done))),
        el('p', { class: 'fineprint-plain' }, files.length ? 'The sounds in this song’s folder. SoundFonts make instruments; a recording can be a clip or an instrument.' : find ? 'Nothing by that name.' : 'Recordings in this song’s folder are here.'),
        v.ro ? '' : el('button', { type: 'button', class: 'btn', onclick: () => v.bringSound(null, v.at) }, 'Bring in a file…'))
    }
  }
  return { root, draw, quiet: () => stop?.(), changed: () => { if (tab === 'files' && !stop) draw() } }
}
