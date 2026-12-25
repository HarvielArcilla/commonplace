// The page's size, for the room there is and how the book reads (Margins'
// rules): margins shrink on a small window rather than eat the page, lines
// are a number of letters long, and two pages show only when each can hold a
// comfortable line. No DOM code.

const even = (n) => 2 * Math.round(n / 2)

export function layoutFor (s, W, H) {
  const paged = s.flow === 'paginated'
  const m = Math.round(Math.min(s.marginH, Math.max(14, W * 0.055)))
  const padY = Math.round(Math.min(s.marginV, Math.max(6, H * 0.035)))
  const line = s.lineLength < 130 ? s.lineLength * s.fontSize * 0.5 : Infinity
  // (epub.js puts half the gap inside each edge of each page.)
  const gap = paged ? even(Math.max(s.columnGap, s.fontSize * 2)) : 0
  const room = W - 2 * m + gap
  let cols = 1
  if (paged && s.spread === 'always') cols = 2
  else if (paged && s.spread === 'auto') cols = room / 2 - gap >= Math.max(300, Math.min(line, s.fontSize * 34) * 0.88) ? 2 : 1
  let width, inset
  if (paged) {
    width = even(Math.min(W, cols * (Math.max(160, Math.min(line, room / cols - gap)) + gap)))
    inset = gap / 2
  } else {
    // (Scrolling, it pads a page by a twelfth of its width each side.)
    width = even(Math.min(W, Math.max(160, Math.min(line, W - 2 * m)) * 1.2))
    inset = Math.round(width / 12)
  }
  return { cols, gap, padX: Math.max(0, Math.floor((W - width) / 2)), padY, width, height: Math.max(120, H - 2 * padY), inset }
}

export const sameLayout = (a, b) => Boolean(a && b) && ['cols', 'gap', 'width', 'height'].every((k) => a[k] === b[k])

// The desk around the page, in whole pixels so its edges (and pictures of
// them) are crisp. Its corners round only with a desk to round against.
export function deskFor (s, W, H) {
  const within = (n, most) => Math.max(0, Math.min(most, Number(n) || 0))
  const x = Math.round((W * within(s.deskX, 25)) / 100)
  const y = Math.round((H * within(s.deskY, 15)) / 100)
  return { x, y, radius: x || y ? within(s.pageRadius, 32) : 0 }
}
