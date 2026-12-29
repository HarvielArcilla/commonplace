// Charts and pictures floating over the commonSheets grid. Each sits on a
// cell (so it moves with inserted rows and columns) and can be moved,
// resized or removed. A chart redraws when its cells change, and can be
// retitled or copied as a picture.

import { $t } from '@commonplace/words'
import { rowTop, rowAtPoint } from './sheet-rows.js'
import { chartsOn, chartData, chartSvg, addChart, updateChart, deleteChart, CHART_TYPES, STACKS } from '@commonplace/sheets/charts'
import { el, toast, openMenu, dialog, selectField } from './ui.js'
import { icons } from './icons.js'
import { isDark as dark } from './theme.js'
import { chartHtml } from './sheet-clip.js'
import { pictureThings } from './sheet-pictures.js'

// The new chart goes beside everything already on the sheet.
export function insertChart (v, range, used) {
  if (!range) { toast($t('Select the cells to chart first.')); return }
  const id = addChart(v.ydoc, v.sheetId, range, { place: { r: range.r0 + 1, c: Math.max(range.c1, used?.c1 ?? 0) + 2 } })
  v.refresh()
  const box = v.chartLayer?.querySelector(`[data-chart="${id}"]`)
  box?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
}

// What the layer needs to know of each thing on it: where it sits (at, w, h),
// how it's drawn, and what can be done with it.
const chartThings = (v) => chartsOn(v.ydoc, v.sheetId).map((chart) => ({
  ...chart,
  draw (art) {
    const svg = chartSvg(chartData(v.ydoc, chart), { type: chart.type, stack: chart.stack, trend: chart.trend, title: chart.title, width: chart.w, height: chart.h, dark: dark() })
    if (v.chartCache.get(chart.id) !== svg) { v.chartCache.set(chart.id, svg); art.innerHTML = svg }
  },
  says: $t('{CHARTTYPES} chart{hasTitle, select, true {: {title}} other {}}', { CHARTTYPES: CHART_TYPES[chart.type], title: chart.title ? chart.title : '', hasTitle: Boolean(chart.title) }),
  least: [200, 140],
  update: (patch) => updateChart(v.ydoc, chart.id, patch),
  remove: () => deleteChart(v.ydoc, chart.id),
  edit: () => editDialog(v, chart),
  menu: [{ label: $t('Edit chart…'), edit: true }, { label: $t('Copy chart'), hint: $t('For use in a document, a slide or another app'), onSelect: () => copyPicture(v, chart) }],
  name: 'chart'
}))
const thingsOn = (v) => [...pictureThings(v), ...chartThings(v)]

// Draws (or updates) every chart and picture on the current sheet.
export function drawCharts (v) {
  if (!v.chartLayer) {
    v.chartLayer = el('div', { class: 'chart-layer' })
    v.chartCache = new Map()
  }
  if (!v.chartLayer.isConnected) v.scroll.append(v.chartLayer)
  const charts = thingsOn(v)
  // (Not on screen yet, as when a file opens with a chart in it: there are no places to put them.)
  if (charts.length && !v.table.offsetWidth) { requestAnimationFrame(() => { if (v.table?.isConnected) drawCharts(v) }); return }
  const keep = new Set()
  const table = v.table
  for (const chart of charts) {
    const r = v.sheet.rows.indexOf(chart.at?.row)
    const c = v.sheet.cols.indexOf(chart.at?.col)
    // (The row says how far down, the column's letter how far along.)
    const head = table.tHead?.rows[0].cells[Math.max(0, c) + 1]
    if (!head) continue
    keep.add(chart.id)
    let box = v.chartLayer.querySelector(`[data-chart="${chart.id}"]`)
    if (!box) {
      box = el('figure', { class: `chart-box ${chart.name}-box`, 'data-chart': chart.id, tabindex: '0' }, el('div', { class: 'chart-art' }))
      v.chartLayer.append(box)
      wireBox(v, box, chart.id)
    }
    box.style.left = `${head.offsetLeft}px`
    box.style.top = `${rowTop(v, Math.max(0, r))}px`
    box.style.width = `${chart.w}px`
    box.style.height = `${chart.h}px`
    box.classList.toggle('editable', v.writable)
    chart.draw(box.querySelector('.chart-art'))
    box.setAttribute('aria-label', chart.says)
  }
  for (const box of [...v.chartLayer.children]) if (!keep.has(box.dataset.chart)) { v.chartCache.delete(box.dataset.chart); box.remove() }
}

function wireBox (v, box, id) {
  const thing = () => thingsOn(v).find((x) => x.id === id)
  const menuButton = el('button', { type: 'button', class: 'chart-menu', 'aria-label': $t('Options'), title: $t('Options'), html: icons.more })
  const grip = el('span', { class: 'chart-grip', 'aria-hidden': 'true' })
  box.append(menuButton, grip)
  menuButton.addEventListener('click', (e) => {
    e.stopPropagation()
    const t = thing()
    if (!t) return
    openMenu(menuButton, [
      ...t.menu.filter((m) => v.writable || !m.edit).map((m) => (m.edit ? { label: m.label, onSelect: t.edit } : m)),
      ...(v.writable ? [{ sep: true }, { label: $t('Delete {name}', { name: t.name }), danger: true, onSelect: t.remove }] : [])
    ], { label: $t('Options'), align: 'end' })
  })
  box.addEventListener('dblclick', () => { if (v.writable) thing()?.edit() })
  box.addEventListener('keydown', (e) => {
    if ((e.key === 'Delete' || e.key === 'Backspace') && v.writable) { e.preventDefault(); thing()?.remove() }
  })

  // Drag to move (it lands on the cell under its corner), drag the grip to resize.
  box.addEventListener('mousedown', (e) => {
    if (!v.writable || e.button !== 0 || e.target.closest('.chart-menu')) return
    e.preventDefault()
    box.focus({ preventScroll: true })
    const resizing = e.target === grip
    const { ratio, least: [leastW, leastH] } = thing()
    const start = { x: e.clientX, y: e.clientY, left: box.offsetLeft, top: box.offsetTop, w: box.offsetWidth, h: box.offsetHeight }
    const move = (ev) => {
      const dx = ev.clientX - start.x
      const dy = ev.clientY - start.y
      if (resizing) {
        // (A picture keeps its shape, unless Shift is held.)
        const w = Math.max(leastW, ratio && !ev.shiftKey ? Math.max(start.w + dx, (start.h + dy) * ratio) : start.w + dx)
        box.style.width = `${w}px`
        box.style.height = `${Math.max(leastH, ratio && !ev.shiftKey ? w / ratio : start.h + dy)}px`
      } else { box.style.left = `${Math.max(46, start.left + dx)}px`; box.style.top = `${Math.max(24, start.top + dy)}px` }
    }
    const up = () => {
      window.removeEventListener('mousemove', move)
      window.removeEventListener('mouseup', up)
      if (resizing) { thing()?.update({ w: box.offsetWidth, h: box.offsetHeight }); return }
      const at = cellAtPoint(v, box.offsetLeft, box.offsetTop)
      if (at) thing()?.update({ at: { row: v.sheet.rows[at.r], col: v.sheet.cols[at.c] } })
    }
    window.addEventListener('mousemove', move)
    window.addEventListener('mouseup', up)
  })
}

// The cell whose box holds a point in the table's coordinates.
function cellAtPoint (v, x, y) {
  const heads = v.table.tHead?.rows[0]?.cells || []
  let c = 1
  while (c < heads.length - 1 && heads[c + 1].offsetLeft <= x) c++
  return heads.length > 1 ? { r: rowAtPoint(v, y), c: c - 1 } : null
}

async function editDialog (v, chart) {
  if (!chart) return
  const names = chartData(v.ydoc, { ...chart, type: 'column' })?.series || []
  const colOf = (s) => v.sheet.cols[s.col]
  const box = (name, s, list, label) => el('label', { class: 'check' }, el('input', { type: 'checkbox', name: `${name} ${s.col}`, checked: chart[list]?.includes(colOf(s)) || null }), label)
  const mixed = el('div', { class: 'chart-series' }, ...names.map((s) => el('div', {}, el('span', {}, s.name), box('line', s, 'lines', $t('As a line')), box('second', s, 'second', $t('On the right axis')))))
  const type = selectField({ label: $t('Type'), name: 'type', value: chart.type, options: Object.entries(CHART_TYPES).map(([value, label]) => ({ value, label })) })
  const stack = selectField({ label: $t('Several series'), name: 'stack', value: chart.stack || '', options: Object.entries(STACKS).map(([value, label]) => ({ value, label })) })
  const trend = el('label', { class: 'check' }, el('input', { type: 'checkbox', name: 'trend', checked: chart.trend || null }), $t('Show a trend line'))
  const note = el('p', { class: 'fineprint-plain' })
  const show = () => {
    const now = type.querySelector('select').value
    const upright = ['column', 'area', 'line'].includes(now)
    mixed.hidden = !upright || names.length < 2
    for (const n of mixed.querySelectorAll('[name^=line]')) n.parentElement.hidden = now === 'line'
    stack.hidden = !['column', 'bar', 'area'].includes(now)
    trend.hidden = now !== 'scatter'
    note.textContent = now === 'scatter' ? $t('The first column of numbers sets how far along each point is, and each column after it is a series.') : $t('A first row of words names each series; a first column of words labels the points. Pies and rings show the first series.')
  }
  type.addEventListener('change', show)
  show()
  const res = await dialog({
    title: $t('Edit chart'),
    fields: [el('label', { class: 'field' }, $t('Title'), el('input', { name: 'title', value: chart.title || '', maxlength: '120', autocomplete: 'off' })), type, stack, mixed, trend, note],
    confirm: $t('Save')
  })
  if (res?.action !== 'confirm') return
  const d = res.data
  const upright = ['column', 'area', 'line'].includes(d.type)
  const picked = (name) => (upright ? names.filter((s) => d[`${name} ${s.col}`]).map(colOf) : [])
  updateChart(v.ydoc, chart.id, { title: d.title.trim(), type: d.type, stack: ['column', 'bar', 'area'].includes(d.type) ? d.stack : '', lines: d.type === 'line' ? [] : picked('line'), second: picked('second'), trend: d.type === 'scatter' && d.trend })
}

// Copies the chart as a PNG, drawn in light colors so it suits a page, and
// as a chart that knows where it's from, for documents and slides here.
async function copyPicture (v, chart) {
  if (!chart) return
  const svg = chartSvg(chartData(v.ydoc, chart), { type: chart.type, stack: chart.stack, trend: chart.trend, title: chart.title, width: chart.w, height: chart.h, dark: false })
  try {
    const blob = await svgToPng(svg, chart.w, chart.h)
    await navigator.clipboard.write([new window.ClipboardItem({ 'image/png': blob, 'text/html': new Blob([await chartHtml(v, chart, blob)], { type: 'text/html' }) })])
    toast($t('Chart copied. Paste it into a document or slide.'))
  } catch (err) {
    console.warn('copying a chart:', err)
    toast($t('Couldn’t copy the chart.'))
  }
}

export async function svgToPng (svg, w, h, scale = 2) {
  const img = new Image()
  img.src = `data:image/svg+xml;base64,${btoa(unescape(encodeURIComponent(svg)))}`
  await img.decode()
  const canvas = document.createElement('canvas')
  canvas.width = Math.round(w * scale)
  canvas.height = Math.round(h * scale)
  const ctx = canvas.getContext('2d')
  ctx.scale(scale, scale)
  ctx.drawImage(img, 0, 0, w, h)
  return new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error($t('no image')))), 'image/png'))
}
