// A form's answers as a table: a column for each question, filled in by an
// automation (automations.js), so new answers go in as they arrive.

import { $t } from '@commonplace/words'
import { addTable, deleteTable, optionsFrom, readFields, readTables } from '@commonplace/tables/model'
import { readQuestions } from '@commonplace/forms/model'
import { wordFor } from './automations.js'

// The kind of column that holds a question's answers.
function columnFor (q) {
  const name = wordFor(q.title)
  const listed = (type) => ({ name, type, options: optionsFrom([...new Set(q.options || [])]) })
  if (q.type === 'long') return { name, type: 'note' }
  if (q.type === 'choice' || q.type === 'dropdown') return listed('choice')
  // (Several are told apart by commas, so not when a choice has one in it.)
  if (q.type === 'checkboxes') return (q.options || []).some((o) => o.includes(',')) ? { name, type: 'text' } : listed('choices')
  if (['scale', 'rating', 'number'].includes(q.type)) return { name, type: 'number' }
  if (q.type === 'date') return { name, type: 'date' }
  return { name, type: 'text' }
}

// Returns { docId, made, mine }: the table, whether it's new, and whether it's
// in My Drive rather than beside the form.
export async function formTable (drive, automations, formId) {
  const had = automations.rules.find((r) => r.when.type === 'answer' && r.when.docId === formId && r.then[0]?.do === 'record' && drive.files.has(r.then[0].docId) && !drive.describe(r.then[0].docId)?.trashedAt)
  if (had) {
    if (!had.on) automations.turn(had.id, true)
    return { docId: had.then[0].docId, made: false }
  }
  const form = drive.describe(formId)
  const questions = readQuestions(drive.getDoc(formId).ydoc).filter((q) => q.type !== 'page')
  // Answers are only for people who can change the form. In a shared folder
  // everyone would see the table, so there it's mine alone until I move it.
  const shared = drive.listFolders().find((f) => f.id === form.folderId)?.shared
  const docId = await drive.create('table', `${form.title || $t('Form')}: responses`, { folderId: shared ? null : form.folderId })
  const { ydoc } = drive.getDoc(docId)
  const old = readTables(ydoc)
  let tableId
  ydoc.transact(() => {
    tableId = addTable(ydoc, { name: $t('Responses'), fields: [{ name: $t('Respondent'), type: 'text' }, { name: $t('Submitted'), type: 'date' }, ...questions.map(columnFor)] })
    for (const t of old) deleteTable(ydoc, t.id)
  }, 'local')
  drive.changedFor(docId)
  const [who, when, ...columns] = readFields(ydoc, tableId)
  const values = { [who.id]: `{{${$t('Respondent')}}}`, [when.id]: `{{${$t('Submitted')}}}`, ...Object.fromEntries(columns.map((f, i) => [f.id, `{{${wordFor(questions[i].title)}}}`])) }
  automations.save({ when: { type: 'answer', docId: formId }, then: [{ do: 'record', docId, tableId, values }], past: true })
  return { docId, made: true, mine: Boolean(shared) }
}
