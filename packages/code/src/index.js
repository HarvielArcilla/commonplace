// commonCode: code and any other plain text, edited together. A file is one
// Y.Text; its name (the title, with its extension: main.py, notes.txt,
// Dockerfile) says what language it is. Nothing is ever run here: running
// code happens in a terminal on your computer, outside the app.

export const SOURCE = 'source'

// Larger text than this stays an uploaded file (open it to read it).
export const MAX_CODE_BYTES = 8 * 1024 * 1024

// Whether bytes look like text rather than a compiled or binary file: valid
// UTF-8 (or UTF-16 with a byte-order mark), no NUL bytes, and few control
// characters other than tabs and line breaks.
export function looksLikeText (bytes) {
  const b = Buffer.from(bytes)
  if (!b.length) return true
  if ((b[0] === 0xff && b[1] === 0xfe) || (b[0] === 0xfe && b[1] === 0xff)) return true
  const head = b.subarray(0, 64 * 1024)
  let odd = 0
  for (const c of head) {
    if (c === 0) return false
    if (c < 32 && c !== 9 && c !== 10 && c !== 13 && c !== 12 && c !== 27) odd++
  }
  if (odd > head.length / 100) return false
  // (Callers often pass the start of a file: a character may be cut off.)
  try { new TextDecoder('utf-8', { fatal: true }).decode(trimPartial(head)); return true } catch { return false }
}

// (A slice may end partway through a character.)
function trimPartial (b) {
  let end = b.length
  for (let i = 1; i <= 3 && end - i >= 0; i++) {
    const c = b[end - i]
    if ((c & 0xc0) === 0xc0) return b.subarray(0, end - i) // the start of a cut-off character
    if ((c & 0x80) === 0) break
  }
  return b
}

// Text from a file's bytes (UTF-8, or UTF-16 with a byte-order mark).
export function decodeText (bytes) {
  const b = Buffer.from(bytes)
  if (b[0] === 0xff && b[1] === 0xfe) return new TextDecoder('utf-16le').decode(b.subarray(2))
  if (b[0] === 0xfe && b[1] === 0xff) return new TextDecoder('utf-16be').decode(b.subarray(2))
  return new TextDecoder('utf-8').decode(b[0] === 0xef && b[1] === 0xbb && b[2] === 0xbf ? b.subarray(3) : b)
}

export const readSource = (ydoc) => ydoc.getText(SOURCE).toString()

export function setSource (ydoc, text) {
  const t = ydoc.getText(SOURCE)
  ydoc.transact(() => {
    if (t.length) t.delete(0, t.length)
    if (text) t.insert(0, text)
  }, 'local')
}

// The end of a file name that says what it is ("py", "Dockerfile").
export function extensionOf (name) {
  const n = String(name || '').trim()
  const dot = n.lastIndexOf('.')
  return dot > 0 ? n.slice(dot + 1).toLowerCase() : n.toLowerCase()
}

export const codeApp = {
  type: 'code',
  kind: 'code',
  name: 'Code',
  description: 'Code and plain text of any kind, edited together, with highlighting for over a hundred languages. Nothing runs here.',
  schemaVersion: 1,
  exports: ['raw'],
  initContent () {},
  // In an Open folder, the real file, edited from either side.
  disk: { editable: true, text: SOURCE, read: (ydoc) => ydoc.getText(SOURCE).toString() },
  // Which bytes it takes (a new text file in an Open folder), and how.
  accepts: looksLikeText,
  decode: decodeText,
  maxBytes: MAX_CODE_BYTES,
  // A new file holding `text` (imported, or opened from an upload).
  fromText (ydoc, text) { if (text) ydoc.getText(SOURCE).insert(0, text) },
  preview (ydoc) {
    return readSource(ydoc).split('\n').slice(0, 6).join('\n').slice(0, 300)
  },
  words: readSource,
  thumbnail () { return null },
  history: { roots: [{ name: SOURCE, type: 'text' }] }
}

export default codeApp
