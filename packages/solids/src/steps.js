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

const HOW = ['how', 'pick', 'Result', { of: [['add', 'Join'], ['cut', 'Cut away'], ['keep', 'Keep what’s inside'], ['new', 'New body']] }]
const THROUGH = (label = 'How far') => ['to', 'pick', label, { of: [['size', 'A distance'], ['through', 'All the way through'], ['face', 'Up to a face']] }]
const is = (key, ...values) => (s) => values.includes(s[key])

export const STEPS = {
  sketch: { name: 'Sketch', fields: [['on', 'plane', 'Drawn on'], ['flip', 'yes', 'From behind'], ['turn', 'angle', 'Turned']] },
  plane: { name: 'Plane', make: { on: 'xy', off: '20' }, fields: [['on', 'plane', 'From'], ['off', 'size', 'Away by', { free: true }], ['tilt', 'angle', 'Tilted'], ['tilt2', 'angle', 'And across']] },
  extrude: {
    name: 'Extrude', make: { how: 'add', to: 'size', size: '10' },
    fields: [['regions', 'regions', 'Shapes'], HOW, THROUGH(), ['size', 'size', 'Distance', { free: true, when: is('to', 'size') }], ['face', 'face', 'Face', { when: is('to', 'face') }], ['both', 'yes', 'Both ways', { when: is('to', 'size', 'through') }], ['off', 'size', 'Start away by', { free: true }], ['taper', 'angle', 'Taper', { when: is('to', 'size') }], ['wall', 'size', 'Only a wall, this thick'], ['into', 'bodies', 'Which bodies', { when: (s) => s.how !== 'new' }]]
  },
  revolve: { name: 'Revolve', make: { how: 'add', angle: '360' }, fields: [['regions', 'regions', 'Shapes'], ['axis', 'axis', 'Round'], ['angle', 'angle', 'Angle'], ['both', 'yes', 'Half each way', { when: (s) => Number(s.angle) !== 360 }], HOW, ['into', 'bodies', 'Which bodies', { when: (s) => s.how !== 'new' }]] },
  sweep: { name: 'Sweep', make: { how: 'add' }, fields: [['regions', 'regions', 'Shapes'], ['path', 'path', 'Along'], HOW, ['into', 'bodies', 'Which bodies', { when: (s) => s.how !== 'new' }]] },
  loft: { name: 'Loft', make: { how: 'add' }, fields: [['through', 'regionsets', 'Through'], ['straight', 'yes', 'Straight between them'], HOW, ['into', 'bodies', 'Which bodies', { when: (s) => s.how !== 'new' }]] },
  hole: {
    name: 'Hole', make: { kind: 'plain', fit: 'normal', screw: '', size: '5', to: 'through', depth: '10' },
    fields: [['spots', 'spots', 'Where'], ['screw', 'screw', 'For a screw'], ['fit', 'pick', 'Fit', { of: [['close', 'Close'], ['normal', 'Normal'], ['loose', 'Loose'], ['tap', 'To be tapped']], when: (s) => Boolean(s.screw) }], ['size', 'size', 'Diameter', { when: (s) => !s.screw }], ['kind', 'pick', 'Top', { of: [['plain', 'Plain'], ['bore', 'Counterbore'], ['sink', 'Countersink']] }], ['head', 'size', 'Head’s diameter', { when: (s) => s.kind !== 'plain' && !s.screw }], ['deep', 'size', 'Head’s depth', { when: (s) => s.kind === 'bore' && !s.screw }], ['to', 'pick', 'How far', { of: [['through', 'All the way through'], ['size', 'A distance']] }], ['depth', 'size', 'Depth', { when: is('to', 'size') }], ['thread', 'yes', 'Cut its thread', { when: (s) => s.fit === 'tap' && Boolean(s.screw) }], ['into', 'bodies', 'Which bodies']]
  },
  fillet: { name: 'Round', make: { edges: [], size: '2' }, fields: [['edges', 'edges', 'Edges'], ['size', 'size', 'Radius'], ['end', 'size', 'Radius at the other end']] },
  chamfer: { name: 'Bevel', make: { edges: [], size: '2' }, fields: [['edges', 'edges', 'Edges'], ['size', 'size', 'Distance'], ['other', 'size', 'And on the other side']] },
  shell: { name: 'Hollow', make: { faces: [], size: '2' }, fields: [['faces', 'faces', 'Open at'], ['size', 'size', 'Walls'], ['out', 'yes', 'Walls on the outside']] },
  draft: { name: 'Draft', make: { faces: [], angle: '3' }, fields: [['faces', 'faces', 'Faces'], ['face', 'face', 'From this flat face'], ['angle', 'angle', 'Angle', { free: true }]] },
  pull: { name: 'Push or pull', make: { faces: [], size: '5' }, fields: [['faces', 'faces', 'Faces'], ['size', 'size', 'By', { free: true }]] },
  thread: { name: 'Thread', make: { faces: [] }, fields: [['faces', 'faces', 'On these round faces'], ['pitch', 'size', 'Pitch'], ['length', 'size', 'Length'], ['far', 'yes', 'From the other end']] },
  mirror: { name: 'Mirror', make: { on: 'yz', of: 'bodies' }, fields: [['on', 'plane', 'Across'], ['of', 'pick', 'What', { of: [['bodies', 'Whole bodies'], ['steps', 'Some steps']] }], ['bodies', 'bodies', 'Bodies', { when: is('of', 'bodies') }], ['steps', 'steps', 'Steps', { when: is('of', 'steps') }], ['join', 'yes', 'Join them', { when: is('of', 'bodies') }]] },
  row: { name: 'Repeat in rows', make: { of: 'steps', along: 'x', size: '20', count: '3', along2: 'y', size2: '20', count2: '1' }, fields: [['of', 'pick', 'What', { of: [['steps', 'Some steps'], ['bodies', 'Whole bodies']] }], ['steps', 'steps', 'Steps', { when: is('of', 'steps') }], ['bodies', 'bodies', 'Bodies', { when: is('of', 'bodies') }], ['along', 'axis', 'Along'], ['size', 'size', 'Apart', { free: true }], ['count', 'count', 'How many'], ['along2', 'axis', 'And along'], ['size2', 'size', 'Apart', { free: true }], ['count2', 'count', 'How many'], ['join', 'yes', 'Join them', { when: is('of', 'bodies') }]] },
  ring: { name: 'Repeat in a ring', make: { of: 'steps', axis: 'z', count: '6', angle: '360' }, fields: [['of', 'pick', 'What', { of: [['steps', 'Some steps'], ['bodies', 'Whole bodies']] }], ['steps', 'steps', 'Steps', { when: is('of', 'steps') }], ['bodies', 'bodies', 'Bodies', { when: is('of', 'bodies') }], ['axis', 'axis', 'Round'], ['count', 'count', 'How many'], ['angle', 'angle', 'Over'], ['join', 'yes', 'Join them', { when: is('of', 'bodies') }]] },
  combine: { name: 'Combine', make: { how: 'add', bodies: [] }, fields: [['body', 'body', 'Body'], ['how', 'pick', 'Result', { of: [['add', 'Join'], ['cut', 'Cut away'], ['keep', 'Keep what they share']] }], ['bodies', 'bodies', 'With'], ['stay', 'yes', 'Keep those too']] },
  split: { name: 'Split', make: { on: 'xy' }, fields: [['bodies', 'bodies', 'Bodies'], ['on', 'plane', 'Where']] },
  move: { name: 'Move', make: { bodies: [], x: '0', y: '0', z: '0' }, fields: [['bodies', 'bodies', 'Bodies'], ['x', 'size', 'Across', { free: true }], ['y', 'size', 'Along', { free: true }], ['z', 'size', 'Up', { free: true }], ['turn', 'angle', 'Turned'], ['axis', 'axis', 'Round', { when: (s) => Boolean(s.turn) }], ['scale', 'count', 'Scaled by'], ['copy', 'yes', 'Leave one where it was']] },
  put: { name: 'Put together', make: { flip: false }, fields: [['face', 'face', 'This face'], ['against', 'face', 'Goes against'], ['off', 'size', 'Gap', { free: true }], ['turn', 'angle', 'Turned'], ['flip', 'yes', 'The other way round'], ['middle', 'yes', 'Middle to middle']] },
  drop: { name: 'Remove', make: { bodies: [] }, fields: [['bodies', 'bodies', 'Bodies']] },
  box: { name: 'Box', make: { x: '40', y: '30', z: '20', how: 'new' }, fields: [['on', 'plane', 'On'], ['x', 'size', 'Width'], ['y', 'size', 'Depth'], ['z', 'size', 'Height'], ['round', 'size', 'Rounded by'], HOW] },
  cylinder: { name: 'Cylinder', make: { d: '20', z: '30', how: 'new' }, fields: [['on', 'plane', 'On'], ['d', 'size', 'Diameter'], ['top', 'size', 'Diameter at the top'], ['z', 'size', 'Height'], HOW] },
  ball: { name: 'Sphere', make: { d: '20', how: 'new' }, fields: [['on', 'plane', 'On'], ['d', 'size', 'Diameter'], HOW] },
  torus: { name: 'Torus', make: { d: '40', w: '8', how: 'new' }, fields: [['on', 'plane', 'On'], ['d', 'size', 'Across the middle'], ['w', 'size', 'Thickness'], HOW] },
  coil: { name: 'Coil', make: { d: '20', w: '2', pitch: '5', turns: '6', how: 'new' }, fields: [['on', 'plane', 'On'], ['d', 'size', 'Diameter'], ['w', 'size', 'Wire'], ['pitch', 'size', 'Rise each turn'], ['turns', 'count', 'Turns'], ['left', 'yes', 'Left-handed'], HOW] },
  gear: { name: 'Gear', make: { module: '2', teeth: '20', z: '10', bore: '8', how: 'new' }, fields: [['on', 'plane', 'On'], ['teeth', 'count', 'Teeth'], ['module', 'size', 'Module'], ['z', 'size', 'Thickness'], ['bore', 'size', 'Bore'], ['press', 'angle', 'Pressure angle'], HOW] },
  part: { name: 'Fastener', make: { kind: 'cap', screw: 'M6', length: '20' }, fields: [['on', 'plane', 'On'], ['kind', 'pick', 'What', { of: [['cap', 'Cap screw'], ['hex', 'Hex bolt'], ['sink', 'Countersunk screw'], ['nut', 'Nut'], ['washer', 'Washer']] }], ['screw', 'screw', 'Size', { must: true }], ['length', 'size', 'Length', { when: (s) => !['nut', 'washer'].includes(s.kind) }], ['thread', 'yes', 'Cut its thread', { when: (s) => s.kind !== 'washer' }]] },
  bring: { name: 'From a file', fields: [['file', 'file', 'File']] }
}
export const nameOf = (s) => s.name || STEPS[s.type]?.name || 'Step'

// The fields that show for a step as it is.
export const fieldsOf = (s) => (STEPS[s.type]?.fields || []).filter(([, , , more]) => !more?.when || more.when(s))

// Which ways a face or edge is known: its name says what made it, so it's
// found again when sizes change, and `at` is where it was, to tell apart two
// with one name.
export const sameRef = (a, b) => a.n === b.n && (!a.at || !b.at || Math.hypot(...a.at.map((v, i) => v - b.at[i])) < 1e-3)
