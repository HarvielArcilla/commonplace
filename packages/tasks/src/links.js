// How tasks relate. No DOM code. On a card (model.js):
//
//   "link:<id>"  { type, by, at, done? }   to another task, by its file's id
//     waits      this one can't start until that one is done
//     relates    they've something to do with each other
//     copies     this is the same thing as that one
//
// It's kept on one of the two, and read from both. Being on the task, it
// goes where the task goes, and the other can be in another project. What a
// board shows of those is in a map beside its tasks, filled in by the Drive:
//
//   cardsDoc.getMap('elsewhere')   id -> { title, key, type, place,
//       placeTitle, edit, finished, start, due, assignee, links: { id: link } }
//       or { gone: true }
//
// Someone who hasn't that project has nothing there for it, and sees only
// that there's something. `done` is for them: whoever made the link keeps it
// true to the other task (drive/parts/task-links.js).

import { $t } from '@commonplace/words'
import { allCards, readCard } from './model.js'
import { cardMap, cardsDoc, change, ELSEWHERE } from './where.js'
import { isFinished } from './issues.js'
import { addDays, daysBetween, isDay } from './days.js'

const LINK = 'link:'
const ID = /^[0-9a-f]{32}$/
const MAX_LINKS = 100
export const LINK_TYPES = ['waits', 'relates', 'copies']
// What each is called, from the task it's on and from the other.
export const LINK_NAMES = { waits: [$t('Blocked by'), $t('Blocks')], relates: [$t('Related to'), $t('Related to')], copies: [$t('Duplicate of'), $t('Duplicate of')] }

// A card's own: [{ to, type, by, at, done }].
export const linksOn = (c) => Object.entries(c || {}).filter(([k, l]) => k.startsWith(LINK) && LINK_TYPES.includes(l?.type)).map(([k, l]) => ({ ...l, to: k.slice(LINK.length) }))
export const linkKey = (to) => `${LINK}${to}`

const elsewhere = (ydoc) => cardsDoc(ydoc).getMap(ELSEWHERE)
// A task on this board, or what's known of one elsewhere, or null.
export const taskAt = (ydoc, id) => readCard(ydoc, id) || (elsewhere(ydoc).get(id) ? { id, elsewhere: true, ...elsewhere(ydoc).get(id) } : null)

// All of a task's, its own first: [{ id (the other's), type, way: 'out' |
// 'in', name, task (the other, or null), done, by }].
export function linksOf (ydoc, id) {
  const out = linksOn(readCard(ydoc, id)).map((l) => ({ ...l, id: l.to, way: 'out' }))
  const from = (other, l) => l && LINK_TYPES.includes(l.type) && out.push({ ...l, id: other, way: 'in' })
  for (const [other, c] of cardMap(ydoc)) from(other, c.get(linkKey(id)))
  for (const [other, x] of elsewhere(ydoc)) from(other, x.links?.[id])
  return out.map((l) => {
    const task = taskAt(ydoc, l.id)
    return { id: l.id, type: l.type, way: l.way, by: l.by || null, name: LINK_NAMES[l.type][l.way === 'out' ? 0 : 1], task, done: task ? finishedAt(ydoc, task) : Boolean(l.done) }
  }).filter((l) => !l.task?.gone)
}
const finishedAt = (ydoc, t) => (t.elsewhere ? Boolean(t.finished) : isFinished(ydoc, t))

// The tasks it's still waiting for.
export function waitingFor (ydoc, id) {
  return linksOn(readCard(ydoc, id)).filter((l) => l.type === 'waits').filter((l) => { const t = taskAt(ydoc, l.to); return !t?.gone && !(t ? finishedAt(ydoc, t) : l.done) }).map((l) => l.to)
}

// ---- making them -----------------------------------------------------------------------

// What has to be done before each: what it waits for, and the tasks in it.
// cards: any, from anywhere, as { id, parent, "link:…" }.
export function needs (cards) {
  const by = new Map()
  const add = (id, x) => by.set(id, [...(by.get(id) || []), x])
  for (const c of cards) {
    if (c.parent) add(c.parent, c.id)
    for (const l of linksOn(c)) if (l.type === 'waits') add(c.id, l.to)
  }
  return by
}

// Whether `id` has to be done before `on` can be, through any others.
export function comesBefore (needed, id, on) {
  const seen = new Set([on])
  for (const x of seen) for (const y of needed.get(x) || []) { if (y === id) return true; seen.add(y) }
  return false
}

export const IN_A_CIRCLE = $t('This would create a circular dependency, because the other task already depends on this one.')

export function link (ydoc, id, to, type = 'relates', { by = null, now = Date.now() } = {}) {
  if (id === to) throw new Error($t('A task can’t link to itself.'))
  if (!LINK_TYPES.includes(type) || !ID.test(to)) throw new Error($t('Unknown link.'))
  const c = readCard(ydoc, id)
  if (!c) throw new Error($t('This task no longer exists.'))
  if (linksOn(c).length >= MAX_LINKS) throw new Error($t('A task can link to up to {MAXLINKS} other tasks.', { MAXLINKS: MAX_LINKS }))
  if (type === 'waits' && comesBefore(needs(allCards(ydoc)), id, to)) throw new Error(IN_A_CIRCLE)
  change(ydoc, () => {
    // (Two tasks have one link of a kind that reads the same from both.)
    if (type !== 'waits' && cardMap(ydoc).get(to)?.get(linkKey(id))?.type === type) return
    cardMap(ydoc).get(id).set(linkKey(to), { type, by, at: now })
  })
}

export function unlink (ydoc, id, to) { cardMap(ydoc).get(id)?.delete(linkKey(to)) }

// ---- dates -----------------------------------------------------------------------------

export const startOf = (c) => (isDay(c?.start) ? c.start : isDay(c?.due) ? c.due : null)
// Whether `after` is set to start before `before`, which it waits for, is due.
export const clash = (before, after) => Boolean(isDay(before?.due) && startOf(after) && startOf(after) < before.due)

// The unfinished tasks waiting for this one that clash with it.
export const clashesAfter = (ydoc, id) => {
  const c = readCard(ydoc, id)
  if (!c || isFinished(ydoc, c)) return []
  return linksOf(ydoc, id).filter((l) => l.type === 'waits' && l.way === 'in' && !l.done && clash(c, l.task)).map((l) => l.task)
}

// How far each task after this one has to move so that none starts before
// what it waits for is due: Map id -> days. Only those that must, and only
// as far as they must. task(id): { start, due, finished }; after(id): the
// ids waiting for it.
export function pushedBy (id, { task, after }) {
  const moves = new Map()
  const moved = (day, x) => (isDay(day) ? addDays(day, moves.get(x) || 0) : null)
  const queue = [id]
  // (Each can move again for a later one, so it's bounded: two people can
  // have made a circle at once.)
  for (let n = 0; queue.length && n < 20000; n++) {
    const x = queue.shift()
    const due = moved(task(x)?.due, x)
    if (!due) continue
    for (const y of after(x)) {
      const t = task(y)
      if (y === id || !t || t.finished || !startOf(t)) continue
      const late = daysBetween(moved(startOf(t), y), due)
      if (late <= 0) continue
      moves.set(y, (moves.get(y) || 0) + late)
      if (moves.get(y) > 3660) { moves.delete(y); continue }
      queue.push(y)
    }
  }
  return moves
}

export const movedDates = (c, days) => ({ start: isDay(c.start) ? addDays(c.start, days) : null, due: isDay(c.due) ? addDays(c.due, days) : null })

// ---- the tree ----------------------------------------------------------------------------

// Tasks that have to do with each other, in the order they can be done.
//
// Each box is a task with the tasks in it (and theirs) listed inside. Its
// column is one past the furthest of what it waits for. Returns groups that
// have nothing to do with one another, the soonest due first:
//   [{ columns: [[box]], due }]
//   box { id, task, inside: [{ id, task, depth }], after: Set of box ids }
// and `lines`: [{ from, to }], task ids, what's waited for first.
// only(card): which of the board's to show.
export function tree (ydoc, only = () => true) {
  const cards = allCards(ydoc).filter((c) => c.type !== 'epic' && only(c))
  const by = new Map(cards.map((c) => [c.id, c]))
  const parts = new Map()
  for (const c of cards) if (c.parent && by.has(c.parent)) parts.set(c.parent, [...(parts.get(c.parent) || []), c])
  const top = (c) => { const seen = new Set(); while (c.parent && by.has(c.parent) && !seen.has(c.id)) { seen.add(c.id); c = by.get(c.parent) } return c.id }

  // What waits for what, with those elsewhere.
  const lines = []
  const others = new Map()
  const known = (id) => by.has(id) || others.has(id)
  const bring = (id) => { if (known(id) || readCard(ydoc, id)) return; const t = taskAt(ydoc, id); if (!t?.gone) others.set(id, t || { id, elsewhere: true, unknown: true }) }
  for (const c of cards) {
    for (const l of linksOn(c)) {
      if (l.type !== 'waits') continue
      bring(l.to)
      if (known(l.to)) lines.push({ from: l.to, to: c.id, done: Boolean(l.done) })
    }
  }
  for (const [id, x] of elsewhere(ydoc)) for (const [to, l] of Object.entries(x.links || {})) if (l.type === 'waits' && by.has(to)) { bring(id); lines.push({ from: to, to: id }) }
  for (const [id, t] of others) if (t.unknown) t.finished = lines.some((l) => l.from === id && l.done)

  const boxes = new Map()
  const linked = new Set(lines.flatMap((l) => [l.from, l.to]))
  const inside = (id, depth = 0, seen = new Set([id])) => (parts.get(id) || []).filter((c) => !seen.has(c.id) && seen.add(c.id)).flatMap((c) => [{ id: c.id, task: c, depth }, ...inside(c.id, depth + 1, seen)])
  for (const c of cards) {
    if (top(c) !== c.id) continue
    const held = inside(c.id)
    if (held.length || linked.has(c.id)) boxes.set(c.id, { id: c.id, task: c, inside: held, after: new Set() })
  }
  for (const [id, t] of others) boxes.set(id, { id, task: t, inside: [], after: new Set() })
  const boxOf = new Map([...boxes.values()].flatMap((b) => [[b.id, b], ...b.inside.map((x) => [x.id, b])]))
  for (const l of lines) { const [a, b] = [boxOf.get(l.from), boxOf.get(l.to)]; if (a && b && a !== b) b.after.add(a.id) }

  // Columns: the longest way there (a box met again on the way is a circle,
  // and counts for nothing).
  const column = new Map()
  const walk = (b, path) => {
    if (column.has(b.id)) return column.get(b.id)
    if (path.has(b.id)) return -1
    path.add(b.id)
    const n = Math.max(-1, ...[...b.after].map((id) => walk(boxes.get(id), path))) + 1
    path.delete(b.id)
    column.set(b.id, n)
    return n
  }
  for (const b of boxes.values()) walk(b, new Set())

  // Groups: boxes joined by lines, whichever way they run.
  const near = new Map([...boxes.keys()].map((id) => [id, []]))
  for (const b of boxes.values()) for (const a of b.after) { near.get(a).push(b.id); near.get(b.id).push(a) }
  const groups = []
  const placed = new Set()
  for (const id of boxes.keys()) {
    if (placed.has(id)) continue
    placed.add(id)
    const mine = new Set([id])
    for (const x of mine) for (const y of near.get(x)) { mine.add(y); placed.add(y) }
    const columns = []
    for (const x of mine) (columns[column.get(x)] ||= []).push(boxes.get(x))
    groups.push({ columns: inOrder(Array.from(columns, (c) => c || [])), due: [...mine].map((x) => boxes.get(x).task).filter((t) => t.due && !t.done && !t.finished).map((t) => t.due).sort()[0] || null })
  }
  return { groups: groups.sort((a, b) => (a.columns.length > 1 ? 0 : 1) - (b.columns.length > 1 ? 0 : 1) || (a.due || '9').localeCompare(b.due || '9')), lines }
}

// Each column in the order of what its boxes wait for, so fewer lines cross.
function inOrder (columns) {
  const row = new Map()
  const soonest = (a, b) => (a.task.due || '9').localeCompare(b.task.due || '9') || (a.id < b.id ? -1 : 1)
  const middle = (b) => { const at = [...b.after].filter((id) => row.has(id)).map((id) => row.get(id)); return at.length ? at.reduce((n, x) => n + x, 0) / at.length : 1e9 }
  for (const boxes of columns) {
    const where = new Map(boxes.map((b) => [b, middle(b)]))
    boxes.sort((a, b) => where.get(a) - where.get(b) || soonest(a, b))
    boxes.forEach((b, i) => row.set(b.id, i))
  }
  return columns
}

// Everything before or after a task, through any others: Set of ids.
export function along (lines, id) {
  const out = new Set([id])
  for (const [a, b] of [['from', 'to'], ['to', 'from']]) {
    const way = new Set([id])
    for (const x of way) for (const l of lines) if (l[a] === x) way.add(l[b])
    for (const x of way) out.add(x)
  }
  return out
}
