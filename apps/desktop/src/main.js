// Electron main process: runs commonDrive (sync, storage, networking) and
// hosts the window. The window never touches the network or the disk; it
// talks to this process over a narrow IPC surface defined in preload.cjs.

import { $t, listed } from '@commonplace/words'
import { parseMermaid } from '@commonplace/whiteboard/diagram'
import { importDrawio } from '@commonplace/whiteboard/drawio'
import { importExcalidraw } from '@commonplace/whiteboard/excalidraw'
import { importVsdx } from '@commonplace/whiteboard/visio'
import { addDiagram } from '@commonplace/whiteboard/model'
import { parseFrontMatter, setProp } from '@commonplace/docs/wiki'
import { Lock, IDLE_MINUTES, MIN_PASSPHRASE } from './lock.js'
import fsSync from 'node:fs'
import { app, BrowserWindow, ipcMain, clipboard, shell, dialog, Notification, nativeImage, Menu, screen, nativeTheme, Tray, safeStorage, powerMonitor, desktopCapturer, protocol } from 'electron'
import { randomBytes } from 'node:crypto'
import fs from 'node:fs/promises'
import { statfsSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import * as Y from 'yjs'
import * as awarenessProtocol from 'y-protocols/awareness'
import { Drive, Backups, findInSafe, readBackupFile, restoreBackup, fileKind, safeFileName, storageKeyFile, NO_TAKING, POLICY_FIELDS, POLICY_GROUPS, POLICY_LEVELS, ORG_LEVELS, NetworkSettings } from '@commonplace/drive'
import { openXlsx } from '@commonplace/sheets/xlsx'
import { fillSheets, importCsv, parseCsv } from '@commonplace/sheets/convert'
import { openOds } from '@commonplace/sheets/ods'
import { openPptx, MAX_PPTX_BYTES } from '@commonplace/slides/pptx'
import { openOdp } from '@commonplace/slides/odp'
import { readSprints } from '@commonplace/tasks/issues'
import { setRoom } from '@commonplace/projects/model'
import { applyMarkdown } from '@commonplace/docs/markdown-in'
import { bring, lookAt } from './bring.js'
import { moveIn, movesFrom } from './move-in.js'
import { mayShowWords, wordsOf, wordsShown } from './words-of.js'
import { isJiraCsv, importJiraCsv, isTrelloJson, importTrelloJson } from '@commonplace/tasks/import'
import { editable, openIpynb } from '@commonplace/notebook/ipynb'
import { AiAccess } from './ai/access.js'
import { AiServer } from './ai/server.js'
import { placeBridge } from './ai/setup.js'
import { Git } from './git.js'
import { Databases } from './databases.js'
import { Typesetter } from './tex/index.js'
import { mergeContacts } from '@commonplace/contacts/model'
import { parseVcf } from '@commonplace/contacts/vcard'
import { Calendars } from './calendars.js'
import { WebSignIn } from './web-sign-in.js'
import { Mail } from './mail.js'
import { importIcs } from '@commonplace/calendar/ics'
import { looksLikeText, decodeText, MAX_CODE_BYTES } from '@commonplace/code'
import { LightCopies } from './light-copies.js'
import { FILE_SCHEME_DEF, serveFiles, fileUrl } from './file-stream.js'
import { viewerFor, playsEarly, viewerKind, shownWhole } from './viewable.js'
import { drawBookPage, pictureOf, closeBookPages, isBookPages } from './book-pages.js'
import { PAGE_SCHEME_DEF, servePages, keepForPage, isPage, PAGE_SCHEME } from './page-scheme.js'
import { StartsAlone } from './starts-alone.js'
import { Turn } from './turn.js'
import { FarFiles } from './far-files.js'
import { LocalDocs, CODE_TOO, LOCAL_SCHEME_DEF, serveLocal } from './local-docs.js'
import { writeDeck } from '@commonplace/slides/deck-write'
import { readXls, readPpt, readDoc } from '@commonplace/formats/old-office'
import { MapTiles } from './map-tiles.js'
import { readPlaces } from '@commonplace/formats/geo'
import { putInPlaces } from '@commonplace/maps/model'
import { writeText } from '@commonplace/maps/text'
import { StoredDocs } from './stored-docs.js'
import { readPsdLayers } from './viewers.js'
import { VideoSaves } from './video-save.js'
import { KINDS, readOther, letters, letterFiles } from './other-files.js'
import { LocalFolders } from '@commonplace/drive/local-folders'
import { writtenPages } from './written-pages.js'
import { formTable } from './form-table.js'
import { formServices } from './forms.js'
import { linkServices } from './links.js'
import { contactServices } from './contacts.js'
import { Reminders } from './reminders.js'
import { Automations } from './automations.js'
import { Updates } from './updates.js'
import { installedAs } from './self-update.js'
import { APPS } from '@commonplace/server/apps'
import { privateNetwork } from '@commonplace/server/run'
import { HereAlwaysOn, WordsAsker } from './always-on.js'
import { StaysOn, startAgain, startedHidden } from './stays-on.js'
import { readLook, DEFAULT_PAGE } from '@commonplace/docs/page'
import { openDocx, openOdt, importRtf } from '@commonplace/docs/convert'
import { registerComputers } from './ipc/computers.js'
import { registerLanguage } from './ipc/language.js'
import { registerExporting } from './ipc/exporting.js'
import { registerViewing } from './ipc/viewing.js'
import { registerLocal } from './ipc/local.js'
import { registerHelpers } from './ipc/helpers.js'
import { registerMail } from './ipc/mail.js'
import { registerPaint } from './ipc/paint.js'
import { registerWebLinks, showThroughLinks } from './ipc/web-links.js'
import { registerRunning } from './ipc/running.js'
import { registerMedia } from './ipc/media.js'
import { isSong, readSongFile } from './ipc/music.js'
import { addLayer, layerIds, setPage, updateLayer, LAYERS as PAINT_LAYERS } from '@commonplace/paint/model'
import { orDamaged } from '@commonplace/formats/damaged'
import { putInSong } from '@commonplace/music/into'
import { readSaved, writeSaved, writeWhole } from '@commonplace/core/whole'
import { canEdit } from '@commonplace/core'
import { TellWindow } from './tell-window.js'

const MAX_IMAGE_BYTES = 8 * 1024 * 1024
const IMAGE_TYPES = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.webp': 'image/webp' }

const here = path.dirname(fileURLToPath(import.meta.url))
// (Every scheme of the app's own, in one go: before it's ready, and once.)
protocol.registerSchemesAsPrivileged([FILE_SCHEME_DEF, PAGE_SCHEME_DEF, LOCAL_SCHEME_DEF])
// The PDF viewer's pen (drawing on the page, with undo and redo) saves
// nowhere in commonplace: uploads are shown, not edited, so it's off.
app.commandLine.appendSwitch('disable-features', 'PdfInk2')
// Photos are drawn with WebGL (commonPhotos); where the graphics card can't,
// Chromium's own software renderer does it instead of nothing.
app.commandLine.appendSwitch('enable-unsafe-swiftshader')

// (Where this copy keeps its things is settled in language.js.)
const profile = process.env.COMMONPLACE_PROFILE
if (!profile && !app.requestSingleInstanceLock()) app.quit()

// Our name and icon, also when running from source (the Electron binary
// itself is renamed by scripts/brand.mjs at install time).
const ICON = path.join(here, '..', 'build', 'icon.png')
app.setName('commonplace')
if (process.platform === 'win32') app.setAppUserModelId('org.commonplace.desktop')
app.setAboutPanelOptions?.({ applicationName: 'commonplace', applicationVersion: app.getVersion(), copyright: 'MIT License' })

let win = null
let updates = null
let drive = null
let tell = null // tells the window what changed (tell-window.js)
let mail = null // commonMail's sign-ins and fetching, here (mail.js)
let calendars = null // calendars kept in step with ones online (calendars.js)
let webSignIn = null // signing in with Microsoft or Google (web-sign-in.js)
let localFolders = null // On this computer: folders shown as they are
let farFiles = null // and my home server's
const databases = new Databases()
const git = new Git()
let webHost = null // shows files through browser links (web-links.js)
let ai = null // { access, server, bridge }: AI tools let in here (ai/)
const tex = new Typesetter()
let runs = null // notebooks' code, running here when asked to (run/)
let storedDocs = null // uploads in their own format, to look at (stored-docs.js)
let mapTiles = null // the streets under maps (map-tiles.js)
let localDocs = null // ...and their files open to edit (local-docs.js)
function roomFor (dir, bytes) {
  let left = Infinity
  try { const d = statfsSync(dir); left = d.bavail * d.bsize } catch {}
  if (left - bytes < drive.policy.get('keepFreeBytes')) throw new Error($t('There isn’t enough free disk space for this video.'))
}
const videoSaves = new VideoSaves({ free: roomFor })
const lightCopies = new LightCopies({ dir: path.join(app.getPath('userData'), 'light'), key: () => storageKey, free: roomFor })
let pendingInvite = null
let pendingNotice = null // shown once the window has loaded
let pickedScreen = null // the screen or window picked for the next screen share
const openDocs = new Set()
const seeing = new Set() // on screen now
const seen = (docId) => { if (seeing.delete(docId)) drive?.sawAll(docId) }
let shownDocs = new Set() // those on screen (a tab can be open behind another)

function findInvite (argv) {
  return argv.find((a) => typeof a === 'string' && a.startsWith('commonplace://')) || null
}

// The window can show things now, such as the file commonplace was opened with.
function windowIsReady () {
  windowReady = true
  if (toOpen) openFromOutside(toOpen)
  toOpen = null
}

// Runs draw() with a window that can draw, hidden if there's none open (while
// commonplace is only in the tray).
let drawing = 0
async function toDraw (draw) {
  if (!win) createWindow({ hidden: true })
  for (const until = Date.now() + 60e3; !windowReady;) {
    if (Date.now() > until || !win) throw new Error('no window')
    await new Promise((resolve) => setTimeout(resolve, 200))
  }
  const { webContents } = win
  // (A window nobody sees is otherwise slowed down.)
  if (!drawing++) webContents.setBackgroundThrottling(false)
  try { return await draw() } finally { if (!--drawing && !webContents.isDestroyed()) webContents.setBackgroundThrottling(true) }
}

// A file to open, from Finder, Explorer or a terminal: "Open with
// commonplace". The window asks for the first once it's ready.
let toOpen = null
let windowReady = false
function openFromOutside (file) {
  if (!localFolders || !windowReady) { toOpen = file; return }
  try {
    const at = localFolders.place(file)
    send('local:roots', localFolders.roots())
    send('local:opened', at)
  } catch (err) { send('notice', err.code === 'ENOENT' ? $t('{name} no longer exists.', { name: path.basename(file) }) : $t('{name} couldn’t be opened. {why}', { name: path.basename(file), why: err.message })) }
  showWindow()
}
function findFile (argv, cwd = process.cwd()) {
  for (const a of argv.slice(process.defaultApp ? 2 : 1)) {
    if (a.startsWith('-') || a.startsWith('commonplace://')) continue
    const file = path.resolve(cwd, a)
    try { if (fsSync.statSync(file).isFile()) return file } catch {}
  }
  return null
}

function deliverInvite (url) {
  if (!url) return
  if (win && !win.webContents.isLoading()) {
    win.webContents.send('invite:received', url)
    showWindow()
  } else {
    pendingInvite = url
  }
}

// commonplace:// links open the app with an invite.
if (process.defaultApp) {
  app.setAsDefaultProtocolClient('commonplace', process.execPath, [path.resolve(process.argv[1] || '.')])
} else {
  app.setAsDefaultProtocolClient('commonplace')
}
app.on('open-url', (event, url) => { event.preventDefault(); deliverInvite(url) }) // macOS
app.on('open-file', (event, file) => { event.preventDefault(); openFromOutside(file) }) // macOS
app.on('second-instance', (_e, argv, cwd) => { // Windows and Linux
  deliverInvite(findInvite(argv))
  const file = findFile(argv, cwd)
  if (file) openFromOutside(file)
})
pendingInvite = findInvite(process.argv)
toOpen = findFile(process.argv)

// Settings that belong to this computer's app rather than to a Drive.
const settingsFile = () => path.join(app.getPath('userData'), 'settings.json')
function readSettings () {
  return readSaved(settingsFile(), {})
}
function writeSettings (patch) {
  const next = { ...readSettings(), ...patch }
  try { writeSaved(settingsFile(), next) } catch (err) { console.error('settings:', err) }
  return next
}

// Light, dark, or whatever the system uses. Setting Electron's theme source
// switches prefers-color-scheme in every window, so the styles need nothing else.
const THEMES = ['system', 'light', 'dark']

// Close, next, the one before, back again, side by side, and the first to
// the last: [what, which], or null for any other key.
function tabKey ({ type, key, code, control, meta, alt, shift }) {
  if (type !== 'keyDown' || alt) return null
  if (control && key === 'Tab') return [shift ? 'before' : 'next']
  if (!(process.platform === 'darwin' ? meta && !control : control && !meta)) return null
  if (code === 'KeyW' && !shift) return ['close']
  if (code === 'KeyT' && shift) return ['reopen']
  if (code === 'Backslash' && !shift) return ['split']
  if (code === 'KeyJ' && !shift) return ['jot']
  if (code === 'KeyO' && !shift) return ['go'] // (as well as K, which makes a link of words that are selected)
  const nth = !shift && /^Digit([1-9])$/.exec(code)
  return nth ? ['nth', Number(nth[1])] : null
}

// Right-click in text: spelling suggestions first, then cut, copy and paste.
function editMenu (p) {
  if (!win) return
  const items = []
  if (p.misspelledWord) {
    for (const word of p.dictionarySuggestions.slice(0, 5)) items.push({ label: word, click: () => win?.webContents.replaceMisspelling(word) })
    if (!items.length) items.push({ label: $t('No suggestions'), enabled: false })
    items.push({ label: $t('Add to dictionary'), click: () => win?.webContents.session.addWordToSpellCheckerDictionary(p.misspelledWord) }, { type: 'separator' })
  }
  if (p.isEditable) items.push({ role: 'cut', enabled: p.editFlags.canCut }, { role: 'copy', enabled: p.editFlags.canCopy }, { role: 'paste', enabled: p.editFlags.canPaste }, { type: 'separator' }, { role: 'selectAll' })
  else if (p.selectionText) items.push({ role: 'copy' })
  if (items.length) Menu.buildFromTemplate(items).popup({ window: win })
}


function send (channel, ...args) {
  if (win && !win.isDestroyed()) win.webContents.send(channel, ...args)
}

// Brings the window forward, or the one asking for the passphrase.
function showWindow () {
  if (unlocking) { unlocking.focus(); return }
  if (!drive) return // (still starting)
  if (!win) { createWindow(); return }
  if (win.isMinimized()) win.restore()
  win.show()
  win.focus()
}

// ---- the passphrase (lock.js) ----------------------------------------------------

let lock = null
let storageKey = null // this computer's, while it's unlocked
let unlocking = null // the window asking for the passphrase

function askToUnlock () {
  return new Promise((resolve) => {
    let key = null
    unlocking = new BrowserWindow({ width: 420, height: 420, resizable: false, maximizable: false, fullscreenable: false, title: $t('commonplace is locked'), backgroundColor: '#fbfbf9', icon: ICON, webPreferences: { preload: path.join(here, 'unlock-preload.cjs'), contextIsolation: true, sandbox: true, nodeIntegration: false } })
    unlocking.removeMenu?.()
    unlocking.webContents.on('will-navigate', (e) => e.preventDefault())
    unlocking.loadFile(path.join(here, '..', 'renderer', 'unlock.html'))
    ipcMain.handle('lock:open', async (e, passphrase) => {
      if (e.sender !== unlocking?.webContents) return false
      key = await lock.unlock(passphrase)
      if (key) setImmediate(() => unlocking?.close())
      return Boolean(key)
    })
    unlocking.on('closed', () => {
      ipcMain.removeHandler('lock:open')
      unlocking = null
      if (key) resolve(key)
      else app.quit() // closed without it
    })
  })
}

// Locks this computer. If others count on it (stays-on.js), everything is
// covered until the passphrase is given again, and files go on syncing. Any
// other computer forgets its key: commonplace closes, and asks for the
// passphrase as it opens again, so a laptop that's taken while it's on
// gives away nothing and gets nothing more.
let forgetting = false
function forgetKey () {
  if (staysOn.on || forgetting || videoSaves.open.size || runs?.running) return forgetting
  forgetting = true
  for (const w of BrowserWindow.getAllWindows()) w.hide()
  startAgain()
  return true
}

async function lockNow () {
  if (!lock.on || unlocking || forgetKey()) return
  closeBookPages()
  for (const w of BrowserWindow.getAllWindows()) w.hide()
  send('locked')
  webHost?.pause(true)
  await askToUnlock()
  webHost?.pause(false)
  if (win) showWindow()
  else createWindow()
}

function watchIdle () {
  setInterval(() => {
    // (Covered because something was still being made: once that's done.)
    if (unlocking && drive) { forgetKey(); return }
    const minutes = lock.on ? lock.idleMinutes : 0
    // (Not while a video or a call is heard, or slides are up.)
    if (!minutes || unlocking || powerMonitor.getSystemIdleTime() < minutes * 60 || win?.webContents.isCurrentlyAudible() || BrowserWindow.getAllWindows().filter((w) => !isBookPages(w)).length > 1) return
    lockNow()
  }, 10e3).unref()
  for (const on of ['suspend', 'lock-screen']) powerMonitor.on(on, () => { if (lock.on && lock.idleMinutes) lockNow() })
}

// hidden: only to draw something (toDraw).
function createWindow ({ hidden = false } = {}) {
  win = new BrowserWindow({
    show: !hidden,
    width: 1180,
    height: 820,
    minWidth: 720,
    minHeight: 520,
    title: 'commonplace',
    backgroundColor: '#fbfbf9',
    icon: ICON,
    titleBarStyle: process.platform === 'darwin' ? 'hiddenInset' : 'default',
    // In the strip of tabs, which leaves 84px for them (body.mac).
    trafficLightPosition: { x: 20, y: 16 },
    webPreferences: {
      preload: path.join(here, 'preload.cjs'),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      nodeIntegrationInSubFrames: true, // (only so preload.cjs runs in them: they stay sandboxed)
      plugins: true, // Chromium's PDF viewer, for uploaded PDFs
      spellcheck: true
    }
  })
  win.removeMenu?.()
  win.loadFile(path.join(here, '..', 'renderer', 'index.html'))
  win.webContents.on('did-finish-load', () => {
    if (pendingInvite) { send('invite:received', pendingInvite); pendingInvite = null }
    if (pendingNotice) { send('notice', pendingNotice); pendingNotice = null }
  })
  // Links inside documents open in the system browser, never in the app.
  // The one window the app opens itself is the audience's while presenting.
  win.webContents.setWindowOpenHandler(({ url, frameName }) => {
    if (url === 'about:blank' && frameName === 'commonplace-audience') return { action: 'allow', overrideBrowserWindowOptions: audienceWindow() }
    openExternal(url)
    return { action: 'deny' }
  })
  win.webContents.on('will-navigate', (e) => e.preventDefault())
  // A web page shown in the app (page-scheme.js) stays where it is: no
  // following links or sending forms out of it.
  const tabPage = pathToFileURL(path.join(here, '..', 'renderer', 'tab.html')).href // (a file's tab: renderer/tabs.js)
  win.webContents.on('will-frame-navigate', (e) => {
    if (!e.isMainFrame && e.url !== tabPage && !String(e.url).startsWith(`${PAGE_SCHEME}://`) && !String(e.url).startsWith('about:')) e.preventDefault()
  })
  // ...and, whatever starts it, no frame in the window loads from the web.
  // The window's own rules (frame-src) stop it first; this is the second
  // lock. The app never shows a web frame, so it can only be a page trying
  // to leave: the window brings the page back and offers the link instead.
  win.webContents.session.webRequest.onBeforeRequest({ urls: ['http://*/*', 'https://*/*'] }, (details, done) => done({ cancel: details.resourceType === 'subFrame' }))
  win.webContents.on('did-fail-load', (_e, _code, _desc, url, isMainFrame) => {
    if (!isMainFrame && /^(https?:|mailto:)/i.test(String(url))) send('page:link', url)
  })
  win.webContents.session.setSpellCheckerEnabled(readSettings().spellcheck !== false)
  // Calls: the microphone and camera when the window asks (the system asks
  // the person the first time), and the screen or window they picked.
  const ses = win.webContents.session
  // (Only for the app's own pages, never for one shown in it. The typefaces
  // installed here can be chosen from: their names aren't kept or sent.)
  ses.setPermissionRequestHandler((wc, permission, done, details) => done(wc === win?.webContents && String(details.requestingUrl).startsWith('file:') && ['media', 'midi', 'display-capture', 'notifications', 'clipboard-sanitized-write', 'fullscreen', 'local-fonts'].includes(permission)))
  ses.setDisplayMediaRequestHandler(async (_req, done) => {
    const id = pickedScreen
    pickedScreen = null
    // (This window's own picture, for recording a talk: no more of the screen.)
    if (id === 'self') { done({ video: win.webContents.mainFrame }); return }
    const source = id && (await desktopCapturer.getSources({ types: ['screen', 'window'] })).find((s) => s.id === id)
    // (Nothing picked: nothing shared.)
    done(source ? { video: source } : {})
  })
  win.webContents.on('context-menu', (_e, p) => editMenu(p))
  // The tabs' keys, wherever the cursor is (each file is in a frame).
  win.webContents.on('before-input-event', (e, key) => {
    const does = tabKey(key)
    if (!does) return
    e.preventDefault()
    send('tab:key', ...does)
  })
  const emptied = () => { closeBookPages(); windowReady = false; for (const id of seeing) seen(id); openDocs.clear() }
  win.on('closed', () => { emptied(); win = null; tell?.all([]) })
  comeBack(win, emptied)
}

// When the window stops answering, or stops altogether: it can be opened
// again without the files that were open. (What was typed is kept as it's
// typed, outside the window.)
function comeBack (w, emptied) {
  let asked = null
  let ends = 0
  w.on('unresponsive', async () => {
    if (asked) return
    asked = new AbortController()
    const { response } = await dialog.showMessageBox(w, { type: 'question', message: $t('commonplace has stopped answering'), detail: $t('It may be busy with a large task. If it doesn’t recover, close the open files. Your work is saved.'), buttons: [$t('Wait'), $t('Close files')], defaultId: 0, cancelId: 0, signal: asked.signal })
    asked = null
    if (response === 1 && !w.isDestroyed()) w.webContents.forcefullyCrashRenderer()
  })
  w.on('responsive', () => asked?.abort())
  w.webContents.on('render-process-gone', (_e, { reason }) => {
    if (reason === 'clean-exit' || w.isDestroyed()) return
    asked?.abort()
    emptied()
    // (Once more, and then not over and over.)
    if (Date.now() - ends < 5000) return
    ends = Date.now()
    if (reason !== 'killed' && reason !== 'crashed') console.error('the window ended:', reason)
    pendingNotice ||= $t('The window stopped responding and was reopened. Your files are closed but still listed in the tabs above.')
    w.loadFile(path.join(here, '..', 'renderer', 'index.html'), { hash: 'calm' })
  })
}

// Full screen on another display when there is one, otherwise a window
// that can be dragged to a projector (F makes it full screen).
function audienceWindow () {
  const here = screen.getDisplayMatching(win.getBounds())
  const other = screen.getAllDisplays().find((d) => d.id !== here.id)
  const base = { backgroundColor: '#000000', autoHideMenuBar: true, title: 'commonplace: presenting', icon: ICON }
  if (other) return { ...base, x: other.bounds.x, y: other.bounds.y, width: other.bounds.width, height: other.bounds.height, fullscreen: true }
  return { ...base, width: 1024, height: 576 }
}

function openExternal (url) {
  if (/^(https?:|mailto:)/i.test(String(url))) shell.openExternal(url)
}

// A small JPEG for an uploaded image, so the Drive can show it before anyone downloads it.
async function makeThumb (file) {
  const img = nativeImage.createFromPath(file)
  if (img.isEmpty()) return null
  const { width, height } = img.getSize()
  const k = Math.min(1, 320 / Math.max(width, height))
  const url = `data:image/jpeg;base64,${img.resize({ width: Math.round(width * k), height: Math.round(height * k), quality: 'good' }).toJPEG(72).toString('base64')}`
  return url.length < 60000 ? url : null
}

function safeName (title, ext) {
  const base = String(title || $t('Untitled')).replace(/[\\/:*?"<>|]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 120) || $t('Untitled')
  return `${base}.${ext}`
}

async function saveAs (title, ext, data, filterName) {
  const { canceled, filePath } = await dialog.showSaveDialog(win, {
    defaultPath: path.join(app.getPath('documents'), safeName(title, ext)),
    filters: [{ name: filterName, extensions: [ext] }]
  })
  if (canceled || !filePath) return null
  await fs.writeFile(filePath, data)
  return path.basename(filePath)
}

// This computer's storage key (Sealed: what's on its disk is encrypted with
// it), kept by the system keychain: Keychain on macOS, DPAPI on Windows, the
// Secret Service on Linux. Without a real keychain (Linux without one), the
// Drive keeps it in a file instead (null here).
const hasKeychain = () => safeStorage.isEncryptionAvailable() && !(process.platform === 'linux' && safeStorage.getSelectedStorageBackend?.() === 'basic_text')
function keychainKey (dir) {
  const sealedFile = path.join(dir, 'storage.key.sealed')
  if (!hasKeychain()) {
    if (fsSync.existsSync(sealedFile)) throw new Error($t('The key to your files is in this computer’s keychain, which isn’t available right now.'))
    return storageKeyFile(dir)
  }
  if (fsSync.existsSync(sealedFile)) {
    // Never a new key in place of one that can't be read: that would lose
    // everything on this computer.
    const key = Buffer.from(safeStorage.decryptString(fsSync.readFileSync(sealedFile)), 'base64')
    if (key.length !== 32) throw new Error($t('This computer’s storage key is damaged.'))
    return key
  }
  // The first time (or the key was in a file until now): into the keychain.
  const plainFile = path.join(dir, 'storage.key')
  const key = fsSync.existsSync(plainFile) ? storageKeyFile(dir) : randomBytes(32)
  keepKey(dir, key)
  return key
}

// Puts the storage key where it's kept without a passphrase: the keychain,
// or a file on a computer that has none.
function keepKey (dir, key) {
  const [sealedFile, plainFile] = [path.join(dir, 'storage.key.sealed'), path.join(dir, 'storage.key')]
  fsSync.mkdirSync(dir, { recursive: true })
  if (!hasKeychain()) { writeWhole(plainFile, key.toString('base64'), { mode: 0o600 }); return }
  writeWhole(sealedFile, safeStorage.encryptString(key.toString('base64')), { mode: 0o600 }) // (on the disk before the other goes)
  fsSync.rmSync(plainFile, { force: true })
}

// A new file to work on together from a file's bytes, by its name: what
// the window needs to open it ({ docId, content, warnings, note,
// warningText }), or null if it isn't a kind that can be edited.
// (Templates and files with macros are read as the plain kind: macros are
// left behind, never run.)
const SAME_AS = { '.dotx': '.docx', '.docm': '.docx', '.dotm': '.docx', '.xltx': '.xlsx', '.xlsm': '.xlsx', '.xltm': '.xlsx', '.potx': '.pptx', '.pptm': '.pptx', '.ppsx': '.pptx', '.ppsm': '.pptx', '.potm': '.pptx', '.ott': '.odt', '.ots': '.ods', '.otp': '.odp', '.vsdm': '.vsdx', '.vstx': '.vsdx', '.vstm': '.vsdx', '.dot': '.doc', '.xlt': '.xls', '.pot': '.ppt', '.pps': '.ppt' }
// What a file has that isn't shown, in words.
function leftOut (left) {
  return listed(Array.isArray(left) ? left : [
    left.charts && $t('{n, plural, one {# chart} other {# charts}}', { n: left.charts }),
    left.pictures && $t('{n, plural, one {# image} other {# images}}', { n: left.pictures }),
    left.pivots && $t('{n, plural, one {# pivot table} other {# pivot tables}}', { n: left.pivots })
  ].filter(Boolean))
}

// These are filled in by the window once they're open (the editor reads
// their HTML), so they come in one at a time.
const OPENED_TO_FILL = /\.(rtf|doc|dot)$/i

// A picture as it's kept in a page: itself, or smaller when it's huge.
const MIMES = { ...IMAGE_TYPES, '.svg': 'image/svg+xml', '.avif': 'image/avif', '.bmp': 'image/bmp' }
async function pictureForPage (file) {
  const ext = path.extname(file).toLowerCase()
  const { size } = await fs.stat(file)
  if (size > 1.5 * 1024 * 1024 && ['.png', '.jpg', '.jpeg', '.bmp'].includes(ext)) {
    const img = nativeImage.createFromPath(file)
    const { width } = img.getSize()
    if (width) return `data:image/jpeg;base64,${(width > 2000 ? img.resize({ width: 2000, quality: 'best' }) : img).toJPEG(85).toString('base64')}`
  }
  if (size > MAX_IMAGE_BYTES) throw new Error($t('This image is too large for a page.'))
  return `data:${MIMES[ext]};base64,${(await fs.readFile(file)).toString('base64')}`
}

// Bytes as a file for a moment, for what takes one.
async function withFile (name, bytes, fn) {
  const dir = await fs.mkdtemp(path.join(app.getPath('temp'), 'commonplace-file-'))
  try {
    const file = path.join(dir, safeFileName(name))
    await fs.writeFile(file, bytes)
    return await fn(file)
  } finally { fs.rm(dir, { recursive: true, force: true }).catch(() => {}) }
}

// asked: someone wants to work on it, rather than only have it.
const importBytes = orDamaged(async (bytes, name, folderId, { asked = false } = {}) => {
  const ext = SAME_AS[path.extname(name).toLowerCase()] || path.extname(name).toLowerCase()
  const title = path.basename(name, path.extname(name)).replace(/\.map$/i, '')
  const made = async (type, fill) => {
    const docId = await drive.create(type, title, { folderId })
    try { return { docId, ...(await fill(drive.getDoc(docId).ydoc)) } } catch (err) { await drive.remove(docId); throw err }
  }
  const project = async (fill) => { let says; const docId = await drive.createProject(title, folderId, { fill: (ydoc) => { says = fill(ydoc) } }); return { docId, ...says } }
  // Boards from Jira (its CSV export) and Trello (its JSON export).
  if (ext === '.csv' && isJiraCsv(bytes.toString('utf8'))) {
    return project((ydoc) => { const { added } = importJiraCsv(ydoc, bytes.toString('utf8')); if (readSprints(ydoc).length) setRoom(ydoc, 'sprints', true); return { content: null, warnings: 0, note: $t('{n, plural, one {# issue} other {# issues}} from Jira', { n: added }) } })
  }
  if (ext === '.json') {
    let data = null
    try { data = JSON.parse(bytes.toString('utf8')) } catch {}
    if (isTrelloJson(data)) return project((ydoc) => { const { added } = importTrelloJson(ydoc, data); return { content: null, warnings: 0, note: $t('{n, plural, one {# card} other {# cards}} from Trello', { n: added }) } })
  }
  if (ext === '.rtf' || (ext === '.doc' && bytes.toString('latin1', 0, 5) === '{\\rtf')) {
    const { html, warnings } = importRtf(bytes)
    return made('paged', (ydoc) => {
      ydoc.transact(() => ydoc.getMap('page').set('setup', DEFAULT_PAGE), 'local')
      return { content: { type: 'html', value: html }, warnings, warningText: warnings ? $t('{warnings, plural, one {# picture} other {# pictures}} or {warnings, plural, one {table} other {tables}} were converted to text or omitted.', { warnings }) : '' }
    })
  }
  if (ext === '.ipynb' && editable(bytes)) return made('notebook', async (ydoc) => { await openIpynb(ydoc, bytes); return { content: null, warnings: 0 } })
  if (ext === '.xlsx' || ext === '.ods' || ext === '.csv' || ext === '.tsv') {
    return made('sheet', async (ydoc) => {
      if (ext === '.xlsx' || ext === '.ods') { const { left } = await (ext === '.ods' ? openOds : openXlsx)(ydoc, bytes); const said = leftOut(left); return { content: null, warnings: said ? 1 : 0, warningText: said && $t('{said} couldn’t be imported.', { said }) } }
      const { warnings } = importCsv(ydoc, bytes.toString('utf8'), { name: title.slice(0, 80) })
      return { content: null, warnings }
    })
  }
  // Office files from before 2007: their words and numbers, not their looks.
  if (ext === '.xls') {
    const { sheets, formulas, cut } = readXls(bytes)
    return made('sheet', (ydoc) => {
      fillSheets(ydoc, sheets)
      return { content: null, warnings: formulas + (cut ? 1 : 0), warningText: [formulas ? $t('{formulas, plural, one {# formula} other {# formulas}} imported as {formulas, plural, one {its value} other {their values}}.', { formulas }) : '', cut ? $t('The file was too large to import completely.') : ''].filter(Boolean).join(' ') }
    })
  }
  if (ext === '.ppt') {
    const { slides } = readPpt(bytes)
    return made('slides', (ydoc) => {
      const run = (text, size, bold) => [{ text, size, bold }]
      writeDeck(ydoc, {
        font: 'Arial, Helvetica, sans-serif',
        fg: '#1f2430',
        slides: slides.map((s) => {
          // (Smaller when there's more to fit.)
          const size = s.body.length > 14 ? 14 : s.body.length > 8 ? 18 : 24
          return {
            bg: '#ffffff',
            elements: [
              s.title ? { type: 'text', role: 'title', x: 60, y: 36, w: 840, h: 84, size: 36, valign: 'middle', paragraphs: [{ bullet: null, align: 'left', runs: run(s.title, 36, true) }] } : null,
              s.body.length ? { type: 'text', role: 'body', x: 60, y: s.title ? 136 : 48, w: 840, h: s.title ? 360 : 444, size, valign: 'top', paragraphs: s.body.map((t) => ({ bullet: s.body.length > 1 ? 'bullet' : null, align: 'left', runs: run(t, size, false) })) } : null
            ].filter(Boolean)
          }
        })
      })
      return { content: null, warnings: 1, note: $t('{n, plural, one {# slide} other {# slides}}', { n: slides.length }), warningText: $t('Only the text of .ppt files is imported. To keep images and layout, save the file as .pptx first.') }
    })
  }
  if (ext === '.doc' && bytes.readUInt32BE(0) === 0xd0cf11e0) { // (some .doc files are really RTF or text)
    const html = await readDoc(bytes)
    return made('paged', (ydoc) => {
      ydoc.transact(() => ydoc.getMap('page').set('setup', DEFAULT_PAGE), 'local')
      return { content: { type: 'html', value: html }, warnings: 1, warningText: $t('Only the text and tables of .doc files are imported. To keep images and styles, save the file as .docx first.') }
    })
  }
  if (ext === '.pptx' || ext === '.odp') {
    return made('slides', async (ydoc) => {
      const { slides, left } = await (ext === '.odp' ? openOdp : openPptx)(ydoc, bytes)
      return { content: null, warnings: left.length, note: $t('{n, plural, one {# slide} other {# slides}}', { n: slides }), warningText: left.length ? $t('It also contains {leftOut}, which can’t be edited here.', { leftOut: leftOut(left) }) : '' }
    })
  }
  // Music: a song's notes, and the recordings a DAWproject holds, beside it.
  if (isSong(ext.slice(1))) {
    return made('music', async (ydoc) => {
      const song = await readSongFile(name, bytes, (n, b) => withFile(n, b, (file) => drive.upload(file, { folderId })))
      putInSong(ydoc, song)
      return { content: null, warnings: 0, note: $t('{n, plural, one {# track} other {# tracks}}', { n: song.tracks.length }) }
    })
  }
  // Photoshop files become paintings, layer for layer.
  if (ext === '.psd' || ext === '.psb') {
    const { page, layers, left } = await readPsdLayers(bytes)
    return made('paint', (ydoc) => {
      ydoc.transact(() => {
        for (const id of layerIds(ydoc)) ydoc.getMap(PAINT_LAYERS).delete(id)
        setPage(ydoc, page)
        for (const l of layers) updateLayer(ydoc, addLayer(ydoc, { name: l.name, marks: [l.mark] }), { visible: l.visible, opacity: l.opacity, blend: l.blend, clips: l.clips })
      })
      return { content: null, warnings: left, note: $t('{n, plural, one {# layer} other {# layers}}', { n: layers.length }), warningText: left ? $t('{left, plural, one {# effect} other {# effects}} or {left, plural, one {adjustment} other {adjustments}} couldn’t be imported.', { left }) : '' }
    })
  }
  // Diagrams: draw.io files and Mermaid flowcharts become boards.
  if (ext === '.mmd' || ext === '.mermaid') {
    const graph = parseMermaid(bytes.toString('utf8'))
    return made('whiteboard', (ydoc) => { addDiagram(ydoc, graph); return { content: null, warnings: 0 } })
  }
  if (ext === '.drawio' || ext === '.dio') {
    return made('whiteboard', (ydoc) => {
      const { left } = importDrawio(ydoc, bytes.toString('utf8'))
      return { content: null, warnings: left, warningText: left ? $t('{left} externally stored image{left, plural, one { that’s} other {s that are}} couldn’t be imported.', { left }) : '' }
    })
  }
  if (ext === '.vcf' || ext === '.vcard') {
    return made('contacts', (ydoc) => {
      const cards = parseVcf(bytes.toString('utf8'))
      if (!cards.length) throw new Error($t('This file contains no contacts.'))
      mergeContacts(ydoc, cards)
      return { content: null, warnings: 0, note: $t('{n, plural, one {# person} other {# people}}', { n: cards.length }) }
    })
  }
  if (ext === '.vsdx') {
    return made('whiteboard', async (ydoc) => {
      const { pages, left } = await importVsdx(ydoc, bytes)
      return { content: null, warnings: left, note: $t('{n, plural, one {# page} other {# pages}}', { n: pages }), warningText: left ? $t('{left, plural, one {# image} other {# images}} or embedded {left, plural, one {object} other {objects}} couldn’t be imported.', { left }) : '' }
    })
  }
  if (ext === '.excalidraw') {
    return made('whiteboard', (ydoc) => {
      const { left } = importExcalidraw(ydoc, bytes.toString('utf8'))
      return { content: null, warnings: left, warningText: left ? $t('{left, plural, one {# image} other {# images}} or {left, plural, one {frame} other {frames}} couldn’t be imported.', { left }) : '' }
    })
  }
  if (ext === '.ics') {
    return made('calendar', (ydoc) => {
      const { added, simplified } = importIcs(ydoc, bytes.toString('utf8'))
      return { content: null, warnings: simplified, note: $t('{n, plural, one {# event} other {# events}}', { n: added }), warningText: simplified ? $t('{n, plural, one {# repeating event} other {# repeating events}} converted to single events.', { n: simplified }) : '' }
    })
  }
  if (ext === '.docx' || ext === '.odt') {
    return made('paged', async (ydoc) => {
      const { left } = await (ext === '.odt' ? openOdt : openDocx)(ydoc, bytes)
      return { content: null, warnings: left.length, warningText: left.length ? $t('It also contains {leftOut}, which can’t be edited here.', { leftOut: leftOut(left) }) : '' }
    })
  }
  if (ext === '.md' || ext === '.markdown') {
    // (Front matter becomes the page's properties: commonWiki.)
    return made('markdown', (ydoc) => {
      const { props, body } = parseFrontMatter(bytes.toString('utf8'))
      ydoc.transact(() => { for (const [k, v] of Object.entries(props)) setProp(ydoc, k, v) }, 'local')
      applyMarkdown(ydoc, body)
      return { content: null, warnings: 0 }
    })
  }
  // A map: ours, as it's kept on disk; others are for looking at until asked.
  if (/\.map\.geojson$/i.test(name)) return made('map', (ydoc) => { writeText(ydoc, bytes.toString('utf8')); return { content: null, warnings: 0 } })
  if (asked && viewerKind(ext.slice(1)) === 'map') {
    const { shapes } = await readPlaces(bytes, ext.slice(1))
    return made('map', (ydoc) => { const { added, left } = putInPlaces(ydoc, shapes); return { content: null, warnings: left, note: $t('{n, plural, one {# item} other {# items}}', { n: added }), warningText: left ? $t('This file has more than a map can hold. {left} were left out.', { left }) : '' } })
  }
  // (A map or a 3D model can be text too, but it's for looking at: kept as it is.)
  if (bytes.length <= MAX_CODE_BYTES && !shownWhole(name) && looksLikeText(bytes)) {
    const docId = await drive.createFromText('code', name, decodeText(bytes), { folderId })
    return { docId, content: null, warnings: 0 }
  }
  return null
})

// What takes a file's contents out of it: refused when its owner has turned
// that off for people who can only view or comment.
const TAKES = new Set(['file:export', 'page:pdf', 'page:save', 'files:save', 'files:open', 'files:convert', 'files:toCode', 'files:save-text', 'view:saveEntry', 'view:tableToSheet', 'db:toSheet', 'photos:save', 'pdf:arrange', 'pdf:fill', 'pdf:sign', 'pdf:redact', 'pdf:stamp', 'pdf:split', 'pdf:merge', 'pdf:export-highlights', 'video:begin'])

// Answers a call from the window: never while it's locked.
// Does something with files, once the contents that only an always-on
// computer has are here (drive/room.js): they need new keys, say.
async function whenHere (fn) {
  try { return await fn() } catch (err) {
    if (err.code !== 'AWAY') throw err
    await drive.uploads.room.bringBack(err.ids, { progress: (n, of) => send('room:bringing', n, of) })
    send('room:bringing', null)
    return fn()
  }
}

// A copy of a file on this disk in My Drive: as a document if it can be one.
async function copyToDrive (abs) {
  const made = (await fs.stat(abs)).size <= MAX_PPTX_BYTES && await importBytes(await fs.readFile(abs), path.basename(abs), null).catch(() => null)
  return made || { docId: await drive.upload(abs, { folderId: null }), content: null }
}

// What's kept only to be quicker the next time.
async function clearTemp () {
  await fs.rm(path.join(app.getPath('temp'), 'commonplace-open'), { recursive: true, force: true }).catch(() => {})
  return lightCopies.clear()
}

function handle (channel, fn) {
  ipcMain.handle(channel, (e, ...args) => {
    if (unlocking) throw new Error($t('commonplace is locked.'))
    if (TAKES.has(channel)) for (const id of [args[0]].flat().map((a) => a?.docId ?? a)) if (typeof id === 'string' && drive.files.has(id) && !drive.mayTake(id)) throw new Error(NO_TAKING)
    return fn(e, ...args)
  })
}

// What the parts in ipc/ share with this file. (Getters where it changes:
// signing out makes another Drive, say.)
const main = {
  whenHere,
  get forms () { return forms },
  get mapTiles () { return mapTiles },
  get drive () { return drive },
  get hereOn () { return hereOn },
  get staysOn () { return staysOn },
  get startsAlone () { return startsAlone },
  get words () { return words },
  get backups () { return backups },
  get win () { return win },
  get mail () { return mail },
  get webSignIn () { return webSignIn },
  get calendars () { return calendars },
  get localFolders () { return localFolders },
  get localDocs () { return localDocs },
  get farFiles () { return farFiles },
  get ai () { return ai },
  get automations () { return automations },
  get webHost () { return webHost },
  get runs () { return runs },
  set runs (made) { runs = made },
  withFile, ownSwarm, askWords, send, signOutAndWipe, startDrive, databases, here, leftOut, git, importBytes, copyToDrive, readSettings, writeSettings, tex, saveAs, videoSaves, lightCopies, windowIsReady, updateTray
}

function registerIpc () {
  handle('me', () => drive.me())
  handle('drive:apps', () => drive.apps())
  handle('drive:folders', () => drive.listFolders())
  handle('folder:create', (_e, name, parentId) => drive.createFolder(name, parentId))
  handle('folder:createShared', (_e, name, parentId) => drive.createSharedFolder(name, parentId))
  handle('folder:share', (_e, id) => whenHere(() => drive.shareFolder(id)))
  handle('folder:rename', (_e, id, name) => drive.renameFolder(id, name))
  handle('folder:delete', (_e, id) => drive.deleteFolder(id))
  handle('folder:restoreRemoved', (_e, id) => drive.restoreRemoved(id))
  handle('folder:move', (_e, id, parentId) => whenHere(() => drive.moveFolder(id, parentId)))
  handle('file:move', (_e, docId, folderId) => whenHere(() => drive.moveFile(docId, folderId)))
  handle('link:open', (_e, url) => openExternal(url))
  handle('clipboard:write', (_e, text) => clipboard.writeText(String(text)))
  // One of the app's own typefaces, as a file (to go inside a picture).
  handle('type:file', (_e, name) => { if (!/^[a-z0-9-]+\.woff2$/.test(name)) throw new Error($t('This isn’t a font file.')); return fs.readFile(path.join(here, '..', 'renderer', 'dist', 'type', name)) })
  // commonBooks: pages, pictured for turning (book-pages.js).
  handle('book:picture', (e, rect) => pictureOf(e.sender, rect))
  handle('book:draw', (_e, ask) => drawBookPage(here, ask))

  // Files and folders copied into the Drive (bring.js): each as something to
  // work on together where one of the apps here edits it, or all just as
  // they are.
  handle('add:pick', async (_e, what) => {
    const { canceled, filePaths } = await dialog.showOpenDialog(win, what === 'folder' ? { title: $t('Add a folder'), properties: ['openDirectory', 'multiSelections'] } : { title: $t('Add files'), properties: ['openFile', 'multiSelections'], ...(what === 'zip' ? { filters: [{ name: $t('Zip'), extensions: ['zip'] }] } : {}) })
    return canceled ? null : filePaths
  })
  handle('add:look', (_e, paths) => { const from = movesFrom(paths); return from ? { from } : lookAt(paths) })
  // Moving in from another app, links and all (move-in.js).
  handle('move:go', async (_e, paths, from, folderId) => {
    const tmp = await fs.mkdtemp(path.join(app.getPath('temp'), 'commonplace-move-'))
    let told = 0
    try {
      return await moveIn({
        drive,
        folderId,
        paths,
        from: movesFrom(paths) || from,
        tmp,
        progress: (says, n, of) => { if (Date.now() - told > 200) { told = Date.now(); send('move:progress', says, n, of) } },
        convert: async (file, name, at) => ((await fs.stat(file)).size > MAX_PPTX_BYTES || OPENED_TO_FILL.test(name) ? null : importBytes(await fs.readFile(file), name, at)),
        picture: pictureForPage
      })
    } finally { await fs.rm(tmp, { recursive: true, force: true }) }
  })
  handle('add:go', (_e, paths, folderId, together) => bring(drive, paths, {
    folderId,
    together: Boolean(together),
    progress: (n, of) => send('add:progress', n, of),
    convert: async (file, name, at, alone) => {
      if ((await fs.stat(file)).size > MAX_PPTX_BYTES || (!alone && OPENED_TO_FILL.test(name))) return null
      return importBytes(await fs.readFile(file), name, at)
    }
  }))
  registerExporting(handle, main)

  handle('file:pickImage', async () => {
    const { canceled, filePaths } = await dialog.showOpenDialog(win, {
      properties: ['openFile'],
      filters: [{ name: $t('Images'), extensions: ['png', 'jpg', 'jpeg', 'gif', 'webp'] }]
    })
    if (canceled || !filePaths[0]) return null
    const type = IMAGE_TYPES[path.extname(filePaths[0]).toLowerCase()]
    const bytes = await fs.readFile(filePaths[0])
    if (!type) throw new Error($t('This file type isn’t supported. Use PNG, JPEG, GIF or WebP.'))
    if (bytes.length > MAX_IMAGE_BYTES) throw new Error($t('This image is over 8 MB. Images are stored inside the document, so choose a smaller one.'))
    return { src: `data:${type};base64,${bytes.toString('base64')}`, alt: path.basename(filePaths[0], path.extname(filePaths[0])) }
  })

  handle('profile:set', (_e, patch) => { drive.setProfile(patch); return drive.me() })
  handle('drive:list', () => tell.all(drive.list()))
  handle('drive:create', (_e, type, title, folderId) => drive.create(type, title, { folderId }))
  handle('drive:join', (_e, invite, folderId, password) => drive.joinAll(invite, { folderId, password }))
  handle('drive:remove', (_e, docId) => { openDocs.delete(docId); return drive.remove(docId) })
  handle('drive:trash', (_e, docId) => drive.trash(docId))
  handle('drive:rename', (_e, docId, title) => {
    if (!canEdit(drive.engine.access(String(docId))?.role)) throw new Error($t('Only people who can edit this file can rename it.'))
    drive.rename(String(docId), String(title).trim() || $t('Untitled'))
  })
  handle('drive:untrash', (_e, docId) => drive.untrash(docId))
  handle('drive:emptyTrash', () => drive.emptyTrash())
  handle('drive:tag', (_e, docId, name, on, { mine = true } = {}) => drive.setTag(docId, String(name || ''), Boolean(on), { mine: Boolean(mine) }))
  handle('drive:rename-tag', (_e, from, to) => drive.renameTag(String(from || ''), String(to || '')))
  // Projects, My work and the summary (drive/parts/projects.js, summary.js).
  const WORK_CALLS = {
    // Sign-off, and folders' home pages.
    signoff: (id) => drive.signoff(String(id)),
    askSignoff: (id, what) => drive.askSignoff(String(id), what || {}),
    answerSignoff: (id, askId, answer) => drive.answerSignoff(String(id), String(askId), answer || {}),
    askAgain: (id, askId) => drive.askAgain(String(id), String(askId)),
    endSignoff: (id, askId) => drive.endSignoff(String(id), String(askId)),
    waitingForMe: () => drive.waitingForMe(),
    front: (folderId) => links.front(String(folderId)),
    makeHome: (folderId) => drive.makeHome(String(folderId)),
    setHome: (folderId, docId) => drive.setHome(String(folderId), docId ? String(docId) : null),
    project: (id) => drive.project(id),
    linkToProject: (id, ids) => drive.linkToProject(id, Array.isArray(ids) ? ids.map(String) : []),
    giveLinked: (id, ids, role) => drive.giveLinked(id, Array.isArray(ids) ? ids.map(String) : [], role),
    takeGiven: (id, docId) => drive.takeGiven(id, String(docId)),
    unlinkFromProject: (id, docId) => drive.unlinkFromProject(id, docId),
    createProject: (name, parentId) => drive.createProject(name, parentId || null),
    makeProject: (folderId) => drive.makeProject(folderId),
    stopProject: (folderId) => drive.stopProject(folderId),
    giveFolder: (id) => drive.giveFolder(id),
    mergeWork: (id, fromId) => drive.mergeWork(id, String(fromId)),
    setRoom: (id, room, on) => drive.setRoom(id, String(room), Boolean(on)),
    look: (id) => drive.look(id),
    changedSince: (id, since) => drive.changedSince(id, Number(since) || null),
    dates: (from, to, options) => drive.dates(from, to, options || {}),
    moveDate: (date, to) => drive.moveDate(date || {}, to),
    addProjectEvent: (id, fields) => drive.addProjectEvent(id, fields || {}),
    event: (calendar, id) => drive.event(calendar, String(id)),
    setEvent: (calendar, id, fields) => drive.setEvent(calendar, String(id), fields || null),
    queues: (only) => drive.queues(only || null),
    createQueue: (name, options) => drive.createQueue(name, options || {}),
    setUpQueue: (id, patch) => drive.setUpQueue(id, patch || {}),
    ask: (id, request) => drive.ask(id, request || {}),
    sayOn: (id, requestId, text, options) => drive.sayOn(id, requestId, text, options || {}),
    takeBack: (id, requestId) => drive.takeBack(id, requestId),
    handleRequest: (id, requestId, patch) => drive.handleRequest(id, requestId, patch || {}),
    acceptRequest: (id, requestId, into) => drive.acceptRequest(id, requestId, into || {}),
    passOn: (id, requestId, to) => drive.passOn(id, requestId, String(to)),
    everything: () => drive.everything(),
    changeTask: (board, id, patch) => drive.changeTask(board || null, id, patch || {}),
    myViews: () => drive.myViews(),
    setMyView: (view) => drive.setMyView(view || {}),
    dropMyView: (id) => drive.dropMyView(String(id)),
    cards: (id) => drive.cardsState(id || null),
    jot: (title, fields) => drive.jot(title, fields || {}),
    moveTask: (id, to) => drive.moveTask(id, to || null),
    whereIsTask: (id) => drive.whereIsTask(id),
    // (A project's lists, sprints and epics, for a task's own page.)
    boardOf: (id) => Y.encodeStateAsUpdate(drive.getDoc(id).ydoc),
    findTasks: (text, options) => drive.findTasks(text, options || {}),
    linkTasks: (id, to, type) => drive.linkTasks(id, to, String(type)),
    unlinkTasks: (id, to) => drive.unlinkTasks(id, to),
    whyNotWait: (id, on) => drive.whyNotWait(id, on),
    tasksAround: (id) => drive.tasksAround(id),
    moveAfter: (id) => drive.moveAfter(id),
    clashesOf: (id) => drive.clashesOf(id),
    putDates: (list) => drive.putDates(list || []),
    taskStory: (id) => drive.taskStory(id),
    sayOnTask: (id, text, how) => drive.sayOnTask(id, String(text || ''), how || null),
    myWork: () => drive.myWork(),
    summary: () => drive.summary(),
    setTaskDone: (boardId, cardId, done) => links.setTaskDone(boardId, cardId, Boolean(done))
  }
  handle('work', (_e, call, ...args) => {
    if (!Object.hasOwn(WORK_CALLS, call)) throw new Error($t('Unknown action.'))
    return WORK_CALLS[call](...args)
  })
  handle('drive:star', (_e, docId, on) => drive.star(docId, on))
  handle('drive:layout', () => drive.layout())
  handle('drive:setLayout', (_e, value) => drive.setLayout(value))
  handle('drive:copyInvite', (_e, docId, role, options) => {
    const invite = drive.invite(docId, role, options || {})
    if (invite) clipboard.writeText(invite)
    return invite
  })
  handle('links:list', (_e, docId) => drive.links(docId))
  handle('links:copy', (_e, id) => { const link = drive.linkText(id); if (link) clipboard.writeText(link); return Boolean(link) })
  handle('links:stop', (_e, docId, id) => drive.stopLink(docId, id))
  registerWebLinks(handle, main)
  handle('access:log', (_e, docId) => drive.accessLog(docId))
  handle('access:log-save', (_e, docId, csv) => saveAs(`${drive.describe(docId)?.title || $t('File')} access`, 'csv', '\uFEFF' + String(csv), 'CSV'))
  handle('access:take', (_e, docId, allow) => drive.setTakeAllowed(docId, Boolean(allow)))
  // Organizations (Settings → Organization).
  const ORG_CALLS = new Set(['orgs', 'createOrg', 'renameOrg', 'setOrgAdmin', 'setOrgGroup', 'removeOrgGroup', 'setInGroup', 'createOrgFolder', 'createOrgQueue', 'addOrgFolder', 'removeOrgFolder', 'setOrgAccess', 'setOrgRules', 'removeFromOrg', 'orgLog', 'setOrgCompany', 'orgOpened', 'putBackHeld', 'approveRequest', 'declineRequest'])
  handle('org', (_e, call, ...args) => {
    if (call === 'levels') return ORG_LEVELS
    if (call === 'orgInvite') { const link = drive.orgInvite(...args); clipboard.writeText(link); return link }
    if (call === 'signIn') return drive.orgSignInPage(String(args[0])).then((page) => webSignIn.prove(page)).then((note) => drive.proveIn(String(args[0]), note)).finally(() => showWindow())
    if (!ORG_CALLS.has(call)) throw new Error($t('Unknown action.'))
    return drive[call](...args)
  })
  handle('person:swap-places', (_e, oldId, newId) => drive.swapPlaces(String(oldId), String(newId)))
  handle('person:swap', (_e, oldId, newId, name) => {
    const r = drive.swapPerson(String(oldId), String(newId), String(name || '').slice(0, 80))
    if (r.links.length) clipboard.writeText(r.links.join('\n'))
    return { done: r.done, left: r.left, links: r.links.length }
  })
  handle('person:number', (_e, userId) => drive.checkNumber(userId))
  handle('person:checked', () => drive.checked())
  handle('person:check', (_e, userId, name) => drive.setChecked(userId, name))

  // The passphrase (lock.js).
  const lockState = () => ({ on: lock.on, idleMinutes: lock.on ? lock.idleMinutes : 15, choices: IDLE_MINUTES, min: MIN_PASSPHRASE, keychain: hasKeychain(), backedUp: Boolean(backups?.status().on) })
  handle('lock:state', lockState)
  handle('lock:now', () => { setImmediate(lockNow) })
  handle('lock:idle', (_e, minutes) => { lock.setIdleMinutes(Number(minutes)); return lockState() })
  handle('lock:set', async (_e, { now = '', next = '' } = {}) => {
    const dir = app.getPath('userData')
    if (lock.on && !(await lock.unlock(now))) throw new Error($t('Incorrect passphrase.'))
    if (next) {
      if (startsAlone.on) await startsAlone.set(false)
      await lock.set(next, storageKey, { idleMinutes: lock.on ? lock.idleMinutes : 15 })
      // Only now, with the passphrase known to work: the other copy goes.
      for (const f of ['storage.key.sealed', 'storage.key']) await fs.rm(path.join(dir, f), { force: true })
    } else if (lock.on) { keepKey(dir, storageKey); lock.remove() }
    return lockState()
  })
  handle('request:approve', (_e, docId, userId, role) => drive.approveRequest(docId, userId, role))
  handle('request:decline', (_e, docId, userId) => drive.declineRequest(docId, userId))

  // Opening a document hands the window a full copy plus current presence.
  // From then on, updates flow both ways as small binary messages.
  handle('doc:open', async (_e, docId, clientId) => {
    // (An upload in a format of its own is shown in the app for it.)
    const stored = localDocs?.has(docId) ? null : await storedDocs.open(docId)
    if (localDocs?.has(docId)) return localDocs.state(docId)
    const doc = drive.getDoc(docId)
    if (!doc && drive.describe(docId)?.ended) throw new Error($t('Your access to this file ended, and the owner asked for your copy to be deleted. You can remove it from your Drive.'))
    if (!doc) throw new Error($t('This file is no longer in your Drive.'))
    const org = drive.orgOf(docId)
    if (org && !lock.on && drive.orgRules(org).passphrase) throw new Error($t('The organization that owns this file requires a passphrase on this computer. Set one in Settings → Security.'))
    if (org && !drive.orgSignedIn(org).ok) throw new Error($t('The organization that owns this file asks you to sign in with your company account. Go to Settings → Organization.'))
    openDocs.add(docId)
    drive.setOpen(docId, true)
    drive.engine.registerLocalClient(docId, clientId)
    drive.touchPerson(docId)
    drive.markOpened(docId)
    try { forms.setup(docId) } catch {} // a form's owner makes its response key the first time
    const states = [...doc.awareness.getStates().keys()]
    return {
      state: stored?.state || Y.encodeStateAsUpdate(doc.ydoc),
      awareness: awarenessProtocol.encodeAwarenessUpdate(doc.awareness, states),
      file: { ...drive.describe(docId), ...(stored ? { kind: stored.kind, stored: { left: stored.left ? leftOut(stored.left) : '' } } : {}) }
    }
  })
  handle('doc:close', (_e, docId) => { runs?.close(docId); if (localDocs?.has(docId)) return localDocs.close(docId); openDocs.delete(docId); drive.setOpen(docId, false); seen(docId) })
  handle('doc:seeing', (_e, docId, on) => { if (on) seeing.add(String(docId)); else seen(String(docId)) })
  handle('doc:since', (_e, docId, at) => drive.sinceLast(String(docId), Number(at) || null))

  // Sharing and access (owner actions are checked again in the engine).
  handle('member:role', (_e, docId, userId, role) => drive.setMemberRole(docId, userId, role))
  handle('member:remove', (_e, docId, userId, options) => drive.removeMember(docId, userId, options || {}))
  handle('member:access', (_e, docId, userId, options) => drive.setMemberAccess(docId, userId, options || {}))
  handle('guests:end', (_e, mirrorId) => drive.guests.end(mirrorId))
  handle('member:transfer', (_e, docId, userId) => drive.transferOwnership(docId, userId))
  handle('invites:reset', (_e, docId) => drive.resetInvites(docId))
  handle('file:syncMode', (_e, docId, mode) => drive.setSyncMode(docId, mode))
  handle('history:list', (_e, docId) => drive.versions(docId))
  handle('history:get', (_e, docId, id) => drive.version(docId, id))
  handle('history:restore', (_e, docId, id) => drive.restoreVersion(docId, id))
  handle('history:name', (_e, docId, id, label) => drive.nameVersion(docId, id, label))
  handle('conflicts:list', (_e, docId) => drive.conflicts(docId))
  handle('conflicts:resolve', (_e, docId, id, choice) => drive.resolveConflict(docId, id, choice))

  registerLanguage(handle)
  registerComputers(handle, main)
  registerViewing(handle, main)
  registerLocal(handle, main)
  registerHelpers(handle, main)
  registerMail(handle, main)
  registerPaint(handle, main)
  registerRunning(handle, main)
  registerMedia(handle, main)

  handle('updates:state', () => updates?.state || null)
  handle('updates:install', () => updates?.install(() => app.quit()))
  handle('updates:open', () => { if (updates) shell.openExternal(updates.state.url) })
  // Uploaded files. Size limits, approval and free-space checks are in
  // drive/files.js; here are the dialogs and opening them.
  handle('files:uploadVersion', async (_e, docId) => {
    const { canceled, filePaths } = await dialog.showOpenDialog(win, { title: $t('Upload a new version'), properties: ['openFile'] })
    if (canceled || !filePaths[0]) return false
    await drive.uploadVersion(docId, filePaths[0])
    return true
  })
  handle('files:approve', (_e, docId) => drive.approveDownload(docId))
  handle('files:removeCopy', (_e, docId) => drive.removeDownloadedCopy(docId))
  handle('files:save', async (_e, docId) => {
    const st = drive.describe(docId)?.upload
    if (!st?.ready) throw new Error($t('This file isn’t on this computer yet.'))
    const { canceled, filePath } = await dialog.showSaveDialog(win, { defaultPath: path.join(app.getPath('downloads'), safeFileName(st.name)) })
    if (canceled || !filePath) return null
    await drive.uploads.saveTo(docId, filePath)
    return path.basename(filePath)
  })
  // Opens a copy with the program your computer uses for that kind of file.
  // Never for kinds that can run code: those can only be saved.
  handle('files:open', async (_e, docId) => {
    const st = drive.describe(docId)?.upload
    if (!st?.ready) throw new Error($t('This file isn’t on this computer yet.'))
    if (fileKind(st.name).risky) throw new Error($t('This type of file can run programs, so commonplace won’t open it. Save a copy instead, and open it only if you trust it.'))
    const dir = path.join(app.getPath('temp'), 'commonplace-open', docId)
    await fs.mkdir(dir, { recursive: true })
    const target = await drive.uploads.saveTo(docId, path.join(dir, safeFileName(st.name)))
    const problem = await shell.openPath(target)
    if (problem) throw new Error(problem)
  })
  // A preview inside the window: images, video, audio and PDFs streamed
  // from disk at any size; any text (code included, since it's only shown,
  // never run) highlighted, up to 2 MB of it.
  // early: one that's still arriving too, if it can play meanwhile.
  const previewUpload = (docId, { early = false } = {}) => {
    const st = drive.describe(docId)?.upload
    if (early && st && !st.ready && !st.hold && playsEarly(fileKind(st.name).ext)) return { kind: viewerFor(fileKind(st.name).ext), src: fileUrl(docId, st.name, String(st.at || '')) }
    if (!st?.ready) return null
    if (storedDocs.kindOf(docId)) return { kind: 'app' }
    const { ext } = fileKind(st.name)
    if (ext === 'eml' || ext === 'mbox' || ext === 'emlx' || ext === 'msg' || ext === 'pst' || ext === 'ost') return { kind: 'mail' } // (read with mail:archive)
    if (viewerKind(ext)) return { kind: 'view', view: viewerKind(ext), name: st.name, codeEditable: CODE_TOO.has(ext) && st.size <= MAX_CODE_BYTES } // (viewers.js)
    if (isPage(st.name)) return { kind: 'page', src: `${PAGE_SCHEME}://${docId}/`, editable: st.size <= MAX_CODE_BYTES }
    const viewer = viewerFor(ext)
    if (viewer) return { kind: viewer, src: fileUrl(docId, st.name, String(st.at || '')), convert: viewer === 'book' && ext !== 'epub' ? ext : null }
    const head = drive.uploads.range(docId, 0, 64 * 1024 - 1)
    if (!head || !looksLikeText(Buffer.concat([...head.chunks()]))) return null
    const r = drive.uploads.range(docId, 0, 2 * 1024 * 1024 - 1)
    return { kind: 'text', text: decodeText(Buffer.concat([...r.chunks()])), cut: r.size > r.length, name: st.name, editable: st.size <= MAX_CODE_BYTES }
  }
  handle('page:keep', (_e, id, data) => keepForPage(id, data))
  handle('files:preview', (_e, docId, o) => previewUpload(docId, { early: o?.early === true }))
  // A look at a file without opening it (renderer/look.js): how it's shown,
  // and what that needs. Nothing about the file changes, not even when it
  // was last opened.
  const peekDoc = async (app, ydoc, title) => {
    const out = { kind: 'doc', of: app.kind, name: app.name, title }
    if (app.kind === 'markdown' || app.kind === 'paged' || app.kind === 'code') return { ...out, text: app.disk.read(ydoc).slice(0, 400000) }
    if (app.kind === 'sheet') { const rows = parseCsv(app.disk.read(ydoc)); return { ...out, rows: rows.slice(0, 200).map((r) => r.slice(0, 40).map((c) => String(c).slice(0, 200))), more: rows.length > 200 } }
    return { ...out, state: Y.encodeStateAsUpdate(ydoc), preview: app.preview?.(ydoc) || '' }
  }
  handle('files:peek', async (_e, src) => {
    if (src?.docId) {
      const docId = String(src.docId)
      const f = drive.describe(docId)
      if (f?.kind === 'file') {
        if (!f.upload?.ready) return { why: $t('This file isn’t on this computer yet. Open it to see its progress.') }
        const stored = await storedDocs.open(docId)
        if (stored) {
          const ydoc = new Y.Doc()
          Y.applyUpdate(ydoc, stored.state)
          return peekDoc(APPS.find((a) => a.kind === stored.kind), ydoc, f.title)
        }
        const p = previewUpload(docId)
        return p ? { id: docId, ...p } : {}
      }
      const doc = drive.getDoc(docId)
      const app = APPS.find((a) => a.kind === f?.kind)
      if (!doc || !app) throw new Error($t('This file is no longer here.'))
      if (isPage(f.title)) return { kind: 'page', id: docId }
      return peekDoc(app, doc.ydoc, f.title)
    }
    const info = localDocs.describe(String(src?.rootId), String(src?.rel))
    if (info.docId) {
      const { app, ydoc } = await localDocs.peek(info)
      try { return await peekDoc(app, ydoc, info.name) } finally { ydoc.destroy() }
    }
    return info.viewer && info.viewer !== 'mail' ? { kind: info.viewer, id: info.id, src: info.src, view: info.view, convert: info.convert } : {}
  })
  // An uploaded text file as a commonCode file, to edit together (the
  // upload stays as it is).
  handle('files:toCode', async (_e, docId) => {
    const st = drive.describe(docId)?.upload
    if (!st?.ready) throw new Error($t('This file isn’t on this computer yet.'))
    if (st.size > MAX_CODE_BYTES) throw new Error($t('This file is too large to edit here. Save a copy and open it in another editor.'))
    const bytes = drive.uploads.read(docId, MAX_CODE_BYTES)
    if (!bytes || !looksLikeText(bytes)) throw new Error($t('This isn’t a text file.'))
    return drive.createFromText('code', st.name, decodeText(bytes), { folderId: drive.describe(docId).folderId })
  })
  // Calls (renderer/calls.js): WebRTC between the people in a file or a
  // shared folder, set up through the file's own connections.
  handle('call:config', () => ({ iceServers: drive.network.get().stun.map((urls) => ({ urls })), relaysOnly: drive.network.get().relaysOnly, me: { userId: drive.identity.userId, deviceId: drive.device.id } }))
  handle('call:signal', (_e, docId, data, to) => drive.engine.signal(String(docId), data, to && typeof to === 'object' ? { userId: String(to.userId), deviceId: to.deviceId ? String(to.deviceId) : null } : null))
  handle('call:screens', async () => (await desktopCapturer.getSources({ types: ['screen', 'window'], thumbnailSize: { width: 320, height: 200 } })).map((s) => ({ id: s.id, name: s.name, thumb: s.thumbnail.toDataURL() })))
  handle('call:pick-screen', (_e, id) => { pickedScreen = typeof id === 'string' ? id : null })
  // Another file this one is compared with, or filled from (other-files.js).
  handle('doc:state', (_e, docId) => {
    const doc = drive.getDoc(String(docId))
    if (!doc) throw new Error($t('This file is no longer in your Drive.'))
    return Y.encodeStateAsUpdate(doc.ydoc)
  })
  // What a file shows, whichever way it's kept: { kind, state }, or { text }.
  handle('doc:shown', async (_e, docId) => {
    const file = drive.describe(String(docId))
    if (!file) throw new Error($t('This file is no longer in your Drive.'))
    if (file.kind === 'code') return { text: drive.getDoc(file.docId).ydoc.getText('source').toString() }
    if (file.kind !== 'file') return { kind: file.kind, state: Y.encodeStateAsUpdate(drive.getDoc(file.docId).ydoc) }
    if (!file.upload?.ready) throw new Error($t('This file isn’t on this computer yet.'))
    // (A video's cuts and titles are kept beside it.)
    if (file.upload.kind === 'video') return { kind: 'video', state: Y.encodeStateAsUpdate(drive.getDoc(file.docId).ydoc) }
    const stored = await storedDocs.open(file.docId)
    if (stored) return { kind: stored.kind, state: stored.state }
    const bytes = file.upload.size <= MAX_CODE_BYTES ? drive.uploads.read(file.docId, MAX_CODE_BYTES) : null
    if (!bytes || !looksLikeText(bytes)) throw new Error($t('This file can’t be shown as a web page.'))
    return { text: decodeText(bytes) }
  })
  handle('other:pick', async (_e, what) => {
    const kind = KINDS[what]
    if (!kind) return null
    const { canceled, filePaths } = await dialog.showOpenDialog(win, { title: what === 'table' ? $t('Choose a spreadsheet') : $t('Choose a document'), properties: ['openFile'], filters: [{ name: kind.name, extensions: kind.extensions }] })
    return canceled || !filePaths[0] ? null : readOther(filePaths[0], what)
  })
  handle('letters:make', async (_e, job, each, docId) => {
    const ydoc = drive.getDoc(String(docId))?.ydoc
    const work = { ...job, look: ydoc ? readLook(ydoc) : null }
    if (!each) { const saved = await saveAs(`${job.title} (letters)`, 'docx', await letters(work), $t('Word document')); return saved && $t('Saved {saved}', { saved }) }
    const { canceled, filePaths } = await dialog.showOpenDialog(win, { title: $t('Choose a folder for the letters'), buttonLabel: $t('Choose this folder'), properties: ['openDirectory', 'createDirectory'] })
    if (canceled || !filePaths[0]) return null
    const n = await letterFiles(work, filePaths[0])
    return $t('Made {n, plural, one {# file} other {# files}} in {basename}', { n, basename: path.basename(filePaths[0]) })
  })
  // Text the window made (highlights, say), saved where the person picks.
  handle('files:save-text', async (_e, name, content) => {
    const ext = path.extname(String(name)).slice(1) || 'txt'
    const { canceled, filePath } = await dialog.showSaveDialog(win, { title: $t('Save'), defaultPath: String(name).replace(/[/\\]/g, '-'), filters: [{ name: ext.toUpperCase(), extensions: [ext] }] })
    if (canceled || !filePath) return null
    await fs.writeFile(filePath, String(content ?? ''), 'utf8')
    return path.basename(filePath)
  })
  // My private highlights and notes on a file.
  handle('notes:mine', (_e, fileId) => drive.myNotes(String(fileId)))
  handle('notes:add', (_e, fileId, note) => drive.addMyNote(String(fileId), note || {}))
  handle('notes:update', (_e, fileId, id, patch) => drive.updateMyNote(String(fileId), String(id), patch || {}))
  handle('notes:remove', (_e, fileId, id) => drive.removeMyNote(String(fileId), String(id)))
  // Time spent reading in commonBooks.
  handle('reading:log', (_e, fileId, more) => drive.logReading(fileId ? String(fileId) : null, more || {}))
  handle('reading:all', () => drive.readingLog())
  handle('reading:forget', () => drive.forgetReading())
  handle('notes:place', (_e, fileId) => drive.myPlace(String(fileId)))
  handle('notes:set-place', (_e, fileId, place) => drive.setMyPlace(String(fileId), place || {}))
  // Chat in shared folders.
  // Messages (drive/parts/messages.js).
  const TALK = {
    list: () => drive.talks(),
    people: () => drive.peopleToMessage(),
    read: (id) => drive.readTalk(String(id)),
    send: (id, text, { replaces = null, to = null, file = null } = {}) => drive.sendMessage(String(id), String(text ?? ''), { replaces: typeof replaces === 'string' ? replaces : null, to: typeof to === 'string' ? to : null, file: file ? { docId: String(file.docId), role: ['editor', 'commenter'].includes(file.role) ? file.role : 'viewer' } : null }),
    photo: (id, name, bytes, text, to) => withFile(String(name || 'photo.png'), Buffer.from(bytes), (file) => drive.sendPhoto(String(id), file, String(text ?? ''), typeof to === 'string' ? to : null)),
    react: (id, messageId, mark) => drive.react(String(id), String(messageId), String(mark)),
    picture: (id, messageId) => drive.talkPicture(String(id), String(messageId)),
    open: (id, messageId) => drive.openSentFile(String(id), String(messageId)),
    seen: (id) => drive.markTalkRead(String(id)),
    hide: (id) => drive.hideTalk(String(id)),
    group: (title, people) => drive.createGroup(title, (people || []).map(String)),
    add: (id, people) => drive.addToGroup(String(id), (people || []).map(String)),
    remove: (id, userId) => drive.removeFromGroup(String(id), String(userId)),
    rename: (id, title) => drive.rename(String(id), String(title).slice(0, 80)),
    link: (id) => drive.inviteToGroup(String(id)),
    leave: (id) => drive.leaveGroup(String(id)),
    receipts: () => drive.readReceipts,
    setReceipts: (on) => drive.setReadReceipts(on)
  }
  handle('talk', (_e, call, ...args) => {
    if (!Object.hasOwn(TALK, call)) throw new Error('unknown call')
    return TALK[call](...args)
  })
  handle('chat:info', (_e, spaceId) => drive.chatInfo(String(spaceId)))
  handle('chat:send', (_e, spaceId, text, replaces, to) => drive.sendChat(String(spaceId), String(text ?? ''), { replaces: typeof replaces === 'string' ? replaces : null, to: typeof to === 'string' ? to : null }))
  // Open folders: a shared folder (or My Drive: null) as real files.
  handle('open:list', () => drive.listOpenFolders())
  // A folder with files in it already: { notEmpty, root }, for the window
  // to ask, then again with adopt (its files join the space where they are).
  handle('open:start', async (_e, spaceId, options = {}) => {
    let root = options.root
    if (!root) {
      const { canceled, filePaths } = await dialog.showOpenDialog(win, { title: $t('Keep as files in…'), buttonLabel: $t('Keep files here'), properties: ['openDirectory', 'createDirectory'] })
      if (canceled || !filePaths[0]) return null
      root = filePaths[0]
    }
    try {
      await drive.openFolder(spaceId, String(root), { adopt: Boolean(options.adopt) })
    } catch (err) {
      if (err.code === 'NOT_EMPTY') return { notEmpty: true, root, count: fsSync.readdirSync(root).filter((n) => !n.startsWith('.')).length }
      throw err
    }
    return { root }
  })
  // A folder on this computer, shared: a new shared folder, kept as files
  // right there (its files join it where they are). It leaves On this
  // computer: it's in Shared folders now.
  handle('local:share', async (_e, id) => {
    const { root, abs } = localFolders.resolve(String(id), '')
    const spaceId = await drive.createSharedFolder(root.name, null)
    await drive.openFolder(spaceId, abs, { adopt: true })
    localFolders.remove(root.id)
    send('local:roots', localFolders.roots())
    return spaceId
  })
  handle('open:stop', (_e, spaceId) => drive.closeOpenFolder(spaceId))
  handle('open:reveal', (_e, spaceId) => { const s = drive.listOpenFolders().find((x) => x.spaceId === (spaceId || null)); if (s) shell.openPath(s.root) })
  handle('open:allow', (_e, spaceId, allowed) => drive.setFolderOpen(spaceId, Boolean(allowed)))
  handle('storage:usage', () => drive.storageUsage())
  handle('network:get', () => drive.networkInfo())
  handle('network:check', (_e, docId) => drive.checkConnection(docId ? String(docId) : null))
  handle('network:set', (e, patch) => drive.setNetwork(patch))
  handle('network:forget', () => drive.forgetNetworkNodes())
  handle('storage:settings', (_e, patch) => drive.setStorageSettings(patch || {}))
  handle('drive:keepSyncing', (_e, docId) => drive.keepSyncing(docId))
  handle('drive:keepSyncingFolder', (_e, folderId) => drive.keepSyncingFolder(folderId))
  handle('policy:get', () => ({ ...drive.policySettings(), fields: POLICY_FIELDS, groups: POLICY_GROUPS, levels: POLICY_LEVELS }))
  handle('policy:set', (_e, patch) => drive.setPolicy(patch))
  handle('policy:reset', () => drive.resetPolicy())
  handle('people:block', (_e, userId, name) => drive.block(userId, name))
  handle('people:unblock', (_e, userId) => drive.unblock(userId))
  const appSettings = (s = readSettings()) => ({ spellcheck: s.spellcheck !== false, readPictures: s.readPictures !== false, onlineMaps: s.onlineMaps ?? null, globeMaps: s.globeMaps !== false, theme: THEMES.includes(s.theme) ? s.theme : 'system' })
  handle('settings:get', () => appSettings())
  handle('settings:set', (_e, patch = {}) => {
    const changes = {}
    if ('readPictures' in patch) changes.readPictures = patch.readPictures !== false
    if ('onlineMaps' in patch) changes.onlineMaps = patch.onlineMaps === true
    if ('globeMaps' in patch) changes.globeMaps = patch.globeMaps !== false
    if ('spellcheck' in patch) changes.spellcheck = patch.spellcheck !== false
    if (THEMES.includes(patch.theme)) changes.theme = patch.theme
    const next = appSettings(writeSettings(changes))
    win?.webContents.session.setSpellCheckerEnabled(next.spellcheck)
    nativeTheme.themeSource = next.theme
    return next
  })
  handle('templates:list', () => drive.templates.list())
  handle('templates:create', (_e, id, folderId) => drive.templates.create(id, { folderId }))
  handle('templates:save', (_e, docId, name, description) => drive.templates.save(docId, { name, description }))
  handle('templates:remove', (_e, id) => drive.templates.remove(id))
  handle('file:copy', (_e, docId) => drive.copy(docId))
  handle('activity:list', () => drive.activity.list())
  handle('activity:read', (_e, ids) => drive.activity.markRead(Array.isArray(ids) ? ids.filter((x) => typeof x === 'string') : null))

  // commonForms: the keys live here, so answers are sealed and opened here.
  handle('forms:submit', (_e, docId, answers) => forms.submit(docId, answers))
  // Pages written from what's in other files (written-pages.js).
  handle('pages:meeting', (_e, calendarId, eventId, day) => writtenPages(drive).meeting(calendarId, eventId, day))
  handle('pages:project', (_e, docId) => writtenPages(drive).projectUpdate(docId))
  handle('pages:jot', (_e, text) => writtenPages(drive).jot(text))
  handle('forms:table', (_e, docId) => formTable(drive, automations, docId))
  handle('forms:responses', (_e, docId) => forms.responses(docId))
  handle('links:boards', () => links.boards())
  handle('links:calendars', () => links.calendars())
  handle('links:addCards', (_e, boardId, listId, items, from) => links.addCards(boardId, listId, items, from))
  handle('links:addEvent', (_e, calendarId, event) => links.addEvent(calendarId, event))
  handle('contacts:all', () => contacts.all())
  handle('contacts:people', () => contacts.people())
  handle('contacts:add', (_e, fields, docId) => contacts.add(fields && typeof fields === 'object' ? fields : {}, docId ? String(docId) : null))
  handle('wiki:pages', (_e, docId) => links.wikiPages(String(docId)))
  handle('wiki:query', (_e, docId, rule) => links.wikiQuery(String(docId), rule && typeof rule === 'object' ? rule : {}))
  handle('wiki:backlinks', (_e, docId) => links.backlinks(String(docId)))
  handle('words:shown', (_e, docId) => { if (!drive.mayTake(String(docId))) throw new Error($t('The owner doesn’t allow text to be copied from this file.')); return drive.words.inPicture(String(docId)) })
  handle('words:find', (_e, q) => drive.words.find(String(q || '').slice(0, 200)))
  handle('wiki:new-page', (_e, docId, title, options) => links.newPage(String(docId), String(title || ''), options || {}))

  // The storage limit (drive/room.js).
  handle('room:status', async () => { await drive.uploads.room.look(); return drive.uploads.room.status() })
  handle('room:limit', (_e, bytes) => drive.uploads.room.setLimit(bytes))
  handle('room:pin', (_e, id, on) => drive.uploads.room.setPinned(String(id), Boolean(on)))
  handle('room:choices', async () => { await drive.uploads.room.look(); return drive.uploads.room.choices() })
  handle('room:remove', (_e, ids) => drive.uploads.room.remove((Array.isArray(ids) ? ids : []).map(String)))

  // Recovery (drive/backup.js): a key, which opens what's left on my
  // always-on computers, and a backup file if there's one.
  const backupTo = async () => {
    const { canceled, filePath } = await dialog.showSaveDialog(win, {
      title: $t('Save your backup'),
      defaultPath: path.join(app.getPath('documents'), $t('commonplace backup.cpbackup')),
      filters: [{ name: $t('commonplace backup'), extensions: ['cpbackup'] }]
    })
    return canceled || !filePath ? null : filePath
  }
  handle('backup:status', () => backups.status())
  handle('backup:create', async (_e, { file = true } = {}) => {
    const to = file ? await backupTo() : null
    return file && !to ? null : backups.create(to)
  })
  handle('backup:file', async () => { const to = await backupTo(); return to ? backups.addFile(to) : null })
  handle('backup:refresh', () => backups.refresh())
  handle('backup:stop', () => backups.stop())
  handle('backup:pick', async () => {
    const { canceled, filePaths } = await dialog.showOpenDialog(win, {
      title: $t('Choose your backup'),
      properties: ['openFile'],
      filters: [{ name: $t('commonplace backup'), extensions: ['cpbackup'] }, { name: $t('All files'), extensions: ['*'] }]
    })
    return canceled || !filePaths[0] ? null : filePaths[0]
  })
  // With a file, from it; without one, from an always-on computer.
  handle('backup:restore', async (_e, file, recoveryKey) => {
    if (!drive.isEmpty) throw new Error($t('This computer already has files. A backup can be restored only on a computer with an empty Drive.'))
    const found = file ? readBackupFile(file, recoveryKey) : await findInSafe(recoveryKey, { swarm: ownSwarm() })
    if (!found) throw new Error($t('Nothing was found for this recovery key. Check the key, and that the always-on computer is turned on and connected to the internet.'))
    const result = await restoreBackup({ payload: found.payload, recoveryKey, dataDir: app.getPath('userData'), beforeInstall: () => { openDocs.clear(); return (mail?.destroy(), drive.stop()) } })
    await startDrive()
    if (file) backups.adopt(file, found.lock, recoveryKey); else backups.adoptKey(recoveryKey)
    win?.webContents.reload()
    return result
  })
  ipcMain.on('docs:shown', (_e, ids) => { shownDocs = new Set(Array.isArray(ids) ? ids.map(String) : []) })
  ipcMain.on('doc:update', (_e, docId, update) => localDocs?.has(docId) ? localDocs.apply(docId, update) : drive.engine.applyLocalUpdate(docId, update, 'renderer'))
  ipcMain.on('cards:update', (_e, id, update) => drive.applyCards(id || null, update))
  ipcMain.on('doc:awareness', (_e, docId, update) => localDocs?.has(docId) ? localDocs.awareness(docId, update) : drive.engine.applyLocalAwareness(docId, update, 'renderer'))
}

let backups = null
let forms = null
let links = null
let contacts = null
let reminders = null
let automations = null

// COMMONPLACE_BOOTSTRAP=host:port[,host:port] joins a private DHT instead of
// the public one (for testing, or a group running its own bootstrap node).
const swarmOptions = () => privateNetwork()?.() || {}

// Linking computers, and this one as an always-on computer, use network
// connections of their own, with the same bootstrap addresses as the rest.
function ownSwarm () {
  const env = swarmOptions()
  if (env.dht || env.bootstrap) return env
  const { bootstrap } = new NetworkSettings(app.getPath('userData')).swarmOptions()
  return bootstrap ? { bootstrap } : {}
}

// ---- always-on computers -----------------------------------------------------------

let hereOn = null // this computer as one
let words = null // asks whether two screens show the same words
let tray = null

// Whether others count on this computer: my other computers, or people it
// keeps files for.
const staysOn = new StaysOn({ read: readSettings, write: writeSettings, counted: () => hereOn?.on || drive?.isHome })
// (Its home server with nobody signed in: home-alone.js.)
const filesRoot = () => process.env.COMMONPLACE_FILES_ROOT || path.join(app.getPath('home'), 'commonplace')
// (The sandbox is for web pages. There are none, and some Linux systems end a
// program that can't have one.)
const WINDOWLESS = process.platform === 'linux' ? ['--no-sandbox', '--home'] : ['--home']
const startsAlone = new StartsAlone({ dir: app.getPath('userData'), program: () => (app.isPackaged ? [process.env.APPIMAGE || process.execPath, ...WINDOWLESS, app.getPath('userData'), filesRoot()] : null), key: () => storageKey, locked: () => lock.on })

// With no window to see, files on disk are looked at less often
// (drive/open-folders.js).
function lookedAt () { if (drive) drive.openFolders.shown = BrowserWindow.getAllWindows().some((w) => w.isVisible() && !w.isMinimized()) }
app.on('browser-window-created', (_e, w) => { for (const on of ['show', 'hide', 'minimize', 'restore', 'closed']) w.on(on, () => setImmediate(lookedAt)) })

function countedOnChanged () { staysOn.update(); updateTray() }

// Resolves to whether the person said they match; no longer waits once
// signal says it's over.
function askWords (question, signal) {
  const asked = words.ask(question)
  signal?.addEventListener('abort', () => asked.over())
  return asked.answer
}

// While others count on this computer, commonplace lives on in the tray when
// its window closes.
function updateTray () {
  if (!staysOn.on) { tray?.destroy(); tray = null; return }
  const says = drive?.isHome ? $t('commonplace is your home server') : $t('commonplace is keeping files for others')
  if (tray) { tray.setToolTip(says); return }
  tray = new Tray(nativeImage.createFromPath(ICON).resize({ width: 16, height: 16 }))
  tray.setToolTip(says)
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: $t('Open commonplace'), click: showWindow },
    { type: 'separator' },
    { label: startsAlone.on ? $t('Quit') : $t('Quit (stops keeping files)'), click: () => app.quit() }
  ]))
  tray.on('click', showWindow)
}

// The Drive this computer has, as commonplace starts. Its key can be out of
// reach for a moment (a keychain that's locked, or not running yet): that's
// said, and can be tried again, instead of a window that never comes.
async function openOwnDrive () {
  for (;;) {
    try {
      storageKey = lock.on ? await askToUnlock() : keychainKey(app.getPath('userData'))
      await startDrive()
      return true
    } catch (err) {
      console.error('[commonplace] opening the Drive', err)
      const { response } = await dialog.showMessageBox({ type: 'error', title: 'commonplace', message: $t('Your Drive couldn’t be opened'), detail: `${err.message}\n\n${$t('Your files haven’t been changed. If this computer’s keychain is locked, unlock it and try again.')}`, buttons: [$t('Try again'), $t('Quit')], defaultId: 0, cancelId: 1, noLink: true })
      if (response === 1) { app.quit(); return false }
    }
  }
}

async function startDrive () {
  // COMMONPLACE_CHECKPOINT_SECONDS shortens the pause before a version is saved (for testing).
  const pause = Number(process.env.COMMONPLACE_CHECKPOINT_SECONDS) * 1000
  // (Spaces are kept as real files in ~/commonplace unless Sealed or stopped.)
  mapTiles = new MapTiles({ dir: path.join(app.getPath('userData'), 'map-tiles'), key: storageKey, version: app.getVersion(), allowed: () => readSettings().onlineMaps === true, server: process.env.COMMONPLACE_MAP_SERVER || undefined })
  drive = new Drive({ dataDir: app.getPath('userData'), storageKey, filesRoot: filesRoot(), shownWhole, apps: APPS, swarm: swarmOptions(), history: pause ? { idleMs: pause } : {}, makeThumb, clearTemp, readWords: wordsOf, wordsShown: { may: mayShowWords, read: wordsShown, when: () => readSettings().readPictures !== false && !powerMonitor.isOnBatteryPower() }, appVersion: app.getVersion() })
  storedDocs = new StoredDocs({ drive, apps: new Map(APPS.map((a) => [a.kind, a])) })
  drive.on('error', (err) => console.error('[commonplace]', err))
  webSignIn = new WebSignIn({ open: openExternal, saved: { get: () => readSettings().signInApps || {}, set: (signInApps) => writeSettings({ signInApps }) } })
  mail = new Mail(drive, webSignIn)
  calendars?.destroy()
  calendars = new Calendars(drive, webSignIn)
  await localDocs?.destroy()
  localFolders = new LocalFolders({ dataDir: app.getPath('userData'), trash: (p) => shell.trashItem(p) })
  farFiles = new FarFiles({ drive, folders: localFolders, dir: path.join(app.getPath('userData'), 'opened'), send })
  drive.far.copyIn = (abs) => copyToDrive(abs).then((r) => r.docId)
  localDocs = new LocalDocs({ folders: localFolders, apps: drive.appsByType, send })
  // Another of my computers unlinked this one: sign out and delete it all here.
  drive.on('unlinked', () => {
    pendingNotice = $t('This computer was unlinked from your Drive on another computer, so its copy was deleted.')
    signOutAndWipe().catch((err) => console.error('[commonplace]', err))
  })
  // Another of my computers removed this one (protection on): say so, and
  // let the person choose; never wipe on someone else's word.
  drive.on('removed', () => send('drive:removed'))
  drive.on('message', ({ id, title, name, text }) => {
    if (!Notification.isSupported() || (win?.isFocused() && win.isVisible())) return
    const n = new Notification(unlocking ? { title: $t('New message in commonplace'), body: '', icon: ICON } : { title: title ? $t('{name} in {title}', { name, title }) : name, body: text, icon: ICON })
    n.on('click', () => { showWindow(); send('messages:open', id) })
    n.show()
  })
  drive.on('room', () => send('room:changed'))
  drive.on('home', () => { countedOnChanged(); send('home:changed') })
  drive.on('chat', (spaceId) => send('chat:changed', spaceId))
  drive.on('cards', (projectId, update, origin) => { if (origin !== 'renderer') send('cards:update', projectId, update) })
  drive.on('notes', (fileId) => send('notes:changed', fileId))
  drive.engine.on('signal', (docId, from, data) => { if (!data?.has && !data?.hasAll && !data?.reading && drive.files.get(docId)?.type !== 'org') send('call:signal', docId, from, data) })
  tell?.stop()
  tell = new TellWindow(() => ({ files: drive.listAgain(), rest: [drive.me(), drive.listFolders(), drive.activity.unread(), drive.orgs()] }), (...args) => send('drive:changed', ...args))
  drive.on('changed', () => { if (win) tell.soon() }) // (one that opens asks for it all)
  // Mentions, replies and comments on my files: a notification, unless I'm
  // looking at that very file.
  drive.activity.on('new', (items) => {
    for (const item of items) {
      if (['shared', 'overruled'].includes(item.kind) || !Notification.isSupported()) continue
      if (win?.isFocused() && shownDocs.has(item.docId)) continue
      const title = drive.files.get(item.docId)?.title || $t('Untitled')
      const head = { automation: item.docId ? `“${title}”` : $t('Automations'), mention: $t('{byName} mentioned you in “{title}”', { byName: item.byName, title }), reply: $t('{byName} replied in “{title}”', { byName: item.byName, title }), comment: $t('{byName} commented on “{title}”', { byName: item.byName, title }), request: $t('{byName} sent a request in “{title}”', { byName: item.byName, title }), requestReply: $t('{byName} replied to a request in “{title}”', { byName: item.byName, title }), requestState: $t('Your request: {about}', { about: String(item.about).toLowerCase() }), askApprove: $t('{byName} asks for your approval of “{title}”', { byName: item.byName, title }), askRead: $t('{byName} asks you to read “{title}”', { byName: item.byName, title }), approved: $t('{byName} approved “{title}”', { byName: item.byName, title }), notYet: $t('{byName} requested changes to “{title}”', { byName: item.byName, title }) }[item.kind]
      // (Locked: that something happened, not what.)
      const n = new Notification(unlocking ? { title: $t('New activity in commonplace'), body: '', icon: ICON } : { title: head, body: item.text, icon: ICON })
      n.on('click', () => { showWindow(); drive.activity.markRead([item.id]); if (item.docId) send('activity:open', item.docId, item.threadId); else send('automations:open') })
      n.show()
    }
  })
  drive.engine.on('update', (docId, update, origin) => {
    if (origin !== 'renderer' && origin !== 'disk' && openDocs.has(docId)) send('doc:update', docId, update)
  })
  drive.engine.on('awareness', (docId, update, origin) => {
    if (origin !== 'renderer' && openDocs.has(docId)) send('doc:awareness', docId, update)
  })
  hereOn?.meetDrive()
  await drive.start()
  drive.words.start()
  backups?.destroy()
  backups = new Backups({ drive, dataDir: app.getPath('userData') })
  forms = formServices(drive, { withFile })
  links = linkServices(drive)
  contacts = contactServices(drive)
  forms.watch()
  await startAi()
  webHost?.close()
  webHost = showThroughLinks(drive, { send, copies: lightCopies, setUpForm: forms.setup, toDraw, tell: (title) => { if (Notification.isSupported() && !win?.isFocused()) { const n = new Notification({ title: $t('Someone wants to view “{title}”', { title }), body: $t('They opened your browser link and are waiting for you to allow it.'), icon: ICON }); n.on('click', showWindow); n.show() } } })
  reminders?.destroy()
  reminders = new Reminders({
    drive,
    dataDir: app.getPath('userData'),
    notify: ({ title, body }) => { if (Notification.isSupported() && !unlocking) new Notification({ title, body, icon: ICON }).show() }
  })
  automations?.destroy()
  automations = new Automations({
    drive,
    links,
    answers: (docId) => forms.responses(docId),
    report: (docId) => writtenPages(drive).projectUpdate(docId),
    changed: () => send('automations:changed'),
    // (As news, so it's there to find later too.)
    tell: ({ text, docId }) => drive.activity.once([{ id: `automation:${Date.now()}:${Math.random()}`, kind: 'automation', docId, by: drive.identity.userId, text, at: Date.now() }])
  })
  backups.on('changed', (status) => send('backup:changed', status))
}

// What AI tools reach (ai/): open only once one's been let in.
async function startAi () {
  const dataDir = app.getPath('userData')
  await ai?.server.keep(false)
  const access = new AiAccess({ dataDir, drive: () => (unlocking ? null : drive), setTaskDone: (...args) => links.setTaskDone(...args), changed: () => send('ai:changed'), did: (entry) => send('ai:did', entry) })
  ai = { access, server: new AiServer({ access, dataDir, version: app.getVersion() }), bridge: placeBridge(path.join(here, 'ai-bridge.cjs'), dataDir) }
  try { await ai.server.keep(access.saved.clients.length > 0) } catch (err) { console.error('ai:', err) }
}

// After a move: this computer no longer holds the identity or any files.
async function signOutAndWipe () {
  const dir = app.getPath('userData')
  if (startsAlone.on) startsAlone.set(false).catch((err) => console.error('[commonplace]', err))
  openDocs.clear()
  await (mail?.destroy(), drive.stop())
  await fs.rm(path.join(dir, 'files'), { recursive: true, force: true })
  await fs.rm(path.join(dir, 'identity.json'), { force: true })
  // (What AI tools were let in to, and automations, go with it.)
  for (const file of ['ai.json', 'automations.json']) await fs.rm(path.join(dir, file), { force: true })
  backups?.stop() // the backup belongs to the identity that left
  await startDrive() // a fresh, empty Drive with a new identity
  win?.webContents.reload()
}

// Anything that isn't the main window (the audience's window while
// presenting) never navigates or opens windows of its own.
app.on('web-contents-created', (_e, contents) => {
  contents.on('will-navigate', (e) => e.preventDefault())
  contents.setWindowOpenHandler(() => ({ action: 'deny' }))
})

app.whenReady().then(async () => {
  nativeTheme.themeSource = THEMES.includes(readSettings().theme) ? readSettings().theme : 'system'
  if (process.platform === 'darwin' && !app.isPackaged) app.dock?.setIcon(ICON)
  updates = new Updates({
    root: app.isPackaged ? app.getAppPath() : path.resolve(here, '..', '..', '..'),
    version: app.getVersion(),
    packaged: app.isPackaged,
    logDir: app.getPath('logs'),
    onChange: (state) => send('updates:changed', state),
    enabled: () => drive?.policy.get('updateCheck') !== false,
    followMain: () => drive?.policy.get('followMain') === true,
    downloadDir: path.join(app.getPath('downloads')),
    installed: installedAs({ packaged: app.isPackaged }),
    autoInstall: () => drive?.policy.get('autoUpdate') !== false,
    openFile: async (file) => {
      const err = await shell.openPath(file)
      if (err) shell.showItemInFolder(file)
    }
  })
  const last = updates.takeLastResult()
  if (last) pendingNotice = last.ok ? 'commonplace was updated to the newest version.' : (app.isPackaged ? $t('commonplace couldn’t install the update and is still running the current version. It will try again. Details are in {log}.', { log: last.log }) : $t('commonplace couldn’t update itself. Run the install command again, or see {log} for details.', { log: last.log }))
  registerIpc()
  serveFiles(() => drive, lightCopies)
  servePages(() => drive, () => localDocs, path.join(app.getPath('userData'), 'kept-by-pages'))
  serveLocal(() => localFolders, () => farFiles)
  words = new WordsAsker({ send, show: () => showWindow() })
  hereOn = new HereAlwaysOn({ dir: path.join(app.getPath('userData'), 'always-on'), read: readSettings, write: writeSettings, swarm: ownSwarm, apps: APPS, version: app.getVersion(), storageKey: () => storageKey, drive: () => drive, ask: (question) => words.ask(question), changed: () => { send('here:changed', { ...hereOn.state(), atLogin: staysOn.atLogin }); countedOnChanged() } })
  lock = new Lock(app.getPath('userData'))
  // (The home server that ran until someone signed in lets go first.)
  await new Turn(app.getPath('userData')).take({ ask: true }).catch((err) => console.error('[commonplace]', err))
  if (!await openOwnDrive()) return
  await hereOn.resume().catch((err) => console.error('[commonplace] always-on', err))
  countedOnChanged()
  if (!staysOn.on || !startedHidden()) createWindow()
  lookedAt()
  watchIdle()
  updates.start()
  drive.policy.onChange(() => updates.check()) // checking turned on, or following main

  app.on('activate', showWindow)
})

// Closing the window quits, on every platform, and files stop syncing until
// commonplace is opened again; unless others count on this computer, which
// keeps running in the tray.
app.on('window-all-closed', () => { if (!staysOn.on && drive && !unlocking) app.quit() })

let stopping = false
const QUIT_MS = 10e3 // to close everything in
app.on('before-quit', (event) => {
  if (stopping || !drive) return
  event.preventDefault()
  stopping = true
  for (const id of seeing) seen(id)
  videoSaves.cancelAll()
  runs?.destroy()
  tex.destroy()
  // (Everything's saved before the network is closed, and closing that can take
  // forever: a line that never answers doesn't keep the app from quitting.)
  const closed = Promise.all([databases.destroy(), localDocs?.destroy(), (mail?.destroy(), drive.stop()), hereOn?.stop()]).catch(() => {}).then(() => farFiles?.clear())
  Promise.race([closed, new Promise((resolve) => setTimeout(resolve, QUIT_MS))]).finally(() => {
    if (!forgetting) updates?.installOnQuit() // (a new version that's downloaded goes in now)
    app.quit()
  })
})
