// Uploaded files shown in the window, streamed from disk a chunk at a time
// (with seeking, for video and audio), so a 2 GB video or a long PDF opens
// without loading it into memory. Addresses look like
// cpfile://upload/<docId>/<its name> (the name is what viewers show); only kinds a viewer in the window can show are
// served, and nothing that can run code in the window's own page.
// A video or a recording that's still arriving plays meanwhile: what's being
// watched is fetched first.
// cpfile://light/<id> is a lighter copy of a video (light-copies.js).

import { protocol } from 'electron'
import { fileKind } from '@commonplace/drive'
import { VIEWABLE, playsEarly } from './viewable.js'

const SCHEME = 'cpfile'

export const fileUrl = (docId, name, version = '') => `${SCHEME}://upload/${docId}/${encodeURIComponent(name || 'file')}${version ? `?v=${encodeURIComponent(version)}` : ''}`

// Before the app is ready.
export const FILE_SCHEME_DEF = { scheme: SCHEME, privileges: { standard: true, secure: true, stream: true, supportFetchAPI: true, corsEnabled: true } }

// Once it's ready. (drive() gives the Drive running now.)
export function serveFiles (drive, light) {
  protocol.handle(SCHEME, (req) => serve(drive(), light, req))
}

// The window's page is file://, so the viewers (pdf.js reads PDFs in
// ranges) ask across origins.
export const CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'Range', 'Access-Control-Expose-Headers': 'Content-Range, Content-Length, Accept-Ranges' }

export const lightUrl = (id) => `${SCHEME}://light/${id}`

function serve (drive, light, req) {
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS })
  const url = new URL(req.url)
  const id = url.pathname.split('/')[1]
  if (url.hostname === 'light') return /^[0-9a-f]{40}$/.test(id) ? send(req, 'video/mp4', (start, end) => light.range(id, start, end)) : new Response('Not here', { status: 404 })
  const st = url.hostname === 'upload' && drive?.describe(id)?.upload
  const { ext } = fileKind(st?.name || '')
  const early = st && !st.ready && !st.hold && playsEarly(ext)
  if (!st?.ready && !early) return new Response('Not here', { status: 404 })
  const type = VIEWABLE[ext]
  if (!type) return new Response('Not shown here', { status: 415 })
  // An SVG opened on its own can't run scripts or load anything.
  return send(req, type, (start, end) => (early ? drive.uploads.stream(id, start, end) : drive.uploads.range(id, start, end)), ext === 'svg' ? { 'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; img-src data:" } : {})
}

// The part of it that was asked for. range(from, to): { size, start, end,
// length, chunks(), stop() }.
export function send (req, type, range, more = {}) {
  const m = /^bytes=(\d*)-(\d*)$/.exec(req.headers.get('range') || '')
  let start = 0
  let end = Infinity
  if (m) {
    if (m[1] === '' && m[2] !== '') { start = Math.max(0, (range(0, 0)?.size || 0) - Number(m[2])); end = Infinity } // the last N bytes
    else { start = Number(m[1] || 0); end = m[2] === '' ? Infinity : Number(m[2]) }
  }
  const r = range(start, end)
  if (!r) return new Response('Not here', { status: 404 })
  if (m && r.start >= r.size) return new Response('', { status: 416, headers: { 'Content-Range': `bytes */${r.size}` } })
  const headers = {
    ...CORS,
    'Content-Type': type,
    'Content-Length': String(r.length),
    'Accept-Ranges': 'bytes',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    ...more,
    ...(m ? { 'Content-Range': `bytes ${r.start}-${r.end}/${r.size}` } : {})
  }
  const pieces = r.chunks()
  const body = new ReadableStream({
    async pull (to) {
      const { value, done } = await pieces.next()
      if (done) to.close(); else to.enqueue(value)
    },
    cancel () { r.stop?.(); return pieces.return() }
  })
  return new Response(body, { status: m ? 206 : 200, headers })
}
