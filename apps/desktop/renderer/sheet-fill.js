// Filling cells from the ones beside them: by dragging the corner of the
// selection, or with Ctrl+D (down) and Ctrl+R (to the right).

import { $t } from '@commonplace/words'
import { fillRange } from '@commonplace/sheets/ranges'
import { grown } from '@commonplace/sheets/merges'
import { usedRange, selRange } from './sheet-tools.js'
import { rowTop, ROW_H } from './sheet-rows.js'
import { el, toast } from './ui.js'

const boxOf = (v, { r0, c0, r1, c1 }) => {
  const left = v.lefts[0] + v.sheet.widths.slice(0, c0).reduce((a, w) => a + w, 0)
  const top = rowTop(v, r0)
  return { left, top, width: v.sheet.widths.slice(c0, c1 + 1).reduce((a, w) => a + w, 0), height: rowTop(v, r1) + ROW_H - top }
}

export function drawFillHandle (v) {
  v.handle ??= el('div', { class: 'fill-handle', title: $t('Drag to fill. Double-click to fill to the end of the data.') })
  if (!v.handle.isConnected) v.scroll.append(v.handle)
  const at = grown(selRange(v.sel), v.sheet.merges)
  // (Not on whole rows or columns, whose corner is at the end of the sheet.)
  v.handle.hidden = !v.writable || at.r1 === v.sheet.rows.length - 1 || at.c1 === v.sheet.cols.length - 1
  if (v.handle.hidden) return
  const b = boxOf(v, at)
  v.handle.style.left = `${b.left + b.width - 4}px`
  v.handle.style.top = `${b.top + b.height - 4}px`
}

function fill (v, from, to) {
  if (to.r0 === from.r0 && to.r1 === from.r1 && to.c0 === from.c0 && to.c1 === from.c1) return
  if (!fillRange(v.ydoc, v.sheetId, from, to)) toast($t('This range contains merged cells. Unmerge them before filling.'))
  v.sel = { r: to.r0, c: to.c0, r2: to.r1, c2: to.c1 }
  v.focus()
}

// Ctrl+D and Ctrl+R: the first row or column of the selection over the rest;
// for one row or column, what's above it or to its left.
export function fillBy (v, way) {
  const at = selRange(v.sel)
  const [a, b] = way === 'down' ? ['r0', 'r1'] : ['c0', 'c1']
  if (at[a] === at[b]) { if (!at[a]) return; at[a]-- }
  if (!fillRange(v.ydoc, v.sheetId, { ...at, [b]: at[a] }, at, { repeat: true })) toast($t('This range contains merged cells. Unmerge them before filling.'))
}

export function wireFill (v, cellAtPoint) {
  const { scroll } = v
  scroll.addEventListener('mousedown', (e) => {
    if (e.target !== v.handle || e.button !== 0) return
    e.preventDefault()
    const from = selRange(v.sel)
    const ghost = el('div', { class: 'fill-ghost' })
    scroll.append(ghost)
    let to = from
    const move = (ev) => {
      const p = cellAtPoint(ev)
      if (!p) return
      const [below, right] = [p.r > from.r1 ? p.r - from.r1 : p.r < from.r0 ? p.r - from.r0 : 0, p.c > from.c1 ? p.c - from.c1 : p.c < from.c0 ? p.c - from.c0 : 0]
      // (One way at a time: whichever it's further.)
      to = !below && !right ? from : Math.abs(below) >= Math.abs(right) ? { ...from, r0: Math.min(from.r0, p.r), r1: Math.max(from.r1, p.r) } : { ...from, c0: Math.min(from.c0, p.c), c1: Math.max(from.c1, p.c) }
      const b = boxOf(v, to)
      Object.assign(ghost.style, { left: `${b.left}px`, top: `${b.top}px`, width: `${b.width}px`, height: `${b.height}px` })
      const edge = scroll.getBoundingClientRect()
      if (ev.clientY > edge.bottom - 24) scroll.scrollTop += ROW_H
      else if (ev.clientY < edge.top + 48) scroll.scrollTop -= ROW_H
      if (ev.clientX > edge.right - 24) scroll.scrollLeft += 30
      else if (ev.clientX < edge.left + 60) scroll.scrollLeft -= 30
    }
    const up = () => {
      window.removeEventListener('mousemove', move)
      window.removeEventListener('mouseup', up)
      ghost.remove()
      fill(v, from, to)
    }
    window.addEventListener('mousemove', move)
    window.addEventListener('mouseup', up)
  })
  // To the end of the column beside it.
  scroll.addEventListener('dblclick', (e) => {
    if (e.target !== v.handle) return
    e.stopPropagation()
    const from = selRange(v.sel)
    const has = (r, c) => c >= 0 && c < v.sheet.cols.length && v.sheet.get(r, c)?.text
    const beside = [from.c0 - 1, from.c1 + 1].find((c) => has(from.r1 + 1, c))
    const end = usedRange(v.sheet)?.r1 ?? 0
    let r = from.r1
    if (beside !== undefined) while (r < end && has(r + 1, beside)) r++
    fill(v, from, { ...from, r1: r })
  }, true)
}
