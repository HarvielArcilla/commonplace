// Exporting tasks as CSV or as a Markdown checklist.

import { $t } from '@commonplace/words'
import { readCard, readLists, cardsIn } from './model.js'
import { issueKey, projectKey, readSprints } from './issues.js'
import { fieldKey, readFields, readTypes, showValue } from './fields.js'
import { linksOn } from './links.js'
import { labelsOf, stepsOf } from './parts.js'
import { spentOn, timeRows } from './time.js'

const cell = (v) => {
  const s = v == null ? '' : String(v)
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
}

// names: userId -> display name, for the assignee column.
export function exportCsv (ydoc, names = {}) {
  // (A project's issues also get their key, type, priority, points and sprint.)
  const issues = Boolean(projectKey(ydoc))
  const sprints = Object.fromEntries(readSprints(ydoc).map((s) => [s.id, s.name]))
  const types = Object.fromEntries(readTypes(ydoc).map((t) => [t.id, t.name]))
  const own = readFields(ydoc)
  const name = (id) => { const c = id && readCard(ydoc, id); return c ? issueKey(ydoc, c) || c.title : '' }
  const rows = [[...(issues ? [$t('Key'), $t('Type'), $t('Priority'), $t('Points'), $t('Sprint')] : []), $t('List'), $t('Task'), $t('Done'), $t('Start'), $t('Due'), $t('Assigned to'), $t('Epic'), $t('Blocked by'), $t('Labels'), $t('Hours spent'), ...own.map((f) => f.name), $t('Notes')]]
  for (const list of readLists(ydoc)) {
    for (const c of cardsIn(ydoc, list.id)) rows.push([...(issues ? [issueKey(ydoc, c), types[c.type] || c.type || 'task', c.priority || '', c.estimate ?? '', sprints[c.sprint] || ''] : []), list.name, c.title, c.done ? 'yes' : 'no', c.start || '', c.due || '', c.assignee ? names[c.assignee] || '' : '', name(c.epic), linksOn(c).filter((l) => l.type === 'waits').map((l) => name(l.to)).filter(Boolean).join('; '), labelsOf(c).join(', '), spentOn(c) ? Math.round(spentOn(c) / 60 * 100) / 100 : '', ...own.map((f) => showValue(f, c[fieldKey(f.id)])), c.notes])
  }
  return rows.map((r) => r.map(cell).join(',')).join('\r\n') + '\r\n'
}

export const exportTimes = (ydoc, names = {}) => timeRows(ydoc, names).map((r) => r.map(cell).join(',')).join('\r\n') + '\r\n'

export function exportMarkdown (ydoc, title = $t('Tasks'), names = {}) {
  const out = [`# ${title}`, '']
  for (const list of readLists(ydoc)) {
    out.push(`## ${list.name || $t('Untitled list')}`, '')
    const cards = cardsIn(ydoc, list.id)
    if (!cards.length) out.push('_Empty._')
    for (const c of cards) {
      const extra = [c.due ? `due ${c.due}` : '', c.assignee && names[c.assignee] ? `@${names[c.assignee]}` : ''].filter(Boolean).join(', ')
      out.push(`- [${c.done ? 'x' : ' '}] ${c.title || $t('Untitled task')}${extra ? ` (${extra})` : ''}`)
      for (const s of stepsOf(c)) out.push(`  - [${s.done ? 'x' : ' '}] ${s.text}`)
      if (c.notes) for (const line of c.notes.split('\n')) out.push(`  ${line}`)
    }
    out.push('')
  }
  return out.join('\n')
}
