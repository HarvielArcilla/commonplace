// The two shapes of identifier used everywhere, checked one way (and which
// of two versions is newer).
//
//   hex64: a user ID (an Ed25519 public key), a computer's ID, an
//          encryption public key, a SHA-256 hash (chunk names)
//   docId: a document's public ID (16 bytes derived from its secret)
//
// And newId: a name for anything inside a file (a row, a shape, a task).
//
// No imports, so apps and the renderer can use it too.

export const isHex64 = (v) => typeof v === 'string' && /^[0-9a-f]{64}$/.test(v)
export const isDocId = (v) => typeof v === 'string' && /^[0-9a-f]{32}$/.test(v)

// Ten letters and numbers, picked at random. Two computers that have never
// met make them for the same file, and one name for two things would merge
// them into one: with a million in a file, that's one chance in 7,000.
export function newId () {
  let id = ''
  for (const n of globalThis.crypto.getRandomValues(new Uint32Array(10))) id += LETTERS[n % 36]
  return id
}
const LETTERS = '0123456789abcdefghijklmnopqrstuvwxyz'

// Whether version a ('0.6.0') comes after b.
export function newerVersion (a, b) {
  const [x, y] = [a, b].map((v) => String(v || '').split('.').map((n) => parseInt(n, 10) || 0))
  for (let i = 0; i < 3; i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0)
  return false
}
