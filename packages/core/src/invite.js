// Invite links carry a space's root secret and a signed token saying which
// role it grants (and, for a file shared on its own, which file).
//
//   commonplace://join/cp2.<base64url secret>.<base64url token>
//
// One with a password has the same two sealed under it, so the link alone
// says nothing, not even whose file it is:
//
//   commonplace://join/cp3.<base64url salt>.<base64url sealed>
//
// The bare code is accepted too, so people can paste it anywhere.

import { $t } from '@commonplace/words'
import crypto from 'node:crypto'
import { seal, open } from './crypto.js'

const SCHEME = 'commonplace://join/'
export const MIN_INVITE_PASSWORD = 8

// (Slow on purpose: someone with the link can try passwords as fast as
// their computer goes.)
const lock = (password, salt) => crypto.scryptSync(String(password).normalize('NFKC'), Buffer.concat([Buffer.from('commonplace/v1/invite|'), salt]), 32, { N: 1 << 16, r: 8, p: 1, maxmem: 1 << 27 })

export function encodeInvite (secret, token, { password = '' } = {}) {
  const body = Buffer.from(JSON.stringify(token))
  if (!password) return `${SCHEME}cp2.${Buffer.from(secret).toString('base64url')}.${body.toString('base64url')}`
  if (String(password).length < MIN_INVITE_PASSWORD) throw new Error($t('Use a password of at least {MININVITEPASSWORD} characters.', { MININVITEPASSWORD: MIN_INVITE_PASSWORD }))
  const salt = crypto.randomBytes(16)
  return `${SCHEME}cp3.${salt.toString('base64url')}.${seal(lock(password, salt), Buffer.concat([Buffer.from(secret), body])).toString('base64url')}`
}

const checked = (secret, json) => {
  let token = null
  try { token = JSON.parse(json.toString('utf8')) } catch { return null }
  return secret.length === 32 && token && typeof token === 'object' ? { secret, token } : null
}

// Returns { secret, token }, { locked: true } for one whose password is
// missing or wrong, or null.
export function parseInvite (text, password = '') {
  if (typeof text !== 'string') return null
  const m = text.match(/cp2\.([A-Za-z0-9_-]{43})\.([A-Za-z0-9_-]+)/)
  if (m) return checked(Buffer.from(m[1], 'base64url'), Buffer.from(m[2], 'base64url'))
  const p = text.match(/cp3\.([A-Za-z0-9_-]{22})\.([A-Za-z0-9_-]+)/)
  if (!p) return null
  const raw = password ? open(lock(password, Buffer.from(p[1], 'base64url')), Buffer.from(p[2], 'base64url')) : null
  return raw ? checked(raw.subarray(0, 32), raw.subarray(32)) : { locked: true }
}
