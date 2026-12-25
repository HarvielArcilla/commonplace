// Boards from elsewhere, into a project: Jira's CSV export (issues with
// their keys, types, statuses, priorities, points, sprints and epics) and
// Trello's JSON export (lists and cards). People aren't matched to anyone
// here, so who something was assigned to goes in its notes.

import { $t } from '@commonplace/words'
import { allCards, cardsIn, initTasks, readCard, readLists, addList, addCard, updateCard, deleteList, moveList } from './model.js'
import { change } from './where.js'
import { addSprint } from './issues.js'
import { link } from './links.js'
import { addSteps, cleanLabels, setStep, stepsOf } from './parts.js'

// CSV rows, quoted fields and all.
function rows (text) {
  const out = []
  let row = []
  let field = ''
  let quoted = false
  const src = String(text).replace(/^\uFEFF/, '')
  for (let i = 0; i < src.length; i++) {
    const ch = src[i]
    if (quoted) {
      if (ch === '"' && src[i + 1] === '"') { field += '"'; i++ } else if (ch === '"') quoted = false
      else field += ch
    } else if (ch === '"' && field === '') quoted = true
    else if (ch === ',') { row.push(field); field = '' } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && src[i + 1] === '\n') i++
      row.push(field); out.push(row); row = []; field = ''
    } else field += ch
  }
  if (field !== '' || row.length) { row.push(field); out.push(row) }
  return out.filter((r) => r.some((c) => c.trim()))
}

// Does this CSV come from Jira?
export function isJiraCsv (text) {
  const head = rows(String(text).slice(0, 20000))[0] || []
  return head.includes('Summary') && (head.includes('Issue key') || head.includes('Issue Type'))
}

// Is this JSON a Trello board?
export function isTrelloJson (data) {
  return Boolean(data && Array.isArray(data.lists) && Array.isArray(data.cards))
}

const DONE = /^(done|closed|resolved|complete|completed|finished)$/i
const day = (s) => { const d = new Date(s); return Number.isNaN(d.getTime()) ? null : d.toISOString().slice(0, 10) }
const PRIORITY = { highest: 'highest', blocker: 'highest', critical: 'highest', high: 'high', major: 'high', medium: 'medium', normal: 'medium', low: 'low', minor: 'low', lowest: 'lowest', trivial: 'lowest' }

// The list for a status: one already there with that name, the last
// (Done) for finished ones, else a new list just before Done.
function listFor (ydoc, name) {
  const lists = readLists(ydoc)
  const want = String(name || '').trim() || $t('To do')
  const same = lists.find((l) => l.name.toLowerCase() === want.toLowerCase())
  if (same) return same.id
  const last = lists[lists.length - 1]
  if (DONE.test(want)) return last?.id || addList(ydoc, $t('Done'))
  const before = last && DONE.test(last.name) ? lists[lists.length - 2]?.id || null : last?.id || null
  return before ? addList(ydoc, want, { after: before }) : addList(ydoc, want)
}

export function importJiraCsv (ydoc, text) {
  const [head, ...body] = rows(text)
  const col = (name) => head.indexOf(name)
  const all = (re) => head.map((h, i) => (re.test(h) ? i : -1)).filter((i) => i >= 0)
  const get = (r, name) => { const i = col(name); return i >= 0 ? String(r[i] || '').trim() : '' }
  const sprintCols = all(/^Sprint$/)
  const pointCol = head.findIndex((h) => /story point/i.test(h))
  const labelCols = all(/^Labels$/)
  // (Jira says "A blocks B" on both: outward on A, inward on B.)
  const linkCols = head.map((h, i) => { const m = /^(Inward|Outward) issue link \((Blocks|Relates|Duplicate|Cloners)\)$/i.exec(h); return m && [i, m[2].toLowerCase() !== 'blocks' ? (m[2].toLowerCase() === 'relates' ? 'relates' : 'copies') : m[1].toLowerCase()] }).filter(Boolean)
  const links = []
  const sprints = new Map()
  const byKey = new Map()
  const parents = []
  let added = 0
  if (!readLists(ydoc).length) initTasks(ydoc)
  const start = allCards(ydoc).length ? [] : readLists(ydoc)
  change(ydoc, () => {
    for (const r of body) {
      const title = get(r, 'Summary')
      if (!title) continue
      const key = get(r, 'Issue key')
      const type = get(r, 'Issue Type').toLowerCase()
      const status = get(r, 'Status')
      const sprintName = sprintCols.map((i) => String(r[i] || '').trim()).filter(Boolean).pop()
      let sprint = null
      if (sprintName) { if (!sprints.has(sprintName)) sprints.set(sprintName, addSprint(ydoc, { name: sprintName })); sprint = sprints.get(sprintName) }
      const points = pointCol >= 0 ? Number(r[pointCol]) : NaN
      const labels = labelCols.map((i) => String(r[i] || '').trim()).filter(Boolean)
      const assignee = get(r, 'Assignee')
      const notes = [
        get(r, 'Description'),
        key ? $t('Jira: {key}', { key }) : '',
        assignee ? $t('Assigned in Jira to {assignee}.', { assignee }) : ''
      ].filter(Boolean).join('\n\n')
      const id = addCard(ydoc, listFor(ydoc, status), title, {
        fields: {
          type: type === 'epic' ? 'epic' : type === 'bug' ? 'bug' : type === 'story' ? 'story' : 'task',
          priority: PRIORITY[get(r, 'Priority').toLowerCase()] || null,
          estimate: Number.isFinite(points) && points >= 0 ? points : null,
          sprint,
          labels: cleanLabels(labels)
        }
      })
      updateCard(ydoc, id, { notes, due: day(get(r, 'Due Date') || get(r, 'Due date')), done: DONE.test(status) })
      if (key) byKey.set(key, id)
      for (const [i, way] of linkCols) if (r[i]?.trim()) links.push([id, r[i].trim(), way])
      const parent = get(r, 'Epic Link') || get(r, 'Parent') || get(r, 'Parent id')
      if (parent) parents.push([id, parent])
      added++
    }
    // A new project's own "Doing" goes, if Jira called that something else.
    for (const l of start.slice(1, -1)) if (!cardsIn(ydoc, l.id).length && readLists(ydoc).length > start.length) deleteList(ydoc, l.id)
    // Epics, once every issue is in.
    for (const [id, parent] of parents) {
      const epic = byKey.get(parent)
      if (epic && epic !== id) updateCard(ydoc, id, { epic })
    }
    for (const [id, key, way] of links) {
      const other = byKey.get(key)
      if (!other || other === id) continue
      // (Jira allows circles; the link that would close one is left out.)
      try { if (way === 'inward') link(ydoc, id, other, 'waits'); else if (way === 'outward') link(ydoc, other, id, 'waits'); else link(ydoc, id, other, way) } catch {}
    }
  })
  return { added, warnings: 0 }
}

export function importTrelloJson (ydoc, data) {
  const lists = (data.lists || []).filter((l) => !l.closed).sort((a, b) => (a.pos || 0) - (b.pos || 0))
  const members = new Map((data.members || []).map((m) => [m.id, m.fullName || m.username]))
  const checklists = new Map((data.checklists || []).map((c) => [c.id, c]))
  let added = 0
  change(ydoc, () => {
    // Trello's lists replace the starting ones.
    const start = readLists(ydoc)
    const map = new Map()
    for (const l of lists) map.set(l.id, start.find((x) => x.name.toLowerCase() === String(l.name).toLowerCase())?.id || addList(ydoc, l.name || $t('Untitled list')))
    for (const c of (data.cards || []).filter((c) => !c.closed && map.has(c.idList)).sort((a, b) => (a.pos || 0) - (b.pos || 0))) {
      const people = (c.idMembers || []).map((id) => members.get(id)).filter(Boolean)
      const lists = (c.idChecklists || []).map((id) => checklists.get(id)).filter(Boolean)
      const notes = [
        c.desc || '',
        people.length ? $t('Trello members: {people}.', { people: people.join(', ') }) : ''
      ].filter(Boolean).join('\n\n')
      const id = addCard(ydoc, map.get(c.idList), c.name || $t('Untitled'))
      updateCard(ydoc, id, { notes, due: c.due ? day(c.due) : null, done: Boolean(c.dueComplete), labels: cleanLabels((c.labels || []).map((l) => l.name || l.color)) })
      const items = lists.flatMap((cl) => (cl.checkItems || []).filter((i) => String(i.name || '').trim()).sort((a, b) => (a.pos || 0) - (b.pos || 0)))
      addSteps(ydoc, id, items.map((i) => i.name))
      stepsOf(readCard(ydoc, id)).forEach((s, n) => { if (items[n]?.state === 'complete') setStep(ydoc, id, s.id, { done: true }) })
      added++
    }
    // The starting lists Trello didn't have, if nothing's in them, go.
    const used = new Set(map.values())
    for (const l of start) if (!used.has(l.id)) deleteList(ydoc, l.id)
    // In Trello's order.
    lists.forEach((l, at) => {
      const id = map.get(l.id)
      const now = readLists(ydoc).findIndex((x) => x.id === id)
      if (now >= 0 && now !== at) moveList(ydoc, id, at - now)
    })
  })
  return { added, warnings: 0 }
}
