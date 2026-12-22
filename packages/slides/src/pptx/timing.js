// A slide's animations in a PowerPoint file (<p:timing>): read as boxes
// arriving click by click (builds.js), and written the way PowerPoint does.

import { kids, kid, attr, find, findAll } from '@commonplace/formats/ooxml'
import { stepsOf, readEnter } from '../builds.js'

// PowerPoint's own numbers for them (and the ones nearest to ours).
const PRESETS = { 1: 'appear', 10: 'fade', 2: 'rise', 37: 'rise', 42: 'rise', 47: 'rise', 22: 'wipe', 3: 'wipe', 18: 'wipe', 23: 'grow', 31: 'grow', 53: 'grow' }

// { enters: Map(spid -> enter), all }: all is false when the slide also
// moves in ways not shown here.
export function readTiming (root) {
  const t = kid(root, 'p:timing')
  const enters = new Map()
  if (!t || !find(t, 'p:spTgt')) return { enters, all: true }
  const main = findAll(t, 'p:cTn').find((n) => attr(n, 'nodeType') === 'mainSeq')
  let all = Boolean(main) && !findAll(t, 'p:cTn').some((n) => attr(n, 'nodeType') === 'interactiveSeq' || (attr(n, 'presetClass') && attr(n, 'presetClass') !== 'entr'))
  let n = 0
  for (const click of kids(kid(main, 'p:childTnLst'), 'p:par')) {
    let first = true
    for (const x of findAll(click, 'p:cTn').filter((c) => attr(c, 'presetClass'))) {
      const target = find(x, 'p:spTgt')
      if (attr(x, 'presetClass') !== 'entr' || !target) continue
      if (attr(x, 'nodeType') === 'afterEffect' || !PRESETS[attr(x, 'presetID')]) all = false
      const id = attr(target, 'spid')
      const have = enters.get(id)
      if (have) { if (find(target, 'p:pRg')) have.lines = true } else enters.set(id, { how: PRESETS[attr(x, 'presetID')] || 'fade', n: ++n, with: !first, lines: false })
      first = false
    }
  }
  return { enters, all }
}

// The slide's <p:timing>. spidOf(element id): its number in the file.
export function timingXml (slide, spidOf) {
  const steps = stepsOf(slide).map((s) => s.filter((p) => spidOf(p.id))).filter((s) => s.length)
  if (!steps.length) return ''
  let id = 0
  const next = () => ++id
  const start = (delay) => `<p:stCondLst><p:cond delay="${delay}"/></p:stCondLst>`
  const isWords = (e) => e.type === 'text' || e.type === 'shape'
  const effect = ({ id: boxId, how, line }, i) => {
    const e = slide.elements.find((x) => x.id === boxId)
    const spid = spidOf(boxId)
    const target = `<p:tgtEl>${line == null ? `<p:spTgt spid="${spid}"/>` : `<p:spTgt spid="${spid}"><p:txEl><p:pRg st="${line}" end="${line}"/></p:txEl></p:spTgt>`}</p:tgtEl>`
    const [preset, sub] = { appear: [1, 0], fade: [10, 0], rise: [42, 0], wipe: [22, 8], grow: [53, 16] }[how]
    const outer = next()
    const shown = `<p:set><p:cBhvr><p:cTn id="${next()}" dur="1" fill="hold">${start(0)}</p:cTn>${target}<p:attrNameLst><p:attrName>style.visibility</p:attrName></p:attrNameLst></p:cBhvr><p:to><p:strVal val="visible"/></p:to></p:set>`
    const move = (name, from, to) => `<p:anim calcmode="lin" valueType="num"><p:cBhvr><p:cTn id="${next()}" dur="500" fill="hold"/>${target}<p:attrNameLst><p:attrName>${name}</p:attrName></p:attrNameLst></p:cBhvr><p:tavLst><p:tav tm="0"><p:val><p:strVal val="${from}"/></p:val></p:tav><p:tav tm="100000"><p:val><p:strVal val="${to}"/></p:val></p:tav></p:tavLst></p:anim>`
    const filter = (f) => `<p:animEffect transition="in" filter="${f}"><p:cBhvr><p:cTn id="${next()}" dur="500"/>${target}</p:cBhvr></p:animEffect>`
    const more = {
      appear: () => '',
      fade: () => filter('fade'),
      rise: () => filter('fade') + move('ppt_x', '#ppt_x', '#ppt_x') + move('ppt_y', '#ppt_y+.1', '#ppt_y'),
      wipe: () => filter('wipe(left)'),
      grow: () => move('ppt_w', '0', '#ppt_w') + move('ppt_h', '0', '#ppt_h') + filter('fade')
    }[how]()
    return `<p:par><p:cTn id="${outer}" presetID="${preset}" presetClass="entr" presetSubtype="${sub}" fill="hold"${isWords(e) ? ' grpId="0"' : ''} nodeType="${i ? 'withEffect' : 'clickEffect'}">${start(0)}<p:childTnLst>${shown}${more}</p:childTnLst></p:cTn></p:par>`
  }
  const rootId = next()
  const mainId = next()
  const clicks = steps.map((s) => {
    const [a, b] = [next(), next()]
    return `<p:par><p:cTn id="${a}" fill="hold">${start('indefinite')}<p:childTnLst><p:par><p:cTn id="${b}" fill="hold">${start(0)}<p:childTnLst>${s.map(effect).join('')}</p:childTnLst></p:cTn></p:par></p:childTnLst></p:cTn></p:par>`
  }).join('')
  const built = slide.elements.filter((e) => readEnter(e) && spidOf(e.id) && isWords(e))
    .map((e) => `<p:bldP spid="${spidOf(e.id)}" grpId="0"${readEnter(e).lines ? ' build="p"' : ''}${e.type === 'shape' && !readEnter(e).lines ? ' animBg="1"' : ''}/>`).join('')
  const turn = (evt, name) => `<p:${name}><p:cond evt="${evt}" delay="0"><p:tgtEl><p:sldTgt/></p:tgtEl></p:cond></p:${name}>`
  return `<p:timing><p:tnLst><p:par><p:cTn id="${rootId}" dur="indefinite" restart="never" nodeType="tmRoot"><p:childTnLst><p:seq concurrent="1" nextAc="seek"><p:cTn id="${mainId}" dur="indefinite" nodeType="mainSeq"><p:childTnLst>${clicks}</p:childTnLst></p:cTn>${turn('onPrev', 'prevCondLst')}${turn('onNext', 'nextCondLst')}</p:seq></p:childTnLst></p:cTn></p:par></p:tnLst>${built ? `<p:bldLst>${built}</p:bldLst>` : ''}</p:timing>`
}
