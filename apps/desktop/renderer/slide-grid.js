// Tables and charts in the slide editor: typing in a table's cells, its rows
// and columns, and the panel with a chart's numbers.
//
// A table's cells are drawn as they are everywhere else (slide-render.js);
// the one being typed in has an editor in it (v.cell).

import { $t } from '@commonplace/words'
import { readSlide, updateElement, addTable, addChart, slideMap, theme, FIRST_NUMBERS } from '@commonplace/slides/model'
import { readGrid, keyOf, spansOf, cellLook, setCell, setValue, setAbout, insertLine, deleteLine, addLine, removeLine, mergeCells, TABLE_LOOKS } from '@commonplace/slides/grid'
import { createTextEditor } from '@commonplace/slides/editor'
import { CHART_TYPES, STACKS, PALETTE, isRound } from '@commonplace/sheets/chart-draw'
import { literal } from '@commonplace/sheets/formula'
import { el, openMenu, closeMenu } from './ui.js'
import { swatchMenu, FILL_COLORS } from './toolbar.js'
import { cellStyle, fragmentToDom, tableNode, fitTable } from './slide-render.js'

const mapOf = (v, id) => slideMap(v.ydoc, v.slideId)?.get('elements').get(id)
const elementOf = (v, id) => readSlide(v.ydoc, v.slideId)?.elements.find((e) => e.id === id)

// ---- tables ---------------------------------------------------------------------------------

// Draws a table in its box, keeping the cell being typed in as it is.
export function drawTable (v, box, e) {
  const g = readGrid(e.grid)
  const spans = spansOf(g)
  const t = theme(v.ydoc)
  const shape = JSON.stringify([g.rows, g.cols, [...spans.from], [...spans.covered.keys()]])
  if (box.shape !== shape) {
    const typing = v.cell?.id === e.id ? v.cell : null
    if (typing) stopTyping(v)
    box.shape = shape
    box.table?.remove()
    box.table = tableNode(e, t)
    box.sigs = new Map()
    box.node.prepend(box.table)
    if (typing && g.rows.includes(typing.r) && g.cols.includes(typing.c)) queueMicrotask(() => typeIn(v, e.id, typing.r, typing.c))
  }
  fitTable(box.table, e, g)
  for (const td of box.table.querySelectorAll('td')) {
    const [r, c] = td.dataset.cell.split(':')
    const cell = g.cell(r, c)
    const look = cellLook(e, g.rows.indexOf(r), g.cols.indexOf(c), g.rows.length, g.cols.length)
    const sig = JSON.stringify([{ ...cell, text: null }, look, t.fg])
    const words = cell?.text?.toString() || ''
    const seen = box.sigs.get(td.dataset.cell) || []
    if (seen[0] !== sig) td.style.cssText = cellStyle(cell, look)
    td.dataset.valign = cell?.valign || 'top'
    const typing = v.cell && v.cell.id === e.id && v.cell.r === r && v.cell.c === c
    if (seen[1] !== words && !typing) td.replaceChildren(el('div', { class: 'slide-text' }, ...(cell?.text ? fragmentToDom(cell.text) : [])))
    box.sigs.set(td.dataset.cell, [sig, typing ? null : words])
    td.classList.toggle('picked', inRange(v, e.id, g, r, c))
  }
  box.node.style.height = 'auto'
  box.node.style.minHeight = `${e.h}px`
  box.node.querySelectorAll('.table-grip').forEach((n) => n.remove())
  if (v.selected === e.id && v.writable) box.node.append(...grips(v, e, g))
}

// What's picked: a rectangle of cells, or the one being typed in.
const inRange = (v, id, g, r, c) => {
  const k = v.picked
  if (!k || k.id !== id) return false
  const between = (list, a, b, x) => { const [i, j, n] = [a, b, x].map((y) => list.indexOf(y)); return n >= Math.min(i, j) && n <= Math.max(i, j) }
  return between(g.rows, k.from[0], k.to[0], r) && between(g.cols, k.from[1], k.to[1], c)
}

export function pickedCells (v, e) {
  const g = readGrid(e.grid)
  const all = g.rows.flatMap((r) => g.cols.map((c) => [r, c]))
  if (v.cell?.id === e.id && !v.picked) return [[v.cell.r, v.cell.c]]
  return v.picked?.id === e.id ? all.filter(([r, c]) => inRange(v, e.id, g, r, c)) : all
}

// A change to how the picked cells (or all of them) look.
export function patchCells (v, e, patch) {
  v.ydoc.transact(() => { for (const [r, c] of pickedCells(v, e)) setCell(e.grid, r, c, patch) })
}

export const cellOf = (v, e) => { const [r, c] = pickedCells(v, e)[0]; const g = readGrid(e.grid); const look = cellLook(e, g.rows.indexOf(r), g.cols.indexOf(c), g.rows.length, g.cols.length); const x = g.cell(r, c) || {}; return { ...x, bold: x.bold ?? look.bold, color: x.color || look.color } }

export function typeIn (v, id, r, c, at = 'end') {
  const box = v.boxes.get(id)
  const td = box?.table?.querySelector(`td[data-cell="${keyOf(r, c)}"]`)
  if (!td || !v.writable) return
  if (v.cell && v.cell.id === id && v.cell.r === r && v.cell.c === c) return
  stopTyping(v)
  const text = setCell(mapOf(v, id).get('grid'), r, c, {}).get('text')
  const host = el('div', { class: 'slide-cell' })
  td.replaceChildren(host)
  const cell = v.cell = { id, r, c, td }
  v.picked = null
  cell.editor = createTextEditor({ element: host, fragment: text, onUpdate: () => v.sync(), onFocus: () => v.sync(), onBlur: () => {} })
  cell.editor.commands.focus(at)
  v.sync()
}

export function stopTyping (v) {
  const c = v.cell
  if (!c) return
  v.cell = null
  c.editor.destroy()
  // (Drawn as it is now.)
  const box = v.boxes.get(c.id)
  box?.sigs?.delete(keyOf(c.r, c.c))
  const cell = elementOf(v, c.id)?.grid.get('cells').get(keyOf(c.r, c.c))
  c.td.replaceChildren(el('div', { class: 'slide-text' }, ...(cell ? fragmentToDom(cell.get('text')) : [])))
}

// Pressing on a table that's selected: types in a cell, or picks several by
// dragging or with Shift. False if it's by the edge, where it moves.
export function pressCell (v, ev, id) {
  const td = ev.target.closest('td[data-cell]')
  if (!td) return false
  const [r, c] = td.dataset.cell.split(':')
  if (v.cell && v.cell.td === td && !ev.shiftKey) { v.picked = null; return true }
  const b = v.boxes.get(id).node.getBoundingClientRect()
  if (!v.cell && Math.min(ev.clientX - b.left, b.right - ev.clientX, ev.clientY - b.top, b.bottom - ev.clientY) < 5) return false
  ev.preventDefault()
  if (ev.shiftKey && (v.cell?.id === id || v.picked?.id === id)) {
    const from = v.picked?.id === id ? v.picked.from : [v.cell.r, v.cell.c]
    stopTyping(v)
    v.picked = { id, from, to: [r, c] }
    v.draw()
    return true
  }
  const point = { left: ev.clientX, top: ev.clientY }
  typeIn(v, id, r, c)
  const at = v.cell?.editor.view.posAtCoords(point)
  if (at) v.cell.editor.commands.focus(at.pos)
  const move = (e2) => {
    const to = document.elementFromPoint(e2.clientX, e2.clientY)?.closest?.('td[data-cell]')
    if (!to || !v.boxes.get(id)?.node.contains(to)) return
    const cell = to.dataset.cell.split(':')
    if (!v.picked && cell.join() === [r, c].join()) return
    if (v.cell) stopTyping(v)
    v.picked = { id, from: [r, c], to: cell }
    v.draw()
  }
  const up = () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up) }
  window.addEventListener('pointermove', move)
  window.addEventListener('pointerup', up)
  return true
}

// Tab goes to the next cell, and past the last one makes a row.
export function tabCell (v, back) {
  const { id, r, c } = v.cell
  const g = readGrid(elementOf(v, id).grid)
  const { covered } = spansOf(g)
  const all = g.rows.flatMap((x) => g.cols.map((y) => [x, y])).filter(([x, y]) => !covered.has(keyOf(x, y)))
  const i = all.findIndex(([x, y]) => x === r && y === c) + (back ? -1 : 1)
  if (i < 0) return
  if (all[i]) { typeIn(v, id, ...all[i], 'all'); return }
  const row = addLine(mapOf(v, id), 'rows', g.rows.length)
  stopTyping(v)
  v.draw()
  typeIn(v, id, row, g.cols[0])
}

export function clearPicked (v, e) {
  v.ydoc.transact(() => { for (const [r, c] of pickedCells(v, e)) { const text = setCell(e.grid, r, c, {}).get('text'); if (text.length > 1) text.delete(1, text.length - 1); const p = text.get(0); if (p?.nodeName === 'paragraph') p.delete(0, p.length); else text.delete(0, text.length) } })
}

// Lines between columns and rows, to drag.
function grips (v, e, g) {
  const box = v.boxes.get(e.id)
  const out = []
  for (const kind of ['cols', 'rows']) {
    const sizes = g[kind].map((id) => g.about(id).size || 20)
    const total = sizes.reduce((a, b) => a + b, 0)
    // (Rows are as tall as their words need: where they really are.)
    const ends = kind === 'cols' ? sizes.map((_s, i) => sizes.slice(0, i + 1).reduce((a, b) => a + b, 0) / total * e.w) : [...box.table.rows].map((tr) => tr.offsetTop + tr.offsetHeight)
    g[kind].slice(0, kind === 'cols' ? -1 : undefined).forEach((id, i) => {
      const n = el('span', { class: `table-grip grip-${kind}`, style: kind === 'cols' ? `left:${ends[i] - 3}px` : `top:${ends[i] - 3}px` })
      n.addEventListener('pointerdown', (ev) => {
        ev.preventDefault()
        ev.stopPropagation()
        const start = kind === 'cols' ? ev.clientX : ev.clientY
        const whole = kind === 'cols' ? e.w : e.h
        let by = 0
        const move = (e2) => {
          by = ((kind === 'cols' ? e2.clientX : e2.clientY) - start) / v.scale
          const least = 16
          const own = sizes[i] / total * whole
          by = kind === 'cols' ? Math.max(least - own, Math.min(by, sizes[i + 1] / total * whole - least)) : Math.max(least - own, by)
          n.style[kind === 'cols' ? 'left' : 'top'] = `${ends[i] - 3 + by}px`
        }
        const up = () => {
          window.removeEventListener('pointermove', move)
          window.removeEventListener('pointerup', up)
          if (!by) return
          const size = (px) => Math.round(px * 100) / 100
          v.ydoc.transact(() => {
            if (kind === 'cols') { const d = by / whole * total; setAbout(e.grid, id, { size: size(sizes[i] + d) }); setAbout(e.grid, g.cols[i + 1], { size: size(sizes[i + 1] - d) }) } else { g.rows.forEach((x, k) => setAbout(e.grid, x, { size: size(sizes[k] / total * whole + (k === i ? by : 0)) })); updateElement(v.ydoc, v.slideId, e.id, { h: Math.round(whole + by) }) }
          })
        }
        window.addEventListener('pointermove', move)
        window.addEventListener('pointerup', up)
      })
      out.push(n)
    })
  }
  return out
}

export function tableMenu (v, anchor, e) {
  const g = readGrid(e.grid)
  const m = mapOf(v, e.id)
  const some = pickedCells(v, e)
  const [r0, c0] = some[0]
  const [r1, c1] = some.at(-1)
  const here = v.cell?.id === e.id || v.picked?.id === e.id
  const spans = spansOf(g)
  const rows = [...new Set(some.map(([r]) => r))]
  const cols = [...new Set(some.map(([, c]) => c))]
  const parts = e.parts || {}
  const toggle = (k) => updateElement(v.ydoc, v.slideId, e.id, { parts: { ...parts, [k]: !parts[k] || undefined } })
  const remove = (kind, ids) => { stopTyping(v); v.picked = null; v.ydoc.transact(() => { for (const id of ids) removeLine(m, kind, id) }) }
  openMenu(anchor, [
    { label: $t('Row above'), onSelect: () => addLine(m, 'rows', here ? g.rows.indexOf(r0) : 0) },
    { label: $t('Row below'), onSelect: () => addLine(m, 'rows', here ? g.rows.indexOf(r1) + 1 : g.rows.length) },
    { label: $t('Column to the left'), onSelect: () => addLine(m, 'cols', here ? g.cols.indexOf(c0) : 0) },
    { label: $t('Column to the right'), onSelect: () => addLine(m, 'cols', here ? g.cols.indexOf(c1) + 1 : g.cols.length) },
    { sep: true },
    here && some.length > 1 ? { label: $t('Merge cells'), onSelect: () => { mergeCells(e.grid, [r0, c0], [r1, c1]); v.picked = null; v.draw() } } : null,
    here && spans.from.has(keyOf(r0, c0)) ? { label: $t('Split cell'), onSelect: () => mergeCells(e.grid, [r0, c0], [r0, c0]) } : null,
    here ? { label: rows.length > 1 ? $t('Delete rows') : $t('Delete row'), disabled: rows.length >= g.rows.length, onSelect: () => remove('rows', rows) } : null,
    here ? { label: cols.length > 1 ? $t('Delete columns') : $t('Delete column'), disabled: cols.length >= g.cols.length, onSelect: () => remove('cols', cols) } : null,
    here ? { sep: true } : null,
    { label: $t('Heading row'), checked: Boolean(parts.first), onSelect: () => toggle('first') },
    { label: $t('Heading column'), checked: Boolean(parts.firstCol), onSelect: () => toggle('firstCol') },
    { label: $t('Total row'), checked: Boolean(parts.last), onSelect: () => toggle('last') },
    { label: $t('Striped rows'), checked: Boolean(parts.rows), onSelect: () => toggle('rows') },
    { heading: $t('Appearance') },
    ...Object.values(TABLE_LOOKS).map((l) => ({ label: l.name, checked: e.style === l.style, onSelect: () => updateElement(v.ydoc, v.slideId, e.id, { style: l.style, look: l.look(theme(v.ydoc)) }) }))
  ], { label: $t('Table') })
}

// How many rows and columns: a grid to point at.
export function insertTable (v, anchor, done, fromSheet) {
  const said = el('p', { class: 'grid-pick-said' }, $t('Choose a size'))
  const cells = []
  const pick = el('div', { class: 'grid-pick', role: 'group', 'aria-label': $t('Rows and columns') })
  const show = (r, c) => { said.textContent = `${r + 1} × ${c + 1}`; for (const n of cells) n.classList.toggle('on', n.r <= r && n.c <= c) }
  for (let r = 0; r < 8; r++) {
    for (let c = 0; c < 8; c++) {
      const n = el('button', { type: 'button', 'aria-label': $t('{r} rows, {c} columns', { r: r + 1, c: c + 1 }), onpointerenter: () => show(r, c), onfocus: () => show(r, c), onclick: () => { closeMenu(); done(addTable(v.ydoc, v.slideId, { rows: r + 1, cols: c + 1 })) } })
      Object.assign(n, { r, c })
      cells.push(n)
      pick.append(n)
    }
  }
  openMenu(anchor, [{ custom: pick }, { custom: said }, { sep: true }, { label: $t('From a spreadsheet or a table…'), onSelect: fromSheet }], { label: $t('Table') })
}

// ---- charts ---------------------------------------------------------------------------------

export function insertChart (v, anchor, done, fromSheet) {
  openMenu(anchor, [...Object.entries(CHART_TYPES).map(([kind, label]) => ({ label, onSelect: () => done(addChart(v.ydoc, v.slideId, { kind, numbers: isRound(kind) ? FIRST_NUMBERS.map((r) => r.slice(0, 2)) : undefined })) })), { sep: true }, { label: $t('From a spreadsheet…'), hint: $t('From an existing chart or table'), onSelect: fromSheet }], { label: $t('Chart') })
}

// The panel beside a chart: what it's called, how it's drawn and its
// numbers. Everything in it takes effect as it's typed.
export function chartPanel (v, id) {
  if (v.panel?.id === id) return
  closePanel(v)
  const head = el('div', { class: 'chart-panel-fields' })
  const sheet = el('div', { class: 'chart-numbers' })
  const node = el('aside', { class: 'chart-panel', 'aria-label': $t('Chart') },
    el('div', { class: 'chart-panel-head' }, el('h2', {}, $t('Chart')), el('button', { type: 'button', class: 'btn btn-quiet btn-icon', title: $t('Close'), 'aria-label': $t('Close'), onclick: () => closePanel(v) }, '×')), head, sheet,
    el('p', { class: 'fineprint-plain' }, $t('You can paste copied cells.')))
  v.panel = { id, node, head, sheet, sig: null }
  v.root.append(node)
  v.root.classList.add('with-panel')
  drawPanel(v)
  v.fit()
}

export function closePanel (v) {
  if (!v.panel) return
  v.panel.node.remove()
  v.panel = null
  v.root.classList.remove('with-panel')
  v.fit()
}

// The color least like the ones a chart has.
function nextColor (g) {
  const rgb = (c) => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16))
  const used = g.cols.map((c) => g.about(c).color).filter(Boolean).map(rgb)
  const far = (c) => Math.min(...used.map((u) => Math.hypot(...rgb(c).map((x, i) => x - u[i]))))
  return PALETTE.light.reduce((best, c) => (far(c) > far(best) ? c : best))
}

export function drawPanel (v) {
  const p = v.panel
  if (!p) return
  const e = elementOf(v, p.id)
  if (!e || e.type !== 'chart' || v.selected !== p.id || !v.writable) { closePanel(v); return }
  const g = readGrid(e.grid)
  const round = isRound(e.kind)
  const set = (patch) => updateElement(v.ydoc, v.slideId, p.id, patch)
  const shape = JSON.stringify([g.rows, g.cols, e.kind, e.stack, e.legend])
  if (p.shape !== shape) {
    // (Where the cursor was, it stays.)
    const at = p.node.contains(document.activeElement) ? document.activeElement.dataset.at : null
    p.shape = shape
    const field = (label, control) => el('label', { class: 'field' }, label, control)
    const select = (options, value, pick) => el('select', { onchange: (ev) => pick(ev.target.value) }, ...Object.entries(options).map(([k, label]) => el('option', { value: k, selected: k === value || null }, label)))
    p.head.replaceChildren(
      field($t('Title'), el('input', { type: 'text', 'data-at': 'title', maxlength: '200', oninput: (ev) => set({ title: ev.target.value || null }) })),
      field($t('Type'), select(CHART_TYPES, e.kind, (kind) => v.ydoc.transact(() => { for (const c of g.cols) setAbout(e.grid, c, { line: null, second: null }); set({ kind, up: null, ...(kind === 'line' || isRound(kind) ? { stack: null } : {}) }) }))),
      ...(round || e.kind === 'line' ? [] : [field($t('Several series'), select(STACKS, e.stack || '', (stack) => set({ stack: stack || null })))]),
      el('label', { class: 'check' }, el('input', { type: 'checkbox', checked: e.legend || null, onchange: (ev) => set({ legend: ev.target.checked || null }) }), $t('Show legend'))
    )
    const dot = (line) => el('button', { type: 'button', class: 'chart-dot', title: $t('Color'), 'aria-label': $t('Color'), onclick: (ev) => swatchMenu(ev.currentTarget, $t('Color'), PALETTE.light.map((c, i) => [$t('Color {i}', { i: i + 1 }), c]).concat(FILL_COLORS.filter(([, c]) => !PALETTE.light.includes(c))), (color) => setAbout(e.grid, line, { color })) })
    const input = (r, c, i, j) => el('input', { type: 'text', 'data-at': `${r}:${c}`, 'aria-label': i ? (j ? $t('Row {i}, series {j}', { i, j }) : $t('Name of row {i}', { i })) : $t('Name of series {j}', { j }), inputmode: i && j ? 'decimal' : null, onchange: (ev) => write(e.grid, r, c, ev.target.value, i, j), onpaste: (ev) => pasteCells(e, g, r, c, ev), onkeydown: (ev) => stepCell(p, g, r, c, ev) })
    const menu = (kind, line) => (ev) => { ev.preventDefault(); const list = kind === 'rows' ? g.rows : g.cols; const i = list.indexOf(line); const what = kind === 'rows' ? 'row' : 'series'
      openMenu(ev.currentTarget, [
        { label: $t('Add a {what} after', { what }), onSelect: () => more(v, e, kind, i + 1) },
        kind === 'cols' && e.kind === 'column' ? { label: $t('Show as a line'), checked: Boolean(g.about(line).line), onSelect: () => setAbout(e.grid, line, { line: !g.about(line).line }) } : null,
        kind === 'cols' && !round && e.kind !== 'bar' ? { label: $t('Use a secondary axis on the right'), checked: Boolean(g.about(line).second), onSelect: () => setAbout(e.grid, line, { second: !g.about(line).second }) } : null,
        { label: $t('Delete this {what}', { what }), danger: true, disabled: list.length <= 2, onSelect: () => deleteLine(e.grid, kind, line) }
      ], { label: kind === 'rows' ? $t('Row') : $t('Series') }) }
    const [names, ...points] = g.rows
    const [labels, ...series] = g.cols
    p.sheet.replaceChildren(el('table', {},
      el('thead', {}, el('tr', {}, el('th'), ...series.map((c, j) => el('th', { oncontextmenu: menu('cols', c) }, round ? null : dot(c), input(names, c, 0, j + 1), el('button', { type: 'button', class: 'chart-line-menu', 'aria-label': $t('Series options'), onclick: menu('cols', c) }, '⋯'))))),
      el('tbody', {}, ...points.map((r, i) => el('tr', {}, el('th', { oncontextmenu: menu('rows', r) }, round ? dot(r) : null, input(r, labels, i + 1, 0), el('button', { type: 'button', class: 'chart-line-menu', 'aria-label': $t('Row options'), onclick: menu('rows', r) }, '⋯')), ...series.map((c, j) => el('td', {}, input(r, c, i + 1, j + 1))))))),
    el('div', { class: 'chart-more' }, el('button', { type: 'button', class: 'btn btn-quiet', onclick: () => more(v, e, 'rows', g.rows.length) }, $t('+ Row')), e.kind === 'pie' ? null : el('button', { type: 'button', class: 'btn btn-quiet', onclick: () => more(v, e, 'cols', g.cols.length) }, $t('+ Series'))))
    if (at) p.node.querySelector(`[data-at="${CSS.escape(at)}"]`)?.focus()
  }
  for (const n of p.node.querySelectorAll('input[data-at]')) {
    if (n === document.activeElement) continue
    const said = n.dataset.at === 'title' ? (e.title === true ? '' : e.title || '') : String(g.cell(...n.dataset.at.split(':')) ?? '')
    if (n.value !== said) n.value = said
  }
  const lines = round ? g.rows.slice(1) : g.cols.slice(1)
  p.sheet.querySelectorAll('.chart-dot').forEach((n, i) => n.style.setProperty('--swatch', g.about(lines[i]).color || PALETTE.light[i % PALETTE.light.length]))
}

function more (v, e, kind, at) {
  v.ydoc.transact(() => { const g = readGrid(e.grid); const color = nextColor(g); const id = insertLine(e.grid, kind, at, { table: false }); if (kind === 'cols' && !isRound(e.kind)) setAbout(e.grid, id, { color }) })
}

// What's typed in a chart's cell: names are words, the rest numbers.
function write (m, r, c, text, i, j) {
  const n = i && j ? literal(text.trim()) : text
  setValue(m, r, c, i && j ? (typeof n === 'number' ? n : null) : n)
}

function pasteCells (e, g, r, c, ev) {
  const text = ev.clipboardData.getData('text/plain').replace(/\r\n?/g, '\n').replace(/\n$/, '')
  if (!/[\t\n]/.test(text)) return
  ev.preventDefault()
  const lines = text.split('\n').slice(0, 1000).map((l) => l.split('\t').slice(0, 30))
  e.grid.doc.transact(() => {
    const [i0, j0] = [g.rows.indexOf(r), g.cols.indexOf(c)]
    const [rows, cols] = [[...g.rows], [...g.cols]]
    while (rows.length < i0 + lines.length) rows.push(insertLine(e.grid, 'rows', rows.length, { table: false }))
    while (cols.length < j0 + Math.max(...lines.map((l) => l.length))) { const color = nextColor(readGrid(e.grid)); const id = insertLine(e.grid, 'cols', cols.length, { table: false }); setAbout(e.grid, id, { color }); cols.push(id) }
    lines.forEach((l, i) => l.forEach((x, j) => { if (i0 + i || j0 + j) write(e.grid, rows[i0 + i], cols[j0 + j], x, i0 + i, j0 + j) }))
  })
}

// Enter and the arrows go from cell to cell.
function stepCell (p, g, r, c, ev) {
  const by = { Enter: [1, 0], ArrowDown: [1, 0], ArrowUp: [-1, 0] }[ev.key]
  if (!by) return
  ev.preventDefault()
  p.node.querySelector(`[data-at="${CSS.escape(`${g.rows[g.rows.indexOf(r) + by[0]]}:${c}`)}"]`)?.focus()
}

