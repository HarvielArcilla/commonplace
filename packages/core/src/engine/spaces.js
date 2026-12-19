// Files in spaces (docs/MODEL.md), from the engine's side. A file in a
// space has no log of its own: its space's log says who may do what (with
// nesting, groups and rules by path, see spaces.js), and its keys are
// derived from its space's. Mixed into SyncEngine.

import crypto from 'node:crypto'
import { Membership, RANK, canEdit } from '../members.js'
import { fileSecret, openUnderParent, sealUnderParent } from '../spaces.js'
import { epochKeys } from '../crypto.js'

// What the engine asks a document's log, answered from its space's. Files
// sign nothing: every change to who has access is made to the space.
export class FileAuthority {
  constructor (engine, spaceId, fileId) {
    this.engine = engine
    this.spaceId = spaceId
    this.fileId = fileId
    this.dropped = []
  }

  get log () { return this.engine.docs.get(this.spaceId)?.members || new Membership(this.spaceId) }
  get exists () { return this.log.exists }
  get epoch () { return this.log.epoch }
  get head () { return this.log.head }
  get owner () { return this.log.owner }
  get needsNewer () { return this.log.needsNewer }
  get acceptsLegacyLinks () { return false }
  get entries () { return [] }
  get parent () { return null }

  // The file's path in its space (for rules by path), from the Drive.
  get path () { return this.engine.pathOf?.(this.spaceId, this.fileId) || null }

  member (userId) {
    const role = this.engine._fileRole(this.spaceId, this.path, userId)
    return role ? { role } : null
  }

  roleOf (userId) {
    const role = this.engine._fileRole(this.spaceId, this.path, userId)
    return role ? { role, pending: false, gated: false } : null
  }

  mayManage (userId) { return this.engine.spaces.manages(this.spaceId, userId) }
  isRemoved (userId) { return this.log.isRemoved(userId) && !this.member(userId) }
  removal () { return null }
  hasEnded () { return false }
  lapsed () { return [] }
  nextEnd () { return null }
  sealedKeyFor () { return null }
  signers () { return [] }
  detailed () { return this.log.detailed() }
  inviteProblem () { return 'invalid' }
  merge () { return false }
  revalidate () { return false }
}

export class SpaceFiles {
  // Starts the log of a new space I own (its document must be open),
  // nested in `parent` if given: its key is sealed under the parent's,
  // unless it's limited.
  // at: see Chain.start (a personal space passes a fixed time).
  ensureSpace (docId, { parent = null, limited = false, at } = {}) {
    const doc = this.docs.get(docId)
    if (!doc || doc.space || doc.members.exists) return false
    const nest = parent ? { parent, limited, parentKey: limited ? null : this._parentKey(parent, doc.secret) } : {}
    doc.members = Membership.create(this.identity, docId, { ...nest, at })
    this._membersChanged(doc)
    return true
  }

  // Moves a file into a space (from another space, or from having a log of
  // its own): it keeps its id and content, and from now on its keys and who
  // may have it come from the space. Its full state goes out under the new
  // keys to whoever is in the space.
  moveToSpace (fileId, spaceId) {
    const doc = this.docs.get(fileId)
    if (!doc || doc.space === spaceId) return doc
    if (!this.docs.get(spaceId)?.members.exists) throw new Error('That space isn’t here yet.')
    const active = doc.active
    this.closeDoc(fileId)
    for (const name of ['keys.json', 'members.json', 'declined.json', 'outbox.json', 'base.bin']) this.store.removeFile(fileId, name)
    const state = this.store.readState(fileId)
    if (state) this.store.writeState(fileId, { ...state, acked: {} })
    return this.openSpaceFile(spaceId, fileId, { active })
  }

  // A secret sealed under a space's current key, for its nested space.
  _parentKey (parentId, secret) {
    const parent = this.docs.get(parentId)
    const epoch = parent?.members.epoch
    const ps = parent?.epochs.get(epoch)?.secret
    return ps ? { epoch, sealed: sealUnderParent(ps, secret) } : null
  }

  // What a new key of a nested space also needs: sealing under its parent's.
  _rotateOpts (doc, secret) {
    const log = doc.members
    return log.parent && !log.limited ? { parentKey: this._parentKey(log.parent, secret) } : {}
  }

  // The parent moved to a new key (someone left it): as a manager of this
  // nested space, move it too, so they can't open it through the old one.
  _followParent (doc) {
    const log = doc.members
    if (!log.parent || log.limited || !log.mayManage(this.identity.userId)) return
    const parentEpoch = this.docs.get(log.parent)?.members.epoch
    const current = log.parentKeyFor(log.epoch)?.parentEpoch ?? -1
    if (parentEpoch == null || parentEpoch <= current || !this.docs.get(log.parent)?.epochs.has(parentEpoch)) return
    const k = crypto.randomBytes(32)
    log.rotate(this.identity, k, this._rotateOpts(doc, k))
    this._membersChanged(doc)
  }

  // Someone's role on a file: their role in its space, narrowed by the
  // space's rules for the file's path.
  _fileRole (spaceId, path, userId) {
    const role = this.spaces.roleOf(spaceId, userId)
    if (!path || !canEdit(role) || this.spaces.may(spaceId, userId, path, 'edit')) return role
    return this.spaces.may(spaceId, userId, path, 'comment') ? 'commenter' : 'viewer'
  }

  // What someone may do in a document: its own log's answer (invites,
  // pending, ended access), raised by what nested spaces give them.
  _accessOf (doc, userId, invite) {
    if (doc.space) return doc.members.roleOf(userId)
    const direct = doc.members.roleOf(userId, invite)
    if (!doc.members.parent) return direct
    const inherited = this.spaces.roleOf(doc.docId, userId)
    if (inherited && (!direct?.role || RANK[inherited] > RANK[direct.role])) return { role: inherited, pending: false, gated: false }
    return direct
  }

  // A file's keys, one for each of its space's epochs I hold.
  _deriveFileKeys (doc) {
    const space = this.docs.get(doc.space)
    let added = false
    for (const [epoch, k] of space?.epochs || []) {
      if (doc.epochs.has(epoch)) continue
      const secret = fileSecret(k.secret, doc.docId)
      doc.epochs.set(epoch, { secret, ...epochKeys(secret) })
      added = true
    }
    return added
  }

  // A nested space's keys under its parent's (unless it's limited).
  _collectParentKeys (doc) {
    const log = doc.members
    if (!log.parent || log.limited) return false
    const parent = this.docs.get(log.parent)
    let added = false
    for (let e = 0; e <= log.epoch; e++) {
      if (doc.epochs.has(e)) continue
      const pk = log.parentKeyFor(e)
      const ps = pk && parent?.epochs.get(pk.parentEpoch)?.secret
      const secret = ps && openUnderParent(ps, pk.sealed)
      if (secret?.length === 32) added = this._addEpoch(doc, e, secret) || added
    }
    return added
  }

  // A space changed (its log or its keys): its files and the spaces nested
  // in it follow.
  _spaceChanged (space, seen = new Set()) {
    if (seen.has(space.docId)) return
    seen.add(space.docId)
    for (const doc of this.docs.values()) {
      if (doc.space === space.docId) this._recheck(doc, this._deriveFileKeys(doc))
      else if (!doc.space && doc.members.parent === space.docId) {
        this._recheck(doc, this._collectParentKeys(doc))
        this._followParent(doc)
        this._spaceChanged(doc, seen)
      }
    }
  }
}
