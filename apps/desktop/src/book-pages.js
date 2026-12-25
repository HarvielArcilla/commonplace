// Pictures of pages, for turning them in commonBooks: of the part of the
// window a book's page is in, and of the pages either side, which a hidden
// window draws with the same settings and size (renderer/books/book-page.js),
// so a turning page shows the real next page from its first frame. From
// Margins (github.com/HarvielArcilla/margins, MIT).
//
// The hidden window is made when a book first needs it and goes after three
// quiet minutes. It reads the book the way the window does, has no other
// way into the app, and never shows.

import { $t } from '@commonplace/words'
import { BrowserWindow, ipcMain } from 'electron'
import path from 'node:path'

const QUIET = 3 * 60e3
const SLOW = 6000 // a page that takes longer isn't waited for
const MOST = 6000 // px along a side

let page = null // { window, scale, ready, painted, last }
let queue = Promise.resolve()
let quiet = null
let asks = 0

export const isBookPages = (w) => w === page?.window

export function closeBookPages () {
  clearTimeout(quiet)
  if (page && !page.window.isDestroyed()) page.window.destroy()
  page = null
}

function open (here, scale) {
  if (page && !page.window.isDestroyed() && page.scale === scale) return page
  closeBookPages()
  const window = new BrowserWindow({
    show: false,
    width: 800,
    height: 600,
    paintWhenInitiallyHidden: true,
    webPreferences: {
      offscreen: { deviceScaleFactor: scale },
      preload: path.join(here, 'book-page-preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: false,
      backgroundThrottling: false
    }
  })
  const p = page = { window, scale, painted: null, last: null }
  const wc = window.webContents
  wc.setFrameRate(30)
  wc.setWindowOpenHandler(() => ({ action: 'deny' }))
  wc.on('will-navigate', (e) => e.preventDefault())
  wc.on('paint', (_e, _dirty, image) => { p.last = image; p.painted?.() })
  p.ready = said(wc, 'book-page:ready', () => true, 20e3)
  window.on('closed', () => { if (page === p) page = null })
  window.loadFile(path.join(here, '..', 'renderer', 'book-page.html'))
  return p
}

// What the hidden window says next on a channel.
function said (wc, channel, isIt, ms) {
  return new Promise((resolve) => {
    const done = (msg) => { clearTimeout(timer); ipcMain.removeListener(channel, on); resolve(msg) }
    const on = (e, msg) => { if (e.sender === wc && isIt(msg)) done(msg) }
    const timer = setTimeout(() => done({ ok: false, error: 'timed out' }), ms)
    ipcMain.on(channel, on)
  })
}

// Draws one page. One at a time: each is pictured before the next starts.
// Each ask carries how many times its book has been jumped about in, so what
// was asked for before a jump isn't drawn after it.
const jumps = new Map() // src -> the most seen
export function drawBookPage (here, ask) {
  const { src } = ask
  const at = Number(ask.jumps) || 0
  if (!jumps.has(src)) jumps.clear() // (another book: those before don't matter now)
  jumps.set(src, Math.max(at, jumps.get(src) || 0))
  const job = queue.then(() => (at < (jumps.get(src) || 0) ? { stale: true } : draw(here, ask))).catch((err) => ({ error: err.message }))
  queue = job
  return job
}

async function draw (here, ask) {
  const size = (n) => Math.max(1, Math.min(MOST, Math.round(Number(n) || 0)))
  const [W, H] = [size(ask.room?.W), size(ask.room?.H)]
  const p = open(here, Math.max(1, Math.min(3, Number(ask.dpr) || 1)))
  clearTimeout(quiet)
  quiet = setTimeout(closeBookPages, QUIET)
  await p.ready
  const wc = p.window.webContents
  const [w, h] = p.window.getContentSize()
  if (w !== W || h !== H) p.window.setContentSize(W, H)
  const id = ++asks
  const answer = said(wc, 'book-page:done', (msg) => msg?.id === id, SLOW)
  wc.send('book-page:draw', { ...ask, id })
  const msg = await answer
  if (!msg.ok) return msg
  // (A frame with this page on it has to have been painted.)
  await new Promise((resolve) => {
    const t = setTimeout(resolve, 400)
    p.painted = () => { p.painted = null; clearTimeout(t); resolve() }
    wc.invalidate()
  })
  const { stage } = ask
  const rect = { x: stage.left, y: stage.top, width: stage.W, height: stage.H }
  let shot = await pictureOf(wc, rect)
  if (shot.error && p.last && !p.last.isEmpty()) {
    const k = p.last.getSize().width / W
    shot = pixels(p.last.crop({ x: Math.round(rect.x * k), y: Math.round(rect.y * k), width: Math.round(rect.width * k), height: Math.round(rect.height * k) }), rect)
  }
  return { ...msg, ...shot }
}

// A part of a window: { width, height, data } (RGBA), or { error }.
export async function pictureOf (wc, rect) {
  const k = wc.getZoomFactor()
  const r = Object.fromEntries(['x', 'y', 'width', 'height'].map((n) => [n, Math.max(0, Math.round((Number(rect?.[n]) || 0) * k))]))
  if (!r.width || !r.height) return { error: $t('nothing to display') }
  try { return pixels(await wc.capturePage(r), r) } catch (err) { return { error: err.message } }
}

// (On a scaled display, 125% say, a picture can give its size in pixels or in
// points, so it's worked out from how much there is.)
function pixels (img, rect) {
  if (!img || img.isEmpty()) return { error: $t('an empty image') }
  const data = img.toBitmap()
  const n = data.length / 4
  const k = Math.sqrt(n / (rect.width * rect.height))
  const sizes = [...img.getScaleFactors(), 1].map((s) => img.getSize(s))
  sizes.push({ width: Math.round(rect.width * k), height: Math.round(rect.height * k) })
  for (const { width, height } of sizes) {
    for (const w of [width, width - 1, width + 1]) {
      if (w > 0 && n % w === 0 && Math.abs(n / w - height) <= 1) return { width: w, height: n / w, data: rgba(data) }
    }
  }
  const same = img.resize({ width: rect.width, height: rect.height }).toBitmap()
  return { width: rect.width, height: same.length / 4 / rect.width, data: rgba(same) }
}

// From BGRA, here rather than in the window so reading never waits for it.
function rgba (data) {
  if (data.byteOffset % 4) data = Buffer.from(data)
  const u = new Uint32Array(data.buffer, data.byteOffset, data.byteLength >> 2)
  for (let i = 0; i < u.length; i++) { const v = u[i]; u[i] = (v & 0xff00ff00) | ((v & 0xff) << 16) | ((v >>> 16) & 0xff) }
  return data
}
