// The engine's side of membership (members.js): changing who has access,
// adopting copies of the log, opening the keys it seals to me, and letting
// people in when they arrive with an invite. Mixed into SyncEngine.

import { $t } from '@commonplace/words'
import crypto from 'node:crypto'
import { canEdit, Membership, canManage } from '../members.js'
import { MSG } from '../protocol.js'
import { seal } from '../crypto.js'

// The end of access an invite link gives (u) and what happens then (a).
const accessFromInvite = (invite) => (invite?.u ? { until: invite.u, after: invite.a === 'hide' ? 'hide' : 'keep' } : {})

// What an entry changes, for telling which of two is about the same thing.
const about = (e) => (['add', 'role'].includes(e.type) ? `role ${e.userId}` : e.type === 'access' ? `access ${e.userId}` : ['owner', 'take', 'share'].includes(e.type) ? e.type : null)
const CLOCK_SLACK = 5 * 60e3 // how far ahead a clock may be

export class Access {
  membership (docId) {
    return this.docs.get(docId)?.members || null
  }

  access (docId) {
    const doc = this.docs.get(docId)
    if (!doc) return null
    const a = doc.myAccess
    const removed = doc.members.isRemoved(this.identity.userId) && !doc.members.member(this.identity.userId)
    return {
      role: a?.role || null,
      pending: Boolean(a?.pending),
      removed,
      // Waiting for the owner to hand over the current key.
      waitingForKey: Boolean(a) && !a.gated && doc.myEpoch < doc.members.epoch,
      // Holding a single-use or approval link the owner hasn't acted on yet.
      waitingForApproval: Boolean(a?.gated),
      // Why my invite link doesn't work, if it doesn't: expired, used, revoked.
      inviteProblem: !a && doc.invite && doc.members.exists ? doc.members.inviteProblem(doc.invite, { userId: this.identity.userId }) : null,
      hasMembership: doc.members.exists,
      owner: doc.members.owner,
      // May change who has access (the owner, or a manager).
      manage: doc.members.exists && doc.members.mayManage(this.identity.userId),
      // Has the owner's powers over that (the owner, or a co-owner).
      owns: doc.members.exists && doc.members.owns(this.identity.userId)
    }
  }

  // Starts a membership log for a document I own.
  ensureMembership (docId) {
    const doc = this.docs.get(docId)
    if (!doc || doc.members.exists) return false
    doc.members = Membership.create(this.identity, docId)
    this._membersChanged(doc)
    return true
  }

  createInvite (docId, role, options) {
    const doc = this.docs.get(docId)
    if (!doc) throw new Error($t('This file doesn’t exist.'))
    const e = doc.contentEpoch
    return doc.members.createInvite(this.identity, role, { ...options, ...(e > 0 ? { at: doc.epochs.get(e).topic.toString('base64url') } : {}) })
  }

  // People holding an approval link who are waiting for the owner.
  requests (docId) {
    const doc = this.docs.get(docId)
    if (!doc) return []
    return [...doc.requests.values()]
      .filter((r) => !doc.members.member(r.userId) && !doc.declined.has(r.userId))
      .map(({ userId, name, color, role, at }) => ({ userId, name, color, role, at }))
  }

  approveRequest (docId, userId, role) {
    this._ownerAction(docId, (doc) => {
      const r = doc.requests.get(userId)
      if (!r) throw new Error($t('That person is no longer asking to join.'))
      doc.requests.delete(userId)
      this._admit(doc, { userId, role: role || r.role, enc: r.enc, invite: r.invite })
    })
  }

  declineRequest (docId, userId) {
    const doc = this.docs.get(docId)
    if (!doc) return
    doc.requests.delete(userId)
    doc.declined.add(userId)
    this.store.writeJSON(docId, 'declined', [...doc.declined])
    this._scheduleStatus(doc)
  }

  setRole (docId, userId, role) {
    this._ownerAction(docId, (doc) => doc.members.setRole(this.identity, userId, role))
  }

  // Adds someone directly, as owner or manager, with their encryption key.
  addMember (docId, { userId, role, enc }) {
    this._ownerAction(docId, (doc) => this._admit(doc, { userId, role, enc }))
  }

  // Many changes to one space's people, told to everyone once:
  // owner: who becomes the owner; give: [{ userId, role, enc, org }];
  // roles: [{ userId, role }]; out: [userId], all with one new key (after:
  // as for removeMember).
  changeMembers (docId, { owner = null, give = [], roles = [], out = [], after = 'keep' }) {
    this._ownerAction(docId, (doc) => {
      for (const g of give) this._admit(doc, g)
      if (owner) doc.members.transfer(this.identity, owner)
      for (const r of roles) doc.members.setRole(this.identity, r.userId, r.role)
      if (out.length) { const k = crypto.randomBytes(32); doc.members.remove(this.identity, out, k, { after, ...this._rotateOpts(doc, k) }) }
    })
  }

  membersDetailed (docId) {
    return this.docs.get(docId)?.members.detailed() || []
  }

  // Removes someone: they get nothing new. after: 'keep' (their copy stays,
  // read-only) or 'hide' (their computer deletes it).
  removeMember (docId, userId, { after } = {}) {
    this._ownerAction(docId, (doc) => { const k = crypto.randomBytes(32); doc.members.remove(this.identity, userId, k, { after, ...this._rotateOpts(doc, k) }) })
  }

  // When someone's access ends (null: never), and what happens to their copy.
  setMemberAccess (docId, userId, { until = null, after = 'keep' } = {}) {
    this._ownerAction(docId, (doc) => doc.members.setAccess(this.identity, userId, { until, after }))
  }

  // Every few seconds: access that has just ended stops on every computer
  // (by its own clock), and the owner's computer removes those people and
  // moves everyone else to a new key. Emits 'access-ended' once when my own
  // access to a file ends.
  checkEnds (now = Date.now()) {
    for (const doc of this.docs.values()) {
      if (doc.space || !doc.members.exists) continue // (a file's access ends with its space's)
      if (doc.members.mayManage(this.identity.userId)) {
        const lapsed = doc.members.lapsed(now).filter((x) => !canManage(doc.members.member(x.userId)?.role) || doc.members.owns(this.identity.userId))
        if (lapsed.length) {
          this._ownerAction(doc.docId, (d) => { for (const x of lapsed) { const k = crypto.randomBytes(32); d.members.remove(this.identity, x.userId, k, { after: x.after, ...this._rotateOpts(d, k) }) } })
          continue
        }
      }
      const mine = doc.members.member(this.identity.userId)
      const ended = doc.members.hasEnded(this.identity.userId, now)
      if (ended && !doc.endedNoticed) { doc.endedNoticed = true; this.emit('access-ended', doc.docId, { after: mine?.after || 'keep' }) }
      if (!doc.members.nextEnd(now - 60e3) && !doc.members.lapsed(now).length) continue
      for (const [conn, link] of doc.links) {
        this._checkAccess(doc, link)
        if (!this._mayExchange(doc, link) || link.contentEpoch !== doc.contentEpoch) this._stopContent(doc, conn, link)
      }
      this._linksChanged(doc)
    }
  }

  transferOwnership (docId, userId) {
    this._ownerAction(docId, (doc) => doc.members.transfer(this.identity, userId))
  }

  // Stops every invite link issued so far and moves everyone to a new key.
  resetInvites (docId) {
    this._ownerAction(docId, (doc) => { const k = crypto.randomBytes(32); doc.members.rotate(this.identity, k, this._rotateOpts(doc, k)) })
  }

  // Stops one link, moving everyone to a new key.
  stopInvite (docId, id) {
    this._ownerAction(docId, (doc) => { const k = crypto.randomBytes(32); doc.members.stopInvite(this.identity, id, k, this._rotateOpts(doc, k)) })
  }

  // Whether viewers and commenters may copy, print and export.
  setTake (docId, allow) {
    this._ownerAction(docId, (doc) => { if (doc.members.take !== Boolean(allow)) doc.members.setTake(this.identity, allow) })
  }

  // Adopts a copy of a file's membership log from anywhere (a peer, a
  // relay). The log checks its own signatures.
  mergeMembers (docId, entries) {
    const doc = this.docs.get(docId)
    if (!doc || doc.space) return false
    if (!doc.members.merge(entries)) {
      // It may be signed by a computer whose owner's list hasn't reached
      // me yet: try again when it does.
      if (Array.isArray(entries) && entries.length > doc.members.entries.length) doc.pendingMembers = entries
      return false
    }
    doc.pendingMembers = null
    this._membersChanged(doc)
    this._redoDropped(doc, doc.members.dropped)
    return true
  }

  // Two computers changed who has access without having seen each other's
  // change, and the other one's was kept: make mine again on top of it, if
  // it still applies. Of two changes to the same thing the newer stands, by
  // the times they carry. A time still to come counts for nothing, and a
  // removal is made again whatever the times.
  _redoDropped (doc, dropped = []) {
    const instead = doc.members.instead
    const soon = Date.now() + CLOCK_SLACK
    const newer = (e) => instead.find((x) => about(x) === about(e) && x.at > e.at && x.at <= soon)
    const mineNow = () => doc.members.mayManage(this.identity.userId)
    for (const e of dropped) {
      if (e.by !== this.identity.userId || !mineNow()) continue
      const m = doc.members
      const over = e.type !== 'remove' && about(e) && newer(e)
      if (over) { this.emit('overruled', doc.docId, { mine: e, theirs: over }); continue }
      try {
        // (Not someone the other branch took out meanwhile: that removal
        // stands, or a link I'd let them in with would undo it.)
        if (e.type === 'add' && !m.member(e.userId) && !(m.removal(e.userId)?.seq >= dropped[0].seq)) this._admit(doc, { userId: e.userId, role: e.role, enc: e.enc, invite: e.via ? { i: e.via } : null, ...('until' in e ? { until: e.until, after: e.after } : {}), ...('org' in e ? { org: e.org } : {}) })
        else if (e.type === 'access' && m.member(e.userId)) m.setAccess(this.identity, e.userId, { until: e.until, after: e.after })
        else if (e.type === 'role' && m.member(e.userId) && m.member(e.userId).role !== e.role) m.setRole(this.identity, e.userId, e.role)
        else if (e.type === 'remove' && m.member(e.userId)) { const k = crypto.randomBytes(32); m.remove(this.identity, e.userId, k, { after: e.after, ...this._rotateOpts(doc, k) }) }
        else if (e.type === 'rotate' && !dropped.some((x) => x.type === 'remove' || x.type === 'stop-invite')) { const k = crypto.randomBytes(32); m.rotate(this.identity, k, this._rotateOpts(doc, k)) }
        else if (e.type === 'owner' && m.member(e.userId)) m.transfer(this.identity, e.userId)
        else if (e.type === 'revoke-invites') m.revokeInvites(this.identity)
        else if (e.type === 'stop-invite') { const k = crypto.randomBytes(32); m.stopInvite(this.identity, e.id, k, this._rotateOpts(doc, k)) } else if (e.type === 'take') m.setTake(this.identity, e.allow)
        else if (e.type === 'share') m.setOpen(this.identity, e.open)
        else continue
      } catch { continue }
      this._membersChanged(doc)
    }
  }

  _ownerAction (docId, fn) {
    const doc = this.docs.get(docId)
    if (!doc) throw new Error($t('This file doesn’t exist.'))
    if (doc.space) throw new Error($t('Access to this file is managed by its folder.'))
    if (!doc.members.mayManage(this.identity.userId)) throw new Error($t('Only the owner and people who can share can change who has access.'))
    fn(doc)
    this._membersChanged(doc)
  }

  // Opens any keys the membership log has sealed to me. The log decides:
  // if I hold a different key for an epoch (from a branch of the log that
  // lost when two of the owner's computers changed access at once), the
  // log's key replaces it, or I'd be locked out of the file from then on.
  _collectGrants (doc) {
    let added = false
    for (let e = 1; e <= doc.members.epoch; e++) {
      const sealed = doc.members.sealedKeyFor(this.identity.userId, e)
      if (!sealed && doc.epochs.has(e)) continue
      const secret = sealed && this.identity.openSealed(sealed)
      if (secret?.length !== 32) continue
      const held = doc.epochs.get(e)
      if (held && held.secret.equals(secret)) continue
      if (held) doc.epochs.delete(e)
      added = this._addEpoch(doc, e, secret) || added
    }
    return this._collectParentKeys(doc) || added
  }

  _membersChanged (doc) {
    if (doc.space) { this._recheck(doc, this._deriveFileKeys(doc)); return }
    this.store.writeJSON(doc.docId, 'members', doc.members.entries)
    const newKeys = this._collectGrants(doc)
    const log = Buffer.from(JSON.stringify(doc.members.entries))
    for (const [conn, link] of doc.links) {
      // Tell everyone, on the newest epoch we share.
      const shared = Math.max(...[...link.epochs].filter((e) => doc.epochs.has(e)))
      if (Number.isFinite(shared)) {
        this._sendUsers(doc, conn, shared, doc.members.signers())
        conn.send(MSG.MEMBERS, doc.docId, shared, seal(doc.keyFor(shared), log))
      }
    }
    this._recheck(doc, newKeys)
    this._spaceChanged(doc)
    for (const [conn, link] of doc.links) if (link.user && !link.role && doc.members.removal(link.user.userId)) this._partWith(conn)
  }

  // Re-checks what each peer may do now (starting or stopping content), and
  // greets everyone again on keys just gained.
  // (For a file in a space the space does all that; see fileLinks.)
  _recheck (doc, newKeys = false) {
    if (doc.space) {
      this.fileLinks(doc)
      if (newKeys) this.emit('topics', doc.docId)
      this.emit('members', doc.docId)
      this._scheduleStatus(doc)
      return
    }
    // Someone (or I) began or stopped editing: changes go to editors another
    // way than to readers, so what was on its way then may have reached
    // neither. Start over with them.
    const iEdit = canEdit(doc.myAccess?.role)
    const iChanged = doc.iEdited !== undefined && doc.iEdited !== iEdit
    doc.iEdited = iEdit
    if (iChanged) for (const d of [doc, ...this.filesIn(doc.docId)]) d._digest = null
    for (const [conn, link] of doc.links) {
      const theyEdited = canEdit(link.role)
      this._checkAccess(doc, link)
      if (!this._mayExchange(doc, link) || link.contentEpoch !== doc.contentEpoch) this._stopContent(doc, conn, link)
      else if (iChanged || theyEdited !== canEdit(link.role)) link.contentEpoch = null
      if (this._mayExchange(doc, link)) this._startContent(doc, conn, link)
    }
    this._linksChanged(doc)
    if (newKeys) {
      this.emit('topics', doc.docId)
      if (doc.active) for (const conn of this.connections) this._sendHellos(doc, conn)
    }
    this.emit('members', doc.docId)
    this._scheduleStatus(doc)
  }

  // As owner or manager: let in people holding a valid invite (or note their request,
  // for approval links), and hand the current key to members without it.
  _ownerGreets (doc, link, access) {
    const { userId } = link.user
    if (!link.enc) return
    if (access.pending) {
      if (link.invite?.ask) {
        if (!doc.declined.has(userId) && !doc.requests.has(userId)) {
          doc.requests.set(userId, { ...link.user, role: access.role, enc: link.enc, invite: link.invite, at: Date.now() })
          this.emit('request', doc.docId, userId)
        }
        return
      }
      this._admit(doc, { userId, role: access.role, enc: link.enc, invite: link.invite, ...accessFromInvite(link.invite) })
      this._membersChanged(doc)
      return
    }
    const m = doc.members.member(userId)
    if (!m) return // their access comes from a space this one is nested in, with its keys
    // (Managers can't change those at their level or above, so they leave
    // them to the owner and co-owners. Every new key is sealed to them.)
    if (canManage(m.role) && !doc.members.owns(this.identity.userId)) return
    const needsKey = doc.members.epoch > 0 && !doc.members.sealedKeyFor(userId, doc.members.epoch)
    if (!m?.enc || needsKey) {
      this._admit(doc, { userId, role: access.role, enc: link.enc })
      this._membersChanged(doc)
    }
  }

  _admit (doc, { userId, role, enc, invite = null, until = undefined, after = undefined, org = undefined }) {
    doc.members.admit(this.identity, {
      userId,
      role,
      enc,
      epochSecret: doc.epochs.get(doc.members.epoch)?.secret,
      via: invite?.i,
      until,
      after,
      org
    })
  }
}
