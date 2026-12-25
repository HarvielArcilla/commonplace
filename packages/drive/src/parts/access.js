// Who has a file: roles, removing people, transferring ownership, when
// access ends (mine and others'), guests who can open it only while the
// owner is online, the links I've made, what's happened to who has access,
// and whether someone is who I think they are.

import { $t } from '@commonplace/words'
import crypto from 'node:crypto'

const LINKS = 'links' // in my index: link id -> { link, space, token, ... }
const CHECKED = 'checked' // in my index: userId -> { name, at }
const KEEP_LINKS_MS = 30 * 864e5 // how long one that stopped working is listed

export class Access {
  // Another admin changed the same thing as I did, without knowing, and a
  // little later: theirs counts (engine/access.js), and I'm told once.
  _tellOverruled (docId, { mine, theirs }) {
    const place = `“${this.files.get(docId)?.title || $t('Untitled')}”`
    const about = mine.userId && mine.type !== 'owner'
      ? $t('{nameIn}’s access to {place}', { nameIn: this._nameIn(docId, mine.userId), place })
      : { owner: $t('the ownership of {place}', { place }), take: $t('the copying rules of {place}', { place }), share: $t('the sharing rules of {place}', { place }) }[mine.type] || $t('access to {place}', { place })
    this.activity.overruled(docId, { by: theirs.by, byName: this._nameIn(docId, theirs.by), at: theirs.at, about })
  }

  // A file shared on its own keeps its people in a small space of its own
  // (see shared-folders.js): these act there.
  setMemberRole (docId, userId, role) {
    this.engine.setRole(this._peopleOf(docId), userId, role)
  }

  // after: 'keep' (their copy stays, read-only) or 'hide' (their computer deletes it).
  removeMember (docId, userId, { after } = {}) {
    this.engine.removeMember(this._peopleOf(docId), userId, { after })
  }

  // Where a file's people are kept. Who has a file in a shared folder is
  // who's in the folder.
  _peopleOf (docId) {
    const space = this.files.get(docId)?.space
    if (this.shared.isFolder(space)) throw new Error($t('Everyone in the shared folder “{title}” has this file. Change who has access to the folder, or move the file out of it.', { title: this.files.get(space)?.title || $t('Shared folder') }))
    if (space === this.indexId) throw new Error($t('This file isn’t shared with anyone.'))
    return this.shared.accessId(docId)
  }

  // The owner took me out, or my time ran out: stop, and keep a read-only
  // copy or delete it, as the owner chose.
  _checkMyAccess (docId) {
    const entry = this.files.get(docId)
    const doc = this.engine.getDoc(docId)
    if (!entry || !doc?.members.exists) return
    const removal = doc.members.removal(this.identity.userId)
    if (removal && !doc.members.member(this.identity.userId)) this._accessEnded(docId, removal.after)
    else if (entry.ended && doc.myAccess) { // given back
      this._patch(docId, { ended: null })
      for (const e of this.files.values()) if (e.space === docId && e.ended) { this._patch(e.docId, { ended: null }); if (!this._attached.has(e.docId)) this._attach(this.files.get(e.docId)) }
    }
  }

  _accessEnded (docId, after = 'keep') {
    const entry = this.files.get(docId)
    if (!entry || entry.ended) return
    if (this._ownerOf(docId) === this.identity.userId) return
    this._patch(docId, { ended: { at: Date.now(), after: after === 'hide' ? 'hide' : 'keep' } })
    if (after === 'hide') { this.openFolders.takeAway(docId).catch(() => {}); this._wipe(docId) }
    this.emit('access-ended', docId, after)
    // Out of a shared folder: out of what's in it too.
    if (entry.type === 'folder' || entry.type === 'share') for (const e of [...this.files.values()]) if ((e.space === docId || (e.type === 'folder' && this.shared.spaceOf(e.docId) === docId)) && !this.engine.access(e.docId)?.role) this._accessEnded(e.docId, after)
    // (What an organization gave goes altogether when it's taken back.)
    if (entry.org && after === 'hide') this.remove(docId, { dismiss: false }).catch((err) => this.emit('error', err))
    this._changed()
  }

  // Deletes this computer's copy of a file's contents, keeping its place in
  // the Drive (so it can say what happened, and be removed).
  _wipe (docId) {
    this.relays?.setRelays(docId, [])
    this.uploads.unwatch(docId)
    this.engine.closeDoc(docId, { deleteLocalData: true })
    this._attached.delete(docId)
    this._leaveTopics(docId)
    this._changed()
  }

  _watchGuestHost (status) {
    const entry = status && this.files.get(status.docId)
    if (!entry?.guest) return
    const ownerId = this._ownerOf(status.docId)
    if (status.peers.some((p) => p.userId === ownerId)) {
      this._hostSeen.set(status.docId, Date.now())
      if (entry.guestAway) this._patch(status.docId, { guestAway: false })
    }
  }

  // A guest's copy with 'hide' is deleted once the owner has been gone a
  // minute (it comes back when they are online again); with 'keep' it just
  // can't be edited meanwhile.
  _checkGuestHosts (now = Date.now()) {
    for (const entry of this.files.values()) {
      if (!entry.guest || entry.ended) continue
      const ownerId = this._ownerOf(entry.docId)
      if ((this.engine.status(entry.docId)?.peers || []).some((p) => p.userId === ownerId)) {
        this._hostSeen.set(entry.docId, now)
        if (entry.guestAway) this._patch(entry.docId, { guestAway: false })
        continue
      }
      const seen = this._hostSeen.get(entry.docId) || 0
      if (now - seen < this.guestGraceMs) continue
      if (!entry.guestAway) this._patch(entry.docId, { guestAway: true })
      const doc = this.engine.getDoc(entry.docId)
      const hasContent = doc && doc.ydoc.store.clients.size > 0
      if (entry.guest.after === 'hide' && hasContent) {
        this._wipe(entry.docId)
        this._attach(this.files.get(entry.docId))
      }
    }
  }

  // Guests are served by the owner, so they end when ownership moves.
  transferOwnership (docId, userId) {
    this.engine.transferOwnership(this._peopleOf(docId), userId)
    this.guests.endAllFor(docId)
  }

  // When someone's access ends (until: ms, or null for never) and what their
  // computer does with its copy then. Not for access a shared folder gives:
  // the folder would only give it back.
  setMemberAccess (docId, userId, { until = null, after = 'keep' } = {}) {
    const id = this._peopleOf(docId)
    if (until != null && !(until > Date.now())) throw new Error($t('Choose a time in the future, or remove them instead.'))
    this.engine.setMemberAccess(id, userId, { until, after })
  }

  resetInvites (docId) { this.engine.resetInvites(this.shared.accessId(docId)) }

  approveRequest (docId, userId, role) { this.engine.approveRequest(this.shared.accessId(docId), userId, role) }

  declineRequest (docId, userId) { this.engine.declineRequest(this.shared.accessId(docId), userId) }

  // ---- the links I've made ----------------------------------------------------

  _rememberLink (spaceId, token, { link, note = '', locked = false }) {
    const map = this.index.getMap(LINKS)
    for (const [id, l] of map) if (this._linkEndedAt(l) < Date.now() - KEEP_LINKS_MS) map.delete(id)
    map.set(token.i, { space: spaceId, token, link, note: String(note).slice(0, 80), locked, at: Date.now() })
  }

  // (One that was stopped, or whose file is gone, ended when it was made as
  // far as clearing it away goes.)
  _linkEndedAt (l) {
    const members = this.engine.getDoc(l.space)?.members
    const problem = members ? members.inviteProblem(l.token) : 'gone'
    return !problem ? Infinity : problem === 'expired' ? Math.min(l.token.x || Infinity, l.token.u || Infinity) : l.at
  }

  // Links to a file (or its folder) that I made on any of my computers,
  // newest first: { id, note, role, at, expiresAt, until, once, ask, locked,
  // problem (null while it works), people (names who came with it) }.
  links (docId) {
    const spaceId = this.shared.accessId(docId)
    const members = this.engine.getDoc(spaceId)?.members
    if (!members?.exists) return []
    const came = new Map()
    for (const e of members.entries) if (e.type === 'add' && e.via) came.set(e.via, (came.get(e.via) || new Set()).add(e.userId))
    return [...this.index.getMap(LINKS)].filter(([, l]) => l.space === spaceId).map(([id, l]) => ({
      id,
      note: l.note || '',
      role: l.token.r,
      at: l.at,
      expiresAt: l.token.x || null,
      until: l.token.u || null,
      once: Boolean(l.token.once),
      ask: Boolean(l.token.ask),
      locked: Boolean(l.locked),
      problem: members.inviteProblem(l.token),
      people: [...(came.get(id) || [])].map((userId) => this._nameIn(docId, userId))
    })).sort((a, b) => b.at - a.at)
  }

  // A link again, to send once more.
  linkText (id) { return this.index.getMap(LINKS).get(String(id))?.link || null }

  stopLink (docId, id) {
    this.engine.stopInvite(this.shared.accessId(docId), String(id))
    this._changed()
  }

  // ---- what viewers may do ------------------------------------------------------

  // Whether I may take this file's contents out of it: copy, print, export.
  // Editors always can; viewers and commenters unless the file (or a folder
  // around it) says not.
  mayTake (docId) {
    const role = this.engine.access(docId)?.role
    return !['viewer', 'commenter'].includes(role) || this.takeAllowed(docId)
  }

  takeAllowed (docId) {
    const space = this.files.get(docId)?.space
    const id = this.shared.isFolder(space) ? space : this.shared.accessId(docId)
    const chain = this.engine.spaces.path(id)
    return (chain.length ? chain : [id]).every((s) => this.engine.getDoc(s)?.members.take !== false)
  }

  setTakeAllowed (docId, allow) {
    // (A file in My Drive gets a small space of its own to say so in.)
    const id = this.files.get(docId)?.space === this.indexId ? this.shared.shareAlone(docId) : this._peopleOf(docId)
    this.engine.setTake(id, allow)
    for (const g of this.guests.list(docId)) this.engine.setTake(g.mirrorId, allow)
    this._changed()
  }

  // ---- what's happened ------------------------------------------------------------

  _nameIn (docId, userId) {
    if (userId === this.identity.userId) return this.identity.name
    const entry = this.files.get(docId)
    // (Someone who's only been let in is known to the file's small space.)
    const near = [docId, this.shared.accessId(docId)]
    return this.engine.getDoc(docId)?.ydoc.getMap('people').get(userId)?.name || near.map((id) => this.files.get(id)?.names?.[userId] || this.engine.status(id)?.peers.find((p) => p.userId === userId)?.name).find(Boolean) || (entry?.owner?.userId === userId && entry.owner.name) || this._orgName(userId) || $t('Someone ({userId})', { userId: userId.slice(0, 8) })
  }

  // Every change to who has a file, from its signed log, newest first:
  // [{ at, by, what, who, role, until, link }]. Nobody can add to it, or
  // take from it, without its owner's or a manager's signature. The times
  // are those the signers' computers had.
  accessLog (docId) {
    const space = this.files.get(docId)?.space
    const members = this.engine.getDoc(this.shared.isFolder(space) ? space : this.shared.accessId(docId))?.members
    if (!members) return []
    const name = (userId) => userId && this._nameIn(docId, userId)
    const role = new Map()
    const out = []
    for (const e of members.entries) {
      const base = { at: e.at, by: name(e.by), who: name(e.userId) || null, role: e.role || null }
      if (e.type === 'create') out.push({ ...base, what: 'made', who: null })
      else if (e.type === 'add' && !e.group) {
        // (Added again only to be handed a new key: nothing changed.)
        if (role.has(e.userId) && role.get(e.userId) === e.role && !('until' in e)) continue
        out.push({ ...base, what: role.has(e.userId) ? 'role' : 'added', until: e.until || null, link: e.via ? this.index.getMap(LINKS).get(e.via)?.note || true : null })
        role.set(e.userId, e.role)
      } else if (e.type === 'role' && !e.group) { out.push({ ...base, what: 'role' }); role.set(e.userId, e.role) } else if (e.type === 'remove' && !e.group) { out.push({ ...base, what: 'removed' }); role.delete(e.userId) } else if (e.type === 'access') out.push({ ...base, what: 'access', until: e.until || null })
      else if (e.type === 'owner') { out.push({ ...base, what: 'owner' }); role.set(e.userId, 'owner') } else if (e.type === 'stop-invite') out.push({ ...base, what: 'stopped-link', link: this.index.getMap(LINKS).get(e.id)?.note || true })
      else if (e.type === 'rotate' && !e.keepInvites && members.entries[e.seq - 1]?.type !== 'remove') out.push({ ...base, what: 'new-key' })
      else if (e.type === 'revoke-invites') out.push({ ...base, what: 'new-key' })
      else if (e.type === 'take') out.push({ ...base, what: e.allow ? 'take-on' : 'take-off' })
    }
    return out.reverse()
  }

  // ---- a new identity for someone ------------------------------------------------

  // Someone lost their identity and came back with a new one. Everywhere I
  // decide who has access and the old one has it, the new one takes its
  // place: [{ docId, title, role, until, has (the new one is in there), blocked (why I can't) }].
  swapPlaces (oldId, newId) {
    const seen = new Set()
    const out = []
    for (const f of this.files.values()) {
      // (A folder speaks for what's in it, an organization for its folders.)
      if (['share', 'chat', 'notes'].includes(f.type) || this.shared.isFolder(f.space) || (f.type === 'folder' && this.orgOf(f.docId))) continue
      const id = f.space && f.space !== this.indexId ? this.shared.accessId(f.docId) : f.docId
      const members = this.engine.getDoc(id)?.members
      const was = members?.exists && members.member(oldId)
      if (!was || seen.has(id)) continue
      seen.add(id)
      const mine = members.owns(this.identity.userId)
      out.push({
        docId: f.docId,
        title: this.describe(f.docId)?.title || f.title || $t('Untitled'),
        folder: f.type === 'folder',
        role: was.role,
        until: was.until || null,
        after: was.after || 'keep',
        has: Boolean(members.member(newId)),
        asking: Boolean(this.engine.getDoc(id)?.requests.get(newId)), // holds a link already
        blocked: !members.mayManage(this.identity.userId) ? 'not-mine' : !mine && ['manager', 'coowner', 'owner'].includes(was.role) ? (was.role === 'manager' ? 'manager' : 'owner') : null
      })
    }
    return out
  }

  // Makes the swap. The new identity is let in with what the old one had,
  // and the old one is taken out, which moves everyone to a new key. Where
  // the new one hasn't been before, it needs a link to find the file: they
  // come back as { links }, good only for someone already let in (anyone
  // else who opens one has to be approved).
  swapPerson (oldId, newId, name = '') {
    if (oldId === newId || [oldId, newId].includes(this.identity.userId)) throw new Error($t('Choose two different people other than yourself.'))
    const places = this.swapPlaces(oldId, newId)
    const enc = this._encOf(newId)
    if (!enc) throw new Error($t('Their new identity needs access to one of your files first. Send them a link, and try again after they’ve opened it.'))
    const done = []
    const links = []
    for (const p of places) {
      if (p.blocked) continue
      const id = this._peopleOf(p.docId)
      const owned = p.role === 'owner'
      this.engine.changeMembers(id, { give: [{ userId: newId, role: owned ? 'coowner' : p.role, enc }], owner: owned ? newId : null })
      if (p.until) this.engine.setMemberAccess(id, newId, { until: p.until, after: p.after })
      this.engine.removeMember(id, oldId, { after: 'keep' })
      if (!p.has && !p.asking) links.push(this.invite(p.docId, ['editor', 'commenter', 'viewer', 'respondent'].includes(p.role) ? p.role : 'editor', { ask: true, expiresIn: 30 * 864e5, note: name && $t('{name}, new identity', { name }) }))
      done.push(p.title)
    }
    this._swapInOrgs(oldId, newId)
    if (this.checked()[oldId]) this.setChecked(oldId, null)
    if (name) this.setChecked(newId, name)
    this._changed()
    return { done, links: links.filter(Boolean), left: places.filter((p) => p.blocked).map((p) => p.title) }
  }

  // Someone's encryption key, from anywhere they've been let in or are asking to be.
  _encOf (userId) {
    for (const f of this.files.values()) { const doc = this.engine.getDoc(f.docId); const enc = doc?.members.member(userId)?.enc || doc?.requests.get(userId)?.enc; if (enc) return enc }
    return null
  }

  // ---- is it really them ---------------------------------------------------------

  // Names are chosen freely; the user ID is what can't be copied. Two people
  // see the same number for each other only if each has the other's real ID
  // (40 digits, about 132 bits), so reading it out loud settles it.
  checkNumber (userId) {
    if (!/^[0-9a-f]{64}$/.test(String(userId))) throw new Error($t('There’s no verification number for this person.'))
    const h = crypto.createHash('sha512').update(`commonplace/v1/check|${[this.identity.userId, userId].sort().join('|')}`).digest()
    return Array.from({ length: 8 }, (_, i) => String(h.readUIntBE(i * 6, 6) % 100000).padStart(5, '0')).join(' ')
  }

  // The people I've checked, kept with my Drive: { userId: { name, at } }.
  checked () { return Object.fromEntries(this.index.getMap(CHECKED)) }

  setChecked (userId, name) {
    const map = this.index.getMap(CHECKED)
    if (name == null) map.delete(String(userId))
    else map.set(String(userId), { name: String(name).slice(0, 40), at: Date.now() })
    this._changed()
  }
}
