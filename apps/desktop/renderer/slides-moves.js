// commonSlides' animations: the menu that gives a box one, the way a box
// moves along drawn on the slide, and playing a slide's where it's edited.

import { $t } from '@commonplace/words'
import { readSlide, updateElement, WIDTH, HEIGHT } from '@commonplace/slides/model'
import { ENTRANCES, STRESSES, EXITS, alongWay, moveAct, readAct, setAct, stepsOf, turnsOf } from '@commonplace/slides/builds'
import { el, openMenu, toast } from './ui.js'
import { renderSlide, scaled, showSteps } from './slide-render.js'

const KINDS = [
  ['enter', $t('Entrance'), ENTRANCES],
  ['stress', $t('Emphasis'), STRESSES],
  ['travel', $t('Motion path'), null],
  ['exit', $t('Exit'), EXITS]
]

// list: the boxes selected.
export function animateMenu (v, anchor, list) {
  if (!list.length) { toast($t('Select an object first to animate it.')); return }
  const ids = list.map((x) => x.id)
  const slide = readSlide(v.ydoc, v.slideId)
  const steps = stepsOf(slide)
  const turnOf = (kind) => steps.findIndex((s) => s.some((p) => p.id === ids[0] && p.kind === kind)) + 1
  const into = ([kind, label, ways]) => {
    const now = list.map((x) => readAct(x, kind))
    const [first] = now
    const same = first && now.every((x) => x?.how === first.how)
    const set = (patch) => setAct(v.ydoc, v.slideId, ids, kind, patch)
    const curved = kind === 'travel' && first?.bend
    const says = !now.some(Boolean) ? null : kind === 'travel' ? (curved ? $t('Curved') : $t('Straight')) : same ? ways[first.how] : $t('Several')
    return {
      label,
      hint: says && (ids.length === 1 ? $t('{how}, on click {turn}', { how: says, turn: turnOf(kind) }) : says),
      items: [
        { label: $t('None'), checked: !now.some(Boolean), onSelect: () => set({ how: null }) },
        ...(ways
          ? Object.entries(ways).map(([how, name]) => ({ label: name, checked: Boolean(same) && first.how === how, onSelect: () => set({ how }) }))
          : [
              { label: $t('Straight'), hint: $t('Drag its end to where the object goes'), checked: Boolean(first) && !curved, onSelect: () => set({ how: 'move', ...(first ? { bend: 0 } : FIRST_WAY) }) },
              { label: $t('Curved'), hint: $t('Drag its middle to bend it'), checked: Boolean(curved), onSelect: () => set({ how: 'move', ...(first ? {} : FIRST_WAY), bend: 80 }) }
            ]),
        ...(now.some(Boolean)
          ? [
              { sep: true },
              { label: $t('With previous'), checked: now.every((x) => !x || x.with), onSelect: () => set({ with: !now.every((x) => !x || x.with) }) },
              kind === 'enter' && list.some((x) => x.text) && !/\.(odp|otp)$/i.test(v.o.local?.rel || '') ? { label: $t('Line by line'), checked: now.some((x) => x?.lines), onSelect: () => set({ lines: !now.some((x) => x?.lines) }) } : null,
              ids.length === 1 ? { label: $t('Move earlier'), disabled: turnOf(kind) === 1 && !first.with, onSelect: () => moveAct(v.ydoc, v.slideId, ids[0], kind, -1) } : null,
              ids.length === 1 ? { label: $t('Move later'), onSelect: () => moveAct(v.ydoc, v.slideId, ids[0], kind, 1) } : null
            ].filter(Boolean)
          : [])
      ]
    }
  }
  openMenu(anchor, [
    ...KINDS.map(into),
    ...(turnsOf(slide).size ? [{ sep: true }, { label: $t('Play this slide'), onSelect: () => playHere(v) }] : [])
  ], { label: $t('Animate') })
}
const FIRST_WAY = { x: 200, y: 0, bend: 0 }

// The slide's animations one after another, over the slide being edited.
function playHere (v) {
  const steps = stepsOf(readSlide(v.ydoc, v.slideId))
  let done = 0
  let timer = 0
  const over = el('div', { class: 'slide-playing' })
  const stop = () => { clearTimeout(timer); over.remove(); document.removeEventListener('pointerdown', stop, true); document.removeEventListener('keydown', stop, true) }
  const next = () => {
    if (v.gone || !over.isConnected) return
    over.replaceChildren(scaled(showSteps(renderSlide(v.ydoc, v.slideId), steps, done, done > 0), 1))
    timer = setTimeout(done < steps.length ? next : stop, done && steps[done - 1]?.some((p) => p.kind === 'travel') ? 1400 : 950)
    done++
  }
  v.canvas.append(over)
  document.addEventListener('pointerdown', stop, true)
  document.addEventListener('keydown', stop, true)
  next()
}

// ---- the way a box moves ---------------------------------------------------------------------

// Draws it for the selected box, with a handle where it ends and one in its
// middle to bend it by.
export function drawWay (v, e) {
  v.canvas.querySelector('.slide-way')?.remove()
  const way = e && readAct(e, 'travel')
  if (!way || !v.writable) return
  const from = { x: e.x + e.w / 2, y: e.y + e.h / 2 }
  const node = el('div', { class: 'slide-way' })
  const show = (w) => {
    const [mid, end] = [alongWay(w, 0.5), { x: w.x, y: w.y }]
    const q = { x: 2 * mid.x - end.x / 2, y: 2 * mid.y - end.y / 2 }
    // (Every number in it is worked out here.)
    node.innerHTML = `<svg viewBox="0 0 ${WIDTH} ${HEIGHT}" aria-hidden="true"><circle cx="${from.x}" cy="${from.y}" r="4"/><path d="M${from.x} ${from.y}Q${from.x + q.x} ${from.y + q.y} ${from.x + end.x} ${from.y + end.y}"/></svg>`
    for (const [what, p, title] of [['end', end, $t('Where the object goes')], ['bend', mid, $t('Bend the path')]]) node.append(el('span', { class: `way-handle way-${what}`, title, style: `left:${from.x + p.x}px;top:${from.y + p.y}px`, onpointerdown: (ev) => pull(ev, what) }))
  }
  const pull = (ev, what) => {
    ev.preventDefault()
    ev.stopPropagation()
    const target = ev.currentTarget
    const now = { ...way }
    const r = v.canvas.getBoundingClientRect()
    const move = (m) => {
      const p = { x: (m.clientX - r.left) / v.scale - from.x, y: (m.clientY - r.top) / v.scale - from.y }
      if (what === 'end') {
        if (m.shiftKey) { if (Math.abs(p.x) > Math.abs(p.y)) p.y = 0; else p.x = 0 }
        Object.assign(now, { x: Math.round(p.x), y: Math.round(p.y) })
      } else {
        const long = Math.hypot(way.x, way.y) || 1
        const off = 2 * ((p.y - way.y / 2) * way.x - (p.x - way.x / 2) * way.y) / long
        now.bend = Math.abs(off) < 12 && !m.altKey ? 0 : Math.round(off)
      }
      show(now)
    }
    const up = () => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
      if (target && (now.x !== way.x || now.y !== way.y || now.bend !== way.bend)) updateElement(v.ydoc, v.slideId, e.id, { travel: now })
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
  }
  show(way)
  v.canvas.append(node)
}
