// Web pages shown as pages: an .html file (an upload, or a commonCode file)
// served at cppage://<docId>/, its own origin, with rules of its own. Its
// scripts run, but it can't reach the internet, other files' origins, the
// app or your computer, and it can't navigate away (main.js stops that).
// Other files in the same folder are served beside it by name, so a page's
// own style.css, script.js and pictures work.

import { protocol } from 'electron'
import path from 'node:path'
import { SOURCE } from '@commonplace/code'

export const PAGE_SCHEME = 'cppage'
export const PAGE_EXTS = new Set(['html', 'htm', 'xhtml'])
const MAX_BYTES = 25 * 1024 * 1024

const TYPES = {
  html: 'text/html; charset=utf-8', htm: 'text/html; charset=utf-8', xhtml: 'application/xhtml+xml; charset=utf-8',
  css: 'text/css; charset=utf-8', js: 'text/javascript; charset=utf-8', mjs: 'text/javascript; charset=utf-8', json: 'application/json; charset=utf-8',
  svg: 'image/svg+xml', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', avif: 'image/avif', ico: 'image/x-icon',
  woff: 'font/woff', woff2: 'font/woff2', ttf: 'font/ttf', otf: 'font/otf',
  mp3: 'audio/mpeg', wav: 'audio/wav', ogg: 'audio/ogg', mp4: 'video/mp4', webm: 'video/webm',
  txt: 'text/plain; charset=utf-8', csv: 'text/csv; charset=utf-8', xml: 'application/xml; charset=utf-8'
}

// Everything from this page's own origin, nothing from anywhere else.
const RULES = [
  "default-src 'self' data: blob:",
  "script-src 'self' 'unsafe-inline' 'unsafe-eval' data: blob:",
  "style-src 'self' 'unsafe-inline' data:",
  "img-src 'self' data: blob:",
  "font-src 'self' data:",
  "media-src 'self' data: blob:",
  "connect-src 'self' data: blob:",
  "frame-src 'self' data: blob:",
  "worker-src 'self' blob:",
  "form-action 'none'",
  "base-uri 'self'"
].join('; ')

const LINKS = '<script>addEventListener("click",function(e){var a=e.target&&e.target.closest&&e.target.closest("a[href]");if(!a||e.defaultPrevented)return;var u=a.href;if(/^(https?:|mailto:)/i.test(u)){e.preventDefault();parent.postMessage({commonplaceLink:u},"*")}},true)</script>'

export const isPage = (name) => PAGE_EXTS.has(path.extname(String(name || '')).slice(1).toLowerCase())

export function registerPageScheme () {
  protocol.registerSchemesAsPrivileged([{ scheme: PAGE_SCHEME, privileges: { standard: true, secure: true, supportFetchAPI: true } }])
}

export function servePages (drive) {
  protocol.handle(PAGE_SCHEME, (req) => {
    try { return serve(drive(), req) } catch { return new Response('Not here', { status: 404 }) }
  })
}

const nameOf = (file) => file?.upload?.name || file?.title || ''

// A file's bytes: a commonCode file's text as it is now, or an upload.
function bytesOf (drive, file) {
  if (file.kind === 'code') {
    const doc = drive.getDoc(file.docId)
    return doc ? Buffer.from(doc.ydoc.getText(SOURCE).toString(), 'utf8') : null
  }
  if (file.upload?.ready && file.upload.size <= MAX_BYTES) return drive.uploads.read(file.docId, MAX_BYTES)
  return null
}

function serve (drive, req) {
  const url = new URL(req.url)
  const page = drive?.describe(url.hostname)
  if (!page || !isPage(nameOf(page))) return new Response('Not here', { status: 404 })
  const want = decodeURIComponent(url.pathname.replace(/^\/+/, ''))
  let file = page
  if (want && want !== nameOf(page)) {
    // Beside the page: a file in the same folder with that name. (Only
    // there: a page can't reach into other folders.)
    if (want.includes('/')) return new Response('Not here', { status: 404 })
    file = drive.list().find((f) => f.folderId === page.folderId && !f.trashedAt && nameOf(drive.describe(f.docId)) === want)
    file = file && drive.describe(file.docId)
    if (!file) return new Response('Not here', { status: 404 })
  }
  const ext = path.extname(nameOf(file)).slice(1).toLowerCase()
  const type = TYPES[ext]
  if (!type) return new Response('Not shown here', { status: 415 })
  let body = bytesOf(drive, file)
  if (!body) return new Response('Not here yet', { status: 404 })
  // Links out of the page are offered to the window, which asks before
  // opening them in the browser. (Only a convenience: the window blocks
  // the page from leaving whatever it does.)
  if (file === page && ext !== 'xhtml') {
    const html = body.toString('utf8')
    const at = /<head\b[^>]*>/i.exec(html) || /<html\b[^>]*>/i.exec(html) || /<!doctype[^>]*>/i.exec(html)
    const i = at ? at.index + at[0].length : 0
    body = Buffer.from(html.slice(0, i) + LINKS + html.slice(i), 'utf8')
  }
  return new Response(body, { status: 200, headers: { 'Content-Type': type, 'Content-Security-Policy': RULES, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer' } })
}
