// A data file, as tables to look at: each column with its kind and, under
// its name, the shape of what's in it (how its numbers fall, its most
// common words, what's missing). To change or work with it, a table can be
// copied into commonSheets.

import { $t, locale } from '@commonplace/words'
import { el, svg, toast, cleanError } from './ui.js'
import { cp, openFile } from './state.js'


export async function tables (box, source, name) {
  const { tables } = await cp.viewTables(source)
  if (!tables.length) { box.replaceChildren(el('div', { class: 'empty' }, el('h2', {}, $t('No tables')), el('p', {}, $t('This file contains no data.')))); return }
  let at = 0
  // A few tables sit along the top; many, down the side.
  const side = tables.length > 6
  const tabs = el('div', { class: side ? 'data-list' : 'view-tabs', role: 'tablist', 'aria-label': $t('Tables in this file'), onkeydown: (e) => {
    const by = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 }[e.key]
    if (!by || !tables[at + by]) return
    e.preventDefault()
    show(at + by)
    tabs.children[at].focus()
  } })
  const body = el('div', { class: 'view-table-wrap', tabindex: '0', 'aria-label': $t('Rows') })
  const foot = el('footer', { class: 'data-foot' })
  if (tables.length > 1) tabs.append(...tables.map((t, i) => el('button', { type: 'button', role: 'tab', title: t.name, onclick: () => show(i) }, t.name)))
  const show = (i) => {
    at = i
    const t = tables[i]
    ;[...tabs.children].forEach((b, k) => { b.setAttribute('aria-selected', String(k === i)); b.tabIndex = k === i ? 0 : -1 })
    tabs.children[i]?.scrollIntoView({ block: 'nearest' })
    body.scrollTo(0, 0)
    body.replaceChildren(t.columns.length ? grid(t) : el('p', { class: 'data-none' }, t.note || $t('This table is empty.')))
    foot.replaceChildren(
      el('span', {}, [
        t.columns.length ? `${$t('{n, plural, one {# row} other {# rows}}', { n: Number(t.total) })}, ${$t('{n, plural, one {# column} other {# columns}}', { n: t.columns.length })}` : null,
        t.total > t.rows.length && t.rows.length ? $t('showing the first {rowsCount}', { rowsCount: t.rows.length.toLocaleString(locale()) }) : null,
        t.total > t.read && t.columns.length ? $t('columns summarized from the first {read}', { read: t.read.toLocaleString(locale()) }) : null
      ].filter(Boolean).join('; ')),
      t.columns.length && t.note ? el('span', { class: 'data-note', title: t.note }, t.note) : '',
      t.columns.length ? el('button', { type: 'button', class: 'btn btn-quiet', onclick: (e) => copy(e.currentTarget, source, at, name) }, $t('Copy into commonSheets')) : '')
  }
  box.replaceChildren(el('div', { class: `view-tables${side ? ' data-side' : ''}` }, tables.length > 1 ? tabs : null, el('div', { class: 'data-main' }, body, foot)))
  show(0)
}

async function copy (button, source, index, name) {
  button.disabled = true
  try {
    const { docId, cut } = await cp.tableToSheet(source, index, name)
    openFile(docId)
    if (cut) toast($t('Copied the first {cut} rows. More rows would slow the spreadsheet down.', { cut: cut.toLocaleString(locale()) }))
  } catch (err) { toast(cleanError(err)); button.disabled = false }
}

function grid (t) {
  const right = t.columns.map((c) => c.kind === 'number')
  return el('table', { class: 'view-table' },
    el('thead', {}, el('tr', {}, el('th', { class: 'view-n', 'aria-label': $t('Row') }), ...t.columns.map((c) => el('th', { scope: 'col', class: right[t.columns.indexOf(c)] ? 'num' : null }, head(c, t.read))))),
    el('tbody', {}, ...t.rows.map((r, i) => el('tr', {}, el('td', { class: 'view-n' }, (i + 1).toLocaleString(locale())), ...r.map((v, k) => el('td', { class: right[k] ? 'num' : null, title: v.length > 40 ? v : null }, v))))))
}

// A column's name, its kind, and the shape of what's in it.
export function head (c, read) {
  const s = c.summary
  const gone = s.missing && read ? Math.max(1, Math.round(s.missing / read * 100)) : 0
  const about = [c.label, c.type || c.kind,
    s.mean != null ? $t('mean {mean}, median {median}', { mean: s.mean.toLocaleString(locale()), median: s.median.toLocaleString(locale()) }) : null,
    s.distinct != null ? $t('{n, plural, one {# unique value} other {# unique values}}', { n: s.distinct }) : null,
    s.missing ? $t('{n, plural, one {# row} other {# rows}} missing', { n: s.missing }) : null].filter(Boolean).join('\n')
  const show = (v) => (typeof v === 'number' ? (Math.abs(v) >= 1e6 || (v && Math.abs(v) < 1e-3) ? v.toPrecision(3).replace(/e\+?/, 'e') : v.toLocaleString(locale(), { useGrouping: Math.abs(v) >= 1e4, maximumFractionDigits: 3 })) : v)
  return el('div', { class: 'col', title: about },
    el('span', { class: 'col-name' }, c.name),
    el('span', { class: 'col-kind' }, c.type || c.kind, gone ? el('em', {}, $t('{gone}% missing', { gone })) : null),
    s.bins?.length > 1 ? [bars(s.bins), el('span', { class: 'col-range' }, el('span', {}, show(s.min)), el('span', {}, show(s.max)))]
      : s.top?.length ? el('span', { class: 'col-top' }, ...s.top.slice(0, 2).map(([v, n]) => el('span', {}, el('i', { style: `--share:${Math.round(n / read * 100)}%` }), el('b', {}, v), el('small', {}, `${Math.round(n / read * 100)}%`))))
        : el('span', { class: 'col-one' }, s.bins ? $t('always {show}', { show: show(s.min) }) : s.distinct ? $t('{n, plural, one {# value} other {# values}}, all unique', { n: s.distinct }) : $t('empty')))
}

function bars (bins) {
  const most = Math.max(...bins)
  const W = 96
  const w = W / bins.length
  return svg(`<svg class="col-bars" viewBox="0 0 ${W} 26" preserveAspectRatio="none" aria-hidden="true"><path d="${bins.map((n, i) => { const h = n ? Math.max(1, n / most * 25) : 0; return h ? `M${(i * w).toFixed(2)} 26v-${h.toFixed(2)}h${(w - 0.6).toFixed(2)}v${h.toFixed(2)}z` : '' }).join('')}"/></svg>`)
}
