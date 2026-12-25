// Models to start from. Each is worked out from the values at the top of its
// list, so it's a part to change more than a part to look at.

import { $t } from '@commonplace/words'
import { writePlan } from './model.js'

const P = (x, y) => ({ t: 'point', x, y })
const L = (a, b) => ({ t: 'line', a, b })
const rule = (how, ...of) => ({ t: 'rule', how, of })
const size = (how, value, x, y, ...of) => ({ t: 'size', how, value, x, y, of })

// A rectangle round the middle of a sketch, w by h, sized by what's written.
const block = (w, h, sw, sh) => ({
  a: P(-w / 2, -h / 2), b: P(w / 2, -h / 2), c: P(w / 2, h / 2), d: P(-w / 2, h / 2),
  ab: L('a', 'b'), bc: L('b', 'c'), cd: L('c', 'd'), da: L('d', 'a'), ac: { ...L('a', 'c'), aux: true },
  r1: rule('level', 'ab'), r2: rule('upright', 'bc'), r3: rule('level', 'cd'), r4: rule('upright', 'da'), r5: rule('middle', 'o', 'ac'),
  w: size('length', sw, 0, -h / 2 - 8, 'ab'), h: size('length', sh, w / 2 + 8, 0, 'bc')
})
const faces = (s, ...names) => names.map((n) => ({ n: `${s}.${n}` }))
const edge = (s, a, b) => ({ n: [`${s}.${a}`, `${s}.${b}`].sort().join('|') })

const plans = {
  case: {
    name: $t('Box with a lid'), description: $t('For something to go in: walls, rounded corners and a lid that fits, for a 3D printer. Change the sizes at the top.'),
    unit: 'mm',
    values: [['width', '80'], ['depth', '50'], ['height', '30'], ['wall', '2'], ['round', '6'], ['slack', '0.2']],
    steps: [
      { id: 'base', type: 'sketch', on: 'xy', name: $t('Outline') },
      { id: 'body', type: 'extrude', regions: { sketch: 'base' }, how: 'new', to: 'size', size: 'height' },
      { id: 'soft', type: 'fillet', edges: [edge('body', 'ab', 'bc'), edge('body', 'bc', 'cd'), edge('body', 'cd', 'da'), edge('body', 'ab', 'da')], size: 'round' },
      { id: 'hollow', type: 'shell', faces: faces('body', 'end'), size: 'wall' },
      { id: 'lidat', type: 'plane', on: 'xy', off: 'height + 12', name: $t('Where the lid is') },
      { id: 'lid', type: 'extrude', regions: { sketch: 'base' }, how: 'new', to: 'size', size: 'wall', off: 'height + 12' },
      { id: 'lidsoft', type: 'fillet', edges: [edge('lid', 'ab', 'bc'), edge('lid', 'bc', 'cd'), edge('lid', 'cd', 'da'), edge('lid', 'ab', 'da')], size: 'round' },
      { id: 'lipline', type: 'sketch', on: 'lidat', name: $t('Lip') },
      { id: 'lip', type: 'extrude', regions: { sketch: 'lipline' }, how: 'add', to: 'size', size: '-4', wall: 'wall' },
      { id: 'lipsoft', type: 'fillet', edges: [edge('lip', 'ab', 'bc'), edge('lip', 'bc', 'cd'), edge('lip', 'cd', 'da'), edge('lip', 'ab', 'da')], size: 'round - wall - slack' }
    ],
    sketches: { base: block(80, 50, 'width', 'depth'), lipline: block(75.6, 45.6, 'width - 2 * (wall + slack)', 'depth - 2 * (wall + slack)') },
    bodies: { body: { name: $t('Box'), color: '#7f9aa8' }, lid: { name: $t('Lid'), color: '#e3ddd0' } }
  },
  bracket: {
    name: $t('Bracket'), description: $t('Two plates at a right angle, with holes for screws and a rib to stiffen them.'),
    unit: 'mm',
    values: [['width', '60'], ['reach', '50'], ['rise', '60'], ['thick', '5']],
    steps: [
      { id: 'side', type: 'sketch', on: 'yz', name: $t('Side') },
      { id: 'angle', type: 'extrude', regions: { sketch: 'side' }, how: 'new', to: 'size', size: 'width', both: true },
      { id: 'inner', type: 'fillet', edges: [edge('angle', 'p34', 'p45')], size: 'thick' },
      { id: 'ribline', type: 'sketch', on: 'yz', name: $t('Rib') },
      { id: 'rib', type: 'extrude', regions: { sketch: 'ribline' }, how: 'add', to: 'size', size: 'thick', both: true },
      { id: 'under', type: 'sketch', on: { n: 'angle.p34' }, name: $t('Holes below') },
      { id: 'low', type: 'hole', spots: { sketch: 'under', of: ['h1', 'h2'] }, screw: 'M5', fit: 'normal', kind: 'sink', to: 'through' },
      { id: 'behind', type: 'sketch', on: { n: 'angle.p45' }, name: $t('Holes behind') },
      { id: 'high', type: 'hole', spots: { sketch: 'behind', of: ['h1', 'h2'] }, screw: 'M5', fit: 'normal', kind: 'sink', to: 'through' }
    ],
    sketches: {
      side: {
        p1: P(0, 0), p2: P(50, 0), p3: P(50, 5), p4: P(5, 5), p5: P(5, 60), p6: P(0, 60),
        p12: L('p1', 'p2'), p23: L('p2', 'p3'), p34: L('p3', 'p4'), p45: L('p4', 'p5'), p56: L('p5', 'p6'), p61: L('p6', 'p1'),
        r1: rule('level', 'p12'), r2: rule('upright', 'p23'), r3: rule('level', 'p34'), r4: rule('upright', 'p45'), r5: rule('level', 'p56'), r6: rule('upright', 'p61'), r7: rule('together', 'p1', 'o'),
        s1: size('length', 'reach', 25, -8, 'p12'), s2: size('length', 'rise', -8, 30, 'p61'), s3: size('length', 'thick', 58, 2.5, 'p23'), s4: size('length', 'thick', 2.5, 68, 'p56')
      },
      ribline: { q1: P(5, 5), q2: P(35, 5), q3: P(5, 40), a: L('q1', 'q2'), b: L('q2', 'q3'), c: L('q3', 'q1'), r1: rule('level', 'a'), r2: rule('upright', 'c'), s1: size('across', 'thick', 2, -4, 'o', 'q1'), s2: size('up', 'thick', -4, 2, 'o', 'q1'), s3: size('length', 'reach * 0.6', 20, 12, 'a'), s4: size('length', 'rise * 0.6', 12, 20, 'c') },
      under: { h1: P(-20, 34), h2: P(20, 34), g: { ...L('h1', 'h2'), aux: true }, m: { ...P(0, 34), aux: true }, r1: rule('middle', 'm', 'g'), r2: rule('on', 'm', 'y'), r3: rule('level', 'g'), s1: size('length', 'width - 20', 0, 44, 'g'), s2: size('up', 'reach * 0.7', 40, 17, 'o', 'm') },
      behind: { h1: P(-20, 42), h2: P(20, 42), g: { ...L('h1', 'h2'), aux: true }, m: { ...P(0, 42), aux: true }, r1: rule('middle', 'm', 'g'), r2: rule('on', 'm', 'y'), r3: rule('level', 'g'), s1: size('length', 'width - 20', 0, 52, 'g'), s2: size('up', 'rise * 0.7', 40, 21, 'o', 'm') }
    },
    bodies: { angle: { name: $t('Bracket'), material: 'aluminum', color: '#c3c7ca' } }
  },
  flange: {
    name: $t('Flange'), description: $t('A round plate with a hub and a ring of bolt holes: any number of them.'),
    unit: 'mm',
    values: [['outside', '100'], ['thick', '10'], ['hub', '44'], ['bore', '24'], ['bolts', '6']],
    steps: [
      { id: 'disc', type: 'cylinder', on: 'xy', d: 'outside', z: 'thick', how: 'new' },
      { id: 'hub', type: 'cylinder', on: 'xy', d: 'hub', z: 'thick * 3', how: 'add' },
      { id: 'root', type: 'fillet', edges: [edge2('disc.end', 'hub.side')], size: 'thick / 3' },
      { id: 'boreline', type: 'sketch', on: { n: 'hub.end' }, name: $t('Bore') },
      { id: 'bore', type: 'extrude', regions: { sketch: 'boreline' }, how: 'cut', to: 'through' },
      { id: 'spot', type: 'sketch', on: { n: 'disc.end' }, name: $t('First bolt hole') },
      { id: 'bolt', type: 'hole', spots: { sketch: 'spot' }, screw: 'M8', fit: 'normal', kind: 'plain', to: 'through' },
      { id: 'ring', type: 'ring', of: 'steps', steps: ['bolt'], axis: 'z', count: 'bolts', angle: '360' },
      { id: 'rim', type: 'chamfer', edges: [edge2('disc.end', 'disc.side'), edge2('hub.end', 'hub.side')], size: '1' }
    ],
    sketches: { boreline: { c: { t: 'circle', c: 'o', r: 12 }, s: size('wide', 'bore', 14, 14, 'c') }, spot: { p: P(36, 0), r: rule('on', 'p', 'x'), s: size('across', '(outside + hub) / 4', 18, -10, 'o', 'p') } },
    bodies: { disc: { name: $t('Flange'), material: 'steel', color: '#8f959c' } }
  },
  knob: {
    name: $t('Knob'), description: $t('Turned on a lathe, with grips round it and a hole for its shaft.'),
    unit: 'mm',
    values: [['across', '40'], ['tall', '22'], ['shaft', '6'], ['grips', '12']],
    steps: [
      { id: 'half', type: 'sketch', on: 'xz', name: $t('Half of it') },
      { id: 'turned', type: 'revolve', regions: { sketch: 'half' }, axis: { sketch: 'half', line: 'y' }, angle: '360', how: 'new' },
      { id: 'gripline', type: 'sketch', on: 'xy', name: $t('A grip') },
      { id: 'grip', type: 'extrude', regions: { sketch: 'gripline' }, how: 'cut', to: 'through' },
      { id: 'grips', type: 'ring', of: 'steps', steps: ['grip'], axis: 'z', count: 'grips', angle: '360' },
      { id: 'hole', type: 'sketch', on: 'xy', name: $t('Shaft') },
      { id: 'socket', type: 'extrude', regions: { sketch: 'hole' }, how: 'cut', to: 'size', size: 'tall * 0.7' }
    ],
    sketches: {
      half: {
        a: P(0, 0), b: P(18, 0), c: P(20, 2), d: P(20, 15), e: P(0, 22), f: P(12, 21.2),
        ab: L('a', 'b'), bc: L('b', 'c'), cd: L('c', 'd'), top: { t: 'curve', through: ['d', 'f', 'e'] }, ea: L('e', 'a'),
        r0: rule('together', 'a', 'o'), r1: rule('level', 'ab'), r2: rule('upright', 'cd'), r3: rule('upright', 'ea'),
        s1: size('across', 'across / 2', 10, -6, 'a', 'c'), s2: size('length', 'tall', -6, 11, 'ea'), s3: size('up', 'tall * 0.68', 27, 8, 'a', 'd'), s4: size('across', '2', 19, -10, 'b', 'c'), s5: size('up', '2', 32, 1, 'b', 'c'), s6: size('across', 'across * 0.3', 6, 27, 'e', 'f'), s7: size('up', 'tall * 0.96', -14, 11, 'a', 'f')
      },
      gripline: { m: P(22.5, 0), c: { t: 'circle', c: 'm', r: 4 }, r: rule('on', 'm', 'x'), s1: size('across', 'across * 0.56', 11, -9, 'o', 'm'), s2: size('wide', 'across / 5', 28, 6, 'c') },
      hole: { c: { t: 'circle', c: 'o', r: 3 }, s: size('wide', 'shaft', 6, 6, 'c') }
    },
    bodies: { turned: { name: $t('Knob'), color: '#33383b' } }
  }
}
function edge2 (a, b) { return { n: [a, b].sort().join('|') } }

export const TEMPLATES = Object.entries(plans).map(([id, p]) => ({
  id: `solid.${id}`,
  name: p.name,
  description: p.description,
  build: (ydoc) => { writePlan(ydoc, { ...p, values: p.values.map(([name, value]) => ({ name, value })) }) }
}))
export const PLANS = plans
