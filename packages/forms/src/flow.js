// How a form is gone through: its pages, which questions are asked given
// what's been answered, and what's wrong with an answer. Plain values only,
// so the page a browser loads (weblink/page) has the same rules.
//
//   { type: 'page' } among the questions begins a page. `only` on a question
//   or a page: { q, has: [choices] }, shown only if that question, before it,
//   was answered with one of those.

export const isBlank = (v) => v == null || v === '' || (typeof v === 'string' && !v.trim()) || (Array.isArray(v) && !v.length) || (typeof v === 'object' && !Array.isArray(v) && !Object.keys(v).length)

// The ids of what's shown, with these answers.
export function shown (questions, answers) {
  const out = new Set()
  let page = true
  for (const q of questions) {
    const { q: from, has } = q.only || {}
    const said = [answers[from]].flat()
    const met = !from || !Array.isArray(has) || !has.length || !questions.some((x) => x.id === from) || (out.has(from) && has.some((x) => said.includes(x)))
    if (q.type === 'page') page = met
    if (page && met) out.add(q.id)
  }
  return out
}

// [{ page (the question that begins it, or null for the first), questions }]
export function pagesIn (questions) {
  const out = [{ page: null, questions: [] }]
  for (const q of questions) if (q.type === 'page') out.push({ page: q, questions: [] }); else out.at(-1).questions.push(q)
  return out.filter((p, i) => i || p.questions.length || out.length === 1)
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
const num = (x) => (x === '' || x == null || !Number.isFinite(Number(x)) ? null : Number(x))
// What's wrong with an answer: 'missing', 'number', 'low', 'high', 'email',
// or null.
export function wrong (q, v) {
  if (q.type === 'page') return null
  if (isBlank(v)) return q.required ? 'missing' : null
  if (q.type === 'grid') return q.required && (q.rows || []).some((r) => !v[r]) ? 'missing' : null
  if (q.type === 'email') return EMAIL.test(String(v).trim()) ? null : 'email'
  if (q.type === 'number') {
    const n = num(v)
    if (n === null) return 'number'
    return num(q.min) !== null && n < num(q.min) ? 'low' : num(q.max) !== null && n > num(q.max) ? 'high' : null
  }
  return null
}

// Every question that's shown and isn't answered right: Map id -> what's wrong.
export function wrongIn (questions, answers) {
  const on = shown(questions, answers)
  return new Map(questions.filter((q) => on.has(q.id)).map((q) => [q.id, wrong(q, answers[q.id])]).filter(([, w]) => w))
}
