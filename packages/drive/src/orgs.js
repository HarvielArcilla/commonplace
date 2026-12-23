// Organizations: a list of people, in groups, and the shared folders that
// belong to them all (docs/MODEL.md). An organization is a document (type
// 'org') that syncs between its people like any other:
//
//   - Its membership log says who's in it. Admins are its owner and
//     co-owners, everyone else a viewer, so only admins can change what it
//     says, and every computer checks that.
//   - Its content says which groups there are, which folders are the
//     organization's, and who gets each one: everyone, a group, or a person.
//   - Each folder is an ordinary shared folder (a space) with its own log.
//     The admins co-own it, and their computers keep its people in step with
//     what the organization says (parts/orgs.js). So access to a folder never
//     depends on having read the organization first, and nothing here is a
//     second way of deciding who may do what.
//
// The maps, all keyed flat so two admins' changes merge:
//   groups  id -> { name }
//   in      "<group>/<userId>" -> 1
//   folders docId -> { at, by }
//   access  "<folder>/all", "<folder>/g:<group>", "<folder>/p:<userId>" -> role
//   sent    "<folder>/<userId>" -> the folder's invite, sealed to that person
//   names   userId -> name (what admins' computers know them by)
//   rules   see ORG_RULES

import { isDocId, isHex64, GIVEN_ROLES, higher } from '@commonplace/core'

export const orgApp = {
  type: 'org',
  kind: 'org',
  name: 'Organization',
  description: 'People, groups, and the folders they share.',
  hidden: true, // shown in Settings and beside its folders, not as a file
  schemaVersion: 1,
  exports: [],
  initContent () {},
  preview () { return '' },
  thumbnail () { return null },
  history: { roots: [] }
}

// Roles an organization gives in a folder.
export const ORG_ROLES = ['manager', 'editor', 'commenter', 'viewer']

// What an organization can ask of its folders and of the people in it.
//   outside     who may bring in people from outside: 'managers' of a folder
//               (whoever can share it), or 'admins' only. Held to by every
//               computer: with 'admins', nobody else gets the right to share.
//   linkDays    the longest an invite link works (0: as long as you like)
//   outsideDays when access from a link ends at the latest (0: never)
//   copying     whether people who can only view or comment may copy, print
//               and export
//   asFiles     whether people's computers may keep the folders as real files
//   passphrase  people are asked to lock commonplace before opening its files
export const ORG_RULES = {
  outside: { default: 'managers', options: ['managers', 'admins'] },
  linkDays: { default: 30, max: 365 },
  outsideDays: { default: 0, max: 3650 },
  copying: { default: true },
  asFiles: { default: true },
  passphrase: { default: false }
}
export const ORG_LEVELS = {
  open: { name: 'Open', says: 'People who can share a folder can bring in anyone. For small groups who know each other.', values: { outside: 'managers', linkDays: 0, outsideDays: 0, copying: true, asFiles: true, passphrase: false } },
  standard: { name: 'Standard', says: 'The same, but links stop working after 30 days.', values: { outside: 'managers', linkDays: 30, outsideDays: 0, copying: true, asFiles: true, passphrase: false } },
  strict: { name: 'Strict', says: 'Only admins bring in people from outside, for 90 days at most. Files stay inside commonplace, behind a passphrase.', values: { outside: 'admins', linkDays: 7, outsideDays: 90, copying: false, asFiles: false, passphrase: true } }
}
export const orgLevelOf = (rules) => Object.keys(ORG_LEVELS).find((id) => Object.entries(ORG_LEVELS[id].values).every(([k, v]) => rules[k] === v)) || null

export function cleanRule (key, v) {
  const r = ORG_RULES[key]
  if (!r) return undefined
  if (r.options) return r.options.includes(v) ? v : r.default
  if (typeof r.default === 'boolean') return typeof v === 'boolean' ? v : r.default
  return Number.isFinite(v) ? Math.min(r.max, Math.max(0, Math.round(v))) : r.default
}

export const cleanOrgName = (v, max = 60) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, max)
export const isGroupId = (v) => /^[0-9a-f]{8}$/.test(String(v))
// "all", "g:<group>" or "p:<userId>".
export const isSubject = (s) => s === 'all' || (String(s).startsWith('g:') && isGroupId(s.slice(2))) || (String(s).startsWith('p:') && isHex64(s.slice(2)))

// What an organization's document says, checked.
export function readOrg (ydoc) {
  const groups = new Map()
  for (const [id, g] of ydoc.getMap('groups')) if (isGroupId(id)) groups.set(id, { id, name: cleanOrgName(g?.name) || 'Group', people: new Set() })
  for (const key of ydoc.getMap('in').keys()) {
    const [g, userId] = key.split('/')
    if (isHex64(userId)) groups.get(g)?.people.add(userId)
  }
  const folders = new Map()
  for (const id of ydoc.getMap('folders').keys()) if (isDocId(id)) folders.set(id, { id, access: new Map() })
  for (const [key, role] of ydoc.getMap('access')) {
    const [id, subject] = key.split('/')
    if (ORG_ROLES.includes(role) && isSubject(subject)) folders.get(id)?.access.set(subject, role)
  }
  const set = ydoc.getMap('rules')
  const rules = Object.fromEntries(Object.keys(ORG_RULES).map((k) => [k, cleanRule(k, set.get(k))]))
  return { groups, folders, rules }
}

// Who should have a folder, and as what: userId -> role. people: those in
// the organization, admins: those of them who run it.
export function whoGets (org, folder, people, admins) {
  const out = new Map()
  for (const userId of people) {
    let role = folder.access.get('all') || null
    for (const g of org.groups.values()) if (g.people.has(userId)) role = higher(role, folder.access.get(`g:${g.id}`) || null)
    role = higher(role, folder.access.get(`p:${userId}`) || null)
    if (role === 'manager' && org.rules.outside === 'admins') role = 'editor'
    if (admins.has(userId)) role = 'coowner'
    if (GIVEN_ROLES.includes(role)) out.set(userId, role)
  }
  return out
}
