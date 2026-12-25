// How a publication is saved as a PDF: to read, for a print shop, or as a
// booklet to print at home and fold. (Made in the background: pdf-print.js.)

import { $t } from '@commonplace/words'
import { el, dialog } from './ui.js'

const FOR = [
  ['read', $t('For reading or sending'), $t('One page per sheet.')],
  ['shop', $t('For a print shop'), $t('Includes bleed past the trim edge.')],
  ['fold', $t('Folded booklet'), $t('Two pages per side, in booklet order. Print on both sides, flipping on the short edge, then stack and fold.')]
]

// { shop, marks, black, fold, spreads }, or null.
export async function askHow (v) {
  const facing = v.book.facing
  const more = {
    read: facing ? [tick('spreads', $t('Facing pages side by side'), false)] : [],
    shop: [tick('marks', $t('Crop marks'), true), tick('black', $t('Black text in black ink only'), true)],
    fold: []
  }
  const parts = Object.fromEntries(Object.entries(more).map(([k, list]) => [k, el('div', { class: 'print-more' }, ...list)]))
  const show = (k) => { for (const [x, n] of Object.entries(parts)) n.hidden = x !== k }
  const pick = el('div', { class: 'print-for', role: 'radiogroup', 'aria-label': $t('Purpose') }, ...FOR.map(([k, name, hint], i) => el('label', { class: 'print-kind' }, el('input', { type: 'radio', name: 'use', value: k, checked: i === 0 || null, onchange: () => show(k) }), el('span', {}, el('b', {}, name), el('small', {}, hint)), parts[k])))
  show('read')
  const res = await dialog({ title: $t('Save as PDF'), fields: [pick], confirm: $t('Save') })
  if (res?.action !== 'confirm') return null
  const { use, marks, black, spreads } = res.data
  return { shop: use === 'shop', marks: Boolean(marks), black: Boolean(black), fold: use === 'fold', spreads: use === 'read' && Boolean(spreads) }
}
const tick = (name, label, on) => el('label', { class: 'check-row' }, el('input', { type: 'checkbox', name, checked: on || null }), label)
