// Ready-made tables for "New from a template".

import { TABLES, addTable, addField, addRecord, addView, readFields, optionsFrom } from './model.js'
import { storeFormula } from './values.js'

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
