// Setting up a tile: what it reads, what it asks, and how it looks. Each
// choice shows at once.

import { $t } from '@commonplace/words'
import { readTiles, updateTile, KINDS } from '@commonplace/dashboard/model'
import { HOW, STEPS, opsFor, wantsValue } from '@commonplace/dashboard/query'
import { CHART_TYPES, STACKS } from '@commonplace/sheets/chart-draw'
import { el, svg, cleanError } from './ui.js'
import { icons, kindIcon } from './icons.js'
import { state } from './state.js'
import { openPanel, closePanel, openPanelName } from './panel.js'
import { pickList } from './pick-list.js'
import { canChart, partsOf } from './dashboard-data.js'
import { filterable } from './dashboard-filters.js'

export function closeTilePanel () { if (openPanelName() === 'tile') closePanel() }

export function openTilePanel (v, id) {
  const tile = () => readTiles(v.ydoc).find((t) => t.id === id)
  const t = tile()
  if (!t || !v.writable) return
  const body = openPanel('tile', { title: KINDS[t.kind], onClose: () => { v.panelOpen = false; v.ydoc.getMap('dash.tiles').unobserve(again) } })
  v.panelOpen = true
  body.classList.add('tile-panel')
  let timer = 0
  const again = () => { clearTimeout(timer); timer = setTimeout(() => { if (!body.contains(document.activeElement) || document.activeElement.tagName !== 'INPUT') draw() }, 50) }
  v.ydoc.getMap('dash.tiles').observe(again)
  const put = (patch) => updateTile(v.ydoc, id, patch)
  const ask = (patch) => { const next = { ...tile().ask, ...patch }; for (const k of Object.keys(next)) if (next[k] == null || next[k] === '' || (Array.isArray(next[k]) && !next[k].length)) delete next[k]; put({ ask: next }) }

  const row = (label, ...inside) => el('div', { class: 'tp-row' }, el('span', { class: 'tp-label' }, label), ...inside)
  const choose = (label, options, now, set) => el('select', { 'aria-label': label, onchange: (e) => set(e.target.value) }, ...options.map(([value, name]) => el('option', { value, selected: String(now ?? '') === String(value) ? '' : null }, name)))
  const part = (title, ...inside) => el('section', { class: 'tp-part' }, title ? el('h3', {}, title) : null, ...inside)

  let parts = null // what's in its file: { file, list } once read
  async function look (file) {
    parts = { file, list: null }
    try { parts.list = await partsOf(state.files.find((f) => f.docId === file)) } catch (err) { parts.list = []; parts.why = cleanError(err) }
    if (parts.file === file) draw()
  }

  function source (t) {
    const f = t.from && state.files.find((x) => x.docId === t.from.file && !x.trashedAt)
    const button = el('button', {
      type: 'button',
      class: 'tp-file',
      onclick: () => {
        const mine = state.files.find((x) => x.docId === v.o.docId)
        const near = (x) => (mine?.folderId && x.folderId === mine.folderId ? 1 : 0)
        pickList(button, {
          items: state.files.filter((x) => x.docId !== v.o.docId && canChart(x)).sort((a, b) => near(b) - near(a) || (b.lastChangeAt || 0) - (a.lastChangeAt || 0)).map((x) => ({ id: x.docId, name: x.title || $t('Untitled'), icon: svg(kindIcon(x.kind, x.thumb?.kind)) })),
          chosen: t.from ? [t.from.file] : [],
          placeholder: $t('Find a spreadsheet, table, project or data file'),
          async onPick (file) {
            await look(file)
            const first = parts.list?.[0]
            const name = state.files.find((x) => x.docId === file)?.title || $t('Untitled')
            if (first) { v.fresh = id; put({ from: { file, name, ...first }, ask: null }) }
          }
        })
      }
    }, ...(f ? [svg(kindIcon(f.kind, f.thumb?.kind)), el('span', {}, f.title || $t('Untitled'))] : [el('span', {}, t.from ? $t('{name} (no access)', { name: t.from.name }) : $t('Choose a file…'))]))
    const list = parts && parts.file === t.from?.file ? parts.list : null
    if (f && parts?.file !== t.from.file) look(t.from.file)
    const at = list?.findIndex((p) => JSON.stringify(p.part) === JSON.stringify(t.from.part))
    return part($t('Data source'),
      row($t('File'), button),
      list && (list.length > 1 || at < 0) ? row($t('Section'), choose($t('Section'), [...(at < 0 ? [['-1', t.from.what || $t('Deleted item')]] : []), ...list.map((p, i) => [String(i), p.what])], String(at), (i) => { v.fresh = id; put({ from: { ...tile().from, ...list[Number(i)] }, ask: null }) })) : null,
      parts?.why ? el('p', { class: 'fineprint-plain' }, parts.why) : null,
      t.from ? el('p', { class: 'fineprint-plain' }, $t('Everyone who can see this dashboard sees these results, whether or not they have the file.')) : null)
  }

  // One thing worked out: which column, and how.
  function values (t, cols, most) {
    const now = t.ask.values?.length ? t.ask.values : [{ how: 'count' }]
    const nums = cols.filter((c) => c.kind === 'number')
    const set = (i, next) => ask({ values: now.map((x, k) => (k === i ? next : x)).filter(Boolean) })
    const lines = now.map((x, i) => {
      const col = cols.find((c) => c.id === x.col)
      const hows = Object.entries(HOW).filter(([how]) => col && (col.kind === 'number' || ['count', 'different'].includes(how) || (col.kind === 'date' && ['min', 'max'].includes(how))))
      return el('div', { class: 'tp-value' },
        choose($t('Value'), [['', $t('Number of rows')], ...cols.map((c) => [c.id, c.name])], x.col, (id) => { const c = cols.find((k) => k.id === id); set(i, c ? { col: id, how: c.kind === 'number' ? 'sum' : 'different' } : { how: 'count' }) }),
        col ? choose($t('Calculation'), hows, x.how, (how) => set(i, { ...x, how })) : null,
        now.length > 1 ? remove($t('Remove'), () => set(i, null)) : null)
    })
    return [...lines, now.length < most && nums.length ? el('button', { type: 'button', class: 'btn btn-quiet tp-add', onclick: () => ask({ values: [...now, { col: nums[0].id, how: 'sum' }] }) }, $t('Second value')) : null]
  }
  const remove = (label, run) => el('button', { type: 'button', class: 'tool', 'aria-label': label, onclick: run }, svg(icons.close))

  function only (t, cols) {
    const now = t.ask.where || []
    const set = (i, next) => ask({ where: now.map((x, k) => (k === i ? next : x)).filter(Boolean) })
    return part($t('Filter rows'),
      ...now.map((x, i) => {
        const col = cols.find((c) => c.id === x.col)
        const value = !wantsValue(col, x.op)
          ? null
          : x.op === 'this'
            ? choose($t('Column'), Object.entries(STEPS).map(([k, n]) => [k, n.toLowerCase()]), x.value || 'month', (value) => set(i, { ...x, value }))
            : el('input', { type: col?.kind === 'date' && ['before', 'after'].includes(x.op) ? 'date' : col?.kind === 'number' || col?.kind === 'date' ? 'number' : 'text', value: x.value ?? '', 'aria-label': $t('Value'), oninput: (e) => set(i, { ...x, value: e.target.value }) })
        return el('div', { class: 'tp-value' },
          choose($t('Column'), cols.map((c) => [c.id, c.name]), x.col, (id) => set(i, { col: id, op: Object.keys(opsFor(cols.find((c) => c.id === id)))[0] })),
          choose($t('Is'), Object.entries(opsFor(col)), x.op, (op) => set(i, { ...x, op, value: op === 'this' ? 'month' : x.op === 'this' ? '' : x.value })), value, remove($t('Remove'), () => set(i, null)))
      }),
      cols.length ? el('button', { type: 'button', class: 'btn btn-quiet tp-add', onclick: () => ask({ where: [...now, { col: cols[0].id, op: Object.keys(opsFor(cols[0]))[0] }] }) }, now.length ? $t('And') : $t('Add a condition')) : null)
  }

  function chart (t, cols) {
    const by = cols.find((c) => c.id === t.ask.by)
    const split = cols.find((c) => c.id === t.ask.split)
    const dated = by?.kind === 'date' || split?.kind === 'date'
    const names = [['', $t('None')], ...cols.map((c) => [c.id, c.name])]
    return [
      part($t('Display'), ...values(t, cols, t.ask.split ? 1 : 4)),
      part(t.kind === 'table' ? $t('Group by') : $t('Horizontal axis'),
        row($t('Group by'), choose($t('Group by'), names, t.ask.by, (id) => ask({ by: id, split: id ? t.ask.split : null, sort: cols.find((c) => c.id === id)?.kind === 'date' ? null : t.ask.sort }))),
        dated ? row($t('Interval'), choose($t('Interval'), Object.entries(STEPS), t.ask.step || 'month', (step) => ask({ step }))) : null,
        by ? row($t('Split by'), choose($t('Split by'), names.filter(([id]) => id !== t.ask.by), t.ask.split, (id) => ask({ split: id, values: id ? (t.ask.values || []).slice(0, 1) : t.ask.values }))) : null,
        by ? row($t('sort|Order'), choose($t('sort|Order'), [['', by.kind === 'date' ? $t('Chronological') : $t('By name')], ['most', $t('Largest first')], ['least', $t('Smallest first')]], t.ask.sort, (sort) => ask({ sort }))) : null,
        by ? row($t('Maximum shown'), choose($t('Maximum shown'), [['', $t('All')], ...[5, 8, 10, 15, 25, 50].map((n) => [String(n), String(n)])], t.ask.most, (n) => ask({ most: Number(n) || null }))) : null)
    ]
  }

  function draw () {
    const t = tile()
    if (!t) { closeTilePanel(); return }
    const cols = v.cols?.get(id) || []
    const title = el('input', { type: 'text', value: t.title, placeholder: t.kind === 'words' ? $t('None') : $t('Calculated from the data shown'), 'aria-label': $t('Title'), maxlength: '200', onchange: () => put({ title: title.value.trim() || null }) })
    const out = [part(null, row($t('Title'), title))]
    if (t.kind === 'words') out.push(part($t('Text'), el('textarea', { rows: '12', 'aria-label': $t('Text'), oninput: (e) => put({ words: e.target.value }) }, t.words), el('p', { class: 'fineprint-plain' }, $t('Supports Markdown: # for a heading, **bold**, - for a list, [a link](https://…).'))))
    else if (t.kind === 'filter') {
      const all = [...filterable(v).values()]
      out.push(part($t('Column to filter'), row($t('Column'), choose($t('Column'), [['', $t('Choose…')], ...(t.column && !all.some((c) => c.name.toLowerCase() === t.column.toLowerCase()) ? [[t.column, t.column]] : []), ...all.map((c) => [c.name, c.name])], t.column, (column) => put({ column, title: t.title || column }))),
        el('p', { class: 'fineprint-plain' }, all.length ? $t('Applies to every tile whose rows have a column with this name. Each person’s selection affects only their own view.') : $t('Add a chart first. Filters use the columns that the charts read.'))))
    } else {
      out.push(source(t))
      if (t.from && cols.length) {
        if (t.kind === 'number') {
          const days = cols.filter((c) => c.kind === 'date')
          out.push(part($t('Display'), ...values(t, cols, 1)),
            days.length ? part($t('Compare with previous period'), row($t('Date column'), choose($t('Date column'), [['', $t('None')], ...days.map((c) => [c.id, c.name])], t.ask.against?.col, (col) => ask({ against: col ? { col, step: t.ask.against?.step || 'month' } : null }))), t.ask.against ? row($t('Interval'), choose($t('Interval'), Object.entries(STEPS), t.ask.against.step, (step) => ask({ against: { ...t.ask.against, step } }))) : null) : null)
        } else {
          if (t.kind === 'chart') out.push(part($t('Appearance'), row($t('Type'), choose($t('Type'), Object.entries(CHART_TYPES).filter(([k]) => k !== 'scatter'), t.look.type || 'column', (type) => put({ look: { ...t.look, type } }))), t.ask.split || t.ask.values?.length > 1 ? row($t('Grouping'), choose($t('Grouping'), Object.entries(STACKS), t.look.stack || '', (stack) => put({ look: { ...t.look, stack } }))) : null))
          const plain = t.kind === 'table' && !t.ask.by && !t.ask.values?.length
          if (t.kind === 'table') out.push(part(null, row($t('Show'), choose($t('Show'), [['rows', $t('Individual rows')], ['groups', $t('Summarized rows')]], plain ? 'rows' : 'groups', (x) => ask(x === 'rows' ? { by: null, split: null, values: null, sort: null } : { by: cols.find((c) => c.kind === 'text')?.id || cols[0].id, values: [{ how: 'count' }], cols: null })))))
          if (plain) {
            const on = new Set(t.ask.cols || cols.map((c) => c.id))
            out.push(part($t('Columns'), ...cols.map((c) => el('label', { class: 'tp-check' }, el('input', { type: 'checkbox', checked: on.has(c.id) ? '' : null, onchange: (e) => ask({ cols: cols.map((x) => x.id).filter((x) => (x === c.id ? e.target.checked : on.has(x))) }) }), c.name)),
              row($t('Sort by'), choose($t('Sort by'), [['', $t('Original order')], ...cols.map((c) => [c.id, c.name])], t.ask.sortBy, (sortBy) => ask({ sortBy }))),
              t.ask.sortBy ? row($t('sort|Order'), choose($t('sort|Order'), [['', $t('Smallest first')], ['most', $t('Largest first')]], t.ask.sort, (sort) => ask({ sort }))) : null))
          } else out.push(...chart(t, cols))
        }
        out.push(only(t, cols))
      } else if (t.from) out.push(el('p', { class: 'fineprint-plain tp-wait' }, $t('Loading…')))
    }
    body.replaceChildren(...out.filter(Boolean))
  }
  draw()
  v.panelDraw = draw
  if (t.kind !== 'words' && t.kind !== 'filter' && !t.from) body.querySelector('.tp-file')?.focus()
}
