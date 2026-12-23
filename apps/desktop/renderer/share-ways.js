// Ways to share: ready-made choices for an invite link, each a name, what
// it means in a sentence, and the settings it stands for. You can keep
// your own beside them. The Share dialog starts from the one used last.

const DAY = 864e5
const BASE = { role: 'editor', expiresIn: String(7 * DAY), once: false, ask: false, access: 'always', days: null, after: 'keep', lock: false }

const WAYS = [
  { id: 'together', name: 'Work together', says: 'They can read it, change it and comment.', set: {} },
  { id: 'comments', name: 'Get comments', says: 'They can read it and comment, and change nothing.', set: { role: 'commenter' } },
  { id: 'look', name: 'View only', says: 'They can read it, and nothing else.', set: { role: 'viewer' } },
  { id: 'outside', name: 'Someone outside', says: 'View only for 30 days. You approve each person, and their copy is removed after.', set: { role: 'viewer', ask: true, access: 'until', days: 30, after: 'hide' } }
]
const FORM_WAYS = [
  { id: 'answers', name: 'Get answers', says: 'They can fill it in, and see only their own answers.', set: { role: 'respondent', expiresIn: String(30 * DAY) } },
  { id: 'build', name: 'Build it together', says: 'They can change the questions and see every answer.', set: { role: 'editor' } }
]
const QUEUE_WAYS = [
  { id: 'ask', name: 'Let them ask', says: 'They can ask for things, and see only what they asked for.', set: { role: 'respondent', expiresIn: '' } },
  { id: 'handle', name: 'Handle it together', says: 'They see every request, answer it and take it on.', set: { role: 'editor' } }
]
// A shared folder's people have no end date from a link (see share.js).
const FOLDER_OUTSIDE = { id: 'outside', name: 'Someone outside', says: 'View only, and you approve each person.', set: { role: 'viewer', ask: true, expiresIn: String(DAY) } }

const OWN_KEY = 'commonplace.share.ways'
const LAST_KEY = 'commonplace.share.last'
const readOwn = () => { try { const x = JSON.parse(localStorage.getItem(OWN_KEY) || '[]'); return Array.isArray(x) ? x.filter((w) => w?.id && w.name && w.set) : [] } catch { return [] } }
const writeOwn = (list) => { try { localStorage.setItem(OWN_KEY, JSON.stringify(list)) } catch {} }

export const ownWays = readOwn

export function waysFor (kind, owner = true) {
  if (kind === 'form') return FORM_WAYS.map(full)
  if (kind === 'requests') return QUEUE_WAYS.map(full)
  const own = readOwn().filter((w) => (owner || (w.set.role !== 'manager' && w.set.access !== 'online')) && (kind !== 'folder' || (w.set.access || 'always') === 'always'))
  return [...WAYS.map((w) => (w.id === 'outside' && kind === 'folder' ? FOLDER_OUTSIDE : w)), ...own.map((w) => ({ ...w, own: true }))].map(full)
}
const full = (w) => ({ ...w, set: { ...BASE, ...w.set } })

export const sameSet = (a, b) => Object.keys(BASE).every((k) => String(a[k] ?? '') === String(b[k] ?? ''))

export function keepWay (name, set) {
  const own = readOwn().filter((w) => w.name.toLowerCase() !== name.toLowerCase())
  const way = { id: `own-${Date.now()}`, name: name.slice(0, 30), says: '', set: Object.fromEntries(Object.keys(BASE).map((k) => [k, set[k] ?? null])) }
  writeOwn([...own, way].slice(-8))
  return way.id
}
export const dropWay = (id) => writeOwn(readOwn().filter((w) => w.id !== id))

// The one to start from, by kind of thing shared.
const lastKey = (kind) => (['form', 'requests'].includes(kind) ? kind : 'file')
const readLast = () => { try { return JSON.parse(localStorage.getItem(LAST_KEY) || '{}') || {} } catch { return {} } }
export const lastWay = (kind) => readLast()[lastKey(kind)] || null
export const rememberWay = (kind, id) => { try { localStorage.setItem(LAST_KEY, JSON.stringify({ ...readLast(), [lastKey(kind)]: id })) } catch {} }
