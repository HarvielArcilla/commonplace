// Ready-made workbooks for "New from a template".

import { $t } from '@commonplace/words'
import { initSheets, sheetList, setCell, styleRange, setWidth } from './model.js'

// rows: arrays of inputs (formulas start with =), written from A1.
function sheet (ydoc, { name, rows, widths = [], header = true, currency = [], total = null }) {
  ydoc.transact(() => {
    initSheets(ydoc, { name })
    const id = sheetList(ydoc)[0].id
    rows.forEach((row, r) => row.forEach((input, c) => { if (input !== '') setCell(ydoc, id, r, c, input) }))
    widths.forEach((w, c) => { if (w) setWidth(ydoc, id, c, w) })
    if (header) styleRange(ydoc, id, { r0: 0, c0: 0, r1: 0, c1: rows[0].length - 1 }, { b: true, bg: '#eef2fa' })
    for (const c of currency) styleRange(ydoc, id, { r0: 1, c0: c, r1: rows.length - 1, c1: c }, { nf: 'currency' })
    if (total != null) styleRange(ydoc, id, { r0: total, c0: 0, r1: total, c1: rows[0].length - 1 }, { b: true })
  })
}

export const sheetTemplates = [
  {
    id: 'sheet.budget',
    name: $t('Monthly budget'),
    description: $t('Planned and actual amounts, with the difference calculated'),
    build: (ydoc) => {
      const items = [$t('Rent or mortgage'), $t('Groceries'), $t('Transport'), $t('Utilities'), $t('Phone and internet'), $t('Eating out'), $t('Savings'), $t('Other')]
      const rows = [[$t('Category'), $t('Planned'), $t('Actual'), $t('Difference')], ...items.map((name, i) => [name, '', '', `=B${i + 2}-C${i + 2}`])]
      const last = rows.length
      rows.push([$t('Total'), `=SUM(B2:B${last})`, `=SUM(C2:C${last})`, `=SUM(D2:D${last})`])
      sheet(ydoc, { name: $t('Budget'), rows, widths: [180, 110, 110, 110], currency: [1, 2, 3], total: rows.length - 1 })
    }
  },
  {
    id: 'sheet.shared-costs',
    name: $t('Shared costs'),
    description: $t('Expenses by person, with totals'),
    build: (ydoc) => {
      const rows = [
        [$t('Date'), $t('Description'), $t('Paid by'), $t('Amount'), '', $t('Person'), $t('Spent')],
        ['', '', '', '', '', $t('Person 1'), '=SUMIF(C2:C40,F2,D2:D40)'],
        ['', '', '', '', '', $t('Person 2'), '=SUMIF(C2:C40,F3,D2:D40)'],
        ['', '', '', '', '', $t('Person 3'), '=SUMIF(C2:C40,F4,D2:D40)'],
        ['', '', '', '', '', $t('Total'), '=SUM(D2:D40)']
      ]
      sheet(ydoc, { name: $t('Costs'), rows, widths: [100, 200, 120, 100, 30, 120, 100], currency: [3, 6] })
    }
  },
  {
    id: 'sheet.tracker',
    name: $t('Tracker'),
    description: $t('Items with an owner, status and due date'),
    build: (ydoc) => sheet(ydoc, { name: $t('Tracker'), rows: [[$t('Item'), $t('Owner'), $t('Status'), $t('Due'), $t('Notes')]], widths: [220, 120, 110, 110, 260] })
  }
]
