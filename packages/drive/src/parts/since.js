// Catching up: what's changed in a file since I last had it open. When a
// file closes, how it is then is kept as a version (core/history.js), and
// what's in it is compared with that the next time, a paragraph, cell or
// shape at a time (each app's `units`).

import { $t } from '@commonplace/words'
import * as Y from 'yjs'
import { diffWordsWithSpace } from 'diff'
import { docFrom, AUTHORS, PEOPLE } from '@commonplace/core'

const MOST = 200
const LONG = 4000 // letters compared word by word

export class SinceLast {
  // A file was closed, or its tab put out of sight.
  sawAll (docId) {
    const e = this.files.get(docId)
    if (!e?.type) return
    const app = this.appsByType.get(e.type)
    if (!app?.units || !app.history) return
    this.checkpoint(docId)
    this._patch(docId, { lastSeenAt: Date.now() })
  }

  // { at, by: [{ name }], changes: [{ key, what: 'added' | 'changed' | 'look' |
  // 'removed', place, index, text, parts }], more }, or null when nobody
  // else has changed anything.
  sinceLast (docId, at = null) {
    const e = this.files.get(docId)
    const doc = this.getDoc(docId)
    const app = this.appsByType.get(e?.type)
    at ||= e?.lastSeenAt
    if (!doc || !app?.units || !at) return null
    const base = this.history.list(docId).filter((v) => v.at <= at).at(-1)
    const past = base && this.history.load(docId, base.id)
    if (!past) return null
    const by = this._whoSince(doc.ydoc, past)
    if (!by.length) return null
    const [was, now] = [docFrom(past), doc.ydoc]
    const [before, after] = [app.units(was), app.units(now)]
    const changes = []
    const place = (ydoc, key, u) => app.placeOf?.(ydoc, key, u) || ''
    for (const [key, u] of after) {
      const w = before.get(key)
      if (w && w.sig === u.sig) continue
      if (!w && !u.text) continue
      const text = short(u.text)
      changes.push({ key, what: !w ? 'added' : w.text === u.text ? 'look' : 'changed', place: place(now, key, u), index: u.index ?? null, text, ...(w && w.text !== u.text ? { parts: compare(w.text, u.text) } : {}) })
    }
    for (const [key, w] of before) if (!after.has(key) && w.text) changes.push({ key, what: 'removed', place: place(was, key, w), index: null, text: short(w.text) })
    was.destroy()
    if (!changes.length) return null
    return { at, by, changes: changes.slice(0, MOST), more: Math.max(0, changes.length - MOST) }
  }

  // The other people who wrote something that isn't in `past`.
  _whoSince (ydoc, past) {
    const authors = ydoc.getMap(AUTHORS)
    const people = ydoc.getMap(PEOPLE)
    const who = new Set()
    for (const s of Y.decodeUpdate(Y.encodeStateAsUpdate(ydoc, Y.encodeStateVectorFromUpdate(past))).structs) {
      const id = authors.get(String(s.id.client))?.userId
      if (id && id !== this.identity.userId) who.add(id)
    }
    return [...who].map((id) => ({ name: people.get(id)?.name || $t('Someone') }))
  }
}

const brief = (s) => { const t = String(s || '').replace(/\s+/g, ' '); return t.length > 300 ? `${t.slice(0, 299)}…` : t }
const short = (s) => brief(s).trim()

// The words taken out and put in, with a little of what's around them.
function compare (a, b) {
  if (a.length > LONG || b.length > LONG) return null
  const parts = diffWordsWithSpace(a, b)
  return parts.map((p, i) => {
    if (p.added || p.removed) return { [p.added ? 'in' : 'out']: brief(p.value) }
    const v = p.value.replace(/\s+/g, ' ')
    if (v.length < 90) return { same: v }
    return { same: i === 0 ? `…${v.slice(-40)}` : i === parts.length - 1 ? `${v.slice(0, 40)}…` : `${v.slice(0, 40)}… …${v.slice(-40)}` }
  })
}
