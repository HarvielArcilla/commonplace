// What's shown now takes the place of what was, moving in a little from the
// side it's on: the next sheet from the right, the one before from the left.
// Only in answer to something you did, short enough never to be waited for,
// and not at all for someone whose system asks for less motion. (Menus,
// dialogs and the like are in styles.css, under "motion".)

const LONG = 150 // ms
const EASE = 'cubic-bezier(.2, .7, .2, 1)' // (--snap in styles.css)
const still = matchMedia('(prefers-reduced-motion: reduce)')

export const calmly = () => still.matches

// x, y: where from, in pixels. One already on its way starts again.
export function arrive (node, x = 0, y = 0) {
  if (!node?.isConnected || still.matches) return
  for (const a of node.getAnimations()) if (a.id === 'arrive') a.cancel()
  node.animate([{ opacity: 0.25, translate: `${x}px ${y}px` }, { opacity: 1, translate: '0 0' }], { id: 'arrive', duration: LONG, easing: EASE })
}

// Which way it is from one to another in a list: 1, -1, or 0 when either
// isn't in it.
export function wayTo (list, from, to) {
  const [a, b] = [list.indexOf(from), list.indexOf(to)]
  return a < 0 || b < 0 ? 0 : Math.sign(b - a)
}
