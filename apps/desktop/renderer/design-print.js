// How a publication is saved as a PDF: to read, for a print shop, or as a
// booklet to print at home and fold. (Made in the background: pdf-print.js.)

import { el, dialog } from './ui.js'

const FOR = [
  ['read', 'To read or send', 'A page to a page.'],
  ['shop', 'For a print shop', 'With color run past the edge, to be trimmed off.'],
  ['fold', 'A booklet to fold', 'Two pages to a side, in the order that makes a book. Print on both sides, flipping on the short edge, then stack and fold.']
]

// { shop, marks, black, fold, spreads }, or null.
export async function askHow (v) {
  const facing = v.book.facing
  const more = {
    read: facing ? [tick('spreads', 'Facing pages side by side', false)] : [],
    shop: [tick('marks', 'Marks to cut by', true), tick('black', 'Black words in black ink alone', true)],
    fold: []
  }
  const parts = Object.fromEntries(Object.entries(more).map(([k, list]) => [k, el('div', { class: 'print-more' }, ...list)]))
  const show = (k) => { for (const [x, n] of Object.entries(parts)) n.hidden = x !== k }
  const pick = el('div', { class: 'print-for', role: 'radiogroup', 'aria-label': 'What it’s for' }, ...FOR.map(([k, name, hint], i) => el('label', { class: 'print-kind' }, el('input', { type: 'radio', name: 'use', value: k, checked: i === 0 || null, onchange: () => show(k) }), el('span', {}, el('b', {}, name), el('small', {}, hint)), parts[k])))
  show('read')
  const res = await dialog({ title: 'Save as PDF', fields: [pick], confirm: 'Save' })
  if (res?.action !== 'confirm') return null
  const { use, marks, black, spreads } = res.data
  return { shop: use === 'shop', marks: Boolean(marks), black: Boolean(black), fold: use === 'fold', spreads: use === 'read' && Boolean(spreads) }
}
const tick = (name, label, on) => el('label', { class: 'check-row' }, el('input', { type: 'checkbox', name, checked: on || null }), label)
