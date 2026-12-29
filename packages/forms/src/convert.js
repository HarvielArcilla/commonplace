// Exporting a form's answers as CSV (one row per response).

import { $t } from '@commonplace/words'

const cell = (v) => {
  const s = answerText(v, '; ')
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
}

// One answer as words.
export const answerText = (v, by = ', ') => (v == null ? '' : Array.isArray(v) ? v.map((x) => (x && typeof x === 'object' ? String(x.name || '') : x)).join(by) : typeof v === 'object' ? Object.entries(v).map(([k, x]) => `${k}: ${x}`).join(by) : String(v))

// questions: the form's current questions; responses: from readResponses.
// Questions that were removed since someone answered still get a column.
export function responsesCsv (questions, responses) {
  const cols = questions.filter((q) => q.type !== 'page').map((q) => ({ id: q.id, title: q.title || $t('Untitled question') }))
  for (const r of responses) {
    for (const [id, title] of Object.entries(r.questions)) if (!cols.some((c) => c.id === id) && id in r.answers) cols.push({ id, title: title || $t('Removed question') })
  }
  const rows = [[$t('Submitted'), $t('Name'), ...cols.map((c) => c.title)]]
  for (const r of responses) rows.push([new Date(r.at).toISOString(), r.name, ...cols.map((c) => r.answers[c.id])])
  return rows.map((row) => row.map(cell).join(',')).join('\r\n') + '\r\n'
}
