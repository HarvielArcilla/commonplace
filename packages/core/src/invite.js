// Invite links carry a space's root secret and a signed token saying which
// role it grants (and, for a file shared on its own, which file).
//
//   commonplace://join/cp2.<base64url secret>.<base64url token>
//
// The bare code is accepted too, so people can paste it anywhere.

const SCHEME = 'commonplace://join/'

export function encodeInvite (secret, token) {
  const s = Buffer.from(secret).toString('base64url')
  return `${SCHEME}cp2.${s}.${Buffer.from(JSON.stringify(token)).toString('base64url')}`
}

// Returns { secret, token } or null.
export function parseInvite (text) {
  if (typeof text !== 'string') return null
  const t = text.trim()
  const m = t.match(/cp2\.([A-Za-z0-9_-]{43})\.([A-Za-z0-9_-]+)/)
  if (!m) return null
  const secret = Buffer.from(m[1], 'base64url')
  let token = null
  try { token = JSON.parse(Buffer.from(m[2], 'base64url').toString('utf8')) } catch { return null }
  return secret.length === 32 && token && typeof token === 'object' ? { secret, token } : null
}
