// commonDesign: commonBoard's canvas for posters, social images and
// interface mockups. No DOM code.
//
// Beyond a board's shapes, a design has:
//   frame      a page of a set size (a poster, a post, a phone screen):
//              { x, y, w, h, name, color (its background) }. Shapes on it
//              carry parent: frameId, move with it and are cut to it.
//   image      { x, y, w, h, src: a data: URL, kept in the file }
//   component  a design made once ({ name }), its shapes inside it (parent)
//   instance   a copy of a component ({ ref: componentId }), drawn from it,
//              so changing the component changes every copy.
// and style on any shape: fill (color), stroke, strokeWidth, radius,
// opacity, font, weight, align.

export const FRAME_SIZES = [
  ['Poster', [['A4', 794, 1123], ['US Letter', 816, 1056], ['A3', 1123, 1587]]],
  ['Social', [['Square post', 1080, 1080], ['Portrait post', 1080, 1350], ['Story', 1080, 1920], ['Wide post', 1200, 675]]],
  ['Screens', [['Phone', 390, 844], ['Tablet', 834, 1194], ['Laptop', 1440, 900], ['Slide', 1920, 1080]]]
]

export const FONTS = {
  serif: '"Iowan Old Style", Charter, "Sitka Text", Cambria, Georgia, serif',
  sans: '-apple-system, BlinkMacSystemFont, "Segoe UI Variable Display", "Segoe UI", system-ui, sans-serif',
  display: '"Didot", "Bodoni 72", "Bodoni MT", "Playfair Display", Georgia, serif',
  rounded: '"SF Pro Rounded", "Nunito", "Varela Round", system-ui, sans-serif',
  mono: 'ui-monospace, "SF Mono", Menlo, Consolas, monospace'
}
export const FONT_NAMES = { serif: 'Serif', sans: 'Sans serif', display: 'Display', rounded: 'Rounded', mono: 'Monospace' }

export const DESIGN_BOXES = { frame: [1080, 1080], image: [320, 240], component: [320, 200], instance: [320, 200] }

// Shapes on a frame or in a component (and those on those...), deepest last.
export function childrenOf (shapes, id) {
  const out = []
  const walk = (pid) => { for (const s of shapes) if (s.parent === pid) { out.push(s); walk(s.id) } }
  walk(id)
  return out
}

// The frame or component a point is on (the smallest, if they overlap).
export function containerAt (shapes, x, y, except = new Set()) {
  let best = null
  for (const s of shapes) {
    if ((s.type !== 'frame' && s.type !== 'component') || except.has(s.id)) continue
    if (x >= s.x && x <= s.x + s.w && y >= s.y && y <= s.y + s.h && (!best || s.w * s.h < best.w * best.h)) best = s
  }
  return best
}

// The order to draw in: by z, each frame or component followed straight
// away by what's on it (so a frame is never drawn over its own shapes).
export function paintOrder (shapes) {
  const ids = new Set(shapes.map((s) => s.id))
  const under = new Map()
  for (const s of shapes) {
    const p = s.parent && ids.has(s.parent) ? s.parent : null
    if (!under.has(p)) under.set(p, [])
    under.get(p).push(s)
  }
  const out = []
  const walk = (pid) => { for (const s of under.get(pid) || []) { out.push(s); walk(s.id) } }
  walk(null)
  return out
}
