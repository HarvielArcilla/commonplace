// commonSheets on paper: setting a sheet up for printing, with the pages as
// they'll come out beside it, and those pages for a PDF. What goes on which
// page is worked out in @commonplace/sheets/print.

import { $t, locale } from '@commonplace/words'
import { changeSetup, FITS, layOut, PAPERS, readSetup, ROW, sayLine } from '@commonplace/sheets/print'
import { a1, colName, parseA1 } from '@commonplace/sheets/formula'
import { chartData, chartsOn, chartSvg } from '@commonplace/sheets/charts'
import { picturesOn } from '@commonplace/sheets/merges'
import { cleanError, dialog, el, selectField, toast } from './ui.js'
import { pageWith } from './printable.js'
import { usedRange } from './sheet-tools.js'
import { cp, state } from './state.js'

const LETTER = /^(en-(US|CA|PH)|es-(MX|CO|CL|VE))/.test(navigator.language)
const titleOf = (v) => state.files.find((f) => f.docId === v.o.docId)?.title || v.o.local?.name || ''

// Everything on the sheet that isn't in its cells, by where it is.
function over (v) {
  const s = v.sheet
  const place = (x) => ({ r: Math.max(0, s.rows.indexOf(x.at?.row)), c: Math.max(0, s.cols.indexOf(x.at?.col)), w: x.w, h: x.h })
  return [
    ...picturesOn(v.ydoc, v.sheetId).map((p) => ({ ...place(p), make: () => el('img', { src: p.src, alt: p.alt || '' }) })),
    ...chartsOn(v.ydoc, v.sheetId).map((c) => ({ ...place(c), make: () => el('div', { html: chartSvg(chartData(v.ydoc, c), { type: c.type, stack: c.stack, trend: c.trend, title: c.title, width: c.w, height: c.h, dark: false }) }) }))
  ]
}
// From the first cell to the last with something in it, or under a chart.
function whole (v, things) {
  const used = usedRange(v.sheet)
  let { r1, c1 } = used || { r1: -1, c1: -1 }
  for (const x of things) {
    r1 = Math.max(r1, x.r + Math.ceil(x.h / ROW) - 1)
    let [c, w] = [x.c, x.w]
    while (w > 0 && c < v.sheet.cols.length) w -= v.sheet.widths[c++]
    c1 = Math.max(c1, c - 1)
  }
  return r1 < 0 ? null : { r0: 0, c0: 0, r1: Math.min(r1, v.sheet.rows.length - 1), c1: Math.min(c1, v.sheet.cols.length - 1) }
}

// { w, h, count, page(i): one, as a node }.
function pagesFor (v, setup) {
  const s = v.sheet
  const things = over(v)
  const plan = layOut(s, setup, { used: whole(v, things), hidden: v.hidden })
  const [hx, hy] = plan.heads
  const box = (cls, x, y, w, h, ...inner) => el('div', { class: cls, style: `left:${x}px;top:${y}px;width:${w}px;height:${h}px` }, ...inner)
  // Runs of rows or columns that are side by side on the page.
  const runs = (list, sizeOf) => { const out = []; let at = 0; for (const i of list) { const last = out.at(-1); if (last && last.to === i - 1) { last.to = i; last.size += sizeOf(i) } else out.push({ from: i, to: i, at, size: sizeOf(i) }); at += sizeOf(i) } return out }
  const widthTo = (a, b) => s.widths.slice(a, b).reduce((n, w) => n + w, 0)
  const rowsTo = (a, b) => { let n = 0; for (let r = a; r < b; r++) if (!v.hidden.has(r)) n += ROW; return n }
  function cellNode (r, c, x, y, w, h) {
    const cell = s.get(r, c)
    const box_ = s.checkAt(r, c)?.rule.check === 'checkbox'
    if (!cell?.text && !cell?.look?.bg && !box_) return null
    const look = cell?.look || {}
    const kind = typeof cell?.value
    const node = box('sp-cell', x, y, w, h, box_ ? (cell?.value === true ? '☑' : '☐') : cell?.text || '')
    Object.assign(node.style, { textAlign: look.al || (kind === 'number' ? 'right' : kind === 'boolean' || box_ ? 'center' : 'left'), fontWeight: look.b ? '600' : '', fontStyle: look.i ? 'italic' : '', textDecoration: look.u ? 'underline' : '', color: look.fg || '', backgroundColor: look.bg || '' })
    if (h > ROW) node.classList.add('tall')
    return node
  }
  function part (rows, cols) { // one run of rows by one of columns, cut off at its edges
    const node = box('sp-part', hx + cols.at, hy + rows.at, cols.size, rows.size)
    let y = 0
    for (let r = rows.from; r <= rows.to; r++) {
      if (v.hidden.has(r)) continue
      let x = 0
      for (let c = cols.from; c <= cols.to; c++) {
        const m = s.mergeAt(r, c)
        if (!m) { const n = cellNode(r, c, x, y, s.widths[c], ROW); if (n) node.append(n) } else if ((r === m.r0 || r === rows.from) && (c === m.c0 || c === cols.from)) {
          const n = cellNode(m.r0, m.c0, x - widthTo(m.c0, c), y - rowsTo(m.r0, r), widthTo(m.c0, m.c1 + 1), rowsTo(m.r0, m.r1 + 1)) || box('sp-cell', x - widthTo(m.c0, c), y - rowsTo(m.r0, r), widthTo(m.c0, m.c1 + 1), rowsTo(m.r0, m.r1 + 1))
          n.classList.add('merged')
          node.append(n)
        }
        x += s.widths[c]
      }
      y += ROW
      if (setup.lines) node.append(box('sp-line', 0, y - 1, cols.size, 1))
    }
    if (setup.lines) { let x = 0; for (let c = cols.from; c <= cols.to; c++) { x += s.widths[c]; node.append(box('sp-line', x - 1, 0, 1, rows.size)) } }
    for (const n of node.querySelectorAll('.merged')) node.append(n) // (over the lines)
    for (const t of things) {
      const [x, y] = [t.c >= cols.from ? widthTo(cols.from, t.c) : -widthTo(t.c, cols.from), t.r >= rows.from ? rowsTo(rows.from, t.r) : -rowsTo(t.r, rows.from)]
      if (x < cols.size && y < rows.size && x + t.w > 0 && y + t.h > 0) node.append(box('sp-over', x, y, t.w, t.h, t.make()))
    }
    return node
  }
  const date = new Date().toLocaleDateString(locale(), { dateStyle: 'medium' })
  return {
    ...plan,
    count: plan.pages.length,
    page (i) {
      const p = plan.pages[i]
      const [rows, cols] = [runs(p.rows, () => ROW), runs(p.cols, (c) => s.widths[c])]
      const size = [hx + cols.reduce((n, x) => n + x.size, 0), hy + rows.reduce((n, x) => n + x.size, 0)]
      const sheet = el('div', { class: 'sp-sheet', style: `width:${size[0]}px;height:${size[1]}px;zoom:${plan.scale}` },
        ...rows.flatMap((r) => cols.map((c) => part(r, c))),
        ...(setup.heads ? [...cols.flatMap((run) => { let x = hx + run.at; return Array.from({ length: run.to - run.from + 1 }, (_, k) => { const n = box('sp-head', x, 0, s.widths[run.from + k], hy, colName(run.from + k)); x += s.widths[run.from + k]; return n }) }), ...rows.flatMap((run) => { let y = hy + run.at; const out = []; for (let r = run.from; r <= run.to; r++) if (!v.hidden.has(r)) { out.push(box('sp-head', 0, y, hx, ROW, String(r + 1))); y += ROW } return out })] : []),
        setup.lines ? box('sp-frame', hx, hy, size[0] - hx, size[1] - hy) : null)
      const line = (words, cls) => (words ? el('div', { class: `sp-words ${cls}` }, ...sayLine(words, { page: i + 1, pages: plan.pages.length, sheet: s.name, file: titleOf(v), date }).map((t) => el('span', {}, t))) : null)
      return el('section', { class: 'sp-paper', style: `width:${plan.w}mm;height:${plan.h - 0.2}mm;padding:${setup.margin}mm;--sp-margin:${setup.margin}mm` }, line(setup.top, 'sp-top'), sheet, line(setup.foot, 'sp-foot'))
    }
  }
}

export async function pagesOfSheet (v, setup = readSetup(v.ydoc, v.sheetId, { letter: LETTER })) {
  const p = pagesFor(v, setup)
  if (!p.count) throw new Error($t('This sheet is empty.'))
  return { page: await pageWith(el('div', {}, ...Array.from({ length: p.count }, (_, i) => p.page(i))), 'printing-sheet'), w: p.w, h: p.h, margin: 0 }
}

export async function printDialog (v) {
  let setup = readSetup(v.ydoc, v.sheetId, { letter: LETTER })
  let at = 0
  const text = (r) => (r ? `${a1(r.r0, r.c0)}:${a1(r.r1, r.c1)}` : '')
  const names = (o, k = 0) => Object.entries(o).map(([value, x]) => ({ value, label: Array.isArray(x) ? x[k] : x }))
  const input = (label, name, value, more = {}) => el('label', { class: 'field' }, label, el('input', { name, value, autocomplete: 'off', spellcheck: 'false', ...more }))
  const check = (label, name, on) => el('label', { class: 'check' }, el('input', { type: 'checkbox', name, checked: on || null }), label)
  const shown = el('div', { class: 'sp-shown' })
  const says = el('span', { class: 'sp-count', 'aria-live': 'polite' })
  const step = (by, label, sign) => el('button', { type: 'button', class: 'btn btn-quiet btn-small', 'aria-label': label, title: label, onclick: () => { at += by; draw() } }, sign)
  const [back, on] = [step(-1, $t('Previous page'), '‹'), step(1, $t('Next page'), '›')]
  const fields = el('div', { class: 'sp-fields' },
    selectField({ label: $t('Paper'), name: 'size', value: setup.size, options: names(PAPERS) }),
    selectField({ label: $t('Orientation'), name: 'turn', value: setup.landscape ? 'landscape' : 'portrait', options: [{ value: 'portrait', label: $t('Portrait') }, { value: 'landscape', label: $t('Landscape') }] }),
    selectField({ label: $t('Scale'), name: 'fit', value: setup.fit, options: names(FITS) }),
    input($t('Margins (mm)'), 'margin', String(setup.margin), { type: 'number', min: '0', max: '50' }),
    input($t('Print area'), 'area', text(setup.area), { placeholder: $t('The whole sheet') }),
    el('div', { class: 'sp-checks' }, check($t('Gridlines'), 'lines', setup.lines), check($t('Row numbers and column letters'), 'heads', setup.heads)),
    input($t('Header'), 'top', setup.top), input($t('Footer'), 'foot', setup.foot),
    el('p', { class: 'fineprint-plain' }, $t('{codes} are filled in. Use | to place text at the left, center and right. Frozen rows and columns repeat on every page.', { codes: '{page} {pages} {sheet} {file} {date}' })))
  const read = (d) => {
    const [p, q] = d.area.trim().split(':').map((x) => parseA1(x.trim()))
    const inside = (x) => x && x.r < v.sheet.rows.length && x.c < v.sheet.cols.length
    if (d.area.trim() && (!inside(p) || (d.area.includes(':') && !inside(q)))) return null
    const e = q || p
    return { size: d.size, landscape: d.turn === 'landscape', fit: d.fit, margin: Math.max(0, Math.min(50, Number(d.margin) || 0)), lines: d.lines, heads: d.heads, top: d.top, foot: d.foot, area: p ? { r0: Math.min(p.r, e.r), c0: Math.min(p.c, e.c), r1: Math.max(p.r, e.r), c1: Math.max(p.c, e.c) } : null }
  }
  function draw () {
    const p = pagesFor(v, setup)
    at = Math.max(0, Math.min(p.count - 1, at))
    const page = p.count ? p.page(at) : el('p', { class: 'nav-empty' }, $t('This sheet is empty.'))
    if (p.count) page.style.zoom = String(Math.min(330 / (p.w / 25.4 * 96), 420 / (p.h / 25.4 * 96)))
    shown.replaceChildren(page)
    says.textContent = p.count ? $t('Page {n} of {count}', { n: at + 1, count: p.count }) : ''
    back.disabled = at < 1
    on.disabled = at >= p.count - 1
  }
  let soon = 0
  fields.addEventListener('input', () => { clearTimeout(soon); soon = setTimeout(() => { const form = fields.closest('form'); if (!form) return; const d = Object.fromEntries(new FormData(form)); for (const b of form.querySelectorAll('[type=checkbox][name]')) d[b.name] = b.checked; const next = read(d); if (next) { setup = next; draw() } }, 120) })
  draw()
  const res = await dialog({
    title: $t('Print setup'),
    wide: true,
    fields: [el('div', { class: 'sp-setup' }, el('div', { class: 'sp-side' }, shown, el('div', { class: 'sp-turn' }, back, says, on)), fields)],
    confirm: $t('Save as PDF…'),
    extraActions: v.writable ? [{ label: $t('Save setup'), value: 'keep', saves: true }] : [],
    validate: (d) => (read(d) ? null : $t('Enter the print area as cells, such as A1:F40.'))
  })
  if (!res?.data) return
  const next = read(res.data)
  if (v.writable) changeSetup(v.ydoc, v.sheetId, next)
  if (res.action !== 'confirm') { toast($t('Print setup saved')); return }
  try {
    const saved = await cp.exportFile(v.o.docId, 'pdf', await pagesOfSheet(v, next))
    if (saved) toast($t('Saved {saved}', { saved }))
  } catch (err) { toast(cleanError(err)) }
}
