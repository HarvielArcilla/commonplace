// A plan written as a list: each line a task (quick.js), and what's indented
// under it inside it. A line at the left with others under it is an epic,
// those are its tasks, and anything deeper is a task's steps.
//
//   Search
//     Find words inside files *5 !high
//       Keep the index up to date
//     Words in pictures *3 (after Find words inside files)
//
// "(after …)" names what a task waits for: by title, the start of one, or a
// key, and more than one with ";". It works in a single line too.

import { addCard, allCards, readLists, updateCard } from './model.js'
import { change } from './where.js'
import { issueKey } from './issues.js'
import { link } from './links.js'
import { addSteps } from './parts.js'
import { readQuick } from './quick.js'

const MOST = 500
const AFTER = /\s*\(after ([^()]+)\)/i
const BULLET = /^(?:[-*•]\s+|\d+[.)]\s+)?(?:\[[ xX]?\]\s*)?/

// [{ line, depth }]: how far in each line is, counted in steps, however
// they're indented.
export function readOutline (text) {
  const out = []
  const open = [] // how far in the lines above it start
  for (const raw of String(text || '').split(/\r?\n/)) {
    const line = raw.trim().replace(/^#+\s+/, '').replace(BULLET, '').trim()
    if (!line) continue
    const at = /^\s*/.exec(raw)[0].replace(/\t/g, '    ').length
    while (open.length && open.at(-1) >= at) open.pop()
    out.push({ line, depth: open.length })
    open.push(at)
    if (out.length === MOST) break
  }
  return out
}

function find (ydoc, name, not) {
  const want = name.trim().toLowerCase()
  const cards = want ? allCards(ydoc).filter((c) => c.id !== not) : []
  return cards.find((c) => issueKey(ydoc, c)?.toLowerCase() === want || c.title.toLowerCase() === want) || cards.find((c) => c.title.toLowerCase().startsWith(want)) || null
}

// What a line waits for, out of its words: { line, names }.
const waitsIn = (line) => { const m = AFTER.exec(line); return m ? { line: line.replace(AFTER, ''), names: m[1].split(';').map((s) => s.trim()).filter(Boolean) } : { line, names: [] } }

// Adds a task from a line. more: fields it has whatever the line says.
// context: people and types, as readQuick takes. Returns its id, or null.
export function addLine (ydoc, line, { list = null, more = {}, context = {} } = {}) {
  const { line: said, names } = waitsIn(line)
  // (Something that isn't a task here is part of the title.)
  const waits = names.map((n) => find(ydoc, n))
  const known = waits.length > 0 && waits.every(Boolean)
  const id = add(ydoc, known ? said : line, { list, more, context })
  if (id && known) for (const c of waits) wait(ydoc, id, c.id)
  return id
}

function add (ydoc, line, { list, more = {}, context }) {
  const { title, fields } = readQuick(line, context)
  if (!title) return null
  const { due = null, assignee = null, ...rest } = { ...more, ...fields, ...(more.labels || fields.labels ? { labels: [...(more.labels || []), ...(fields.labels || [])] } : {}) }
  let id
  change(ydoc, () => {
    id = addCard(ydoc, list || readLists(ydoc)[0]?.id, title, { fields: rest })
    if (due || assignee) updateCard(ydoc, id, { due, assignee })
  })
  return id
}

function wait (ydoc, id, on) { try { link(ydoc, id, on, 'waits'); return 1 } catch { return 0 } }

// A whole list. Returns { ids, epics, links, missed: names of tasks to wait
// for that aren't here }.
export function addOutline (ydoc, text, { list = null, more = {}, context = {} } = {}) {
  const lines = readOutline(text)
  const ids = []
  const asked = []
  const missed = []
  let epics = 0
  let links = 0
  change(ydoc, () => {
    let epic = null
    let task = null
    lines.forEach(({ line, depth }, i) => {
      const { line: said, names } = waitsIn(line)
      const heads = depth === 0 && lines[i + 1]?.depth === 1
      if (depth >= 2 || (depth === 1 && !epic)) { if (task) addSteps(ydoc, task, [said]); return }
      const id = add(ydoc, said, { list, more: { ...more, ...(heads ? { type: 'epic', sprint: null } : depth === 1 ? { epic } : {}) }, context })
      if (!id) return
      ids.push(id)
      if (heads) epics++
      if (depth === 0) epic = heads ? id : null
      task = id
      for (const name of names) asked.push([id, name])
    })
    for (const [id, name] of asked) { const on = find(ydoc, name, id); if (on) links += wait(ydoc, id, on.id); else missed.push(name) }
  })
  return { ids, epics, links, missed }
}
