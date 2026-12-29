// A slide's animations in a PowerPoint file (<p:timing>): read as what
// boxes do click by click (builds.js), and written the way PowerPoint does.

import { kids, kid, attr, find, findAll } from '@commonplace/formats/ooxml'
import { alongWay, stepsOf, readEnter } from '../builds.js'
import { WIDTH, HEIGHT } from '../model.js'

// PowerPoint's own numbers for them (and the ones nearest to ours).
const PRESETS = {
  entr: { 1: 'appear', 10: 'fade', 2: 'rise', 37: 'rise', 42: 'rise', 47: 'rise', 22: 'wipe', 3: 'wipe', 18: 'wipe', 23: 'grow', 31: 'grow', 53: 'grow' },
  exit: { 1: 'vanish', 10: 'fade', 2: 'sink', 37: 'sink', 42: 'sink', 47: 'sink', 22: 'wipe', 3: 'wipe', 18: 'wipe', 23: 'shrink', 31: 'shrink', 53: 'shrink' },
  emph: { 6: 'pulse', 26: 'pulse', 32: 'shake', 8: 'spin', 35: 'flash', 27: 'flash' }
}
const KIND = { entr: 'enter', exit: 'exit', emph: 'stress', path: 'travel' }

// Where a path ends and how much it curves: ours have one bend.
function wayOf (path) {
  const n = (path || '').replace(/[eE]\s*$/, '').match(/-?\d*\.?\d+(?:[eE]-?\d+)?/g)?.map(Number)
  if (!n || n.length < 4) return null
  const [x0, y0] = [n[0], n[1]]
  const [x, y] = [(n.at(-2) - x0) * WIDTH, (n.at(-1) - y0) * HEIGHT]
  const curved = /[cC]/.test(path) && n.length === 8
  // (Its middle, how far it is off the straight line there.)
  let bend = 0
  if (curved) {
    const mid = (i) => (n[i] + 3 * n[i + 2] + 3 * n[i + 4] + n[i + 6]) / 8 - n[i]
    const [mx, my] = [mid(0) * WIDTH - x / 2, mid(1) * HEIGHT - y / 2]
    const long = Math.hypot(x, y) || 1
    bend = Math.round(2 * (my * x - mx * y) / long)
  }
  return { way: { how: 'move', x: Math.round(x), y: Math.round(y), bend }, exact: curved || (n.length === 4 && /^\s*M[^a-zA-Z]*L/i.test(path)) }
}

// { acts: Map(spid -> { enter, stress, travel, exit }), all }: all is false
// when the slide also moves in ways not shown here.
export function readTiming (root) {
  const t = kid(root, 'p:timing')
  const acts = new Map()
  if (!t || !find(t, 'p:spTgt')) return { acts, all: true }
  const main = findAll(t, 'p:cTn').find((n) => attr(n, 'nodeType') === 'mainSeq')
  let all = Boolean(main) && !findAll(t, 'p:cTn').some((n) => attr(n, 'nodeType') === 'interactiveSeq')
  let n = 0
  for (const click of kids(kid(main, 'p:childTnLst'), 'p:par')) {
    let first = true
    for (const x of findAll(click, 'p:cTn').filter((c) => attr(c, 'presetClass'))) {
      const target = find(x, 'p:spTgt')
      const of = attr(x, 'presetClass')
      const kind = KIND[of]
      if (!kind || !target) { all = false; continue }
      const way = kind === 'travel' ? wayOf(attr(find(x, 'p:animMotion'), 'path')) : null
      const how = kind === 'travel' ? way?.way.how : PRESETS[of][attr(x, 'presetID')]
      if (attr(x, 'nodeType') === 'afterEffect' || !how || (way && !way.exact)) all = false
      if (!how && of !== 'entr' && of !== 'exit') continue
      const id = attr(target, 'spid')
      if (!acts.has(id)) acts.set(id, {})
      const have = acts.get(id)
      if (have[kind]) { if (kind === 'enter' && find(target, 'p:pRg')) have.enter.lines = true; else all = false } else have[kind] = { ...(way?.way || { how: how || 'fade' }), n: ++n, with: !first, ...(kind === 'enter' ? { lines: false } : {}) }
      first = false
    }
  }
  return { acts, all }
}

// The slide's <p:timing>. spidOf(element id): its number in the file.
export function timingXml (slide, spidOf) {
  const steps = stepsOf(slide).map((s) => s.filter((p) => spidOf(p.id))).filter((s) => s.length)
  if (!steps.length) return ''
  let id = 0
  const next = () => ++id
  const start = (delay) => `<p:stCondLst><p:cond delay="${delay}"/></p:stCondLst>`
  const isWords = (e) => e.type === 'text' || e.type === 'shape'
  const effect = (part, i) => {
    const { id: boxId, kind, how, line } = part
    const e = slide.elements.find((x) => x.id === boxId)
    const spid = spidOf(boxId)
    const target = `<p:tgtEl>${line == null ? `<p:spTgt spid="${spid}"/>` : `<p:spTgt spid="${spid}"><p:txEl><p:pRg st="${line}" end="${line}"/></p:txEl></p:spTgt>`}</p:tgtEl>`
    const outer = next()
    const see = (what, delay) => `<p:set><p:cBhvr><p:cTn id="${next()}" dur="1" fill="hold">${start(delay)}</p:cTn>${target}<p:attrNameLst><p:attrName>style.visibility</p:attrName></p:attrNameLst></p:cBhvr><p:to><p:strVal val="${what}"/></p:to></p:set>`
    const move = (name, ...values) => `<p:anim calcmode="lin" valueType="num"><p:cBhvr><p:cTn id="${next()}" dur="500" fill="hold"/>${target}<p:attrNameLst><p:attrName>${name}</p:attrName></p:attrNameLst></p:cBhvr><p:tavLst>${values.map((v, k) => `<p:tav tm="${Math.round(100000 * k / (values.length - 1))}"><p:val><p:strVal val="${v}"/></p:val></p:tav>`).join('')}</p:tavLst></p:anim>`
    const filter = (f, way = 'in') => `<p:animEffect transition="${way}" filter="${f}"><p:cBhvr><p:cTn id="${next()}" dur="500"/>${target}</p:cBhvr></p:animEffect>`
    const act = {
      enter: () => {
        const more = {
          appear: () => [1, 0, ''],
          fade: () => [10, 0, filter('fade')],
          rise: () => [42, 0, filter('fade') + move('ppt_x', '#ppt_x', '#ppt_x') + move('ppt_y', '#ppt_y+.1', '#ppt_y')],
          wipe: () => [22, 8, filter('wipe(left)')],
          grow: () => [53, 16, move('ppt_w', '0', '#ppt_w') + move('ppt_h', '0', '#ppt_h') + filter('fade')]
        }
        const shown = see('visible', 0)
        const [preset, sub, xml] = more[how]()
        return ['entr', preset, sub, shown + xml]
      },
      exit: () => {
        const [preset, sub, xml] = {
          vanish: () => [1, 0, ''],
          fade: () => [10, 0, filter('fade', 'out')],
          sink: () => [42, 0, filter('fade', 'out') + move('ppt_x', 'ppt_x', 'ppt_x') + move('ppt_y', 'ppt_y', 'ppt_y+.1')],
          wipe: () => [22, 8, filter('wipe(left)', 'out')],
          shrink: () => [53, 16, move('ppt_w', 'ppt_w', '0') + move('ppt_h', 'ppt_h', '0') + filter('fade', 'out')]
        }[how]()
        return ['exit', preset, sub, xml + see('hidden', how === 'vanish' ? 0 : 499)]
      },
      stress: () => {
        const grow = (by) => `<p:animScale><p:cBhvr><p:cTn id="${next()}" dur="250" autoRev="1" fill="hold"/>${target}</p:cBhvr><p:by x="${by}" y="${by}"/></p:animScale>`
        const turn = (by, dur, more = '') => `<p:animRot by="${by}"><p:cBhvr><p:cTn id="${next()}" dur="${dur}" fill="hold"${more}/>${target}<p:attrNameLst><p:attrName>r</p:attrName></p:attrNameLst></p:cBhvr></p:animRot>`
        const [preset, xml] = {
          pulse: () => [26, grow(110000)],
          shake: () => [32, turn(180000, 100, ' autoRev="1" repeatCount="3000"')],
          spin: () => [8, turn(21600000, 900)],
          flash: () => [35, `<p:anim calcmode="discrete" valueType="str"><p:cBhvr><p:cTn id="${next()}" dur="500" repeatCount="2000"/>${target}<p:attrNameLst><p:attrName>style.visibility</p:attrName></p:attrNameLst></p:cBhvr><p:tavLst><p:tav tm="0"><p:val><p:strVal val="hidden"/></p:val></p:tav><p:tav tm="50000"><p:val><p:strVal val="visible"/></p:val></p:tav></p:tavLst></p:anim>`]
        }[how]()
        return ['emph', preset, 0, xml]
      },
      travel: () => {
        const at = (x, y) => `${(x / WIDTH).toFixed(5)} ${(y / HEIGHT).toFixed(5)}`
        // (Our one handle as the two that PowerPoint's curves have.)
        const m = alongWay(part, 0.5)
        const h = { x: 2 * m.x - part.x / 2, y: 2 * m.y - part.y / 2 }
        const path = part.bend ? `M 0 0 C ${at(h.x * 2 / 3, h.y * 2 / 3)} ${at(part.x + (h.x - part.x) * 2 / 3, part.y + (h.y - part.y) * 2 / 3)} ${at(part.x, part.y)} E` : `M 0 0 L ${at(part.x, part.y)} E`
        return ['path', part.bend ? 37 : 0, 0, `<p:animMotion origin="layout" path="${path}" pathEditMode="relative" ptsTypes="AA"><p:cBhvr><p:cTn id="${next()}" dur="1000" fill="hold"/>${target}<p:attrNameLst><p:attrName>ppt_x</p:attrName><p:attrName>ppt_y</p:attrName></p:attrNameLst></p:cBhvr></p:animMotion>`]
      }
    }[kind]
    const [of, preset, sub, xml] = act()
    return `<p:par><p:cTn id="${outer}" presetID="${preset}" presetClass="${of}" presetSubtype="${sub}" fill="hold"${isWords(e) ? ` grpId="${group(boxId, kind)}"` : ''} nodeType="${i ? 'withEffect' : 'clickEffect'}">${start(0)}<p:childTnLst>${xml}</p:childTnLst></p:cTn></p:par>`
  }
  // (Each thing a box with words does has a number of its own there.)
  const groups = new Map()
  const group = (boxId, kind) => { if (!groups.has(boxId)) groups.set(boxId, []); const list = groups.get(boxId); if (!list.includes(kind)) list.push(kind); return list.indexOf(kind) }
  const rootId = next()
  const mainId = next()
  const clicks = steps.map((s) => {
    const [a, b] = [next(), next()]
    return `<p:par><p:cTn id="${a}" fill="hold">${start('indefinite')}<p:childTnLst><p:par><p:cTn id="${b}" fill="hold">${start(0)}<p:childTnLst>${s.map(effect).join('')}</p:childTnLst></p:cTn></p:par></p:childTnLst></p:cTn></p:par>`
  }).join('')
  const built = slide.elements.filter((e) => groups.has(e.id)).flatMap((e) => groups.get(e.id).map((kind, i) => {
    const lines = kind === 'enter' && readEnter(e).lines
    return `<p:bldP spid="${spidOf(e.id)}" grpId="${i}"${lines ? ' build="p"' : ''}${e.type === 'shape' && !lines ? ' animBg="1"' : ''}/>`
  })).join('')
  const turn = (evt, name) => `<p:${name}><p:cond evt="${evt}" delay="0"><p:tgtEl><p:sldTgt/></p:tgtEl></p:cond></p:${name}>`
  return `<p:timing><p:tnLst><p:par><p:cTn id="${rootId}" dur="indefinite" restart="never" nodeType="tmRoot"><p:childTnLst><p:seq concurrent="1" nextAc="seek"><p:cTn id="${mainId}" dur="indefinite" nodeType="mainSeq"><p:childTnLst>${clicks}</p:childTnLst></p:cTn>${turn('onPrev', 'prevCondLst')}${turn('onNext', 'nextCondLst')}</p:seq></p:childTnLst></p:cTn></p:par></p:tnLst>${built ? `<p:bldLst>${built}</p:bldLst>` : ''}</p:timing>`
}
