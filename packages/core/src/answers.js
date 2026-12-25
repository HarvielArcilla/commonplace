// The key that what respondents send is sealed to (respond.js). Forms and
// queues of requests both work this way.
//
// Each such file has its own key pair. Its public half is in the file, so
// anyone can seal to it; its private half is sealed to each editor
// (keyGrants), so only people who can edit the file can read what came.
// Respondents hold the file's key like everyone else, so they receive each
// other's entries, but can't open them.
//
// Who sent something isn't secret from other members: an entry's key starts
// with their ID, and they're members of the file. What they sent is.
//
//   ydoc.getMap('keyGrants')   _public: the public key (hex X25519);
//                              userId -> the private half, sealed to them

import { $t } from '@commonplace/words'
import { sealTo, openSealed, newEncryptionKeyPair } from './seal.js'
import { RESPONSES } from './respond.js'

export const KEY_GRANTS = 'keyGrants'
export const PUBLIC_KEY = '_public'

// As an editor: gives the key to every editor who doesn't have it yet. The
// owner also makes it if there is none (only the owner, so two people can't
// make different keys at once).
// editors: [{ userId, enc }]. Returns true if anything changed.
export function shareResponseKey (ydoc, identity, editors, { isOwner = false } = {}) {
  const grants = ydoc.getMap(KEY_GRANTS)
  let pair = answerKey(ydoc, identity)
  let changed = false
  ydoc.transact(() => {
    if (!grants.get(PUBLIC_KEY) && isOwner) {
      const fresh = newEncryptionKeyPair()
      grants.set(PUBLIC_KEY, fresh.publicKey.toString('hex'))
      pair = { publicKey: fresh.publicKey, privateKey: fresh.privateKey }
      grants.set(identity.userId, sealTo(identity.encPublic, fresh.privateKey))
      changed = true
    }
    if (!pair) return // someone else made the key; an editor who has it will share it
    for (const e of editors) {
      if (!e.enc || e.userId === PUBLIC_KEY || grants.has(e.userId)) continue
      grants.set(e.userId, sealTo(e.enc, pair.privateKey))
      changed = true
    }
  }, 'local')
  return changed
}

// The key pair, for an editor who's been given it; else null.
export function answerKey (ydoc, identity) {
  const pub = ydoc.getMap(KEY_GRANTS).get(PUBLIC_KEY)
  const grant = ydoc.getMap(KEY_GRANTS).get(identity.userId)
  if (!pub || !grant) return null
  const priv = identity.openSealed(grant)
  return priv ? { publicKey: Buffer.from(pub, 'hex'), privateKey: priv } : null
}

// Something sealed so that the file's editors can read it.
export function sealForEditors (ydoc, body) {
  const pub = ydoc.getMap(KEY_GRANTS).get(PUBLIC_KEY)
  if (!pub) throw new Error($t('This form isn’t ready for responses yet. Its owner needs to open it once.'))
  return sealTo(pub, Buffer.from(JSON.stringify(body)))
}

export function openForEditors (key, box) {
  const plain = typeof box === 'string' ? openSealed(key.privateKey, key.publicKey, box) : null
  if (!plain) return null
  try { return JSON.parse(plain.toString('utf8')) } catch { return null }
}

// Everything that's been sent that this editor can open: [{ id, by, body }].
export function openAnswers (ydoc, identity) {
  const key = answerKey(ydoc, identity)
  if (!key) return null
  const out = []
  for (const [id, value] of ydoc.getMap(RESPONSES)) {
    const by = id.split('.')[0]
    const body = openForEditors(key, value?.box)
    if (body?.by === by) out.push({ id, by, body }) // (else sealed in another person's name)
  }
  return out
}
