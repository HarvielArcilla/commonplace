// Access and keys across nested spaces (docs/MODEL.md). Each space has its
// own log (members.js); this works out what the logs add up to:
//
//   - someone's role in a space: the highest of their own and
//     their parent's role, walking up until a limited space (or the top)
//   - a space's key for an epoch: sealed to me, or under its parent's key
//   - a file's key: derived from its space's key for the same epoch
//   - rules by path: who may edit or comment on a file at a path
//
// Rules belong to the space that sets them and match paths within it.

import crypto from 'node:crypto'
import { seal, open } from './crypto.js'
import { GIVEN_ROLES, RANK, higher, canEdit, canManage } from './members.js'

export const MAX_DEPTH = 8

// A file's secret for one epoch of its space.
export function fileSecret (spaceSecret, fileId) {
  return Buffer.from(crypto.hkdfSync('sha256', spaceSecret, Buffer.from(String(fileId), 'hex'), 'commonplace/v2/file', 32))
}

// A child space's key, sealed under its parent's (for parentKey entries).
const wrapKey = (parentSecret) => Buffer.from(crypto.hkdfSync('sha256', parentSecret, Buffer.alloc(0), 'commonplace/v2/child-key', 32))
export const sealUnderParent = (parentSecret, childSecret) => seal(wrapKey(parentSecret), childSecret).toString('base64')
export const openUnderParent = (parentSecret, sealed) => open(wrapKey(parentSecret), Buffer.from(String(sealed), 'base64'))

// A glob: `**` any number of folders, `*` anything but '/', `?` one
// character. A pattern without '/' matches a file's name anywhere.
export function globMatch (pattern, path) {
  const target = pattern.includes('/') ? path : path.split('/').pop()
  if (!/[*?]/.test(pattern)) return pattern === target
  const parts = pattern.match(/\*\*\/|\*\*|[\s\S]/g)
  // Every place in the pattern the path so far could have come to, moved
  // on a character at a time: never longer than the one times the other.
  // (Inside a `**/`, which has to end in a '/', is a place of its own.)
  const INSIDE = 0.5
  const reach = (places) => { for (const i of places) if (/^\*/.test(parts[i] || '')) places.add(i + 1); return places }
  let places = reach(new Set([0]))
  for (const c of target) {
    const on = new Set()
    for (const i of places) {
      const part = parts[Math.floor(i)]
      if (part === '**/') { on.add(Math.floor(i) + INSIDE); if (c === '/') on.add(Math.floor(i) + 1) } else if (part === '**') on.add(i)
      else if (part === '*') { if (c !== '/') on.add(i) } else if (part === '?' ? c !== '/' : part === c) on.add(i + 1)
    }
    if (!on.size) return false
    places = reach(on)
  }
  return places.has(parts.length)
}

export class Spaces {
  // log(spaceId): that space's log (a Membership) or null if unknown.
  constructor ({ log }) {
    this.log = log
  }

  // The space and the ones above it whose people it includes: it stops after
  // a limited space, at a space it doesn't know, or at MAX_DEPTH.
  path (spaceId) {
    const out = []
    for (let id = spaceId; id && out.length < MAX_DEPTH && !out.includes(id);) {
      const log = this.log(id)
      if (!log?.exists) break
      out.push(id)
      if (log.limited) break
      id = log.parent
    }
    return out
  }

  // Someone's own role in one space.
  ownRole (log, userId, now = Date.now()) {
    const m = log.member(userId)
    return m && !log.hasEnded(userId, now) ? m.role : null
  }

  // The highest role along the path, or null.
  roleOf (spaceId, userId, now = Date.now()) {
    let role = null
    for (const id of this.path(spaceId)) role = higher(role, this.ownRole(this.log(id), userId, now))
    return role
  }

  // Where someone's access comes from: [{ space, role }], nearest first.
  sources (spaceId, userId, now = Date.now()) {
    return this.path(spaceId).map((id) => ({ space: id, role: this.ownRole(this.log(id), userId, now) })).filter((s) => s.role)
  }

  manages (spaceId, userId) {
    return canManage(this.roleOf(spaceId, userId))
  }

  // ---- keys ----------------------------------------------------------------------

  // A space's secret for an epoch, if I can open it: sealed to me, or under
  // its parent's key. known(spaceId, epoch) gives secrets already held.
  secretFor (spaceId, epoch, identity, known = () => null, depth = 0) {
    const have = known(spaceId, epoch)
    if (have) return have
    const log = this.log(spaceId)
    if (!log?.exists || depth >= MAX_DEPTH) return null
    const sealed = log.sealedKeyFor(identity.userId, epoch)
    if (sealed) {
      const secret = identity.openSealed(sealed)
      if (secret) return Buffer.from(secret)
    }
    const pk = log.limited ? null : log.parentKeyFor(epoch)
    if (!pk || !log.parent) return null
    const parentSecret = this.secretFor(log.parent, pk.parentEpoch, identity, known, depth + 1)
    return parentSecret ? openUnderParent(parentSecret, pk.sealed) : null
  }

  // ---- rules by path ---------------------------------------------------------------

  // The rule for a path in a space: the most specific (longest) pattern.
  ruleFor (spaceId, path) {
    const log = this.log(spaceId)
    let best = null
    for (const r of log?.rules() || []) if (globMatch(r.path, path) && (!best || r.path.length > best.path.length)) best = r
    return best
  }

  // Whether someone may edit (or comment on) the file at a path.
  may (spaceId, userId, path, what = 'edit') {
    const role = this.roleOf(spaceId, userId)
    const base = what === 'edit' ? canEdit(role) : role != null && RANK[role] >= RANK.commenter
    if (!base) return false
    const who = path ? this.ruleFor(spaceId, path)?.[what] : null
    if (!who) return true
    if (who === 'nobody') return false
    return canManage(role) || (GIVEN_ROLES.includes(who.min) && RANK[role] >= RANK[who.min])
  }
}
