// Find and replace in a spreadsheet: in this sheet or all of them.

import { $t } from '@commonplace/words'
import { readSheet, sheetList } from '@commonplace/sheets/model'
import { findCells } from '@commonplace/sheets/ranges'
import { replaceCells } from '@commonplace/sheets/hands'
import { findBar } from './find-bar.js'
import { el, toast } from './ui.js'

// go(sheetId, r, c): shows a cell.
export function findInSheet (v, go, { replacing = false, text = null } = {}) {
  if (!v.finder) {
    const box = (label) => { const input = el('input', { type: 'checkbox' }); input.addEventListener('change', () => v.finder.bar.again()); return { input, node: el('label', { class: 'find-case' }, input, label) } }
    const [all, formulas, whole] = [box($t('All sheets')), box($t('Search formulas')), box($t('Entire cell'))]
    const f = v.finder = { hits: [], at: -1, query: '', how: {} }
    const look = () => {
      const ids = all.input.checked ? sheetList(v.ydoc).map((s) => s.id) : [v.sheetId]
      f.hits = f.query ? ids.flatMap((id) => findCells(id === v.sheetId ? v.sheet : readSheet(v.ydoc, id), f.query, f.how).map(([r, c]) => ({ id, r, c }))) : []
    }
    const show = () => { const h = f.hits[f.at]; if (h) go(h.id, h.r, h.c); f.bar.say({ at: f.at, of: f.hits.length }) }
    f.bar = findBar({
      options: [all.node, formulas.node, whole.node],
      search (query, how) {
        Object.assign(f, { query, how: { ...how, formulas: formulas.input.checked, whole: whole.input.checked } })
        look()
        // (From the selected cell on.)
        const { r2, c2 } = v.sel
        const here = f.hits.findIndex((h) => h.id === v.sheetId && (h.r > r2 || (h.r === r2 && h.c >= c2)))
        f.at = f.hits.length ? Math.max(0, here) : -1
        show()
      },
      next (back) { if (!f.hits.length) return; look(); f.at = (f.at + (back ? -1 : 1) + f.hits.length) % f.hits.length; show() },
      replace (by) {
        const h = f.hits[f.at]
        if (!h) return
        // (What a formula shows can't be replaced, only what's typed.)
        const n = replaceCells(v.ydoc, h.id, [[h.r, h.c]], f.query, by, f.how)
        if (!n) toast($t('This cell’s value comes from a formula. Turn on “Search formulas” to change the formula.'))
        look()
        if (f.at >= f.hits.length) f.at = f.hits.length - 1
        else if (!n || f.hits[f.at]?.r === h.r && f.hits[f.at]?.c === h.c) f.at = (f.at + 1) % f.hits.length
        show()
      },
      replaceAll (by) {
        look()
        let n = 0
        v.ydoc.transact(() => { for (const id of new Set(f.hits.map((h) => h.id))) n += replaceCells(v.ydoc, id, f.hits.filter((h) => h.id === id).map((h) => [h.r, h.c]), f.query, by, f.how) })
        toast($t('Replaced in {n, plural, one {# cell} other {# cells}}', { n }))
        look()
        f.at = f.hits.length ? 0 : -1
        show()
      },
      editable: () => v.writable,
      closed: () => v.focus()
    })
  }
  const here = v.sheet.get(v.sel.r2, v.sel.c2)?.text || ''
  v.finder.bar.open({ replacing, text, suggest: here.length < 60 ? here : '' })
}
