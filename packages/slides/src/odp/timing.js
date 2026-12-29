// A slide's animations in an OpenDocument file (<anim:par>): read as what
// boxes do click by click (builds.js), and written the way LibreOffice does.
// (A box arrives whole there: its lines one by one aren't written.)

import { kids, attr, findAll } from '@commonplace/formats/ooxml'
import { alongWay, stepsOf } from '../builds.js'
import { WIDTH, HEIGHT } from '../model.js'

const EXITS = { disappear: 'vanish', 'fade-out': 'fade', descend: 'sink', 'sink-down': 'sink', 'fly-out': 'sink', wipe: 'wipe', 'fade-out-and-zoom': 'shrink', zoom: 'shrink', collapse: 'shrink' }
const STRESS = { 'grow-and-shrink': 'pulse', teeter: 'shake', spin: 'spin', blink: 'flash' }
const PRESETS = { appear: 'appear', 'fade-in': 'fade', ascend: 'rise', 'rise-up': 'rise', 'fly-in': 'rise', descend: 'rise', wipe: 'wipe', 'split': 'wipe', 'fade-in-and-zoom': 'grow', zoom: 'grow', expand: 'grow' }

export const rootsOf = (page) => kids(page).filter((n) => n.name.startsWith('anim:'))

// { acts: Map(shape's id -> { enter, stress, travel, exit }), all }: all is
// false when the slide also moves in ways not shown here.
export function readTiming (page) {
  const acts = new Map()
  let all = true
  let n = 0
  for (const root of rootsOf(page)) {
    const main = findAll(root, 'anim:seq').find((x) => attr(x, 'presentation:node-type') === 'main-sequence')
    const effects = findAll(root, 'anim:par').filter((x) => attr(x, 'presentation:preset-class'))
    if (effects.length && (!main || findAll(root, 'anim:seq').some((x) => attr(x, 'presentation:node-type') === 'interactive-sequence'))) all = false
    for (const click of kids(main)) {
      let first = true
      for (const x of findAll(click, 'anim:par').filter((p) => attr(p, 'presentation:preset-class'))) {
        const of = attr(x, 'presentation:preset-class')
        const kind = { entrance: 'enter', exit: 'exit', emphasis: 'stress', 'motion-path': 'travel' }[of]
        const how = { enter: PRESETS, exit: EXITS, stress: STRESS }[kind]?.[(attr(x, 'presentation:preset-id') || '').replace(/^ooo-(entrance|exit|emphasis)-/, '')]
        const way = kind === 'travel' ? straight(attr(findAll(x, 'anim:animateMotion')[0], 'svg:path')) : null
        const target = kids(x).map((k) => attr(k, 'smil:targetElement')).find(Boolean)
        if (!kind || !target || (kind === 'travel' && !way) || (kind === 'stress' && !how)) { all = false; continue }
        if ((!how && !way) || attr(x, 'presentation:node-type') === 'after-previous') all = false
        if (!acts.has(target)) acts.set(target, {})
        if (acts.get(target)[kind]) all = false; else acts.get(target)[kind] = { ...(way || { how: how || 'fade' }), n: ++n, with: !first, ...(kind === 'enter' ? { lines: false } : {}) }
        first = false
      }
    }
  }
  return { acts, all }
}
// A straight way, or null for one that isn't.
function straight (path) {
  const m = /^\s*M\s*0\s+0\s+L\s*(-?[\d.]+)\s+(-?[\d.]+)\s*E?\s*$/i.exec(path || '')
  return m ? { how: 'move', x: Math.round(m[1] * WIDTH), y: Math.round(m[2] * HEIGHT), bend: 0 } : null
}

// idOf(element id): its shape's id in the file.
export function timingXml (slide, idOf) {
  const steps = stepsOf(slide).map((s) => s.filter((p) => !p.line && idOf(p.id))).filter((s) => s.length)
  if (!steps.length) return ''
  const effect = (part, i) => {
    const { id, kind, how } = part
    const target = `smil:targetElement="${idOf(id)}"`
    const filter = (type, subtype, out) => `<anim:transitionFilter smil:dur="0.5s" ${target} smil:type="${type}" smil:subtype="${subtype}"${out ? ' smil:mode="out"' : ''}/>`
    const move = (name, values) => `<anim:animate smil:dur="0.5s" smil:fill="hold" ${target} smil:attributeName="${name}" smil:values="${values}" smil:keyTimes="0;1"/>`
    const see = (to, begin) => `<anim:set smil:begin="${begin}" smil:dur="0.001s" smil:fill="hold" ${target} smil:attributeName="visibility" smil:to="${to}"/>`
    const whole = (of, preset, sub, inside) => `<anim:par smil:begin="0s" smil:fill="hold" presentation:node-type="${i ? 'with-previous' : 'on-click'}" presentation:preset-class="${of}" presentation:preset-id="${preset}"${sub ? ` presentation:preset-sub-type="${sub}"` : ''}>${inside}</anim:par>`
    if (kind === 'travel') {
      const at = (t) => { const p = alongWay(part, t); return `${(p.x / WIDTH).toFixed(5)} ${(p.y / HEIGHT).toFixed(5)}` }
      // (A curve as short straight pieces.)
      const path = part.bend ? `M 0 0 ${Array.from({ length: 12 }, (_, k) => `L ${at((k + 1) / 12)}`).join(' ')}` : `M 0 0 L ${at(1)}`
      return whole('motion-path', 'ooo-motionpath-line', null, `<anim:animateMotion smil:dur="1s" smil:fill="hold" ${target} svg:path="${path}"/>`)
    }
    if (kind === 'stress') {
      const turn = (by, dur, more = '') => `<anim:animateTransform smil:dur="${dur}"${more} smil:fill="hold" ${target} svg:type="rotate" smil:by="${by}"/>`
      const [preset, xml] = { pulse: ['grow-and-shrink', `<anim:animateTransform smil:dur="0.25s" smil:autoReverse="true" smil:fill="hold" ${target} svg:type="scale" smil:to="1.1,1.1"/>`], shake: ['teeter', turn(3, '0.1s', ' smil:autoReverse="true" smil:repeatCount="3"')], spin: ['spin', turn(360, '0.9s')], flash: ['blink', `<anim:animate smil:dur="0.5s" smil:repeatCount="2" ${target} smil:attributeName="visibility" smil:values="hidden;visible" smil:keyTimes="0;0.5" smil:calcMode="discrete"/>`] }[how]
      return whole('emphasis', `ooo-emphasis-${preset}`, null, xml)
    }
    if (kind === 'exit') {
      const out = filter('fade', 'crossfade', true)
      const [preset, sub, xml] = { vanish: ['disappear', null, ''], fade: ['fade-out', null, out], sink: ['descend', null, out + move('y', 'y;y+.1')], wipe: ['wipe', 'from-left', filter('barWipe', 'leftToRight', true)], shrink: ['fade-out-and-zoom', 'out', move('width', 'width;0') + move('height', 'height;0') + out] }[how]
      return whole('exit', `ooo-exit-${preset}`, sub, xml + see('hidden', how === 'vanish' ? '0s' : '0.499s'))
    }
    const [preset, sub] = { appear: ['appear'], fade: ['fade-in'], rise: ['ascend'], wipe: ['wipe', 'from-left'], grow: ['fade-in-and-zoom', 'in'] }[how]
    const fade = filter('fade', 'crossfade')
    const more = { appear: '', fade, rise: fade + move('x', 'x;x') + move('y', 'y+.1;y'), wipe: filter('barWipe', 'leftToRight'), grow: move('width', '0;width') + move('height', '0;height') + fade }[how]
    return whole('entrance', `ooo-entrance-${preset}`, sub, see('visible', '0s') + more)
  }
  const clicks = steps.map((s) => `<anim:par smil:begin="next" smil:fill="hold"><anim:par smil:begin="0s" smil:fill="hold">${s.map(effect).join('')}</anim:par></anim:par>`).join('')
  return `<anim:par smil:dur="indefinite" smil:restart="never" presentation:node-type="timing-root"><anim:seq smil:dur="indefinite" presentation:node-type="main-sequence">${clicks}</anim:seq></anim:par>`
}
