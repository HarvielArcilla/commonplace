// Web pages shown as pages: an .html file (an upload, or a commonCode file)
// served at cppage://<docId>/, with rules of its own. Its scripts run, but
// it can't reach the internet, other files, the app or your computer, and it
// can't navigate away (main.js stops that), or make connections for calls,
// which rules don't cover (preload.cjs). The window shows it in a sandbox
// that has no origin, so even an empty frame inside it is a stranger to it:
// otherwise that would be a way round. What it keeps in localStorage is kept
// for it here, a file for each page.
// Other files in the same folder are served beside it by name, so a page's
// own style.css, script.js and pictures work.

import { protocol } from 'electron'
import fs from 'node:fs'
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

// Storage for a page with no origin to have any: what it kept last time, and
// a word to the window when it changes (renderer/page-frame.js).
const MOST_KEPT = 1024 * 1024
const storage = (kept) => `<script>(()=>{const make=(data,tell)=>{const t={};const api={getItem:k=>Object.hasOwn(data,k)?data[k]:null,setItem:(k,v)=>{data[String(k)]=String(v);tell()},removeItem:k=>{delete data[k];tell()},clear:()=>{for(const k in data)delete data[k];tell()},key:i=>Object.keys(data)[i]??null};return new Proxy(t,{get:(_,k)=>k==='length'?Object.keys(data).length:Object.hasOwn(api,k)?api[k]:Object.hasOwn(data,k)?data[k]:undefined,set:(_,k,v)=>(api.setItem(k,v),true),deleteProperty:(_,k)=>(api.removeItem(k),true),has:(_,k)=>Object.hasOwn(data,k)||k in api,ownKeys:()=>Object.keys(data),getOwnPropertyDescriptor:(_,k)=>Object.hasOwn(data,k)?{value:data[k],writable:true,enumerable:true,configurable:true}:undefined})};let timer=0;const kept=${kept};const tell=()=>{clearTimeout(timer);timer=setTimeout(()=>parent.postMessage({commonplaceKeep:kept},'*'),200)};Object.defineProperty(window,'localStorage',{value:make(kept,tell)});Object.defineProperty(window,'sessionStorage',{value:make({},()=>{})})})()</script>`
let keepIn = null
const keptFile = (id) => (/^[a-z0-9]{8,80}$/i.test(id) ? path.join(keepIn, `${id}.json`) : null)
function keptOf (id) {
  try {
    const data = JSON.parse(fs.readFileSync(keptFile(id), 'utf8'))
    // (Inside a <script>: nothing in it may end it.)
    return JSON.stringify(Object.fromEntries(Object.entries(data).filter(([, v]) => typeof v === 'string'))).replace(/</g, '\\u003c').replace(/[\u2028\u2029]/g, '')
  } catch { return '{}' }
}
export function keepForPage (id, data) {
  const file = keptFile(String(id))
  const text = JSON.stringify(Object.fromEntries(Object.entries(data && typeof data === 'object' ? data : {}).filter(([, v]) => typeof v === 'string')))
  if (!file || text.length > MOST_KEPT) return false
  fs.mkdirSync(keepIn, { recursive: true })
  fs.writeFileSync(file, text)
  return true
}

const LINKS = '<script>addEventListener("click",function(e){var a=e.target&&e.target.closest&&e.target.closest("a[href]");if(!a||e.defaultPrevented)return;var u=a.href;if(/^(https?:|mailto:)/i.test(u)){e.preventDefault();parent.postMessage({commonplaceLink:u},"*")}},true)</script>'

export const isPage = (name) => PAGE_EXTS.has(path.extname(String(name || '')).slice(1).toLowerCase())

export const PAGE_SCHEME_DEF = { scheme: PAGE_SCHEME, privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true } }

// drive() and local() give the Drive and the files open from this
// computer (local-docs.js) running now.
export function servePages (drive, local, dir) {
  keepIn = dir
  protocol.handle(PAGE_SCHEME, (req) => {
    try {
      const host = new URL(req.url).hostname
      return host.startsWith('l') ? serveLocal(local(), req) : serve(drive(), req)
    } catch { return new Response('Not here', { status: 404 }) }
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
  if (file === page && ext !== 'xhtml') body = withLinks(body, url.hostname)
  return respond(body, type)
}

// A page on this computer: the page (as its open document says, if it's
// being edited), or a file beside it in its folder.
function serveLocal (local, req) {
  const url = new URL(req.url)
  const page = local?.pageFile(url.hostname)
  if (!page) return new Response('Not here', { status: 404 })
  const want = decodeURIComponent(url.pathname.replace(/^\/+/, ''))
  const name = path.posix.basename(page.rel)
  if (!want || want === name) {
    const ext = path.extname(name).slice(1).toLowerCase()
    const body = local.pageText(url.hostname)
    return body ? respond(ext === 'xhtml' ? body : withLinks(body, url.hostname), TYPES[ext]) : new Response('Not here', { status: 404 })
  }
  if (want.includes('/')) return new Response('Not here', { status: 404 })
  const type = TYPES[path.extname(want).slice(1).toLowerCase()]
  if (!type) return new Response('Not shown here', { status: 415 })
  const dir = path.posix.dirname(page.rel)
  const { bytes } = local.folders.read(page.rootId, dir === '.' ? want : `${dir}/${want}`, MAX_BYTES)
  return respond(bytes, type)
}

// Links out of the page are offered to the window, which asks before
// opening them in the browser. (Only a convenience: the window blocks the
// page from leaving whatever it does.)
function withLinks (body, id) {
  const html = body.toString('utf8')
  const at = /<head\b[^>]*>/i.exec(html) || /<html\b[^>]*>/i.exec(html) || /<!doctype[^>]*>/i.exec(html)
  const i = at ? at.index + at[0].length : 0
  return Buffer.from(html.slice(0, i) + storage(keptOf(id)) + LINKS + html.slice(i), 'utf8')
}

const respond = (body, type) => new Response(body, { status: 200, headers: { 'Content-Type': type, 'Content-Security-Policy': RULES, 'Cache-Control': 'no-store', 'X-DNS-Prefetch-Control': 'off', 'Access-Control-Allow-Origin': 'null', 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer' } })
