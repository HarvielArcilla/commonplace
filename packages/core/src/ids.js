// The two shapes of identifier used everywhere, checked one way (and which
// of two versions is newer).
//
//   hex64: a user ID (an Ed25519 public key), a computer's ID, an
//          encryption public key, a SHA-256 hash (chunk names)
//   docId: a document's public ID (16 bytes derived from its secret)
//
// No imports, so apps and the renderer can use it too.

export const isHex64 = (v) => typeof v === 'string' && /^[0-9a-f]{64}$/.test(v)
export const isDocId = (v) => typeof v === 'string' && /^[0-9a-f]{32}$/.test(v)

// Whether version a ('0.6.0') comes after b.
export function newerVersion (a, b) {
  const [x, y] = [a, b].map((v) => String(v || '').split('.').map((n) => parseInt(n, 10) || 0))
  for (let i = 0; i < 3; i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0)
  return false
}
