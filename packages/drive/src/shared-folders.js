// Shared folders are spaces (docs/MODEL.md). A shared folder is a document
// (type 'folder') whose membership log says who's in it, and whose `items`
// map is its catalog: what's in it.
//
//   - A file in a shared folder belongs to the folder's space: it has no log
//     of its own, and its keys come from the folder's. Everyone in the
//     folder has it, with their role in the folder; leaving the folder moves
//     it to a new key, so they stop getting it. Nobody has to add anyone to
//     each file.
//   - Putting a file in moves it into the space: it keeps its id and
//     content, and its full state goes out under the folder's key. Taking
//     it out moves it into the My Drive of whoever took it out.
//   - Files belong to the folder, not to who added them: they stay when
//     that person leaves. The catalog says who added each one.
//   - A shared folder made inside another is nested in it: the outer
//     folder's people are in it too, unless it's limited.
//   - A team drive (docs/TEAM-DRIVES.md) is a shared folder owned by a
//     server, marked `meta.drive = { host }`.
//
// For the person receiving, what arrives is bounded like everything else:
// at most MAX_ITEMS items per folder, the size guard on each document, and
// the download rules for uploaded files (drive/files.js). A file you never
// opened that leaves the folder leaves your Drive too.

import { deriveDocKeys, canEdit, META, isHex64, isDocId } from '@commonplace/core'

export const ITEMS = 'items'
export const MAX_ITEMS = 1000

export const folderApp = {
  type: 'folder',
  kind: 'folder',
  name: 'Shared folder',
  description: 'A folder everyone in it can see.',
  hidden: true, // made from the Drive, not opened like a file
  schemaVersion: 2,
  exports: [],
  initContent () {},
  preview (ydoc) {
    const n = folderItems(ydoc).size
    return n === 1 ? '1 item' : `${n} items`
  },
  thumbnail () { return null },
  history: { roots: [{ name: ITEMS, type: 'map' }] }
}

const str = (v, max) => (typeof v === 'string' ? v.slice(0, max) : null)

// What a folder holds, checked. Files are listed by id; a shared folder
// nested in it also carries its root secret, which must really be its own.
export function folderItems (ydoc) {
  const out = new Map()
  for (const [id, it] of ydoc.getMap(ITEMS).entries()) {
    if (out.size >= MAX_ITEMS) break
    if (!isDocId(id) || !it || typeof it !== 'object') continue
    let secret = null
    if (it.type === 'folder') {
      try { secret = Buffer.from(String(it.secret), 'base64') } catch { continue }
      if (secret.length !== 32 || deriveDocKeys(secret).docId !== id) continue
    }
    out.set(id, {
      type: str(it.type, 40),
      title: str(it.title, 200),
      secret: secret ? it.secret : null,
      by: typeof it.by === 'string' && isHex64(it.by) ? it.by : null,
      byName: str(it.byName, 40),
      at: Number(it.at) || 0
    })
  }
  return out
}

export class SharedFolders {
  constructor (drive) {
    this.drive = drive
    this.timer = null
  }

  get engine () { return this.drive.engine }
  get me () { return this.drive.identity.userId }

  isFolder (docId) { return this.drive.files.get(docId)?.type === 'folder' }

  folders () { return [...this.drive.files.values()].filter((e) => e.type === 'folder') }

  items (folderId) {
    const doc = this.engine.getDoc(folderId)
    return doc ? folderItems(doc.ydoc) : new Map()
  }

  roleIn (folderId) { return this.engine.access(folderId)?.role || null }

  // The space a file or shared folder is in: a file's space, or the folder
  // a shared folder is nested in. (null: a file with a log of its own, or a
  // folder at the top.)
  spaceOf (docId) {
    const entry = this.drive.files.get(docId)
    if (entry?.space) return entry.space
    return entry?.type === 'folder' ? this.engine.getDoc(docId)?.members.parent || null : null
  }

  // The team drive a file or folder is in (or is), or null.
  driveOf (docId) {
    const seen = new Set()
    for (let id = docId; id && !seen.has(id); id = this.spaceOf(id)) {
      seen.add(id)
      if (this.isFolder(id) && this.driveInfo(id)) return id
    }
    return null
  }

  // { host } for a team drive's catalog, else null.
  driveInfo (folderId) {
    const d = this.engine.getDoc(folderId)?.ydoc.getMap(META).get('drive')
    return d && !d.id && isHex64(String(d.host)) ? { host: d.host } : null
  }

  // Where a file shows: the shared folder whose space it's in, else the
  // folder of mine I put it in.
  placeOf (docId) {
    const entry = this.drive.files.get(docId)
    const space = this.spaceOf(docId)
    if (space && this.isFolder(space)) return space
    const own = entry?.folderId
    return own && (this.drive.folders.has(own) || this.isFolder(own)) && own !== docId ? own : null
  }

  // In a shared folder for me only: someone else's file I put there.
  localOnly (docId) {
    const entry = this.drive.files.get(docId)
    return Boolean(entry && !entry.space && entry.type !== 'folder' && this.isFolder(entry.folderId))
  }

  // ---- changing what's in a folder ---------------------------------------------

  // Moves a file into a shared folder's space. Returns { localOnly, message }
  // when it can only be there for me (someone else's file).
  add (folderId, docId) {
    const fdoc = this.engine.getDoc(folderId)
    const entry = this.drive.files.get(docId)
    if (!fdoc || !entry) throw new Error('No such file.')
    if (folderId === docId || this._within(docId, folderId)) throw new Error('A folder can’t go inside itself.')
    if (!canEdit(this.roleIn(folderId))) throw new Error('You can only view this folder, so you can’t add to it.')
    if (entry.type === 'folder') throw new Error('A shared folder can’t move into another one. Make a new folder inside it instead.')
    if (!fdoc.members.exists) throw new Error('This folder hasn’t finished arriving. Try again in a moment.')
    if (fdoc.ydoc.getMap(ITEMS).size >= MAX_ITEMS) throw new Error(`A shared folder holds up to ${MAX_ITEMS} items.`)
    if (entry.space) {
      if (!canEdit(this.engine.access(docId)?.role)) throw new Error('You can only view this file, so you can’t move it.')
    } else {
      const owner = this.engine.access(docId)?.owner || entry.owner?.userId
      if (owner !== this.me) return { localOnly: true, message: `Only ${entry.owner?.name || 'its owner'} can share this file, so it’s in this folder for you only.` }
      const left = this.engine.membersDetailed(docId).filter((m) => m.userId !== this.me && !this.engine.spaces.roleOf(folderId, m.userId))
      if (left.length) throw new Error(`${left.length === 1 ? 'Someone who has this file isn’t' : `${left.length} people who have this file aren’t`} in this folder. Add them to the folder first, or stop sharing the file with them.`)
    }
    const from = entry.space
    this.drive._moveToSpace(docId, folderId)
    fdoc.ydoc.transact(() => fdoc.ydoc.getMap(ITEMS).set(docId, { type: entry.type, title: entry.title, by: this.me, byName: this.drive.identity.name, at: Date.now() }), 'local')
    if (from && from !== folderId) this._unlist(from, docId)
    return {}
  }

  // Takes a file out of a shared folder, into my Drive.
  takeOut (docId) {
    const entry = this.drive.files.get(docId)
    const from = entry?.space
    if (!from || !this.isFolder(from)) return
    if (!canEdit(this.roleIn(from)) || !canEdit(this.engine.access(docId)?.role)) throw new Error('You can only view this folder, so you can’t take things out of it.')
    this.drive._moveToSpace(docId, this.drive.indexId)
    this._unlist(from, docId)
  }

  _unlist (folderId, docId) {
    const fdoc = this.engine.getDoc(folderId)
    if (fdoc?.ydoc.getMap(ITEMS).has(docId)) fdoc.ydoc.transact(() => fdoc.ydoc.getMap(ITEMS).delete(docId), 'local')
  }

  // Lists a shared folder made inside another, so the outer folder's people
  // find it.
  listFolder (parentId, folderId) {
    const fdoc = this.engine.getDoc(parentId)
    const entry = this.drive.files.get(folderId)
    if (!fdoc || !entry) return
    fdoc.ydoc.transact(() => fdoc.ydoc.getMap(ITEMS).set(folderId, { type: 'folder', title: entry.title, secret: entry.secret, by: this.me, byName: this.drive.identity.name, at: Date.now() }), 'local')
  }

  // Is `target` this folder, or nested somewhere inside it?
  _within (folderId, target) {
    const seen = new Set()
    for (let id = target; id && !seen.has(id); id = this.spaceOf(id)) {
      if (id === folderId) return true
      seen.add(id)
    }
    return false
  }

  // ---- keeping my Drive in step with the folders I'm in --------------------------

  soon () {
    if (this.timer) return
    this.timer = setTimeout(() => { this.timer = null; this.reconcile() }, 300)
    this.timer.unref?.()
  }

  destroy () { clearTimeout(this.timer) }

  reconcile () {
    this._joinNew()
    this._dropGone()
    this.drive._changed()
  }

  // What my folders list that I don't have yet.
  _joinNew () {
    for (const f of this.folders()) {
      if (!this.roleIn(f.docId)) continue
      for (const [id, it] of this.items(f.docId)) {
        if (id === this.drive.indexId || this.drive.dismissed.has(id)) continue
        const have = this.drive.files.get(id)
        // Someone moved a file I have from another folder into this one.
        if (have) { if (have.space && have.space !== f.docId && it.type !== 'folder') this.drive._moveToSpace(id, f.docId); continue }
        this.drive._joinFromFolder(id, it, f.docId)
      }
    }
  }

  // Files whose folder no longer lists them, or that I'm no longer in, and
  // that I never opened or changed: they leave my Drive too.
  _dropGone () {
    for (const entry of [...this.drive.files.values()]) {
      const space = entry.space
      if (!space || space === this.drive.indexId) continue
      const listed = this.isFolder(space) && this.roleIn(space) && this.items(space).has(entry.docId)
      if (listed || entry.lastOpenedAt || entry.contributed || this.drive.keepEverything) continue
      this.drive.remove(entry.docId, { dismiss: false })
    }
  }
}
