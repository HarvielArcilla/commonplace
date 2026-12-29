// What an organization can ask beyond who has what (orgs.js):
//
//   signing in   people show, every so many days, that they still have the
//                company's account (company.js). Someone who can't any more
//                loses its folders on the admins' computers, as if their
//                groups had been taken away, and gets them back by signing in.
//   records      who opened which of its files. Each person's app tells the
//                admins' (nobody else), and each admin's computer keeps what
//                reaches it. People can see that this is on.
//   keeping      files taken out of its folders stay on admins' computers for
//                a while, and can be put back.
//
// In the organization's document: `signin` "company" -> what cleanCompany
// gives (decided like the rest), and `proved` userId -> { email, at }, noted
// by admins' computers.
//
// Little messages (engine.signal) in the organization, person to admin:
//   { proof: note }        the note from signing in
//   { opened: [{ n, id, title, at }] }   answered with { gotOpened: n }

import { $t } from '@commonplace/words'
import path from 'node:path'
import { Company, cleanCompany, nonceFor } from '../company.js'
import { choices } from '../choices.js'
import { isOwnerRole, isDocId } from '@commonplace/core'

const DAY = 864e5
const GRACE = 3 * DAY // after a sign-in runs out, before folders go
const FIRST = 7 * DAY // to sign in the first time, once it's asked for
const SETTLE = 3600e3 // an admin's computer that's just come on waits to hear from people
const MOST_WAITING = 5000
const MOST_KEPT = 50000
const A_YEAR = 366 * DAY
const PROOFS = 'orgProofs' // in my index: org -> { note, email, at }
const str = (v, n) => String(v ?? '').slice(0, n)

export class OrgCare {
  _watchOrgCare () {
    this.company = new Company()
    this._since = Date.now()
    this._openings = null
    this._openTimer = null
    this.engine.on('signal', (orgId, from, data) => {
      if (this.files.get(orgId)?.type !== 'org' || !data || typeof data !== 'object') return
      if (typeof data.proof === 'string') this._heardProof(orgId, from, data.proof).catch(() => {})
      if (Array.isArray(data.opened)) this._heardOpened(orgId, from, data.opened)
      if (Number.isFinite(data.gotOpened)) this._gotOpened(orgId, from, data.gotOpened)
    })
    this.engine.on('status', (s) => { if (this.files.get(s?.docId)?.type === 'org') { this._sendProof(s.docId); this._sendOpened(s.docId) } })
    this._careTimer = setInterval(() => { for (const e of this._orgEntries()) if (this.orgCompany(e.docId)) this._tendSoon(e.docId); this._dropHeld() }, 3600e3)
    this._careTimer.unref?.()
  }

  _stopOrgCare () { clearInterval(this._careTimer); clearTimeout(this._openTimer); if (this._openings?.dirty) this._keepOpenings() }

  _isAdmin (orgId, userId = this.identity.userId) { return Boolean(this.engine.membership(orgId)?.owns(userId)) }
  _adminsOnline (orgId) { return [...new Set((this.engine.status(orgId)?.peers || []).map((p) => p.userId).filter((u) => u !== this.identity.userId && this._isAdmin(orgId, u)))] }

  // ---- signing in with the company's account ---------------------------------------------

  // { issuer, client, secret, domain, days, since }, or null.
  orgCompany (orgId) {
    const doc = this.engine.getDoc(orgId)
    const c = doc && choices(doc.ydoc.getMap('signin')).get('company')
    try { return c ? { ...cleanCompany(c.v), since: c.at } : null } catch { return null }
  }

  // Checks that the service is there before anyone's asked to use it.
  async setOrgCompany (orgId, v) {
    const clean = v && cleanCompany(v)
    if (clean) await this.company.about(clean.issuer)
    this._run(orgId, (set) => set('signin', 'company', clean || null))
  }

  // How someone stands: { asked, ok, due (when they must have, or again), email }.
  orgSignedIn (orgId, userId = this.identity.userId, now = Date.now()) {
    const company = this.orgCompany(orgId)
    if (!company) return { asked: false, ok: true, due: null, email: '' }
    const p = this.engine.getDoc(orgId).ydoc.getMap('proved').get(userId)
    const own = userId === this.identity.userId ? this.index.getMap(PROOFS).get(orgId) : null
    const best = [p, own].filter((x) => Number.isFinite(x?.at) && x.at < now + DAY).sort((a, b) => b.at - a.at)[0]
    // (Set anew, for another service or with other terms: a while to sign in again.)
    const due = Math.max(best ? best.at + company.days * DAY : 0, company.since + FIRST)
    return { asked: true, ok: due > now, signed: Boolean(best && best.at + company.days * DAY > now), due, email: str(best?.email, 200) }
  }

  // What's needed to ask, and the word to have put in the note.
  async orgSignInPage (orgId) {
    const company = this.orgCompany(orgId)
    if (!company) throw new Error($t('This organization doesn’t ask for a company sign-in.'))
    return { ...company, ...await this.company.about(company.issuer), nonce: nonceFor(orgId, this.identity.userId) }
  }

  // My note: checked here first, so that what's wrong is said to me.
  async proveIn (orgId, note) {
    const { email, at } = await this.company.check(note, { company: this.orgCompany(orgId), orgId, userId: this.identity.userId })
    this.index.getMap(PROOFS).set(orgId, { note, email, at })
    if (this._isAdmin(orgId)) this._noteProof(orgId, this.identity.userId, { email, at })
    this._sendProof(orgId)
    this._changed()
    return { email }
  }

  // (Until an admin's computer has it down.)
  _sendProof (orgId) {
    const mine = this.index.getMap(PROOFS).get(orgId)
    const doc = mine && this.orgCompany(orgId) && this.engine.getDoc(orgId)
    if (!doc || doc.ydoc.getMap('proved').get(this.identity.userId)?.at >= mine.at) return
    this._proofSent ||= new Map()
    for (const userId of this._adminsOnline(orgId)) {
      const key = `${orgId} ${userId} ${mine.at}`
      if (Date.now() - (this._proofSent.get(key) || 0) < 30e3) continue
      this._proofSent.set(key, Date.now())
      this.engine.signal(orgId, { proof: mine.note }, { userId })
    }
  }

  async _heardProof (orgId, from, note) {
    const company = this._isAdmin(orgId) && this.orgCompany(orgId)
    if (!company || !this.engine.membership(orgId).member(from.userId)) return
    const proof = await this.company.check(note, { company, orgId, userId: from.userId })
    if (this.files.has(orgId) && this._isAdmin(orgId)) this._noteProof(orgId, from.userId, proof)
  }

  _noteProof (orgId, userId, { email, at }) {
    const { ydoc } = this.engine.getDoc(orgId)
    const map = ydoc.getMap('proved')
    if (map.get(userId)?.at >= at) return
    ydoc.transact(() => map.set(userId, { email, at }), 'local')
    this._tendSoon(orgId)
    this._changed()
  }

  // Whether someone should have the organization's folders now. Admins always
  // do, or nobody could put things right.
  _staysIn (orgId, userId, admins, now = Date.now()) {
    if (admins.has(userId) || !this.orgCompany(orgId)) return true
    if (now - this._since < SETTLE) return true
    return this.orgSignedIn(orgId, userId, now).due + GRACE > now
  }

  // ---- who opened what -----------------------------------------------------------------------

  _openFile () { return path.join(this.dataDir, 'org-opened.json') }
  _openingsOf () {
    if (!this._openings) {
      let saved = {}
      try { saved = JSON.parse(this.store.readBeside(this._openFile()).toString('utf8')) } catch {}
      // waiting: mine, until every admin has them. kept: what I've been told, as an admin.
      this._openings = { n: Number(saved.n) || 0, waiting: Array.isArray(saved.waiting) ? saved.waiting : [], got: saved.got && typeof saved.got === 'object' ? saved.got : {}, kept: Array.isArray(saved.kept) ? saved.kept : [], dirty: false }
    }
    return this._openings
  }

  _openingsSoon () {
    this._openings.dirty = true
    this._openTimer ||= setTimeout(() => { this._openTimer = null; this._keepOpenings() }, 3000)
    this._openTimer.unref?.()
  }

  _keepOpenings () {
    const { dirty: _d, ...all } = this._openings
    this._openings.dirty = false
    const old = Date.now() - A_YEAR
    all.kept = this._openings.kept = all.kept.filter((x) => x.at > old).slice(-MOST_KEPT)
    this.store.writeBeside(this._openFile(), Buffer.from(JSON.stringify(all)))
  }

  // I opened a file (index.js, markOpened).
  _noteOpened (docId) {
    const orgId = this.orgOf(docId)
    if (!orgId || !this.orgRules(orgId).records) return
    const all = this._openingsOf()
    const now = Date.now()
    // (Going back and forth between tabs is one opening.)
    if (all.waiting.concat(all.kept.slice(-50)).some((x) => x.org === orgId && x.id === docId && (!x.by || x.by === this.identity.userId) && now - x.at < 60e3)) return
    const it = { n: ++all.n, org: orgId, id: docId, title: str(this.files.get(docId)?.title, 200), at: now }
    if (this._isAdmin(orgId)) all.kept.push({ ...it, by: this.identity.userId })
    all.waiting = [...all.waiting, it].slice(-MOST_WAITING)
    this._openingsSoon()
    this._sendOpened(orgId)
  }

  _sendOpened (orgId) {
    const all = this._openings || (this.orgRules(orgId)?.records ? this._openingsOf() : null)
    if (!all?.waiting.length) return
    const admins = this.engine.membership(orgId)?.detailed().filter((m) => isOwnerRole(m.role) && m.userId !== this.identity.userId).map((m) => m.userId) || []
    const got = (u) => Number(all.got[`${orgId}/${u}`]) || 0
    // Done with once every admin has it.
    const least = Math.min(Infinity, ...admins.map(got))
    const before = all.waiting.length
    all.waiting = all.waiting.filter((x) => x.org !== orgId || (x.n > least && x.at > Date.now() - 90 * DAY))
    if (all.waiting.length !== before) this._openingsSoon()
    for (const u of this._adminsOnline(orgId)) {
      const list = all.waiting.filter((x) => x.org === orgId && x.n > got(u)).slice(0, 100)
      if (list.length) this.engine.signal(orgId, { opened: list.map(({ n, id, title, at }) => ({ n, id, title, at })) }, { userId: u })
    }
  }

  _heardOpened (orgId, from, list) {
    if (!this._isAdmin(orgId) || !this.orgRules(orgId).records || !this.engine.membership(orgId).member(from.userId)) return
    const all = this._openingsOf()
    const now = Date.now()
    const had = new Set(all.kept.filter((x) => x.org === orgId && x.by === from.userId).map((x) => `${x.n} ${x.at}`))
    let last = 0
    for (const x of list.slice(0, 200)) {
      if (!x || !Number.isSafeInteger(x.n) || !isDocId(x.id) || !(x.at > now - A_YEAR && x.at < now + 5 * 60e3)) continue
      last = Math.max(last, x.n)
      if (!had.has(`${x.n} ${x.at}`)) all.kept.push({ n: x.n, org: orgId, id: x.id, title: str(x.title, 200), at: x.at, by: from.userId })
    }
    if (!last) return
    this._openingsSoon()
    this.engine.signal(orgId, { gotOpened: last }, { userId: from.userId, deviceId: from.deviceId })
  }

  _gotOpened (orgId, from, n) {
    if (!this._isAdmin(orgId, from.userId)) return
    const all = this._openingsOf()
    const key = `${orgId}/${from.userId}`
    if (!(n > (all.got[key] || 0)) || n > all.n) return
    all.got[key] = n
    this._openingsSoon()
    this._sendOpened(orgId)
  }

  // Newest first: [{ at, by, byName, id, title }].
  orgOpened (orgId) {
    if (!this._isAdmin(orgId)) throw new Error($t('Only the organization’s admins can see this.'))
    return this._openingsOf().kept.filter((x) => x.org === orgId).sort((a, b) => b.at - a.at).map((x) => ({ at: x.at, by: x.by, byName: x.by === this.identity.userId ? this.identity.name : this._nameIn(orgId, x.by), id: x.id, title: x.title }))
  }

  // ---- files taken out of its folders --------------------------------------------------------------

  // A file its folder doesn't list any more (shared-folders.js). Returns
  // whether it's being kept.
  _holdForOrg (entry) {
    if (entry.keptFor) return !entry.keptFor.over
    const orgId = this.orgOf(entry.space)
    if (!orgId || !this._isAdmin(orgId) || !this.orgRules(orgId).keepDays) return false
    this._patch(entry.docId, { keptFor: { org: orgId, folder: entry.space, at: Date.now() } })
    return true
  }

  _heldUntil (e) { const days = this.engine.getDoc(e.keptFor.org) ? this.orgRules(e.keptFor.org).keepDays : 0; return e.keptFor.at + days * DAY }

  // Its time is up: gone, unless it's one I opened or worked on (that stays
  // in my Drive, as it would have).
  _dropHeld (now = Date.now()) {
    for (const e of [...this.files.values()]) {
      if (!e.keptFor || e.keptFor.over || this._heldUntil(e) > now) continue
      if (e.lastOpenedAt || e.contributed) this._patch(e.docId, { keptFor: { ...e.keptFor, over: true } })
      else { this._patch(e.docId, { keptFor: null }); this.remove(e.docId, { dismiss: false }).catch((err) => this.emit('error', err)) }
    }
  }

  orgHeld (orgId) {
    return [...this.files.values()].filter((e) => e.keptFor?.org === orgId && !e.keptFor.over).map((e) => ({ id: e.docId, title: e.title || $t('Untitled'), folder: this.files.get(e.keptFor.folder)?.title || '', at: e.keptFor.at, until: this._heldUntil(e) })).sort((a, b) => b.at - a.at)
  }

  // Back where it was, for everyone who has that folder.
  putBackHeld (orgId, docId) {
    const e = this.files.get(docId)
    if (e?.keptFor?.org !== orgId) throw new Error($t('This file is no longer kept.'))
    if (!this.shared.isFolder(e.keptFor.folder)) throw new Error($t('The folder it was in is gone.'))
    this.shared.listAgain(e.keptFor.folder, docId)
    this._patch(docId, { keptFor: null })
    this._changed()
  }
}

// What the organization's page shows of all this.
export const careOf = (drive, orgId) => ({
  signIn: drive.orgSignedIn(orgId),
  company: (() => { const c = drive.orgCompany(orgId); return c && { issuer: c.issuer, client: c.client, domain: c.domain, days: c.days, hasSecret: Boolean(c.secret) } })(),
  held: drive._isAdmin(orgId) ? drive.orgHeld(orgId) : []
})
