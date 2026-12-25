// A SQLite database: its tables, a page at a time as you scroll, so a
// million rows open at once. On this computer, rows are changed where they
// are (src/databases.js); a copy from the Drive is only looked at, and so is one in a quick look. A
// question can be asked in SQL, which only ever reads.

import { $t, locale } from '@commonplace/words'
import { el, svg, toast, cleanError } from './ui.js'
import { icons } from './icons.js'
import { cp, openFile } from './state.js'
import { head } from './data-view.js'

const ROW = 30 // px, as styles.css has it
const PAGE = 200 // rows asked for at once
const MAX_TALL = 15000000 // px: taller than this, and the scrollbar stands for more
const CHECK_MS = 2000

export async function database (box, source, name, done) {
  const { id, tables } = await cp.dbOpen(source)
  const v = { id, name, tables, at: 0, sort: null, find: '', total: 0, pages: new Map(), sel: null, rows: new Set(), gone: false }
  done.push(() => { v.gone = true; clearInterval(v.timer); cp.dbClose(id) })
  if (!tables.length) { box.replaceChildren(el('div', { class: 'empty' }, el('h2', {}, $t('No tables')), el('p', {}, $t('This database is empty.')))); return }
  v.ask = (what, args) => cp.dbAsk(id, what, args)

  v.tabs = el('div', { class: 'data-list', role: 'tablist', 'aria-label': $t('Tables in this database'), 'aria-orientation': 'vertical', onkeydown: (e) => {
    const by = { ArrowDown: 1, ArrowUp: -1 }[e.key]
    if (!by || !tables[v.at + by]) return
    e.preventDefault()
    show(v, v.at + by)
    v.tabs.children[v.at].focus()
  } }, ...tables.map((t, i) => el('button', { type: 'button', role: 'tab', title: t.view ? $t('{name} (a view)', { name: t.name }) : t.name, onclick: () => show(v, i) }, t.name)))
  v.findBox = el('input', { type: 'search', class: 'db-find', placeholder: $t('Find in this table'), 'aria-label': $t('Find in this table'), oninput: () => { clearTimeout(v.finding); v.finding = setTimeout(() => { v.find = v.findBox.value.trim(); load(v) }, 250) } })
  v.edits = el('span', { class: 'db-edits' })
  v.askButton = el('button', { type: 'button', class: 'btn btn-quiet', 'aria-pressed': 'false', onclick: () => asking(v, v.question.hidden) }, $t('SQL query'))
  v.sql = el('textarea', { rows: '3', spellcheck: 'false', 'aria-label': $t('SQL query'), placeholder: `SELECT * FROM ${tables[0].name} WHERE …`, onkeydown: (e) => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); question(v) } } })
  v.question = el('div', { class: 'db-question', hidden: true }, v.sql, el('button', { type: 'button', class: 'btn', title: cp.platform === 'darwin' ? '⌘Return' : 'Ctrl+Enter', onclick: () => question(v) }, $t('Run')))
  v.wrap = el('div', { class: 'view-table-wrap db-grid', tabindex: '0', role: 'grid', 'aria-label': $t('Rows'), onscroll: () => draw(v), onkeydown: (e) => keys(v, e), onmousedown: (e) => press(v, e), ondblclick: (e) => { const at = cellAt(e); if (at) edit(v, at.row, at.col) } })
  v.foot = el('footer', { class: 'data-foot' })
  box.replaceChildren(el('div', { class: 'view-tables data-side' }, tables.length > 1 ? v.tabs : null,
    el('div', { class: 'data-main' }, el('div', { class: 'db-tools' }, v.findBox, v.edits, v.askButton), v.question, v.wrap, v.foot)))
  const seen = new ResizeObserver(() => draw(v))
  seen.observe(v.wrap)
  done.push(() => seen.disconnect())
  await show(v, 0)
  // What another program changes shows by itself.
  v.version = await v.ask('version')
  v.timer = setInterval(async () => {
    const now = await v.ask('version').catch(() => v.version)
    if (now !== v.version && !v.gone) { v.version = now; if (!v.answer && !v.editing) load(v, { stay: true }) }
  }, CHECK_MS)
}

const table = (v) => v.tables[v.at]
const columns = (v) => v.answer ? v.answer.columns : table(v).columns

async function show (v, i) {
  v.at = i
  v.sort = null
  v.find = v.findBox.value = ''
  v.shape = null
  ;[...v.tabs.children].forEach((b, k) => { b.setAttribute('aria-selected', String(k === i)); b.tabIndex = k === i ? 0 : -1 })
  v.tabs.children[i]?.scrollIntoView({ block: 'nearest' })
  if (v.answer) { v.answer = null; asking(v, false) }
  await load(v)
  const t = table(v)
  // (The shape of each column a moment later: the rows matter first.)
  v.ask('describe', { table: t.name }).then((d) => { if (table(v) === t && !v.answer) { v.shape = d; drawHead(v); drawFoot(v) } }).catch(() => {})
}

async function load (v, { stay = false } = {}) {
  const my = v.loading = (v.loading || 0) + 1
  const t = table(v)
  try {
    const [total, first] = await Promise.all([v.ask('count', { table: t.name, find: v.find }), v.ask('rows', { table: t.name, from: 0, most: PAGE, sort: v.sort, find: v.find })])
    if (my !== v.loading || v.gone) return
    v.total = total
    v.pages = new Map([[0, first]])
    v.waiting = new Set()
    if (!stay) { v.sel = null; v.rows.clear(); v.wrap.scrollTo(0, 0); v.widths = widths(v, first) }
    if (v.sel) v.sel.row = Math.min(v.sel.row, total - 1)
    frame(v)
  } catch (err) { if (my === v.loading) v.wrap.replaceChildren(el('p', { class: 'data-none' }, cleanError(err))) }
}

// As wide as what's in the first rows, so scrolling never shifts a column.
const widths = (v, rows) => columns(v).map((c, i) => Math.min(340, Math.max(118, 34 + 7.8 * Math.max(...rows.slice(0, 100).map((r) => said(r.cells[i]).length), 0), 30 + 8.2 * c.name.length)))

function said (x) {
  if (x == null) return ''
  if (typeof x !== 'object') return String(x)
  return x.big ?? (x.long != null ? x.long : `${x.bytes.toLocaleString(locale())} bytes`)
}
const isNumber = (x) => typeof x === 'number' || (typeof x === 'object' && x?.big != null)

// ---- drawing it --------------------------------------------------------------------

function frame (v) {
  const cols = columns(v)
  v.head = el('tr', {})
  v.above = el('tr', { 'aria-hidden': 'true' }, el('td', { colspan: String(cols.length + 1) }))
  v.below = v.above.cloneNode(true)
  v.body = el('tbody', {})
  v.side = 34 + 8 * String(v.total.toLocaleString(locale())).length // (the row numbers)
  const total = v.widths.reduce((a, b) => a + b, v.side)
  v.wrap.replaceChildren(cols.length ? el('table', { class: 'view-table db-table', style: `width:${total}px` }, el('colgroup', {}, el('col', { style: `width:${v.side}px` }), ...v.widths.map((w) => el('col', { style: `width:${w}px` }))), el('thead', {}, v.head), v.body) : el('p', { class: 'data-none' }, $t('This table is empty.')))
  v.wrap.setAttribute('aria-rowcount', String(v.total))
  v.drawn = null
  drawHead(v)
  draw(v)
  drawFoot(v)
}

function drawHead (v) {
  v.head.replaceChildren(el('th', { class: 'view-n', 'aria-label': $t('Row') }), ...columns(v).map((c, i) => {
    const shape = v.answer ? null : v.shape?.columns[i]
    const sorted = v.sort?.name === c.name
    const about = [c.key ? $t('primary key') : null, c.to ? `references ${c.to}` : null, c.needed ? 'required' : null, c.fixed ? 'computed' : null].filter(Boolean).join(', ')
    return el('th', { scope: 'col', 'aria-sort': sorted ? (v.sort.down ? 'descending' : 'ascending') : null },
      el('button', { type: 'button', class: 'db-sort', disabled: Boolean(v.answer), title: [$t('Sort by {name}', { name: c.name }), about].filter(Boolean).join('\n'), onclick: () => { v.sort = !sorted ? { name: c.name } : !v.sort.down ? { name: c.name, down: true } : null; load(v) } },
        shape ? head({ ...shape, type: [c.type, c.key ? 'key' : null].filter(Boolean).join(', ') || shape.kind }, v.shape.read) : el('div', { class: 'col' }, el('span', { class: 'col-name' }, c.name), el('span', { class: 'col-kind' }, c.type || ' ')),
        sorted ? svg(v.sort.down ? icons.down : icons.up) : null))
  }))
}

// Which rows are in sight. (Beyond what a page can be tall, the scrollbar
// is a share of the way down.)
function sight (v) {
  const tall = Math.min(MAX_TALL, v.total * ROW)
  const room = Math.max(0, v.wrap.clientHeight - (v.head?.offsetHeight || 0))
  const fit = Math.ceil(room / ROW)
  const top = v.wrap.scrollTop
  const exact = v.total * ROW <= MAX_TALL
  const first = exact ? Math.floor(top / ROW) : Math.round(top / Math.max(1, tall - room) * Math.max(0, v.total - fit))
  const from = Math.max(0, Math.min(first, v.total - 1) - 8)
  const to = Math.min(v.total, first + fit + 8)
  const above = exact ? from * ROW : Math.max(0, Math.min(top - (first - from) * ROW, tall - (to - from) * ROW))
  return { from, to, above, below: Math.max(0, tall - above - (to - from) * ROW) }
}

function draw (v) {
  if (!v.body || v.editing) return
  const { from, to, above, below } = sight(v)
  const cols = columns(v)
  v.above.firstChild.style.height = `${above}px`
  v.below.firstChild.style.height = `${below}px`
  const key = `${from} ${to}`
  if (v.drawn === key) return
  v.drawn = key
  const rows = []
  let whole = true
  for (let n = from; n < to; n++) {
    const r = rowAt(v, n)
    if (!r) whole = false
    rows.push(el('tr', { 'data-row': String(n), 'aria-rowindex': String(n + 1), class: v.rows.has(n) ? 'picked' : null },
      el('td', { class: 'view-n' }, (n + 1).toLocaleString(locale())),
      ...cols.map((_c, i) => {
        const x = r?.cells[i]
        const text = said(x)
        return el('td', { 'data-col': String(i), class: [isNumber(x) ? 'num' : null, r && x == null ? 'db-null' : null, x?.bytes != null ? 'db-bytes' : null, v.sel?.row === n && v.sel.col === i ? 'at' : null].filter(Boolean).join(' ') || null, title: text.length > 40 ? text : null }, r && x == null ? $t('none') : text)
      })))
  }
  if (!whole) v.drawn = null
  v.body.replaceChildren(v.above, ...rows, v.below)
}
const again = (v) => { v.drawn = null; draw(v) }

function rowAt (v, n) {
  if (v.answer) return v.answer.rows[n]
  const page = Math.floor(n / PAGE)
  const has = v.pages.get(page)
  if (has) return has[n - page * PAGE]
  fetchPage(v, page)
  return null
}

async function fetchPage (v, page) {
  if (v.waiting.has(page)) return
  const { pages, waiting } = v
  waiting.add(page)
  try {
    const rows = await v.ask('rows', { table: table(v).name, from: page * PAGE, most: PAGE, sort: v.sort, find: v.find })
    pages.set(page, rows)
    if (pages.size > 60) pages.delete([...pages.keys()].find((k) => Math.abs(k - page) > 5))
    if (v.pages === pages) again(v)
  } catch {} finally { waiting.delete(page) }
}

function drawFoot (v) {
  const t = table(v)
  const said = v.answer ? v.answer.more ? $t('{n, plural, one {# row} other {# rows}}, more available', { n: Number(v.total) }) : $t('{n, plural, one {# row} other {# rows}}', { n: Number(v.total) }) : `${v.find ? $t('{n, plural, one {# row} other {# rows}} found', { n: Number(v.total) }) : $t('{n, plural, one {# row} other {# rows}}', { n: Number(v.total) })}, ${$t('{n, plural, one {# column} other {# columns}}', { n: t.columns.length })}`
  v.foot.replaceChildren(el('span', {}, said),
    el('span', { class: 'data-note' }, v.answer ? '' : t.view ? $t('This is a view, computed from other tables. Edit those tables instead.') : v.shape?.read >= 20000 && v.shape.read < v.total && !v.find ? $t('Column summaries use the first {read} rows.', { read: v.shape.read.toLocaleString(locale()) }) : ''),
    columns(v).length ? el('button', { type: 'button', class: 'btn btn-quiet', onclick: (e) => copy(v, e.currentTarget) }, $t('Copy into commonSheets')) : '')
  const can = t.writable && !v.answer
  v.edits.replaceChildren(...(can ? [
    el('button', { type: 'button', class: 'btn btn-quiet', onclick: () => add(v) }, $t('Add a row')),
    v.rows.size ? el('button', { type: 'button', class: 'btn btn-quiet', onclick: () => remove(v) }, v.rows.size === 1 ? $t('Delete this row') : $t('Delete {size} rows', { size: v.rows.size })) : null
  ].filter(Boolean) : []))
}

async function copy (v, button) {
  button.disabled = true
  try {
    const { docId, cut } = await cp.dbToSheet(v.id, v.answer ? { sql: v.answer.sql } : { table: table(v).name }, v.name)
    openFile(docId)
    if (cut) toast($t('Copied the first {cut} rows. More rows would slow the spreadsheet down.', { cut: cut.toLocaleString(locale()) }))
  } catch (err) { toast(cleanError(err)); button.disabled = false }
}

// ---- a question in SQL ----------------------------------------------------------------

function asking (v, on) {
  v.question.hidden = !on
  v.askButton.setAttribute('aria-pressed', String(on))
  if (on) v.sql.focus()
  else if (v.answer) { v.answer = null; load(v) }
}

async function question (v) {
  const sql = v.sql.value.trim()
  if (!sql) return
  try {
    const { columns: names, rows, more } = await v.ask('ask', { sql })
    v.loading = (v.loading || 0) + 1
    v.answer = { sql, more, columns: names.map((name) => ({ name })), rows: rows.map((cells) => ({ cells })) }
    v.total = rows.length
    v.sel = null
    v.rows.clear()
    v.widths = widths(v, v.answer.rows)
    v.wrap.scrollTo(0, 0)
    frame(v)
  } catch (err) { toast(cleanError(err)) }
}

// ---- moving about and changing it ----------------------------------------------------------

function cellAt (e) {
  const td = e.target.closest('td')
  const row = td?.closest('tr')?.dataset.row
  return row == null ? null : { row: Number(row), col: td.dataset.col == null ? null : Number(td.dataset.col) }
}

function press (v, e) {
  if (e.target.closest('.db-edit') || e.button) return
  const at = cellAt(e)
  if (!at) return
  if (at.col == null) { // the row itself, by its number
    if (!table(v).writable || v.answer) return
    const last = v.lastRow ?? at.row
    if (e.shiftKey) for (let n = Math.min(last, at.row); n <= Math.max(last, at.row); n++) v.rows.add(n)
    else if (e.metaKey || e.ctrlKey) { if (!v.rows.delete(at.row)) v.rows.add(at.row) } else { const only = v.rows.size === 1 && v.rows.has(at.row); v.rows.clear(); if (!only) v.rows.add(at.row) }
    v.lastRow = at.row
    v.sel = null
  } else { v.sel = at; v.rows.clear() }
  again(v)
  drawFoot(v)
}

function go (v, row, col) {
  v.sel = { row: Math.max(0, Math.min(v.total - 1, row)), col: Math.max(0, Math.min(columns(v).length - 1, col)) }
  v.rows.clear()
  // In sight, below the headings and beside the row numbers.
  const top = v.sel.row * ROW
  const room = v.wrap.clientHeight - v.head.offsetHeight
  if (v.total * ROW <= MAX_TALL) { if (top < v.wrap.scrollTop) v.wrap.scrollTop = top; else if (top + ROW > v.wrap.scrollTop + room) v.wrap.scrollTop = top + ROW - room }
  const left = v.widths.slice(0, v.sel.col).reduce((a, b) => a + b, 0)
  if (left < v.wrap.scrollLeft) v.wrap.scrollLeft = left
  else if (left + v.widths[v.sel.col] + v.side > v.wrap.scrollLeft + v.wrap.clientWidth) v.wrap.scrollLeft = left + v.widths[v.sel.col] + v.side - v.wrap.clientWidth
  again(v)
  drawFoot(v)
}

function keys (v, e) {
  if (v.editing) return
  const mod = e.metaKey || e.ctrlKey
  const stop = (fn) => { e.preventDefault(); e.stopPropagation(); fn() }
  if (mod && e.key.toLowerCase() === 'z') return stop(() => undo(v, e.shiftKey ? 'redo' : 'undo'))
  if (mod && e.key.toLowerCase() === 'y') return stop(() => undo(v, 'redo'))
  if ((e.key === 'Delete' || e.key === 'Backspace') && v.rows.size) return stop(() => remove(v))
  if (!v.sel) { if (e.key.startsWith('Arrow') && v.total) stop(() => go(v, sight(v).from ? sight(v).from + 8 : 0, 0)); return }
  const { row, col } = v.sel
  if (mod && e.key.toLowerCase() === 'c') return stop(async () => { const x = rowAt(v, row)?.cells[col]; cp.copyText(x?.long != null ? await whole(v, row, col) : said(x)) })
  if (mod) return
  const step = { ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1], Tab: [0, e.shiftKey ? -1 : 1], PageUp: [-20, 0], PageDown: [20, 0], Home: [0, -1e6], End: [0, 1e6] }[e.key]
  if (step) return stop(() => go(v, row + step[0], col + step[1]))
  if (e.key === 'Enter' || e.key === 'F2') return stop(() => edit(v, row, col))
  if (e.key === 'Delete' || e.key === 'Backspace') return stop(() => set(v, row, col, null))
  if (e.key.length === 1 && !e.altKey) return stop(() => edit(v, row, col, e.key))
}

const whole = (v, row, col) => v.answer ? said(rowAt(v, row).cells[col]) : v.ask('value', { table: table(v).name, key: rowAt(v, row).key, column: columns(v)[col].name })

async function edit (v, row, col, typed = null) {
  const r = rowAt(v, row)
  const c = columns(v)[col]
  if (col == null || !r || v.editing) return
  if (v.answer) return
  const x = r.cells[col]
  if (!table(v).writable) return
  if (c.fixed) { toast($t('This column is computed from others.')); return }
  if (x?.bytes != null && typed == null) { toast($t('This is binary data, so it can’t be edited as text.')); return }
  v.sel = { row, col }
  again(v)
  const was = x?.long != null ? await whole(v, row, col).catch(() => null) : said(x)
  if (was === null) return
  const td = v.body.querySelector(`tr[data-row="${row}"] td[data-col="${col}"]`)
  if (!td) return
  v.editing = true
  const area = el('textarea', { class: 'db-edit', rows: '1', spellcheck: 'false', 'aria-label': c.name })
  area.value = typed ?? was
  const fit = () => { area.style.height = '0'; area.style.height = `${Math.min(240, area.scrollHeight)}px` }
  let over = false
  const finish = async (keep, by = null) => {
    if (over) return
    over = true
    v.editing = false
    // (Nothing typed where there was nothing: still nothing, not an empty text.)
    if (keep && area.value !== was && !(x == null && area.value === '')) await set(v, row, col, area.value)
    else again(v)
    v.wrap.focus({ preventScroll: true })
    if (by) go(v, row + by[0], col + by[1])
  }
  area.addEventListener('input', fit)
  area.addEventListener('blur', () => finish(true))
  area.addEventListener('keydown', (e) => {
    e.stopPropagation()
    if (e.key === 'Escape') { e.preventDefault(); finish(false) } else if (e.key === 'Enter' && !e.shiftKey && !e.altKey) { e.preventDefault(); finish(true, [1, 0]) } else if (e.key === 'Tab') { e.preventDefault(); finish(true, [0, e.shiftKey ? -1 : 1]) }
  })
  td.classList.add('editing')
  td.replaceChildren(area)
  area.focus({ preventScroll: true })
  if (typed == null) area.select()
  fit()
}

async function set (v, row, col, value) {
  const r = rowAt(v, row)
  const c = columns(v)[col]
  if (!r || !table(v).writable || v.answer) return
  if (c.fixed) { toast($t('This column is computed from others.')); return }
  try {
    const now = await v.ask('set', { table: table(v).name, key: r.key, column: c.name, value })
    r.key = now.key
    r.cells[col] = now.value
    // (Columns worked out from this one.)
    if (columns(v).some((x) => x.fixed)) await load(v, { stay: true })
  } catch (err) { toast(cleanError(err)) }
  again(v)
}

async function add (v) {
  try {
    await v.ask('add', { table: table(v).name })
    v.sort = null
    v.find = v.findBox.value = ''
    await load(v, { stay: true })
    go(v, v.total - 1, Math.max(0, columns(v).findIndex((c) => !c.fixed && !(c.key && c.type === 'integer'))))
    v.wrap.focus({ preventScroll: true })
  } catch (err) { toast(cleanError(err)) }
}

async function remove (v) {
  const rows = [...v.rows].sort((a, b) => a - b)
  try {
    // (Rows picked across pages that have gone out of memory are read again.)
    const keys = []
    for (const n of rows) keys.push((rowAt(v, n) || (await v.ask('rows', { table: table(v).name, from: n, most: 1, sort: v.sort, find: v.find }))[0]).key)
    await v.ask('remove', { table: table(v).name, keys })
    v.rows.clear()
    await load(v, { stay: true })
    toast(rows.length === 1 ? $t('Row deleted') : $t('{rowsCount} rows deleted', { rowsCount: rows.length }), { label: $t('Undo'), run: () => undo(v, 'undo') })
  } catch (err) { toast(cleanError(err)) }
}

async function undo (v, which) {
  try {
    const at = await v.ask(which)
    if (!at) return
    const i = v.tables.findIndex((t) => t.name === at.table)
    if (i !== v.at) await show(v, i); else await load(v, { stay: true })
  } catch (err) { toast(cleanError(err)) }
}
