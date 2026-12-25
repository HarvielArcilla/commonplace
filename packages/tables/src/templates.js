// Ready-made tables for "New from a template".

import { TABLES, addTable, addField, addRecord, addView, readFields, optionsFrom, tableMap } from './model.js'
import { reader, storeFormula } from './values.js'
import { addPage, storeWords } from './pages.js'

// Fields by name, and records written with those names.
const fieldIds = (ydoc, t) => Object.fromEntries(readFields(ydoc, t).map((f) => [f.name, f]))
function add (ydoc, t, rows) {
  const by = fieldIds(ydoc, t)
  return rows.map((row) => addRecord(ydoc, t, Object.fromEntries(Object.entries(row).map(([name, v]) => { const f = by[name]; return [f.id, f.type === 'choice' ? f.options.find((o) => o.name === v)?.id : v] }))))
}
const choice = (name, ...names) => ({ name, type: 'choice', options: optionsFrom(names) })

function build (ydoc, fn) {
  ydoc.transact(() => { const all = ydoc.getMap(TABLES); for (const k of [...all.keys()]) all.delete(k); fn() }, 'local')
}

export const tableTemplates = [
  {
    id: 'table.customers',
    name: 'Customers and deals',
    description: 'Companies, the people there, and what each deal is worth',
    build: (ydoc) => build(ydoc, () => {
      const companies = addTable(ydoc, { name: 'Companies', fields: [{ name: 'Company', type: 'text' }, { name: 'Website', type: 'url' }, { name: 'Notes', type: 'note' }] })
      const people = addTable(ydoc, { name: 'People', fields: [{ name: 'Name', type: 'text' }, { name: 'Email', type: 'email' }, { name: 'Phone', type: 'phone' }, { name: 'Company', type: 'link', table: companies, one: true, back: 'People' }] })
      const deals = addTable(ydoc, { name: 'Deals', fields: [{ name: 'Deal', type: 'text' }, { name: 'Company', type: 'link', table: companies, one: true, back: 'Deals' }, choice('Stage', 'Talking', 'Offer sent', 'Won', 'Lost'), { name: 'Worth', type: 'number', format: 'money', currency: 'USD' }, { name: 'Expected', type: 'date' }] })
      const by = fieldIds(ydoc, deals)
      addView(ydoc, deals, { name: 'By stage', type: 'board', group: by.Stage.id })
      addField(ydoc, companies, { name: 'Worth in all', type: 'rollup', link: fieldIds(ydoc, companies).Deals.id, of: by.Worth.id, how: 'sum', format: 'money', currency: 'USD' })
      const [c] = add(ydoc, companies, [{ Company: 'A first company' }])
      add(ydoc, people, [{ Name: 'Someone there', Company: [c] }])
      add(ydoc, deals, [{ Deal: 'A first deal', Company: [c], Stage: 'Talking', Worth: 1000 }])
    })
  },
  {
    id: 'table.invoices',
    name: 'Invoices',
    description: 'Clients, invoices that number themselves and what’s on each, with a page to send',
    build: (ydoc) => build(ydoc, () => {
      const money = { format: 'money', currency: 'USD', decimals: 2 }
      const clients = addTable(ydoc, { name: 'Clients', fields: [{ name: 'Client', type: 'text' }, { name: 'Email', type: 'email' }, { name: 'Address', type: 'note' }] })
      const invoices = addTable(ydoc, { name: 'Invoices', fields: [{ name: 'Number', type: 'number', each: { prefix: 'INV-', digits: 4 } }, { name: 'Client', type: 'link', table: clients, one: true, back: 'Invoices' }, { name: 'Date', type: 'date' }, { name: 'Due', type: 'date' }, choice('Status', 'Draft', 'Sent', 'Paid')] })
      tableMap(ydoc, invoices).set('order', 0) // (what it opens at)
      const items = addTable(ydoc, { name: 'Items', fields: [{ name: 'What', type: 'text' }, { name: 'Invoice', type: 'link', table: invoices, one: true, back: 'Items' }, { name: 'How many', type: 'number' }, { name: 'Price each', type: 'number', ...money }] })
      const amount = addField(ydoc, items, { name: 'Amount', type: 'formula', code: storeFormula('{How many} * {Price each}', readFields(ydoc, items)), ...money })
      const i = fieldIds(ydoc, items)
      const lines = fieldIds(ydoc, invoices).Items.id
      const total = addField(ydoc, invoices, { name: 'Subtotal', type: 'rollup', link: lines, of: amount, how: 'sum', ...money })
      addField(ydoc, invoices, { name: 'Tax rate', type: 'number', format: 'percent' })
      const formula = (name, words) => addField(ydoc, invoices, { name, type: 'formula', code: storeFormula(words, readFields(ydoc, invoices)), ...money })
      const tax = formula('Tax', '{Subtotal} * {Tax rate}')
      const due = formula('To pay', '{Subtotal} + {Tax}')
      addField(ydoc, invoices, { name: 'Notes', type: 'note' })
      const by = fieldIds(ydoc, invoices)
      addView(ydoc, invoices, { name: 'Still to be paid', type: 'grid', filters: { any: false, list: [{ field: by.Status.id, op: 'is', value: by.Status.options[1].id }] } })
      const r = reader(ydoc)
      const words = (w, more = {}) => ({ kind: 'words', words: storeWords(w, r, invoices), ...more })
      addPage(ydoc, invoices, {
        name: 'Invoice',
        blocks: [
          words('**Your business**\nYour street\nYour town\nyou@example.com', { half: true }),
          words('# Invoice', { half: true, size: 'l', align: 'right' }),
          words('# Billed to\n{Client}\n{Client.Address}\n{Client.Email}', { half: true }),
          { kind: 'fields', fields: [by.Number.id, by.Date.id, by.Due.id], half: true, align: 'right' },
          { kind: 'lines', link: lines, cols: [i.What.id, i['How many'].id, i['Price each'].id, amount], totals: [total, tax, due] },
          words('{Notes}'),
          words('Please pay by {Due}, quoting {Number}. Thank you.', { size: 's' })
        ]
      })
      const [c] = add(ydoc, clients, [{ Client: 'A first client', Email: 'accounts@example.com', Address: '1 The Quay\nNorth Quay' }])
      const day = (n) => { const d = new Date(Date.now() + n * 864e5); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}` }
      const [first] = add(ydoc, invoices, [{ Client: [c], Date: day(0), Due: day(30), Status: 'Draft', 'Tax rate': 0.1 }])
      add(ydoc, items, [{ What: 'Design', Invoice: [first], 'How many': 3, 'Price each': 400 }, { What: 'Printing', Invoice: [first], 'How many': 250, 'Price each': 0.8 }])
    })
  },
  {
    id: 'table.content',
    name: 'Content calendar',
    description: 'What’s being written, by whom, and when it goes out',
    build: (ydoc) => build(ydoc, () => {
      const t = addTable(ydoc, { name: 'Pieces', fields: [{ name: 'Title', type: 'text' }, choice('Status', 'Idea', 'Writing', 'Ready', 'Published'), { name: 'Goes out', type: 'date' }, { name: 'Writer', type: 'person' }, choice('Where', 'Website', 'Newsletter', 'Social'), { name: 'Draft', type: 'file' }] })
      const by = fieldIds(ydoc, t)
      addView(ydoc, t, { name: 'By status', type: 'board', group: by.Status.id })
      addView(ydoc, t, { name: 'Calendar', type: 'calendar', date: by['Goes out'].id })
      add(ydoc, t, [{ Title: 'A first idea', Status: 'Idea' }, { Title: 'Another', Status: 'Writing' }])
    })
  },
  {
    id: 'table.stock',
    name: 'Stock',
    description: 'What there is, what it’s worth, and what to order',
    build: (ydoc) => build(ydoc, () => {
      const t = addTable(ydoc, { name: 'Stock', fields: [{ name: 'Item', type: 'text' }, { name: 'How many', type: 'number' }, { name: 'Order below', type: 'number' }, { name: 'Price each', type: 'number', format: 'money', currency: 'USD' }, { name: 'From', type: 'text' }] })
      const fields = readFields(ydoc, t)
      addField(ydoc, t, { name: 'Worth', type: 'formula', code: storeFormula('{How many} * {Price each}', fields), format: 'money', currency: 'USD' })
      const order = addField(ydoc, t, { name: 'To order', type: 'formula', code: storeFormula('IF({How many} < {Order below}, "Order", "")', fields) })
      addView(ydoc, t, { name: 'To order', type: 'grid', filters: { any: false, list: [{ field: order, op: 'full' }] } })
      add(ydoc, t, [{ Item: 'Rope, 10 m', 'How many': 4, 'Order below': 6, 'Price each': 12.5, From: 'Old Rope Works' }, { Item: 'Lanterns', 'How many': 20, 'Order below': 5, 'Price each': 8 }])
    })
  }
]
