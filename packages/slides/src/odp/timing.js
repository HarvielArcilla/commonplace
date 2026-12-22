// A slide's animations in an OpenDocument file (<anim:par>): read as boxes
// arriving click by click (builds.js), and written the way LibreOffice does.
// (A box arrives whole there: its lines one by one aren't written.)

import { kids, attr, findAll } from '@commonplace/formats/ooxml'
import { stepsOf } from '../builds.js'

const PRESETS = { appear: 'appear', 'fade-in': 'fade', ascend: 'rise', 'rise-up': 'rise', 'fly-in': 'rise', descend: 'rise', wipe: 'wipe', 'split': 'wipe', 'fade-in-and-zoom': 'grow', zoom: 'grow', expand: 'grow' }

export const rootsOf = (page) => kids(page).filter((n) => n.name.startsWith('anim:'))

// { enters: Map(shape's id -> enter), all }: all is false when the slide
// also moves in ways not shown here.
export function readTiming (page) {
  const enters = new Map()
  let all = true
  let n = 0
  for (const root of rootsOf(page)) {
    const main = findAll(root, 'anim:seq').find((x) => attr(x, 'presentation:node-type') === 'main-sequence')
    const effects = findAll(root, 'anim:par').filter((x) => attr(x, 'presentation:preset-class'))
    if (effects.length && (!main || findAll(root, 'anim:seq').some((x) => attr(x, 'presentation:node-type') === 'interactive-sequence'))) all = false
    for (const click of kids(main)) {
      let first = true
      for (const x of findAll(click, 'anim:par').filter((p) => attr(p, 'presentation:preset-class'))) {
        const how = PRESETS[(attr(x, 'presentation:preset-id') || '').replace('ooo-entrance-', '')]
        const target = kids(x).map((k) => attr(k, 'smil:targetElement')).find(Boolean)
        if (attr(x, 'presentation:preset-class') !== 'entrance' || !target) { all = false; continue }
        if (!how || attr(x, 'presentation:node-type') === 'after-previous') all = false
        if (!enters.has(target)) enters.set(target, { how: how || 'fade', n: ++n, with: !first, lines: false })
        first = false
      }
    }
  }
  return { enters, all }
}

// idOf(element id): its shape's id in the file.
export function timingXml (slide, idOf) {
  const steps = stepsOf(slide).map((s) => s.filter((p) => !p.line && idOf(p.id))).filter((s) => s.length)
  if (!steps.length) return ''
  const effect = ({ id, how }, i) => {
    const target = `smil:targetElement="${idOf(id)}"`
    const [preset, sub] = { appear: ['appear'], fade: ['fade-in'], rise: ['ascend'], wipe: ['wipe', 'from-left'], grow: ['fade-in-and-zoom', 'in'] }[how]
    const filter = (type, subtype) => `<anim:transitionFilter smil:dur="0.5s" ${target} smil:type="${type}" smil:subtype="${subtype}"/>`
    const move = (name, values) => `<anim:animate smil:dur="0.5s" smil:fill="hold" ${target} smil:attributeName="${name}" smil:values="${values}" smil:keyTimes="0;1"/>`
    const fade = filter('fade', 'crossfade')
    const more = { appear: '', fade, rise: fade + move('x', 'x;x') + move('y', 'y+.1;y'), wipe: filter('barWipe', 'leftToRight'), grow: move('width', '0;width') + move('height', '0;height') + fade }[how]
    return `<anim:par smil:begin="0s" smil:fill="hold" presentation:node-type="${i ? 'with-previous' : 'on-click'}" presentation:preset-class="entrance" presentation:preset-id="ooo-entrance-${preset}"${sub ? ` presentation:preset-sub-type="${sub}"` : ''}><anim:set smil:begin="0s" smil:dur="0.001s" smil:fill="hold" ${target} smil:attributeName="visibility" smil:to="visible"/>${more}</anim:par>`
  }
  const clicks = steps.map((s) => `<anim:par smil:begin="next" smil:fill="hold"><anim:par smil:begin="0s" smil:fill="hold">${s.map(effect).join('')}</anim:par></anim:par>`).join('')
  return `<anim:par smil:dur="indefinite" smil:restart="never" presentation:node-type="timing-root"><anim:seq smil:dur="indefinite" presentation:node-type="main-sequence">${clicks}</anim:seq></anim:par>`
}
