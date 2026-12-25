// What there is to put in a video, down the left of its editor: the videos,
// pictures and sounds beside it, titles to start from, and effects. Drag one
// onto the timeline, or click it.

import { $t } from '@commonplace/words'
import {
  addClip, moveClip, setClip, addOver, keepDrawing, addTitle, addSound, TRANSITIONS, SECOND
} from '@commonplace/video/model'
import { el, svg, toast, cleanError, openMenu } from './ui.js'
import { icons } from './icons.js'
import { useFaces } from './typefaces.js'
import { note, press } from './studio.js'
import { pickList } from './pick-list.js'

const DRAG = 'text/x-commonplace-clip'
// Titles to start from: [name, how it looks here, what it's made with].
const TITLES = [
  [$t('Title'), 'font:600 17px var(--serif)', { size: 0.1 }],
  [$t('Large'), 'font:800 24px var(--ui)', { size: 0.2, font: 'Inter', weight: 900 }],
  [$t('Lower third'), 'font:600 11px var(--ui);align-self:end;justify-self:start;background:rgba(0,0,0,.6);padding:2px 6px', { x: 0.24, y: 0.85, size: 0.05, font: 'Inter', plate: true, align: 'left', comes: 'slide' }],
  [$t('Rising'), 'font:400 21px "Playfair Display",serif', { size: 0.13, font: 'Playfair Display', weight: 400, comes: 'rise' }],
  [$t('Typewriter'), 'font:13px var(--mono)', { size: 0.06, font: 'JetBrains Mono', weight: 400, comes: 'type' }],
  [$t('Soft'), 'font:500 19px Fraunces,serif', { size: 0.12, font: 'Fraunces', weight: 600 }]
]

export function createLibrary (v, { media, pick }) {
  useFaces(TITLES.map(([, , t]) => t.font).filter(Boolean))
  const body = el('div', { class: 'video-shelf' })
  const tabs = el('div', { class: 'studio-tabs', role: 'tablist' }, ...[['media', $t('Media')], ['titles', $t('Titles')], ['effects', $t('Effects')]].map(([id, name]) =>
    el('button', { type: 'button', role: 'tab', 'data-shelf': id, onclick: () => show(id) }, name)))
  const root = el('aside', { class: 'video-library', 'aria-label': $t('Media type'), hidden: true }, tabs, body)
  const thumbs = new Map() // source -> a small picture, or null while it's made
  let shelf = 'media'
  let listed = ''
  let gone = false

  // One thing on a shelf: thing is what's made of it (put).
  function card (thing, name, face, title, onclick) {
    return el('button', {
      type: 'button',
      class: 'shelf-card',
      draggable: v.writable() ? 'true' : null,
      disabled: v.writable() ? null : '',
      title,
      onclick,
      ondragstart: (e) => { v.carrying = thing; e.dataTransfer.setData(DRAG, '1'); e.dataTransfer.effectAllowed = 'copy' },
      ondragend: () => { v.carrying = null; v.timeline.showDrop(null) }
    }, el('span', { class: 'shelf-face' }, face), el('span', { class: 'shelf-name' }, name))
  }

  function face (n) {
    const icon = svg({ video: icons.film, picture: icons.picture, sound: icons.sound }[n.kind])
    if (n.kind === 'sound') return icon
    const had = thumbs.get(n.source)
    if (had) return el('img', { src: had, alt: '', draggable: 'false' })
    if (had === undefined) { thumbs.set(n.source, null); small(n).then((src) => { thumbs.set(n.source, src || ''); if (src && !gone && icon.isConnected) icon.replaceWith(el('img', { src, alt: '', draggable: 'false' })) }).catch(() => {}) }
    return icon
  }
  async function small (n) {
    const src = await v.url(n.source)
    if (!src) return null
    let from
    if (n.kind === 'picture') from = await createImageBitmap(await (await fetch(src)).blob(), { resizeHeight: 120, resizeQuality: 'medium' })
    else {
      const t = (await media()).thumbnails(src, 120)
      try { for await (const c of t.at([0.5])) from = c } finally { t.close() }
    }
    if (!from) return null
    const c = Object.assign(document.createElement('canvas'), { width: from.width, height: from.height })
    c.getContext('2d').drawImage(from, 0, 0)
    return c.toDataURL('image/jpeg', 0.8)
  }

  async function show (id = shelf, again = true) {
    shelf = id
    for (const b of tabs.children) b.setAttribute('aria-selected', String(b.dataset.shelf === id))
    if (id === 'titles') {
      body.replaceChildren(el('div', { class: 'shelf-grid' }, ...TITLES.map(([name, style, made]) => card({ kind: 'title', made }, name, el('b', { style }, $t('Title')), $t('{name}: click to add at the playhead, or drag to the timeline', { name }), () => put({ kind: 'title', made })))),
        press($t('Captions…'), () => pick('captions'), { title: $t('Speech as text over the video') }))
      listed = ''
      return
    }
    if (id === 'effects') {
      const grade = { kind: 'grade' }
      body.replaceChildren(el('div', { class: 'shelf-grid' }, card(grade, $t('Adjustment clip'), svg(icons.light), $t('Light and color for all clips below it'), () => put(grade))),
        el('p', { class: 'margin-heading' }, $t('Transition between clips')),
        el('div', { class: 'shelf-grid' }, ...TRANSITIONS.map(([how, name]) => card({ kind: 'transition', how }, name, el('i', { class: `shelf-how how-${how}` }), $t('{name}: drag onto a clip, or select the second clip and click', { name }), () => put({ kind: 'transition', how })))))
      listed = ''
      return
    }
    const list = [{ source: '', name: v.name, kind: 'video', self: true }, ...(await v.near()).filter((n) => n.kind)]
    const sig = JSON.stringify(list.map((n) => [n.source, n.name]))
    if (gone || shelf !== 'media' || (!again && sig === listed)) return
    listed = sig
    body.replaceChildren(el('div', { class: 'shelf-grid' }, ...list.map((n) => card(n, n.name, face(n), n.self ? $t('Add this video again') : n.name, (e) => choose(e.currentTarget, n)))),
      press($t('A design…'), (e) => fromDesign(e.currentTarget), { title: $t('An animated frame from commonDesign, such as a lower third, a logo or an end card') }),
      note(list.length > 1 ? $t('Drag an item to the timeline: between clips to insert it, or above them to overlay it.') : $t('Videos, images and audio files from this video’s folder appear here.')))
  }

  // A frame of a design, laid on top from the line on.
  async function fromDesign (button) {
    const { designs, packed } = await import('./video-designs.js')
    pickList(button, {
      items: designs(),
      placeholder: $t('Find a design…'),
      onPick: async (docId) => {
        try {
          const found = await packed({ file: docId, anchor: button })
          if (!found || gone) return
          const { ydoc, player } = v
          const start = Math.max(0, Math.min(player.time, player.all.length - SECOND))
          let id
          ydoc.transact(() => {
            const source = keepDrawing(ydoc, found)
            id = addOver(ydoc, { kind: 'design', source, name: found.name, start, in: 0, out: Math.min(player.all.length - start, found.lasts ? found.lasts * 1000 : 4 * SECOND) })
          })
          pick(id)
        } catch (err) { toast(cleanError(err)) }
      }
    })
  }

  function choose (button, n) {
    if (n.kind === 'sound') { put(n); return }
    openMenu(button, [
      { label: $t('After the selected clip'), icon: icons.clip, onSelect: () => put(n) },
      { label: $t('As an overlay, at the playhead'), icon: icons.layers, onSelect: () => put(n, { over: true }) }
    ], { label: n.name })
  }

  // Puts a thing in the video. where: { time, before (a clip's id, or null
  // for the end), over, on (the clip it was dropped on) }, or at the line.
  async function put (thing, where = {}) {
    if (!v.writable()) return
    const { ydoc, duration, player } = v
    const { length } = player.all
    const time = where.time ?? player.time
    const start = Math.max(0, Math.min(time, length - SECOND))
    try {
      if (thing.kind === 'title') {
        pick(addTitle(ydoc, { text: $t('Title'), start, end: Math.min(length, start + 3 * SECOND), x: 0.5, y: 0.5, ...thing.made }), true)
        player.seek(start + SECOND) // (past its fade, to see it)
        return
      }
      if (thing.kind === 'grade') { pick(addOver(ydoc, { kind: 'grade', source: '', start, in: 0, out: Math.min(5 * SECOND, length - start) })); return }
      if (thing.kind === 'transition') {
        const { clips } = player.all
        const c = clips.find((x) => x.id === (where.on || v.picked)) || clips.find((x) => x.start >= time - SECOND / 2 && x.start > 0)
        if (!c || c === clips[0]) { toast(clips.length > 1 ? $t('Select the incoming clip, or drag this onto it.') : $t('A transition needs two adjacent clips. Split this clip, or add another.')); return }
        setClip(ydoc, duration, c.id, { how: thing.how, dissolve: c.dissolve || Math.min(SECOND, Math.floor((c.end - c.start) / 2)) })
        pick(c.id)
        player.seek(Math.max(0, player.all.clips.find((x) => x.id === c.id).start))
        return
      }
      const long = thing.kind === 'picture' ? 4 * SECOND : await (await media()).durationOf(await v.url(thing.source))
      if (!long) throw new Error($t('This file has nothing to play.'))
      if (gone) return
      v.lengths.set(thing.source, thing.kind === 'picture' ? Infinity : long)
      const { source, name, kind } = thing
      if (kind === 'sound') { pick(addSound(ydoc, { source, name, start: time, in: 0, out: long })); return }
      // (A smaller picture in the corner, to begin with.)
      if (where.over) { pick(addOver(ydoc, { kind, source, name, start, in: 0, out: long, x: 0.74, y: 0.74, size: 0.4 })); return }
      const after = player.all.clips.find((c) => c.id === v.picked)
      let id
      ydoc.transact(() => {
        id = addClip(ydoc, duration, { source, name, kind, length: long }, 'before' in where ? null : after?.id)
        if (where.before) moveClip(ydoc, duration, id, where.before)
      })
      pick(id)
      player.seek(player.all.clips.find((c) => c.id === id).start)
    } catch (err) { toast(cleanError(err)) }
  }

  // Over the timeline: a mark where it would go.
  function wire (timeline) {
    const at = (e) => timeline.where(e, v.carrying)
    timeline.root.addEventListener('dragover', (e) => { if (!v.carrying) return; e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; timeline.showDrop(at(e), v.carrying) })
    timeline.root.addEventListener('dragleave', (e) => { if (!timeline.root.contains(e.relatedTarget)) timeline.showDrop(null) })
    timeline.root.addEventListener('drop', (e) => { if (!v.carrying) return; e.preventDefault(); const [thing, where] = [v.carrying, at(e)]; v.carrying = null; timeline.showDrop(null); put(thing, where) })
  }

  const again = () => { if (!root.hidden && shelf === 'media') show('media', false) }
  window.addEventListener('commonplace:files', again)
  return { root, show, put, wire, destroy () { gone = true; window.removeEventListener('commonplace:files', again) } }
}
