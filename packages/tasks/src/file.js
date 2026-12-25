// A task as a file of its own. It's in one place at a time (a project's
// folder, any other folder, or someone's inbox), and moving it takes
// everything with it: its comments, history, checklist and links. No DOM
// code.
//
//   its title    is the file's
//   ydoc.getMap('task')   the rest, as model.js describes a card. `list`,
//                         `sprint` and `epic` are ids in the project it's in,
//                         and mean nothing outside it.
//     was        [the numbers it had in places it's been, "SL-14"]
//     how        { is, at, by, text }: the last update that said how it's
//                going (story.js)
//     noted      which notes the page has (below)
//   ydoc.getXmlFragment('content')   what's needed, as a document people
//                         write together on the task's page. `notes` is the
//                         same as Markdown, for everywhere else; when they've
//                         been changed elsewhere, they don't fit `noted` and
//                         the page takes them in.
//   ydoc.getArray('log')  what's been done to it (story.js)
//
// On disk it's Markdown with its fields at the top (readText, writeText), so
// other apps and an AI can read and change it.

import { $t } from '@commonplace/words'
import { META, chosenVersions } from '@commonplace/core/container'
import { PRIORITIES } from './issues.js'
import { cleanLabels, refsOf, stepsOf } from './parts.js'
import { isDay } from './days.js'
import { idFrom } from './where.js'

export const TASK = 'task'
const SKIP = new Set(['id', 'title', 'talk']) // (talk: how many comments it has, added where it's shown)
const same = (a, b) => a === b || JSON.stringify(a) === JSON.stringify(b)

export const readTask = (ydoc) => ({ title: String(ydoc.getMap(META).get('title') || ''), ...ydoc.getMap(TASK).toJSON() })

// Makes the file say what a card says. Returns whether anything changed.
export function writeTask (ydoc, card, origin = 'local') {
  const map = ydoc.getMap(TASK)
  const meta = ydoc.getMap(META)
  const set = Object.entries(card).filter(([k, v]) => !SKIP.has(k) && v !== undefined && !same(map.get(k), v))
  const gone = [...map.keys()].filter((k) => !(k in card))
  const title = String(card.title ?? '').slice(0, 500)
  if (!set.length && !gone.length && meta.get('title') === title) return false
  ydoc.transact(() => {
    if (meta.get('title') !== title) meta.set('title', title)
    for (const [k, v] of set) map.set(k, v)
    for (const k of gone) map.delete(k)
  }, origin)
  return true
}

// ---- as text --------------------------------------------------------------------------

const line = (k, v) => (v == null || v === '' || v === false ? [] : [`${k}: ${v}`])

export function readText (ydoc) {
  const t = readTask(ydoc)
  const steps = stepsOf(t).map((s) => `- [${s.done ? 'x' : ' '}] ${s.text}`)
  return ['---',
    $t('done: {hasDone, select, true {yes} other {no}}', { hasDone: Boolean(t.done) }),
    ...line('start', t.start), ...line('due', t.due), ...line('priority', t.priority), ...line('points', t.estimate),
    ...line('labels', (t.labels || []).join(', ')),
    '---', '', `# ${t.title}`, '',
    ...(steps.length ? [...steps, ''] : []),
    ...(t.notes ? [t.notes, ''] : [])].join('\n')
}

// Only what the text can say is changed; the rest of the task stays.
export function writeText (ydoc, text) {
  const t = readTask(ydoc)
  const m = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?/.exec(text)
  const head = Object.fromEntries((m?.[1] || '').split(/\r?\n/).map((l) => /^\s*([a-z]+)\s*:\s*(.*?)\s*$/i.exec(l)).filter(Boolean).map(([, k, v]) => [k.toLowerCase(), v]))
  const rest = text.slice(m?.[0].length || 0).replace(/\r\n/g, '\n').trim().split('\n')
  if (/^#\s+/.test(rest[0] || '')) t.title = rest.shift().replace(/^#\s+/, '').trim()
  while (rest.length && !rest[0].trim()) rest.shift()
  const said = []
  while (/^\s*[-*]\s+\[[ xX]\]/.test(rest[0] || '')) { const [, x, s] = /^\s*[-*]\s+\[([ xX])\]\s*(.*)$/.exec(rest.shift()); said.push({ text: s.trim(), done: x !== ' ' }) }
  t.notes = rest.join('\n').trim()
  if (m) {
    t.done = /^(yes|true|x)$/i.test(head.done || '')
    if (t.done && !t.finishedAt) t.finishedAt = Date.now()
    if (!t.done) t.finishedAt = null
    for (const k of ['start', 'due']) t[k] = isDay(head[k]) ? head[k] : null
    t.priority = PRIORITIES.includes(head.priority) ? head.priority : null
    t.estimate = head.points !== undefined && head.points !== '' && Number(head.points) >= 0 ? Number(head.points) : null
    t.labels = cleanLabels((head.labels || '').split(','))
  }
  // Steps keep who they are by their words, then by their place.
  const had = stepsOf(t)
  for (const s of had) delete t[`step:${s.id}`]
  said.forEach((s, i) => { const was = had.find((h) => h.text === s.text && !h.used) || (had[i] && !had[i].used && !said.some((x) => x.text === had[i].text) ? had[i] : null); if (was) was.used = true; t[`step:${was?.id || idFrom(`${s.text} ${i}`).slice(0, 8)}`] = { text: s.text, done: s.done, pos: i + 1 } })
  writeTask(ydoc, t, null)
}

export const taskApp = {
  type: 'task',
  kind: 'task',
  name: $t('Task'),
  description: $t('A single piece of work, on its own or in a project. It can be moved anywhere with its content.'),
  schemaVersion: 1,
  exports: [],
  initContent (ydoc) { ydoc.getMap(TASK).set('created', Date.now()) },
  preview: (ydoc) => String(ydoc.getMap(TASK).get('notes') || '').replace(/\s+/g, ' ').slice(0, 300),
  linksTo: (ydoc) => refsOf(readTask(ydoc)).map((r) => r.to),
  words: (ydoc) => { const t = readTask(ydoc); return [t.notes, ...stepsOf(t).map((s) => s.text), (t.labels || []).join(' ')].filter(Boolean).join('\n') },
  thumbnail: (ydoc) => ({ done: Boolean(ydoc.getMap(TASK).get('done')), epic: ydoc.getMap(TASK).get('type') === 'epic' }),
  work: readTask,
  // Two versions of a task are settled whole; "both" keeps the first, with
  // the other's words in its notes.
  units (ydoc) { const t = readTask(ydoc); const { pos, finishedAt, noted, how, ...props } = t; return new Map([['task', { kind: 'card', sig: JSON.stringify(props), text: [t.title, t.notes].filter(Boolean).join('\n'), props: t, prev: null }]]) },
  snapshotUnit: (u) => (u?.props ? JSON.stringify(u.props) : null),
  resolve (ydoc, rec, choice) {
    if (choice === 'current') return
    const [first, ...others] = chosenVersions(rec, choice)
    if (!first) return
    const t = JSON.parse(first.snapshot)
    if (others.length) t.notes = [t.notes, ...others.map((o) => o.text)].filter(Boolean).join('\n\n')
    writeTask(ydoc, t)
  },
  disk: { ext: 'task.md', editable: true, read: readText, write: writeText },
  history: { roots: [{ name: TASK, type: 'map' }, { name: 'content', type: 'xml' }] }
}
