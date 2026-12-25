// Trying out a design: a frame fills the window, and clicking what's been
// given somewhere to go goes there, as it would in the finished app. A
// shape's `goes` is a frame's id, or 'back'; `comes` how the next one arrives.

import { readyShapes, childrenOf, paintOrder } from '@commonplace/design/model'
import { frameSvg } from '@commonplace/design/render'
import { readMotion } from '@commonplace/design/motion'
import { el, toast } from './ui.js'

export const ARRIVES = [['none', 'At once'], ['fade', 'Fading in'], ['left', 'From the right'], ['right', 'From the left'], ['up', 'From below']]

export function playDesign (v) {
  const all = readyShapes(v.ydoc, undefined, v.measure)
  const frames = all.filter((s) => s.type === 'frame').sort((a, b) => a.y - b.y || a.x - b.x)
  if (!frames.length) return toast('Add a frame first: that’s a screen to try out.')
  const byId = new Map(all.map((s) => [s.id, s]))
  const motion = readMotion(v.ydoc)
  const picked = [...v.selected].map((id) => byId.get(id)).map((s) => { while (s && s.type !== 'frame') s = byId.get(s.parent); return s }).find(Boolean)
  const been = []
  const stage = el('div', { class: 'design-play', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Trying out the design', tabindex: '0' })
  const says = el('p', { class: 'design-play-says' })
  let now = null

  function show (f, how = 'none') {
    now = f
    const [w, h] = [window.innerWidth - 48, window.innerHeight - 72]
    const k = Math.min(1.5, w / f.w, h / f.h)
    const screen = el('div', { class: `design-screen arrives-${how}`, style: `width:${f.w * k}px;height:${f.h * k}px;border-radius:${(f.radius || 0) * k}px` })
    screen.innerHTML = frameSvg(all, f.id, { measure: v.measure })
    const svg = screen.firstElementChild
    svg.setAttribute('width', '100%')
    svg.setAttribute('height', '100%')
    // What can be clicked, the topmost last (so it's on top here too).
    const kids = childrenOf(all, f.id)
    const spots = paintOrder(all).filter((s) => s.goes && kids.some((c) => c.id === s.id)).map((s) => el('button', {
      type: 'button',
      class: 'design-spot',
      'aria-label': s.goes === 'back' ? 'Back' : `Go to ${byId.get(s.goes)?.name || 'a frame'}`,
      style: `left:${(s.x - f.x) * k}px;top:${(s.y - f.y) * k}px;width:${s.w * k}px;height:${s.h * k}px;${s.turn ? `rotate:${s.turn}deg` : ''}`,
      onclick: (e) => { e.stopPropagation(); follow(s) }
    }))
    screen.append(...spots)
    if (kids.some((c) => motion.has(c.id))) moves(f, screen, k)
    // A click that goes nowhere shows what does, for a moment.
    screen.addEventListener('click', () => { screen.classList.remove('hint'); void screen.offsetWidth; screen.classList.add('hint') })
    for (const old of stage.querySelectorAll('.design-screen')) { old.inert = true; old.classList.add('leaving'); setTimeout(() => old.remove(), 260) }
    stage.prepend(screen)
    says.textContent = `${f.name || 'Frame'}${spots.length ? '' : ' · nothing on it goes anywhere yet'} · arrows for the next, Esc to stop`
  }
  // What moves on it, moving: drawn over the still one while it shows.
  async function moves (f, screen, k) {
    const { movingFrame } = await import('./motion-draw.js')
    const moving = await movingFrame({ shapes: all, motion, frame: f.id, scale: k * window.devicePixelRatio })
    const canvas = el('canvas', { class: 'design-moves', width: moving.width, height: moving.height })
    const g = canvas.getContext('2d')
    const began = performance.now()
    const tick = () => {
      if (!screen.isConnected) { moving.close(); return }
      const t = performance.now() - began
      g.clearRect(0, 0, canvas.width, canvas.height)
      moving.drawNow(g, f.loops === false ? Math.min(t, moving.lasts) : t % moving.lasts)
      if (!canvas.isConnected) screen.firstElementChild.after(canvas)
      if (f.loops !== false || t < moving.lasts + 100) requestAnimationFrame(tick)
    }
    tick()
  }
  function follow (s) {
    const to = s.goes === 'back' ? been.pop() : byId.get(s.goes)
    if (to?.type !== 'frame') return
    if (s.goes !== 'back') been.push(now)
    show(to, s.comes || 'none')
  }
  const step = (d) => { const next = frames[frames.indexOf(now) + d]; if (next) { been.push(now); show(next) } }
  const stop = () => { document.removeEventListener('keydown', onKey, true); window.removeEventListener('resize', again); if (document.fullscreenElement) document.exitFullscreen().catch(() => {}); stage.remove(); v.root.focus?.() }
  const again = () => show(now)
  const onKey = (e) => {
    const does = { Escape: stop, ArrowRight: () => step(1), ArrowLeft: () => (been.length ? show(been.pop()) : step(-1)) }[e.key]
    e.stopPropagation()
    if (does) { e.preventDefault(); does() }
  }
  stage.append(says, el('button', { type: 'button', class: 'design-play-stop', 'aria-label': 'Stop', title: 'Stop (Esc)', onclick: stop }, '×'))
  document.body.append(stage)
  document.addEventListener('keydown', onKey, true)
  window.addEventListener('resize', again)
  show(picked || frames[0])
  stage.focus()
}
