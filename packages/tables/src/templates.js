// Ready-made tables for "New from a template".

import { $t } from '@commonplace/words'
import { TABLES, addTable, addField, addRecord, addView, readFields, optionsFrom, tableMap } from './model.js'
import { reader, storeFormula } from './values.js'
import { addPage, storeWords } from './pages.js'

// Below, fields go by their English names, whatever language they're made in:
// looking one up, in a formula, and in records.
const fieldIds = (ydoc, t) => { const all = readFields(ydoc, t); return new Proxy({}, { get: (_, name) => all.find((f) => f.name === $t(name)) }) }
const inWords = (formula) => formula.replace(/\{([^{}.]+)/g, (_, name) => `{${$t(name)}`)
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
    name: $t('Customers and deals'),
    description: $t('Companies, contacts and the value of each deal'),
    build: (ydoc) => build(ydoc, () => {
      const companies = addTable(ydoc, { name: $t('Companies'), fields: [{ name: $t('Company'), type: 'text' }, { name: $t('Website'), type: 'url' }, { name: $t('Notes'), type: 'note' }] })
      const people = addTable(ydoc, { name: $t('People'), fields: [{ name: $t('Name'), type: 'text' }, { name: $t('Email'), type: 'email' }, { name: $t('Phone'), type: 'phone' }, { name: $t('Company'), type: 'link', table: companies, one: true, back: $t('People') }] })
      const deals = addTable(ydoc, { name: $t('Deals'), fields: [{ name: $t('Deal'), type: 'text' }, { name: $t('Company'), type: 'link', table: companies, one: true, back: $t('Deals') }, choice($t('Stage'), $t('In discussion'), $t('Offer sent'), $t('Won'), $t('Lost')), { name: $t('Value'), type: 'number', format: 'money', currency: 'USD' }, { name: $t('Expected'), type: 'date' }] })
      const by = fieldIds(ydoc, deals)
      addView(ydoc, deals, { name: $t('By stage'), type: 'board', group: by.Stage.id })
      addField(ydoc, companies, { name: $t('Total value'), type: 'rollup', link: fieldIds(ydoc, companies).Deals.id, of: by.Value.id, how: 'sum', format: 'money', currency: 'USD' })
      const [c] = add(ydoc, companies, [{ Company: $t('Example company') }])
      add(ydoc, people, [{ Name: $t('Example contact'), Company: [c] }])
      add(ydoc, deals, [{ Deal: $t('Example deal'), Company: [c], Stage: $t('In discussion'), Value: 1000 }])
    })
  },
  {
    id: 'table.invoices',
    name: $t('Invoices'),
    description: $t('Clients, numbered invoices and line items, with a page to send'),
    build: (ydoc) => build(ydoc, () => {
      const money = { format: 'money', currency: 'USD', decimals: 2 }
      const clients = addTable(ydoc, { name: $t('Clients'), fields: [{ name: $t('Client'), type: 'text' }, { name: $t('Email'), type: 'email' }, { name: $t('Address'), type: 'note' }] })
      const invoices = addTable(ydoc, { name: $t('Invoices'), fields: [{ name: $t('Number'), type: 'number', each: { prefix: 'INV-', digits: 4 } }, { name: $t('Client'), type: 'link', table: clients, one: true, back: $t('Invoices') }, { name: $t('Date'), type: 'date' }, { name: $t('Due'), type: 'date' }, choice($t('Status'), $t('Draft'), $t('Sent'), $t('Paid'))] })
      tableMap(ydoc, invoices).set('order', 0) // (what it opens at)
      const items = addTable(ydoc, { name: $t('Items'), fields: [{ name: $t('Description'), type: 'text' }, { name: $t('Invoice'), type: 'link', table: invoices, one: true, back: $t('Items') }, { name: $t('Quantity'), type: 'number' }, { name: $t('Unit price'), type: 'number', ...money }] })
      const amount = addField(ydoc, items, { name: $t('Amount'), type: 'formula', code: storeFormula(inWords('{Quantity} * {Unit price}'), readFields(ydoc, items)), ...money })
      const i = fieldIds(ydoc, items)
      const lines = fieldIds(ydoc, invoices).Items.id
      const total = addField(ydoc, invoices, { name: $t('Subtotal'), type: 'rollup', link: lines, of: amount, how: 'sum', ...money })
      addField(ydoc, invoices, { name: $t('Tax rate'), type: 'number', format: 'percent' })
      const formula = (name, words) => addField(ydoc, invoices, { name, type: 'formula', code: storeFormula(inWords(words), readFields(ydoc, invoices)), ...money })
      const tax = formula($t('Tax'), '{Subtotal} * {Tax rate}')
      const due = formula($t('Total'), '{Subtotal} + {Tax}')
      addField(ydoc, invoices, { name: $t('Notes'), type: 'note' })
      const by = fieldIds(ydoc, invoices)
      addView(ydoc, invoices, { name: $t('Unpaid'), type: 'grid', filters: { any: false, list: [{ field: by.Status.id, op: 'is', value: by.Status.options[1].id }] } })
      const r = reader(ydoc)
      const words = (w, more = {}) => ({ kind: 'words', words: storeWords(w, r, invoices), ...more })
      addPage(ydoc, invoices, {
        name: $t('Invoice'),
        blocks: [
          words(`**${$t('Your business')}**\n${$t('Your street')}\n${$t('Your town')}\nyou@example.com`, { half: true }),
          words(`# ${$t('Invoice')}`, { half: true, size: 'l', align: 'right' }),
          words(`# ${$t('Billed to')}\n${inWords('{Client}')}\n{${$t('Client')}.${$t('Address')}}\n{${$t('Client')}.${$t('Email')}}`, { half: true }),
          { kind: 'fields', fields: [by.Number.id, by.Date.id, by.Due.id], half: true, align: 'right' },
          { kind: 'lines', link: lines, cols: [i.Description.id, i.Quantity.id, i['Unit price'].id, amount], totals: [total, tax, due] },
          words(inWords('{Notes}')),
          words($t('Please pay by {due}, quoting {number}. Thank you.', { due: inWords('{Due}'), number: inWords('{Number}') }), { size: 's' })
        ]
      })
      const [c] = add(ydoc, clients, [{ Client: $t('Example client'), Email: 'accounts@example.com', Address: $t('1 The Quay\nNorth Quay') }])
      const day = (n) => { const d = new Date(Date.now() + n * 864e5); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}` }
      const [first] = add(ydoc, invoices, [{ Client: [c], Date: day(0), Due: day(30), Status: $t('Draft'), 'Tax rate': 0.1 }])
      add(ydoc, items, [{ Description: $t('Design'), Invoice: [first], Quantity: 3, 'Unit price': 400 }, { Description: $t('Printing'), Invoice: [first], Quantity: 250, 'Unit price': 0.8 }])
    })
  },
  {
    id: 'table.content',
    name: $t('Content calendar'),
    description: $t('Planned content with writers, status and publish dates'),
    build: (ydoc) => build(ydoc, () => {
      const t = addTable(ydoc, { name: $t('Content'), fields: [{ name: $t('Title'), type: 'text' }, choice($t('Status'), $t('Idea'), $t('Writing'), $t('Ready'), $t('Published')), { name: $t('Publish date'), type: 'date' }, { name: $t('Writer'), type: 'person' }, choice($t('Where'), $t('Website'), $t('Newsletter'), $t('Social')), { name: $t('Draft'), type: 'file' }] })
      const by = fieldIds(ydoc, t)
      addView(ydoc, t, { name: $t('By status'), type: 'board', group: by.Status.id })
      addView(ydoc, t, { name: $t('Calendar'), type: 'calendar', date: by['Publish date'].id })
      add(ydoc, t, [{ Title: $t('Example idea'), Status: $t('Idea') }, { Title: $t('Example draft'), Status: $t('Writing') }])
    })
  },
  {
    id: 'table.stock',
    name: $t('Stock'),
    description: $t('Quantities, value and items to reorder'),
    build: (ydoc) => build(ydoc, () => {
      const t = addTable(ydoc, { name: $t('Stock'), fields: [{ name: $t('Item'), type: 'text' }, { name: $t('Quantity'), type: 'number' }, { name: $t('Order below'), type: 'number' }, { name: $t('Unit price'), type: 'number', format: 'money', currency: 'USD' }, { name: $t('From'), type: 'text' }] })
      const fields = readFields(ydoc, t)
      addField(ydoc, t, { name: $t('Value'), type: 'formula', code: storeFormula(inWords('{Quantity} * {Unit price}'), fields), format: 'money', currency: 'USD' })
      const order = addField(ydoc, t, { name: $t('To order'), type: 'formula', code: storeFormula(inWords(`IF({Quantity} < {Order below}, "${$t('Order')}", "")`), fields) })
      addView(ydoc, t, { name: $t('To order'), type: 'grid', filters: { any: false, list: [{ field: order, op: 'full' }] } })
      add(ydoc, t, [{ Item: $t('Rope, 10 m'), Quantity: 4, 'Order below': 6, 'Unit price': 12.5, From: $t('Old Rope Works') }, { Item: $t('Lanterns'), Quantity: 20, 'Order below': 5, 'Unit price': 8 }])
    })
  }
]
