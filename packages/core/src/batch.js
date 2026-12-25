// Several changes sent as one. Dragging a slider changes one value a
// hundred times a second, and each is replaced by the next: a batch keeps
// where each was made (others' changes may have been put beside it) and
// leaves out what it said, if the batch itself has already taken it away.
//
// Whoever gets a batch ends with the same document as if they'd had each
// change by itself: proofs/Batch.lean, `blank_later` and `one_by_one`. (It's
// what Yjs does with what's been deleted once it has it; here it's done
// before sending.)

import * as encoding from 'lib0/encoding'
import * as Y from 'yjs'

export class Batch {
  constructor () { this.updates = [] }
  get size () { return this.updates.length }
  add (update) { this.updates.push(update) }

  // All of them as one, and none are left here.
  take () {
    const { updates } = this
    this.updates = []
    return updates.length === 1 ? updates[0] : blanked(Y.mergeUpdates(updates))
  }
}

// An update without the contents of what it deletes itself.
export function blanked (update) {
  const { structs, ds } = Y.decodeUpdate(update)
  const gone = (id) => ds.clients.get(id.client)?.find((d) => id.clock >= d.clock && id.clock < d.clock + d.len)
  let any = false
  for (const s of structs) {
    if (!(s instanceof Y.Item) || s.content instanceof Y.ContentDeleted || !(s.content instanceof Y.ContentAny || s.content instanceof Y.ContentString)) continue
    // (All of it, not part: a run of letters may be half deleted.)
    const d = gone(s.id)
    if (!d || s.id.clock + s.length > d.clock + d.len) continue
    s.content = new Y.ContentDeleted(s.length)
    any = true
  }
  return any ? encode(structs, ds) : update
}

// As Yjs writes an update (its first format): who, from which number on,
// what they made; then what's deleted.
function encode (structs, ds) {
  const byClient = new Map()
  for (const s of structs) byClient.has(s.id.client) ? byClient.get(s.id.client).push(s) : byClient.set(s.id.client, [s])
  const e = new Y.UpdateEncoderV1()
  const n = (x) => encoding.writeVarUint(e.restEncoder, x)
  n(byClient.size)
  for (const [client, list] of [...byClient].sort((a, b) => b[0] - a[0])) {
    n(list.length)
    e.writeClient(client)
    n(list[0].id.clock)
    for (const s of list) s.write(e, 0)
  }
  n(ds.clients.size)
  for (const [client, ranges] of [...ds.clients].sort((a, b) => b[0] - a[0])) {
    n(client)
    n(ranges.length)
    for (const r of ranges) { n(r.clock); n(r.len) }
  }
  return e.toUint8Array()
}
