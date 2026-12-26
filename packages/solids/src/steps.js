// The steps a model is made by, in order: what each is called, what it needs,
// and what it starts as. The builder (build.js) does them; the window draws
// its panels from these.
//
// A field: [key, kind, label, more]. Kinds:
//   size    a length, as it's typed      angle, count   the same, not lengths
//   pick    one of a few: { of: [[value, label]] }
//   yes     on or off
//   sketch  one of the file's sketches   regions, line, spots   things in it
//   faces, edges, bodies, body, face     things on the model
//   steps   earlier steps                text
// when: only while another field says so.

import { $t } from '@commonplace/words'

const HOW = ['how', 'pick', $t('Result'), { of: [['add', $t('Join')], ['cut', $t('Cut')], ['keep', $t('Intersect')], ['new', $t('New body')]] }]
const THROUGH = (label = $t('End condition')) => ['to', 'pick', label, { of: [['size', $t('Distance')], ['through', $t('Through all')], ['face', $t('Up to face')]] }]
const is = (key, ...values) => (s) => values.includes(s[key])

export const STEPS = {
  sketch: { name: $t('Sketch'), fields: [['on', 'plane', $t('Plane')], ['flip', 'yes', $t('Flip direction')], ['turn', 'angle', $t('Rotation')]] },
  plane: { name: $t('Plane'), make: { on: 'xy', off: '20' }, fields: [['on', 'plane', $t('From')], ['off', 'size', $t('Offset'), { free: true }], ['tilt', 'angle', $t('Angle')], ['tilt2', 'angle', $t('Second angle')]] },
  extrude: {
    name: $t('Extrude'), make: { how: 'add', to: 'size', size: '10' },
    fields: [['regions', 'regions', $t('Shapes')], HOW, THROUGH(), ['size', 'size', $t('Distance'), { free: true, when: is('to', 'size') }], ['face', 'face', $t('solid|Face'), { when: is('to', 'face') }], ['both', 'yes', $t('Symmetric'), { when: is('to', 'size', 'through') }], ['off', 'size', $t('Start offset'), { free: true }], ['taper', 'angle', $t('Draft angle'), { when: is('to', 'size') }], ['wall', 'size', $t('Thin wall, with this thickness')], ['into', 'bodies', $t('Bodies'), { when: (s) => s.how !== 'new' }]]
  },
  revolve: { name: $t('Revolve'), make: { how: 'add', angle: '360' }, fields: [['regions', 'regions', $t('Shapes')], ['axis', 'axis', $t('Axis')], ['angle', 'angle', $t('Angle')], ['both', 'yes', $t('Symmetric'), { when: (s) => Number(s.angle) !== 360 }], HOW, ['into', 'bodies', $t('Bodies'), { when: (s) => s.how !== 'new' }]] },
  sweep: { name: $t('Sweep'), make: { how: 'add' }, fields: [['regions', 'regions', $t('Shapes')], ['path', 'path', $t('Path')], HOW, ['into', 'bodies', $t('Bodies'), { when: (s) => s.how !== 'new' }]] },
  loft: { name: $t('Loft'), make: { how: 'add' }, fields: [['through', 'regionsets', $t('Profiles')], ['straight', 'yes', $t('Ruled surface')], HOW, ['into', 'bodies', $t('Bodies'), { when: (s) => s.how !== 'new' }]] },
  hole: {
    name: $t('Hole'), make: { kind: 'plain', fit: 'normal', screw: '', size: '5', to: 'through', depth: '10' },
    fields: [['spots', 'spots', $t('Position')], ['screw', 'screw', $t('Screw size')], ['fit', 'pick', $t('solid|Fit'), { of: [['close', $t('Close')], ['normal', $t('Normal')], ['loose', $t('Loose fit')], ['tap', $t('Tapped hole')]], when: (s) => Boolean(s.screw) }], ['size', 'size', $t('Diameter'), { when: (s) => !s.screw }], ['kind', 'pick', $t('Top'), { of: [['plain', $t('Plain')], ['bore', $t('Counterbore')], ['sink', $t('Countersink')]] }], ['head', 'size', $t('Head diameter'), { when: (s) => s.kind !== 'plain' && !s.screw }], ['deep', 'size', $t('Head depth'), { when: (s) => s.kind === 'bore' && !s.screw }], ['to', 'pick', $t('End condition'), { of: [['through', $t('Through all')], ['size', $t('Distance')]] }], ['depth', 'size', $t('Depth'), { when: is('to', 'size') }], ['thread', 'yes', $t('Model the thread'), { when: (s) => s.fit === 'tap' && Boolean(s.screw) }], ['into', 'bodies', $t('Bodies')]]
  },
  fillet: { name: $t('Fillet'), make: { edges: [], size: '2' }, fields: [['edges', 'edges', $t('Edges')], ['size', 'size', $t('Radius')], ['end', 'size', $t('End radius')]] },
  chamfer: { name: $t('Chamfer'), make: { edges: [], size: '2' }, fields: [['edges', 'edges', $t('Edges')], ['size', 'size', $t('Distance')], ['other', 'size', $t('Second distance')]] },
  shell: { name: $t('Shell'), make: { faces: [], size: '2' }, fields: [['faces', 'faces', $t('Open faces')], ['size', 'size', $t('Wall thickness')], ['out', 'yes', $t('Walls outward')]] },
  draft: { name: $t('solid|Draft'), make: { faces: [], angle: '3' }, fields: [['faces', 'faces', $t('Faces')], ['face', 'face', $t('Neutral plane')], ['angle', 'angle', $t('Angle'), { free: true }]] },
  pull: { name: $t('Push or pull'), make: { faces: [], size: '5' }, fields: [['faces', 'faces', $t('Faces')], ['size', 'size', $t('Distance'), { free: true }]] },
  thread: { name: $t('Thread'), make: { faces: [] }, fields: [['faces', 'faces', $t('Cylindrical faces')], ['pitch', 'size', $t('thread|Pitch')], ['length', 'size', $t('Length')], ['far', 'yes', $t('Start from the other end')]] },
  mirror: { name: $t('Mirror'), make: { on: 'yz', of: 'bodies' }, fields: [['on', 'plane', $t('Mirror plane')], ['of', 'pick', $t('Repeat'), { of: [['bodies', $t('Bodies')], ['steps', $t('Steps')]] }], ['bodies', 'bodies', $t('Bodies'), { when: is('of', 'bodies') }], ['steps', 'steps', $t('Steps'), { when: is('of', 'steps') }], ['join', 'yes', $t('Merge results'), { when: is('of', 'bodies') }]] },
  row: { name: $t('Linear pattern'), make: { of: 'steps', along: 'x', size: '20', count: '3', along2: 'y', size2: '20', count2: '1' }, fields: [['of', 'pick', $t('Repeat'), { of: [['steps', $t('Steps')], ['bodies', $t('Bodies')]] }], ['steps', 'steps', $t('Steps'), { when: is('of', 'steps') }], ['bodies', 'bodies', $t('Bodies'), { when: is('of', 'bodies') }], ['along', 'axis', $t('Direction')], ['size', 'size', $t('Spacing'), { free: true }], ['count', 'count', $t('Count')], ['along2', 'axis', $t('Second direction')], ['size2', 'size', $t('Spacing'), { free: true }], ['count2', 'count', $t('Count')], ['join', 'yes', $t('Merge results'), { when: is('of', 'bodies') }]] },
  ring: { name: $t('Circular pattern'), make: { of: 'steps', axis: 'z', count: '6', angle: '360' }, fields: [['of', 'pick', $t('Repeat'), { of: [['steps', $t('Steps')], ['bodies', $t('Bodies')]] }], ['steps', 'steps', $t('Steps'), { when: is('of', 'steps') }], ['bodies', 'bodies', $t('Bodies'), { when: is('of', 'bodies') }], ['axis', 'axis', $t('Axis')], ['count', 'count', $t('Count')], ['angle', 'angle', $t('Total angle')], ['join', 'yes', $t('Merge results'), { when: is('of', 'bodies') }]] },
  combine: { name: $t('Combine'), make: { how: 'add', bodies: [] }, fields: [['body', 'body', $t('Body')], ['how', 'pick', $t('Result'), { of: [['add', $t('Join')], ['cut', $t('Cut')], ['keep', $t('Keep the intersection')]] }], ['bodies', 'bodies', $t('Tool bodies')], ['stay', 'yes', $t('Keep the tool bodies')]] },
  split: { name: $t('Split'), make: { on: 'xy' }, fields: [['bodies', 'bodies', $t('Bodies')], ['on', 'plane', $t('Split plane')]] },
  move: { name: $t('Move'), make: { bodies: [], x: '0', y: '0', z: '0' }, fields: [['bodies', 'bodies', $t('Bodies')], ['x', 'size', 'X', { free: true }], ['y', 'size', 'Y', { free: true }], ['z', 'size', 'Z', { free: true }], ['turn', 'angle', $t('Rotation')], ['axis', 'axis', $t('Axis'), { when: (s) => Boolean(s.turn) }], ['scale', 'count', $t('Scale')], ['copy', 'yes', $t('Keep the original')]] },
  put: { name: $t('Mate'), make: { flip: false }, fields: [['face', 'face', $t('Face to move')], ['against', 'face', $t('Mate to')], ['off', 'size', $t('Gap'), { free: true }], ['turn', 'angle', $t('Rotation')], ['flip', 'yes', $t('Flip')], ['middle', 'yes', $t('Align centers')]] },
  drop: { name: $t('Remove'), make: { bodies: [] }, fields: [['bodies', 'bodies', $t('Bodies')]] },
  box: { name: $t('Box'), make: { x: '40', y: '30', z: '20', how: 'new' }, fields: [['on', 'plane', $t('Plane')], ['x', 'size', $t('Width')], ['y', 'size', $t('Depth')], ['z', 'size', $t('Height')], ['round', 'size', $t('Corner radius')], HOW] },
  cylinder: { name: $t('Cylinder'), make: { d: '20', z: '30', how: 'new' }, fields: [['on', 'plane', $t('Plane')], ['d', 'size', $t('Diameter')], ['top', 'size', $t('Top diameter')], ['z', 'size', $t('Height')], HOW] },
  ball: { name: $t('Sphere'), make: { d: '20', how: 'new' }, fields: [['on', 'plane', $t('Plane')], ['d', 'size', $t('Diameter')], HOW] },
  torus: { name: $t('Torus'), make: { d: '40', w: '8', how: 'new' }, fields: [['on', 'plane', $t('Plane')], ['d', 'size', $t('Ring diameter')], ['w', 'size', $t('Thickness')], HOW] },
  coil: { name: $t('Coil'), make: { d: '20', w: '2', pitch: '5', turns: '6', how: 'new' }, fields: [['on', 'plane', $t('Plane')], ['d', 'size', $t('Diameter')], ['w', 'size', $t('Wire diameter')], ['pitch', 'size', $t('thread|Pitch')], ['turns', 'count', $t('Turns')], ['left', 'yes', $t('Left-handed')], HOW] },
  gear: { name: $t('Gear'), make: { module: '2', teeth: '20', z: '10', bore: '8', how: 'new' }, fields: [['on', 'plane', $t('Plane')], ['teeth', 'count', $t('Teeth')], ['module', 'size', $t('Module')], ['z', 'size', $t('Thickness')], ['bore', 'size', $t('Bore')], ['press', 'angle', $t('Pressure angle')], HOW] },
  part: { name: $t('Fastener'), make: { kind: 'cap', screw: 'M6', length: '20' }, fields: [['on', 'plane', $t('Plane')], ['kind', 'pick', $t('Type'), { of: [['cap', $t('Cap screw')], ['hex', $t('Hex bolt')], ['sink', $t('Countersunk screw')], ['nut', $t('Nut')], ['washer', $t('Washer')]] }], ['screw', 'screw', $t('Size'), { must: true }], ['length', 'size', $t('Length'), { when: (s) => !['nut', 'washer'].includes(s.kind) }], ['thread', 'yes', $t('Model the thread'), { when: (s) => s.kind !== 'washer' }]] },
  bring: { name: $t('From a file'), fields: [['file', 'file', $t('File')]] }
}
export const nameOf = (s) => s.name || STEPS[s.type]?.name || $t('Step')

// The fields that show for a step as it is.
export const fieldsOf = (s) => (STEPS[s.type]?.fields || []).filter(([, , , more]) => !more?.when || more.when(s))

// Which ways a face or edge is known: its name says what made it, so it's
// found again when sizes change, and `at` is where it was, to tell apart two
// with one name.
export const sameRef = (a, b) => a.n === b.n && (!a.at || !b.at || Math.hypot(...a.at.map((v, i) => v - b.at[i])) < 1e-3)
