// Electron main process: runs commonDrive (sync, storage, networking) and
// hosts the window. The window never touches the network or the disk; it
// talks to this process over a narrow IPC surface defined in preload.cjs.

import { parseMermaid } from '@commonplace/whiteboard/diagram'
import { importDrawio, exportDrawio } from '@commonplace/whiteboard/drawio'
import { importExcalidraw, exportExcalidraw } from '@commonplace/whiteboard/excalidraw'
import { importVsdx } from '@commonplace/whiteboard/visio'
import { addDiagram } from '@commonplace/whiteboard/model'
import { parseFrontMatter, setProp } from '@commonplace/docs/wiki'
import { pasteEdits } from '@commonplace/photos/model'
import * as pdfTools from './pdf-tools.js'
import { Lock, IDLE_MINUTES, MIN_PASSPHRASE } from './lock.js'
import { readingPage, sheetTables, picturePages, plainText } from './reading-page.js'
import { jpegLike } from './jpeg.js'
import fsSync from 'node:fs'
import { app, BrowserWindow, ipcMain, clipboard, shell, dialog, Notification, nativeImage, Menu, screen, nativeTheme, Tray, safeStorage, powerMonitor, desktopCapturer, protocol } from 'electron'
import { randomBytes } from 'node:crypto'
import fs from 'node:fs/promises'
import { statfsSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import * as Y from 'yjs'
import * as awarenessProtocol from 'y-protocols/awareness'
import DHT from 'hyperdht'
import { canEdit } from '@commonplace/core'
import { Drive, sendDrive, receiveDrive, newMoveCode, Backups, readBackupFile, restoreBackup, normalizeRecoveryKey, fileKind, safeFileName, storageKeyFile, NO_TAKING, POLICY_FIELDS, POLICY_GROUPS, POLICY_LEVELS, ORG_LEVELS, NetworkSettings } from '@commonplace/drive'
import { docsApps } from '@commonplace/docs'
import { sheetsApp } from '@commonplace/sheets'
import { exportXlsx, openXlsx } from '@commonplace/sheets/xlsx'
import { exportCsv, fillSheets, importCsv, parseCsv } from '@commonplace/sheets/convert'
import { tablesApp } from '@commonplace/tables'
import { tableCsv } from '@commonplace/tables/csv'
import { sheetList } from '@commonplace/sheets/model'
import { exportOds, openOds } from '@commonplace/sheets/ods'
import { slidesApp } from '@commonplace/slides'
import { exportPptx, openPptx, MAX_PPTX_BYTES } from '@commonplace/slides/pptx'
import { exportOdp, openOdp } from '@commonplace/slides/odp'
import { formsApp } from '@commonplace/forms'
import { readSprints } from '@commonplace/tasks/issues'
import { setRoom } from '@commonplace/projects/model'
import { taskApp } from '@commonplace/tasks'
import { exportCsv as tasksCsv, exportMarkdown as tasksMarkdown } from '@commonplace/tasks/convert'
import { applyMarkdown } from '@commonplace/docs/markdown-in'
import { bring, lookAt } from './bring.js'
import { moveIn, movesFrom } from './move-in.js'
import { wordsOf } from './words-of.js'
import { isJiraCsv, importJiraCsv, isTrelloJson, importTrelloJson } from '@commonplace/tasks/import'
import { calendarApp } from '@commonplace/calendar'
import { mailApp } from '@commonplace/mail'
import { contactsApp } from '@commonplace/contacts'
import { projectsApp } from '@commonplace/projects'
import { requestsApp } from '@commonplace/requests'
import { notebookApp } from '@commonplace/notebook'
import { paintApp } from '@commonplace/paint'
import { readNotebook, editable, openIpynb, exportIpynb } from '@commonplace/notebook/ipynb'
import { Runs, LANGUAGES } from './run/index.js'
import { AiAccess } from './ai/access.js'
import { AiServer } from './ai/server.js'
import { setupFor, placeBridge, addTo } from './ai/setup.js'
import { Git } from './git.js'
import { Databases } from './databases.js'
import { Typesetter } from './tex/index.js'
import { allContacts, mergeContacts } from '@commonplace/contacts/model'
import { parseVcf, toVcf } from '@commonplace/contacts/vcard'
import { Mail, MAX_ARCHIVE_BYTES } from './mail.js'
import { exportIcs, importIcs } from '@commonplace/calendar/ics'
import { whiteboardApp } from '@commonplace/whiteboard'
import { designApp } from '@commonplace/design'
import { codeApp, readSource, looksLikeText, decodeText, MAX_CODE_BYTES } from '@commonplace/code'
import { FILE_SCHEME_DEF, serveFiles, viewerFor, fileUrl, VIEWABLE } from './file-stream.js'
import { PAGE_SCHEME_DEF, servePages, isPage, PAGE_SCHEME } from './page-scheme.js'
import { LocalDocs, CODE_TOO, LOCAL_SCHEME_DEF, serveLocal } from './local-docs.js'
import { writeDeck } from '@commonplace/slides/deck-write'
import { readXls, readPpt, readDoc } from '@commonplace/formats/old-office'
import { readDxf } from '@commonplace/formats/drawing'
import { listArchive, readEntry } from '@commonplace/formats/archive'
import { readPlaces } from '@commonplace/formats/geo'
import { parseSubtitles, subtitlesFor } from '@commonplace/formats/subtitles'
import { viewerKind, viewTables, tableRows, readPicture, readComic, readApplePreview, MAX_VIEW_BYTES } from './viewers.js'
import { VideoSaves } from './video-save.js'
import { KINDS, readOther, letters, letterFiles } from './other-files.js'
import { LocalFolders } from '@commonplace/drive/local-folders'
import { formServices } from './forms.js'
import { linkServices } from './links.js'
import { contactServices } from './contacts.js'
import { Reminders } from './reminders.js'
import { Automations } from './automations.js'
import { Updates } from './updates.js'
import { installedAs } from './self-update.js'
import { LocalRelay, cleanQuota, QUOTA_GB } from './local-relay.js'
import { readPage, readLook, PAGE_SIZES, DEFAULT_PAGE, pageLine } from '@commonplace/docs/page'
import { exportDocx, openDocx, exportOdt, openOdt, importRtf } from '@commonplace/docs/convert'
import { TellWindow } from './tell-window.js'

const MAX_IMAGE_BYTES = 8 * 1024 * 1024
const IMAGE_TYPES = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.webp': 'image/webp' }

const here = path.dirname(fileURLToPath(import.meta.url))
const APPS = [...docsApps, sheetsApp, slidesApp, tablesApp, projectsApp, taskApp, requestsApp, calendarApp, whiteboardApp, designApp, paintApp, formsApp, codeApp, notebookApp, mailApp, contactsApp]
// (Every scheme of the app's own, in one go: before it's ready, and once.)
protocol.registerSchemesAsPrivileged([FILE_SCHEME_DEF, PAGE_SCHEME_DEF, LOCAL_SCHEME_DEF])
// The PDF viewer's pen (drawing on the page, with undo and redo) saves
// nowhere in commonplace: uploads are shown, not edited, so it's off.
app.commandLine.appendSwitch('disable-features', 'PdfInk2')
// Photos are drawn with WebGL (commonPhotos); where the graphics card can't,
// Chromium's own software renderer does it instead of nothing.
app.commandLine.appendSwitch('enable-unsafe-swiftshader')

// COMMONPLACE_PROFILE=bob lets you run a second, independent copy on the same
// computer (separate identity and files), which is handy for trying sync.
// Your files and identity stay in the folder earlier versions used
// ("Commonplace"), whatever the app is called now.
if (path.basename(app.getPath('userData')) === 'commonplace') app.setPath('userData', path.join(app.getPath('appData'), 'Commonplace'))
const profile = process.env.COMMONPLACE_PROFILE
if (profile) app.setPath('userData', `${app.getPath('userData')}-${profile.replace(/[^a-z0-9-]/gi, '')}`)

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
let localFolders = null // On this computer: folders shown as they are
const databases = new Databases()
const git = new Git()
let ai = null // { access, server, bridge }: AI tools let in here (ai/)
const tex = new Typesetter()
let runs = null // notebooks' code, running here when asked to (run/)
let localDocs = null // ...and their files open to edit (local-docs.js)
const videoSaves = new VideoSaves({
  free (dir, bytes) {
    let left = Infinity
    try { const d = statfsSync(dir); left = d.bavail * d.bsize } catch {}
    if (left - bytes < drive.policy.get('keepFreeBytes')) throw new Error('There isn’t enough free space on the disk for this video.')
  }
})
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
  } catch (err) { send('notice', `${path.basename(file)} couldn’t be opened. ${err.code === 'ENOENT' ? 'It isn’t there any more.' : err.message}`) }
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
  try { return JSON.parse(fsSync.readFileSync(settingsFile(), 'utf8')) } catch { return {} }
}
function writeSettings (patch) {
  const next = { ...readSettings(), ...patch }
  try { fsSync.writeFileSync(settingsFile(), JSON.stringify(next, null, 2)) } catch {}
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
    if (!items.length) items.push({ label: 'No suggestions', enabled: false })
    items.push({ label: 'Add to dictionary', click: () => win?.webContents.session.addWordToSpellCheckerDictionary(p.misspelledWord) }, { type: 'separator' })
  }
  if (p.isEditable) items.push({ role: 'cut', enabled: p.editFlags.canCut }, { role: 'copy', enabled: p.editFlags.canCopy }, { role: 'paste', enabled: p.editFlags.canPaste }, { type: 'separator' }, { role: 'selectAll' })
  else if (p.selectionText) items.push({ role: 'copy' })
  if (items.length) Menu.buildFromTemplate(items).popup({ window: win })
}

// A header or footer for Chromium's PDF printer, which fills in the page numbers.
function pdfPageLine (text, title) {
  const esc = (t) => String(t).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]))
  const parts = pageLine(text).map((p) => typeof p === 'string' ? esc(p) : p.field === 'page' ? '<span class="pageNumber"></span>' : p.field === 'pages' ? '<span class="totalPages"></span>' : esc(p.field === 'title' ? title : new Date().toLocaleDateString()))
  return `<div style="width:100%;text-align:center;font-size:9px;color:#8a8f9b;font-family:Georgia,serif">${parts.join('')}</div>`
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
    unlocking = new BrowserWindow({ width: 420, height: 420, resizable: false, maximizable: false, fullscreenable: false, title: 'commonplace is locked', backgroundColor: '#fbfbf9', icon: ICON, webPreferences: { preload: path.join(here, 'unlock-preload.cjs'), contextIsolation: true, sandbox: true, nodeIntegration: false } })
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

// Covers everything until the passphrase is given again. Files go on
// syncing meanwhile, as they do with the window closed.
async function lockNow () {
  if (!lock.on || unlocking) return
  for (const w of BrowserWindow.getAllWindows()) w.hide()
  send('locked')
  await askToUnlock()
  if (win) showWindow()
  else createWindow()
}

function watchIdle () {
  setInterval(() => {
    const minutes = lock.on ? lock.idleMinutes : 0
    // (Not while a video or a call is heard, or slides are up.)
    if (!minutes || unlocking || powerMonitor.getSystemIdleTime() < minutes * 60 || win?.webContents.isCurrentlyAudible() || BrowserWindow.getAllWindows().length > 1) return
    lockNow()
  }, 10e3).unref()
  for (const on of ['suspend', 'lock-screen']) powerMonitor.on(on, () => { if (lock.on && lock.idleMinutes) lockNow() })
}

function createWindow () {
  win = new BrowserWindow({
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
  ses.setPermissionRequestHandler((wc, permission, done) => done(['media', 'display-capture', 'notifications', 'clipboard-sanitized-write', 'fullscreen'].includes(permission)))
  ses.setDisplayMediaRequestHandler(async (_req, done) => {
    const id = pickedScreen
    pickedScreen = null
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
  win.on('closed', () => { win = null; windowReady = false; for (const id of seeing) seen(id); openDocs.clear() })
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
  const base = String(title || 'Untitled').replace(/[\\/:*?"<>|]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 120) || 'Untitled'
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
  if (!hasKeychain()) return storageKeyFile(dir)
  const sealedFile = path.join(dir, 'storage.key.sealed')
  if (fsSync.existsSync(sealedFile)) {
    // Never a new key in place of one that can't be read: that would lose
    // everything on this computer.
    const key = Buffer.from(safeStorage.decryptString(fsSync.readFileSync(sealedFile)), 'base64')
    if (key.length !== 32) throw new Error('This computer’s storage key is damaged.')
    return key
  }
  // The first time (or the key was in a file until now): into the keychain.
  const plainFile = path.join(dir, 'storage.key')
  let key = null
  try { key = Buffer.from(fsSync.readFileSync(plainFile, 'utf8').trim(), 'base64') } catch {}
  if (key?.length !== 32) key = randomBytes(32)
  keepKey(dir, key)
  return key
}

// Puts the storage key where it's kept without a passphrase: the keychain,
// or a file on a computer that has none.
function keepKey (dir, key) {
  const [sealedFile, plainFile] = [path.join(dir, 'storage.key.sealed'), path.join(dir, 'storage.key')]
  fsSync.mkdirSync(dir, { recursive: true })
  if (!hasKeychain()) { fsSync.writeFileSync(plainFile, key.toString('base64'), { mode: 0o600 }); return }
  fsSync.writeFileSync(sealedFile, safeStorage.encryptString(key.toString('base64')), { mode: 0o600 })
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
  const some = Array.isArray(left) ? left : [['chart', left.charts], ['picture', left.pictures], ['pivot table', left.pivots]].filter(([, n]) => n).map(([w, n]) => `${n} ${w}${n === 1 ? '' : 's'}`)
  return some.length > 1 ? `${some.slice(0, -1).join(', ')} and ${some.at(-1)}` : some[0] || ''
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
  if (size > MAX_IMAGE_BYTES) throw new Error('This picture is too big for a page.')
  return `data:${MIMES[ext]};base64,${(await fs.readFile(file)).toString('base64')}`
}

async function importBytes (bytes, name, folderId) {
  const ext = SAME_AS[path.extname(name).toLowerCase()] || path.extname(name).toLowerCase()
  const title = path.basename(name, path.extname(name))
  const made = async (type, fill) => {
    const docId = await drive.create(type, title, { folderId })
    try { return { docId, ...(await fill(drive.getDoc(docId).ydoc)) } } catch (err) { await drive.remove(docId); throw err }
  }
  const project = async (fill) => { let says; const docId = await drive.createProject(title, folderId, { fill: (ydoc) => { says = fill(ydoc) } }); return { docId, ...says } }
  // Boards from Jira (its CSV export) and Trello (its JSON export).
  if (ext === '.csv' && isJiraCsv(bytes.toString('utf8'))) {
    return project((ydoc) => { const { added } = importJiraCsv(ydoc, bytes.toString('utf8')); if (readSprints(ydoc).length) setRoom(ydoc, 'sprints', true); return { content: null, warnings: 0, note: `${added} issue${added === 1 ? '' : 's'} from Jira` } })
  }
  if (ext === '.json') {
    let data = null
    try { data = JSON.parse(bytes.toString('utf8')) } catch {}
    if (isTrelloJson(data)) return project((ydoc) => { const { added } = importTrelloJson(ydoc, data); return { content: null, warnings: 0, note: `${added} card${added === 1 ? '' : 's'} from Trello` } })
  }
  if (ext === '.rtf' || (ext === '.doc' && bytes.toString('latin1', 0, 5) === '{\\rtf')) {
    const { html, warnings } = importRtf(bytes)
    return made('paged', (ydoc) => {
      ydoc.transact(() => ydoc.getMap('page').set('setup', DEFAULT_PAGE), 'local')
      return { content: { type: 'html', value: html }, warnings, warningText: warnings ? `${warnings} picture${warnings === 1 ? '' : 's'} or table${warnings === 1 ? '' : 's'} came over as text or were left out.` : '' }
    })
  }
  if (ext === '.ipynb' && editable(bytes)) return made('notebook', async (ydoc) => { await openIpynb(ydoc, bytes); return { content: null, warnings: 0 } })
  if (ext === '.xlsx' || ext === '.ods' || ext === '.csv' || ext === '.tsv') {
    return made('sheet', async (ydoc) => {
      if (ext === '.xlsx' || ext === '.ods') { const { left } = await (ext === '.ods' ? openOds : openXlsx)(ydoc, bytes); const said = leftOut(left); return { content: null, warnings: said ? 1 : 0, warningText: said && `${said} didn’t come over.` } }
      const { warnings } = importCsv(ydoc, bytes.toString('utf8'), { name: title.slice(0, 80) })
      return { content: null, warnings }
    })
  }
  // Office files from before 2007: their words and numbers, not their looks.
  if (ext === '.xls') {
    const { sheets, formulas, cut } = readXls(bytes)
    return made('sheet', (ydoc) => {
      fillSheets(ydoc, sheets)
      return { content: null, warnings: formulas + (cut ? 1 : 0), warningText: [formulas ? `${formulas} formula${formulas === 1 ? '' : 's'} came over as ${formulas === 1 ? 'its answer' : 'their answers'}.` : '', cut ? 'It was too big to bring over all of it.' : ''].filter(Boolean).join(' ') }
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
      return { content: null, warnings: 1, note: `${slides.length} slide${slides.length === 1 ? '' : 's'}`, warningText: 'An old .ppt comes over as its words, slide by slide. For its pictures and layout, save it as .pptx first.' }
    })
  }
  if (ext === '.doc' && bytes.readUInt32BE(0) === 0xd0cf11e0) { // (some .doc files are really RTF or text)
    const html = await readDoc(bytes)
    return made('paged', (ydoc) => {
      ydoc.transact(() => ydoc.getMap('page').set('setup', DEFAULT_PAGE), 'local')
      return { content: { type: 'html', value: html }, warnings: 1, warningText: 'An old .doc comes over as its words and tables. For its pictures and styles, save it as .docx first.' }
    })
  }
  if (ext === '.pptx' || ext === '.odp') {
    return made('slides', async (ydoc) => {
      const { slides, left } = await (ext === '.odp' ? openOdp : openPptx)(ydoc, bytes)
      return { content: null, warnings: left.length, note: `${slides} slide${slides === 1 ? '' : 's'}`, warningText: left.length ? `It also has ${leftOut(left)}, which can’t be edited here.` : '' }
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
      return { content: null, warnings: left, warningText: left ? `${left} picture${left === 1 ? ' that’s' : 's that are'} kept somewhere else didn’t come over.` : '' }
    })
  }
  if (ext === '.vcf' || ext === '.vcard') {
    return made('contacts', (ydoc) => {
      const cards = parseVcf(bytes.toString('utf8'))
      if (!cards.length) throw new Error('There’s no one in that file.')
      mergeContacts(ydoc, cards)
      return { content: null, warnings: 0, note: `${cards.length} ${cards.length === 1 ? 'person' : 'people'}` }
    })
  }
  if (ext === '.vsdx') {
    return made('whiteboard', async (ydoc) => {
      const { pages, left } = await importVsdx(ydoc, bytes)
      return { content: null, warnings: left, note: `${pages} page${pages === 1 ? '' : 's'}`, warningText: left ? `${left} picture${left === 1 ? '' : 's'} or embedded object${left === 1 ? '' : 's'} didn’t come over.` : '' }
    })
  }
  if (ext === '.excalidraw') {
    return made('whiteboard', (ydoc) => {
      const { left } = importExcalidraw(ydoc, bytes.toString('utf8'))
      return { content: null, warnings: left, warningText: left ? `${left} picture${left === 1 ? '' : 's'} or frame${left === 1 ? '' : 's'} didn’t come over.` : '' }
    })
  }
  if (ext === '.ics') {
    return made('calendar', (ydoc) => {
      const { added, simplified } = importIcs(ydoc, bytes.toString('utf8'))
      return { content: null, warnings: simplified, note: `${added} event${added === 1 ? '' : 's'}`, warningText: simplified ? `${simplified} repeating event${simplified === 1 ? '' : 's'} became one-off events.` : '' }
    })
  }
  if (ext === '.docx' || ext === '.odt') {
    return made('paged', async (ydoc) => {
      const { left } = await (ext === '.odt' ? openOdt : openDocx)(ydoc, bytes)
      return { content: null, warnings: left.length, warningText: left.length ? `It also has ${leftOut(left)}, which can’t be edited here.` : '' }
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
  // (A map or a 3D model can be text too, but it's for looking at: kept as it is.)
  if (bytes.length <= MAX_CODE_BYTES && !viewerKind(ext.slice(1)) && looksLikeText(bytes)) {
    const docId = await drive.createFromText('code', name, decodeText(bytes), { folderId })
    return { docId, content: null, warnings: 0 }
  }
  return null
}

// What takes a file's contents out of it: refused when its owner has turned
// that off for people who can only view or comment.
const TAKES = new Set(['file:export', 'page:pdf', 'page:save', 'files:save', 'files:open', 'files:convert', 'files:toCode', 'files:save-text', 'view:saveEntry', 'view:tableToSheet', 'db:toSheet', 'photos:save', 'pdf:arrange', 'pdf:fill', 'pdf:sign', 'pdf:redact', 'pdf:stamp', 'pdf:split', 'pdf:merge', 'pdf:export-highlights', 'video:begin'])

// Answers a call from the window: never while it's locked.
function handle (channel, fn) {
  ipcMain.handle(channel, (e, ...args) => {
    if (unlocking) throw new Error('commonplace is locked.')
    if (TAKES.has(channel)) for (const id of [args[0]].flat().map((a) => a?.docId ?? a)) if (typeof id === 'string' && drive.files.has(id) && !drive.mayTake(id)) throw new Error(NO_TAKING)
    return fn(e, ...args)
  })
}

function registerIpc () {
  handle('me', () => drive.me())
  handle('drive:apps', () => drive.apps())
  handle('drive:folders', () => drive.listFolders())
  handle('folder:create', (_e, name, parentId) => drive.createFolder(name, parentId))
  handle('folder:createShared', (_e, name, parentId) => drive.createSharedFolder(name, parentId))
  handle('folder:share', (_e, id) => drive.shareFolder(id))
  handle('folder:rename', (_e, id, name) => drive.renameFolder(id, name))
  handle('folder:delete', (_e, id) => drive.deleteFolder(id))
  handle('folder:restoreRemoved', (_e, id) => drive.restoreRemoved(id))
  handle('folder:move', (_e, id, parentId) => drive.moveFolder(id, parentId))
  handle('file:move', (_e, docId, folderId) => drive.moveFile(docId, folderId))
  // Servers I help run, and their team drives (docs/TEAM-DRIVES.md).
  handle('servers:list', () => drive.servers())
  handle('servers:createDrive', (_e, serverId, name) => drive.createTeamDrive(serverId, name))
  handle('servers:adminLink', (_e, serverId) => drive.serverAdminLink(serverId))
  handle('teamDrive:policy', (_e, driveId, patch) => drive.setDrivePolicy(driveId, patch || {}))
  handle('teamDrive:makeAdmin', (_e, driveId, userId) => drive.makeDriveAdmin(driveId, userId))
  handle('link:open', (_e, url) => openExternal(url))
  handle('clipboard:write', (_e, text) => clipboard.writeText(String(text)))

  // Files and folders copied into the Drive (bring.js): each as something to
  // work on together where one of the apps here edits it, or all just as
  // they are.
  handle('add:pick', async (_e, what) => {
    const { canceled, filePaths } = await dialog.showOpenDialog(win, what === 'folder' ? { title: 'Add a folder', properties: ['openDirectory', 'multiSelections'] } : { title: 'Add files', properties: ['openFile', 'multiSelections'], ...(what === 'zip' ? { filters: [{ name: 'Zip', extensions: ['zip'] }] } : {}) })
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
  // An uploaded file as a file to work on together (the upload stays).
  handle('files:convert', async (_e, docId) => {
    const st = drive.describe(docId)?.upload
    if (!st?.ready) throw new Error('This file isn’t on this computer yet.')
    if (st.size > MAX_PPTX_BYTES) throw new Error('That file is over 200 MB, too large to edit here.')
    const res = await importBytes(drive.uploads.read(docId, MAX_PPTX_BYTES), st.name, drive.describe(docId).folderId)
    if (!res) throw new Error('This kind of file can’t be edited here.')
    return res
  })
  handle('file:export', async (_e, docId, format, payload) => {
    const file = drive.describe(docId)
    const doc = drive.getDoc(docId)
    if (!file || !doc) throw new Error('This file is no longer in your Drive.')
    if (format === 'md' && file.kind !== 'project') return saveAs(file.title, 'md', String(payload.markdown || ''), 'Markdown')
    if (format === 'docx') {
      const setup = file.kind === 'paged' ? readPage(doc.ydoc) : { ...DEFAULT_PAGE, footer: '' }
      return saveAs(file.title, 'docx', await exportDocx(payload.json, setup, { title: file.title, look: readLook(doc.ydoc), review: payload.review || null }), 'Word document')
    }
    if (format === 'odt') {
      const setup = file.kind === 'paged' ? readPage(doc.ydoc) : { ...DEFAULT_PAGE, footer: '' }
      return saveAs(file.title, 'odt', await exportOdt(payload.json, setup, { title: file.title, look: readLook(doc.ydoc) }), 'OpenDocument text')
    }
    if (format === 'ods') return saveAs(file.title, 'ods', await exportOds(doc.ydoc, { title: file.title }), 'OpenDocument spreadsheet')
    if (format === 'odp') return saveAs(file.title, 'odp', await exportOdp(doc.ydoc, { title: file.title }), 'OpenDocument presentation')
    if (format === 'xlsx') return saveAs(file.title, 'xlsx', await exportXlsx(doc.ydoc), 'Excel workbook')
    if (format === 'csv' && file.kind === 'form') return saveAs(`${file.title} answers`, 'csv', '\uFEFF' + forms.csv(docId), 'CSV')
    if (format === 'csv' && file.kind === 'project') return saveAs(file.title, 'csv', '\uFEFF' + tasksCsv(drive.workOf(docId), payload.names || {}), 'CSV')
    if (format === 'md' && file.kind === 'project') return saveAs(file.title, 'md', tasksMarkdown(drive.workOf(docId), file.title, payload.names || {}), 'Markdown')
    if (format === 'csv' && file.kind === 'table') return saveAs(file.title, 'csv', '\uFEFF' + tableCsv(doc.ydoc, payload.tableId, payload.view), 'CSV')
    if (format === 'csv') return saveAs(file.title, 'csv', '\uFEFF' + exportCsv(doc.ydoc, payload.sheetId), 'CSV')
    if (format === 'ipynb') return saveAs(file.title, 'ipynb', exportIpynb(doc.ydoc), 'Jupyter notebook')
    if (format === 'ics') return saveAs(file.title, 'ics', exportIcs(doc.ydoc, file.title), 'Calendar')
    if (format === 'vcf') return saveAs(file.title, 'vcf', toVcf(allContacts(doc.ydoc)), 'Contacts (vCard)')
    if (format === 'raw') {
      const name = String(payload.name || file.title || 'untitled.txt')
      const dot = name.lastIndexOf('.')
      return saveAs(dot > 0 ? name.slice(0, dot) : name, dot > 0 ? name.slice(dot + 1) : 'txt', String(payload.text ?? ''), 'File')
    }
    if (format === 'svg') return saveAs(file.title, 'svg', String(payload.svg || ''), 'SVG image')
    if (format === 'drawio') return saveAs(file.title, 'drawio', exportDrawio(doc.ydoc, { title: file.title }), 'draw.io diagram')
    if (format === 'excalidraw') return saveAs(file.title, 'excalidraw', exportExcalidraw(doc.ydoc), 'Excalidraw drawing')
    if (file.kind === 'paint') return saveAs(file.title, format, Buffer.from(payload.bytes), format === 'jpg' ? 'JPEG image' : 'PNG image')
    if (format === 'png') return saveAs(file.title, 'png', Buffer.from(String(payload.png || ''), 'base64'), 'PNG image')
    if (format === 'pptx') return saveAs(file.title, 'pptx', await exportPptx(doc.ydoc, { title: file.title }), 'PowerPoint presentation')
    if (format === 'pdf') return saveAs(file.title, 'pdf', await pdfOf(doc, file, payload), 'PDF')
    throw new Error(`Can't export as ${format}.`)
  })

  // Prints a page the window laid out (renderer/printable.js), from a hidden
  // window that runs nothing.
  async function printPage (html, options) {
    if (typeof html !== 'string' || !html) throw new Error('There’s nothing to print.')
    const dir = await fs.mkdtemp(path.join(app.getPath('temp'), 'commonplace-print-'))
    const page = new BrowserWindow({ show: false, width: 1180, height: 820, webPreferences: { sandbox: true, javascript: false } })
    try {
      const at = path.join(dir, 'page.html')
      await fs.writeFile(at, html.replace('<head>', `<head><base href="${pathToFileURL(path.join(here, '..', 'renderer')).href}/">`))
      await page.loadFile(at)
      return await page.webContents.printToPDF(options)
    } finally {
      page.destroy()
      await fs.rm(dir, { recursive: true, force: true })
    }
  }

  // A file as a PDF. (Documents and slides come laid out by the window.)
  async function pdfOf (doc, file, payload) {
    if (file.kind === 'design') return designPdf(payload.frames)
    if (file.kind === 'slides') return printPage(payload.page, { pageSize: { width: 13.333, height: 7.5 }, margins: { top: 0, right: 0, bottom: 0, left: 0 }, printBackground: true })
    const setup = readPage(doc.ydoc)
    return printPage(payload.page, {
      pageSize: PAGE_SIZES[setup.size].pdf,
      landscape: setup.orientation === 'landscape',
      margins: setup.margins,
      printBackground: true,
      displayHeaderFooter: Boolean(setup.header || setup.footer),
      headerTemplate: pdfPageLine(setup.header, file.title),
      footerTemplate: pdfPageLine(setup.footer, file.title)
    })
  }

  // A web page to read the file anywhere (reading-page.js). `payload`: what
  // the window made of it: { html }, { pages: [{ src, text }] }, or nothing
  // for a spreadsheet or plain text, which are read here.
  handle('page:pdf', async (_e, docId, payload) => pdfOf(drive.getDoc(docId), drive.describe(docId), payload || {}))
  handle('page:save', async (_e, docId, payload, password) => {
    const file = drive.describe(docId)
    const doc = drive.getDoc(docId)
    if (!file || !doc) throw new Error('This file is no longer in your Drive.')
    let html = payload?.html
    let wide = false
    if (payload?.pages) { html = picturePages(payload.pages); wide = true } else if (file.kind === 'sheet') {
      html = sheetTables(sheetList(doc.ydoc).map((s) => ({ name: s.name, rows: parseCsv(exportCsv(doc.ydoc, s.id)) })).filter((s) => s.rows.some((r) => r.some(Boolean))))
      wide = true
    } else if (file.kind === 'code') html = plainText(doc.ydoc.getText('source').toString())
    if (!html) throw new Error('There’s nothing in it to read yet.')
    return saveAs(file.title, 'html', readingPage({ title: file.title || 'Untitled', by: drive.me().name, html, wide }, { password: String(password || '') }), 'Web page')
  })

  // A design's frames as a PDF, a page each at the frame's size: each is
  // printed (as vector) in a hidden window, then the pages are put together.
  async function designPdf (frames) {
    if (!Array.isArray(frames) || !frames.length) throw new Error('There’s no frame to export.')
    const pages = []
    const page = new BrowserWindow({ show: false, webPreferences: { sandbox: true, javascript: false } })
    try {
      for (const f of frames.slice(0, 200)) {
        const w = Math.max(1, Number(f.w) || 1)
        const h = Math.max(1, Number(f.h) || 1)
        const html = `<!doctype html><meta charset="utf-8"><style>@page{size:${w}px ${h}px;margin:0}html,body{margin:0}svg{display:block}</style>${String(f.svg || '')}`
        await page.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(html)}`)
        pages.push(await page.webContents.printToPDF({ pageSize: { width: w / 96, height: h / 96 }, margins: { top: 0, right: 0, bottom: 0, left: 0 }, printBackground: true, preferCSSPageSize: true }))
      }
    } finally { page.destroy() }
    return pages.length === 1 ? pages[0] : pdfTools.mergePdfs(pages)
  }

  handle('file:pickImage', async () => {
    const { canceled, filePaths } = await dialog.showOpenDialog(win, {
      properties: ['openFile'],
      filters: [{ name: 'Images', extensions: ['png', 'jpg', 'jpeg', 'gif', 'webp'] }]
    })
    if (canceled || !filePaths[0]) return null
    const type = IMAGE_TYPES[path.extname(filePaths[0]).toLowerCase()]
    const bytes = await fs.readFile(filePaths[0])
    if (!type) throw new Error('That file type isn\u2019t supported. Use PNG, JPEG, GIF or WebP.')
    if (bytes.length > MAX_IMAGE_BYTES) throw new Error('That image is over 8 MB. Images are stored inside the document, so use a smaller one.')
    return { src: `data:${type};base64,${bytes.toString('base64')}`, alt: path.basename(filePaths[0], path.extname(filePaths[0])) }
  })

  handle('profile:set', (_e, patch) => { drive.setProfile(patch); return drive.me() })
  handle('drive:list', () => tell.all(drive.list()))
  handle('drive:create', (_e, type, title, folderId) => drive.create(type, title, { folderId }))
  handle('drive:join', (_e, invite, folderId, password) => drive.joinAll(invite, { folderId, password }))
  handle('drive:remove', (_e, docId) => { openDocs.delete(docId); return drive.remove(docId) })
  handle('drive:trash', (_e, docId) => drive.trash(docId))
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
    if (!Object.hasOwn(WORK_CALLS, call)) throw new Error('No such thing to do.')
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
  handle('access:log', (_e, docId) => drive.accessLog(docId))
  handle('access:log-save', (_e, docId, csv) => saveAs(`${drive.describe(docId)?.title || 'File'} access`, 'csv', '\uFEFF' + String(csv), 'CSV'))
  handle('access:take', (_e, docId, allow) => drive.setTakeAllowed(docId, Boolean(allow)))
  // Organizations (Settings → Organization).
  const ORG_CALLS = new Set(['orgs', 'createOrg', 'renameOrg', 'setOrgAdmin', 'setOrgGroup', 'removeOrgGroup', 'setInGroup', 'createOrgFolder', 'createOrgQueue', 'addOrgFolder', 'removeOrgFolder', 'setOrgAccess', 'setOrgRules', 'removeFromOrg', 'orgLog', 'approveRequest', 'declineRequest'])
  handle('org', (_e, call, ...args) => {
    if (call === 'levels') return ORG_LEVELS
    if (call === 'orgInvite') { const link = drive.orgInvite(...args); clipboard.writeText(link); return link }
    if (!ORG_CALLS.has(call)) throw new Error('No such thing to do.')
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
    if (lock.on && !(await lock.unlock(now))) throw new Error('That isn’t your passphrase.')
    if (next) {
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
  handle('doc:open', (_e, docId, clientId) => {
    if (localDocs?.has(docId)) return localDocs.state(docId)
    const doc = drive.getDoc(docId)
    if (!doc && drive.describe(docId)?.ended) throw new Error('Your access to this file ended, and its owner asked for your copy to be removed. You can remove it from your Drive.')
    if (!doc) throw new Error('This file is no longer in your Drive.')
    const org = drive.orgOf(docId)
    if (org && !lock.on && drive.orgRules(org).passphrase) throw new Error('The organization this file belongs to asks for a passphrase on this computer. Set one in Settings → Security.')
    openDocs.add(docId)
    drive.setOpen(docId, true)
    drive.engine.registerLocalClient(docId, clientId)
    drive.touchPerson(docId)
    drive.markOpened(docId)
    try { forms.setup(docId) } catch {} // a form's owner makes its response key the first time
    const states = [...doc.awareness.getStates().keys()]
    return {
      state: Y.encodeStateAsUpdate(doc.ydoc),
      awareness: awarenessProtocol.encodeAwarenessUpdate(doc.awareness, states),
      file: drive.describe(docId)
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

  // Linking another computer (both keep the Drive) or moving to it (this
  // one signs out once the other has everything).
  handle('move:start', (_e, { keep = false } = {}) => {
    if (move) move.abort()
    const code = newMoveCode()
    const controller = new AbortController()
    move = controller
    sendDrive({ code, drive, swarm: ownSwarm(), signal: controller.signal, leaving: !keep, onStatus: (s) => send('move:status', s) })
      .then(async ({ count }) => {
        move = null
        if (keep) { send('move:status', { phase: 'linked', count }); return }
        await signOutAndWipe()
        send('move:status', { phase: 'signed-out', count })
      })
      .catch((err) => { if (move === controller) move = null; send('move:status', { phase: 'error', message: err.message }) })
    return code
  })
  handle('move:cancel', () => { move?.abort(); move = null })
  handle('updates:state', () => updates?.state || null)
  handle('updates:install', () => updates?.install(() => app.quit()))
  handle('updates:open', () => { if (updates) shell.openExternal(updates.state.url) })
  handle('devices:list', () => drive.devices())
  handle('relays:mine', () => drive.myRelays())
  handle('relays:addMine', (_e, address, options) => drive.addMyRelay(address, options || {}))
  handle('relays:removeMine', (_e, key) => drive.removeMyRelay(key))
  handle('relays:add', (_e, docId, address) => drive.addRelay(docId, address))
  handle('relays:remove', (_e, docId, key) => drive.removeRelay(docId, key))
  handle('devices:unlink', (_e, id) => drive.removeComputer(id))
  // Protection (per-computer keys): see drive/parts/computers.js.
  handle('protection:get', () => ({ ...drive.protection(), backup: backups.status().on }))
  handle('protection:on', (_e, recoveryKey) => {
    const key = normalizeRecoveryKey(recoveryKey)
    if (!key || !backups.matches(key)) throw new Error('That isn’t the recovery key of your backup. Check it and try again.')
    const r = drive.protect(key)
    backups.refresh() // the backup now carries the sealed account key
    return r
  })
  handle('protection:recover', (_e, recoveryKey) => {
    const key = normalizeRecoveryKey(recoveryKey)
    if (!key) throw new Error('A recovery key is 25 letters and numbers.')
    return drive.recover(key)
  })
  handle('drive:signOut', async () => { await signOutAndWipe(); return true })
  handle('move:receive', async (_e, code) => {
    if (!drive.isEmpty) throw new Error('This computer already has files. A Drive can only be moved to a computer with an empty Drive.')
    const result = await receiveDrive({
      code,
      dataDir: app.getPath('userData'),
      isEmpty: () => drive.isEmpty,
      swarm: ownSwarm(),
      deviceName: drive.device.name,
      onStatus: (s) => send('move:status', s),
      beforeInstall: () => (mail?.destroy(), drive.stop())
    })
    await startDrive()
    win?.webContents.reload()
    return result
  })
  // Uploaded files. Size limits, approval and free-space checks are in
  // drive/files.js; here are the dialogs and opening them.
  handle('files:uploadVersion', async (_e, docId) => {
    const { canceled, filePaths } = await dialog.showOpenDialog(win, { title: 'Upload a new version', properties: ['openFile'] })
    if (canceled || !filePaths[0]) return false
    await drive.uploadVersion(docId, filePaths[0])
    return true
  })
  const MAX_SHEET_ROWS = 10000
  const MAX_SHEET_CELLS = 200000
  // Files shown by viewers.js, an upload ({ docId }) or a file here ({ rootId, rel }).
  const ARCHIVE_AS = { tgz: 'tar', tbz2: 'tar', tbz: 'tar', txz: 'tar' }
  // (src.entry: a file inside that archive.)
  const viewSource = async (src) => {
    const s = fileSource(src)
    if (src?.entry == null) return s
    const entry = String(src.entry)
    return { bytes: await readEntry(s.bytes, ARCHIVE_AS[s.ext] || s.ext, entry, MAX_VIEW_BYTES), ext: fileKind(entry).ext }
  }
  const fileSource = (src) => {
    if (src?.docId) {
      const st = drive.describe(String(src.docId))?.upload
      if (!st?.ready) throw new Error('This file isn’t on this computer yet.')
      if (st.size > MAX_VIEW_BYTES) throw new Error('This file is too big to show here. Open it in another app.')
      return { bytes: drive.uploads.read(String(src.docId), MAX_VIEW_BYTES), ext: fileKind(st.name).ext, name: st.name }
    }
    const { bytes } = localFolders.read(String(src?.rootId), String(src?.rel), MAX_VIEW_BYTES)
    return { bytes, ext: fileKind(String(src.rel)).ext, name: path.posix.basename(String(src.rel)) }
  }
  handle('view:tables', async (_e, src) => { const s = await viewSource(src); return viewTables(s.bytes, s.ext) })
  // Rows copied into a spreadsheet to work with.
  const rowsToSheet = (rows, { name, table, folderId = null }) => {
    const csv = rows.map((r) => r.map((v) => (/[",\t\r\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v)).join(',')).join('\n')
    const title = String(name || 'Data').replace(/\.[^.]+$/, '')
    return drive.create('sheet', table && !/^(Rows|Lines|Array|Value)$/.test(table) ? `${title}, ${table}`.slice(0, 120) : title, { folderId, build: (ydoc) => { importCsv(ydoc, csv, { name: String(table || 'Rows').slice(0, 80) }) } })
  }
  const folderFor = (src) => (src?.docId ? drive.describe(String(src.docId))?.folderId : null)
  handle('view:tableToSheet', async (_e, src, index, name) => {
    const s = await viewSource(src)
    const { name: table, rows, cut } = await tableRows(s.bytes, s.ext, Number(index) || 0, MAX_SHEET_ROWS, MAX_SHEET_CELLS)
    return { docId: await rowsToSheet(rows, { name, table, folderId: folderFor(src) }), cut }
  })
  // Databases (databases.js): on this computer, edited where they are.
  handle('db:open', async (_e, src) => {
    if (src?.docId || src?.entry != null) return databases.open({ bytes: (await viewSource(src)).bytes })
    const [rootId, rel] = [String(src?.rootId), String(src?.rel)]
    return databases.open({ path: localFolders.resolve(rootId, rel).abs, write: !src.look, keep: (bytes) => localFolders.keepVersion(rootId, rel, bytes) })
  })
  handle('db:ask', (_e, id, what, args) => databases.ask(String(id), String(what), args))
  handle('db:close', (_e, id) => databases.close(String(id)))
  handle('db:toSheet', async (_e, id, { table, sql }, name) => {
    const said = (v) => (v == null ? '' : typeof v === 'object' ? (v.big ?? v.long ?? `(${v.bytes} bytes)`) : String(v))
    const { columns, rows, more } = await databases.ask(String(id), 'ask', { sql: sql ? String(sql) : `SELECT * FROM "${String(table).replace(/"/g, '""')}"`, most: MAX_SHEET_ROWS, whole: true })
    const n = Math.min(rows.length, Math.floor(MAX_SHEET_CELLS / columns.length))
    return { docId: await rowsToSheet([columns, ...rows.slice(0, n).map((r) => r.map(said))], { name, table: table ? String(table) : null }), cut: more || n < rows.length ? n : 0 }
  })
  handle('view:picture', async (_e, src) => { const s = await viewSource(src); return readPicture(s.bytes, s.ext) })
  handle('view:notebook', async (_e, src) => readNotebook((await viewSource(src)).bytes))
  handle('view:comic', async (_e, src, page) => readComic((await viewSource(src)).bytes, page))
  handle('view:apple', async (_e, src) => readApplePreview((await viewSource(src)).bytes))
  handle('view:font', async (_e, src) => { const s = await viewSource(src); if (s.bytes.length > 30 * 1024 * 1024) throw new Error('This font is too big to show.'); return s.bytes })

  // A 3D model's bytes, for the window to draw.
  handle('view:model', async (_e, src) => (await viewSource(src)).bytes)
  // CAD: a drawing's lines, and the reader for solid models (its own file,
  // which the window runs in a worker).
  handle('view:drawing', async (_e, src) => readDxf(decodeText((await viewSource(src)).bytes)))
  handle('view:cadReader', () => fs.readFile(path.join(here, '../renderer/dist/cad/occt-import-js.wasm')))
  handle('view:map', async (_e, src) => { const s = await viewSource(src); return readPlaces(s.bytes, s.ext) })
  // Inside an archive: what's there, one file of it, and a copy of one.
  handle('view:archive', (_e, src) => { const s = fileSource(src); return listArchive(s.bytes, ARCHIVE_AS[s.ext] || s.ext, s.name) })
  handle('view:entry', async (_e, src) => {
    const name = path.posix.basename(String(src?.entry))
    const { ext, risky } = fileKind(name)
    if (viewerKind(ext) && viewerKind(ext) !== 'archive') return { kind: 'view', view: viewerKind(ext) }
    const { bytes } = await viewSource(src)
    const kind = viewerFor(ext)
    if (kind === 'image' || kind === 'pdf') return { kind, type: VIEWABLE[ext], bytes }
    if (looksLikeText(bytes.subarray(0, 64 * 1024))) return { kind: 'text', text: decodeText(bytes.subarray(0, 2 * 1024 * 1024)), cut: bytes.length > 2 * 1024 * 1024 }
    return { kind: null, risky }
  })
  handle('view:saveEntry', async (_e, src) => {
    const { bytes } = await viewSource(src)
    const { canceled, filePath } = await dialog.showSaveDialog(win, { title: 'Save a copy', defaultPath: path.join(app.getPath('downloads'), safeFileName(path.posix.basename(String(src.entry)))) })
    if (canceled || !filePath) return null
    await fs.writeFile(filePath, bytes)
    return path.basename(filePath)
  })
  // The subtitles beside a video, by its name.
  handle('view:subtitles', (_e, src) => {
    const read = (name, bytes) => parseSubtitles(decodeText(bytes), fileKind(name).ext)
    const max = 5 * 1024 * 1024
    if (src?.docId) {
      const me = drive.describe(String(src.docId))
      if (!me?.upload) return []
      // (Uploaded, or brought in as text to edit in commonCode.)
      const near = new Map()
      for (const f of drive.list()) {
        if (f.trashed || (f.folderId || null) !== (me.folderId || null)) continue
        if (f.upload?.ready && f.upload.size <= max) near.set(f.upload.name, () => read(f.upload.name, drive.uploads.read(f.docId, max)))
        else if (f.kind === 'code' && drive.getDoc(f.docId)) near.set(f.title, () => parseSubtitles(readSource(drive.getDoc(f.docId).ydoc), fileKind(f.title).ext))
      }
      return subtitlesFor(me.upload.name, [...near.keys()]).map(({ name, label }) => ({ label, cues: near.get(name)() }))
    }
    const rel = String(src?.rel)
    const dir = path.posix.dirname(rel) === '.' ? '' : path.posix.dirname(rel)
    const near = localFolders.list(String(src?.rootId), dir).entries.filter((e) => !e.dir && e.size <= max)
    return subtitlesFor(path.posix.basename(rel), near.map((e) => e.name)).map(({ name, label }) => ({ label, cues: read(name, localFolders.read(String(src.rootId), near.find((e) => e.name === name).rel, max).bytes) }))
  })

  // On this computer: folders you add, shown as they are (local-docs.js).
  handle('local:roots', () => localFolders.roots())
  handle('local:ready', () => { windowReady = true; if (toOpen) openFromOutside(toOpen); toOpen = null })
  handle('local:suggest', () => {
    const have = new Set(localFolders.roots().filter((r) => !r.visiting).map((r) => r.path))
    return ['desktop', 'documents', 'downloads'].map((k) => { try { return { name: { desktop: 'Desktop', documents: 'Documents', downloads: 'Downloads' }[k], path: app.getPath(k) } } catch { return null } })
      .filter((x) => x && fsSync.existsSync(x.path) && !have.has(x.path))
  })
  handle('local:add', async (_e, dir, name) => {
    if (!dir) {
      const { canceled, filePaths } = await dialog.showOpenDialog(win, { title: 'Add a folder from this computer', buttonLabel: 'Add folder', properties: ['openDirectory', 'createDirectory'] })
      if (canceled || !filePaths[0]) return null
      dir = filePaths[0]
    }
    const root = localFolders.add(String(dir), name ? String(name) : null)
    send('local:roots', localFolders.roots())
    return root
  })
  handle('local:remove', (_e, id) => { localFolders.remove(String(id)); send('local:roots', localFolders.roots()) })
  handle('local:list', (_e, id, rel) => localFolders.list(String(id), String(rel || '')))
  handle('local:describe', (_e, id, rel, asCode) => localDocs.describe(String(id), String(rel), { asCode: Boolean(asCode) }))
  handle('local:open', (_e, id, rel, asCode) => localDocs.open(String(id), String(rel), { asCode: Boolean(asCode) }).then((r) => ({ ...r, left: r.left ? leftOut(r.left) : '' })))
  handle('local:newFolder', (_e, id, rel, name) => localFolders.newFolder(String(id), String(rel || ''), name ? String(name) : undefined))
  handle('local:newFile', (_e, id, rel, name) => localFolders.newFile(String(id), String(rel || ''), String(name)))
  handle('local:rename', (_e, id, rel, name) => localFolders.rename(String(id), String(rel), String(name)))
  handle('local:trash', (_e, id, rel) => localFolders.trash(String(id), String(rel)))
  handle('local:reveal', (_e, id, rel) => shell.showItemInFolder(localFolders.resolve(String(id), String(rel || '')).abs))
  handle('local:openElsewhere', async (_e, id, rel) => {
    const { abs } = localFolders.resolve(String(id), String(rel))
    if (fileKind(abs).risky) throw new Error('This kind of file can run programs, so commonplace won’t open it. Open it from its folder only if you trust it.')
    const problem = await shell.openPath(abs)
    if (problem) throw new Error(problem)
  })
  // Where a file is on disk (on this computer, or in a space kept as files), to tell an AI or a terminal.
  handle('files:diskPath', (_e, docId) => (localDocs?.has(String(docId)) ? localDocs.pathOf(String(docId)) : drive.diskPath(String(docId))))
  handle('local:path', (_e, id, rel) => localFolders.resolve(String(id), String(rel || '')).abs)
  // AI tools (Settings, ai/access.js).
  const AI_CALLS = {
    list: () => ai.access.list(),
    add: (name) => setUp(ai.access.add(name)),
    rekey: (id) => setUp(ai.access.rekey(String(id))),
    remove: (id) => ai.access.remove(String(id)),
    pause: (id, on) => ai.access.pause(String(id), on),
    give: (id, what, level) => ai.access.give(String(id), what || {}, level),
    putBack: (id) => ai.access.putBack(String(id)),
    install: (which) => { if (!ai.fresh) throw new Error('Set it up again first.'); addTo(String(which), ai.fresh); ai.fresh = null }
  }
  const setUp = ({ id, key }) => { const { server, ...shown } = setupFor({ bridge: ai.bridge, socket: ai.server.at, key }); ai.fresh = server; return { id, ...shown } }
  // Automations (automations.js): only these can be asked for by name.
  const AUTOMATION_CALLS = ['list', 'choices', 'save', 'preview', 'turn', 'remove']
  handle('automations', (_e, call, ...args) => {
    if (!AUTOMATION_CALLS.includes(call)) throw new Error('No such thing to do.')
    return automations[call](...args)
  })
  handle('ai', async (_e, call, ...args) => {
    if (!Object.hasOwn(AI_CALLS, call)) throw new Error('No such thing to do.')
    const res = await AI_CALLS[call](...args)
    await ai.server.keep(ai.access.saved.clients.length > 0)
    return res
  })
  // Git, in a folder on this computer (git.js). What went wrong comes back
  // as an answer, so the window can tell which kind it was.
  const inFolder = (id, rel) => localFolders.resolve(String(id), String(rel || '')).abs
  const GIT_CALLS = {
    state: (dir) => git.state(dir),
    diff: (dir, file, options) => git.diff(dir, String(file), options || {}),
    history: (dir, options) => git.history(dir, options || {}),
    commitFiles: (dir, id) => git.commitFiles(dir, id),
    lastCommitted: (dir, rel) => git.lastCommitted(dir, String(rel)),
    branches: (dir) => git.branches(dir),
    hooks: (dir) => git.hooks(dir),
    commit: (dir, files, message, options) => git.commit(dir, files.map(String), message, options || {}),
    setWho: (dir, name, email) => git.setWho(dir, name, email),
    putBack: (dir, changes) => git.putBack(dir, changes, (at) => shell.trashItem(at)),
    switchTo: (dir, name, options) => git.switchTo(dir, name, options || {}),
    merge: (dir, name) => git.merge(dir, name),
    stopMerging: (dir) => git.stopMerging(dir),
    fetch: (dir) => git.fetch(dir),
    pull: (dir) => git.pull(dir),
    push: (dir) => git.push(dir),
    start: (dir) => git.start(dir)
  }
  handle('git', async (_e, call, id, rel, ...args) => {
    if (!Object.hasOwn(GIT_CALLS, call)) throw new Error('No such thing to do.')
    try { return { ok: await GIT_CALLS[call](inFolder(id, rel), ...args) } } catch (err) { return { error: err.message, code: err.code || null, detail: err.detail || null } }
  })
  // A repository from elsewhere, into a folder they choose, and shown here.
  handle('git:clone', async (_e, url) => {
    const { canceled, filePaths } = await dialog.showOpenDialog(win, { title: 'Where should it go?', buttonLabel: 'Put it here', properties: ['openDirectory', 'createDirectory'] })
    if (canceled || !filePaths[0]) return null
    const root = localFolders.add(await git.clone(url, filePaths[0]))
    send('local:roots', localFolders.roots())
    return root
  })
  handle('local:history', (_e, id, rel) => localFolders.history(String(id), String(rel)))
  handle('local:restore', (_e, id, rel, versionId) => localFolders.restore(String(id), String(rel), String(versionId)))
  handle('local:mail', (_e, id, rel) => {
    const { mtime, size } = localFolders.stat(String(id), String(rel))
    return mail.readArchiveBytes(`local-${id}-${rel}`, `${mtime}-${size}`, rel, () => localFolders.read(String(id), String(rel), MAX_ARCHIVE_BYTES).bytes, () => localFolders.resolve(String(id), String(rel)).abs)
  })
  handle('local:mailAttachment', async (_e, id, rel, messageId, index) => {
    const a = await mail.attachment(`local-${id}-${rel}`, String(messageId), Number(index))
    if (!a) throw new Error('That attachment couldn’t be found.')
    const { canceled, filePath } = await dialog.showSaveDialog(win, { title: 'Save attachment', defaultPath: path.join(app.getPath('downloads'), safeFileName(a.name)) })
    if (canceled || !filePath) return null
    await fs.writeFile(filePath, a.content)
    return path.basename(filePath)
  })
  // A copy in My Drive, to work on together (the file here stays as it is).
  handle('local:toDrive', async (_e, id, rel) => {
    const { abs } = localFolders.resolve(String(id), String(rel))
    const bytes = fsSync.readFileSync(abs)
    const made = await importBytes(bytes, path.basename(abs), null).catch(() => null)
    if (made) return made
    return { docId: await drive.upload(abs, { folderId: null }), content: null }
  })

  // Notebooks: code runs only when it's asked to from this window, and only
  // after a yes to this question, asked here so nothing shown in the window
  // can answer it.
  runs = new Runs({ tell: (docId, said) => send('run:said', docId, said), chosen: (lang) => readSettings().run?.[lang] || null })
  const mayRun = new Set()
  const folderOf = (docId) => { const p = localDocs?.has(docId) ? localDocs.pathOf(docId) : drive.diskPath(docId); return p ? path.dirname(p) : null }
  const agreed = async (docId, lang) => {
    if (mayRun.has(docId) || readSettings().runTrusted?.includes(docId)) return true
    const file = localDocs?.has(docId) ? null : drive.describe(docId)
    const shared = Boolean(file && (file.role !== 'owner' || file.members?.length > 1))
    const { response, checkboxChecked } = await dialog.showMessageBox(win, {
      type: 'question',
      message: `Run this notebook’s ${LANGUAGES[lang]} on your computer?`,
      detail: `It runs as you: it can read, change and delete your files, and use the internet. ${shared ? 'Other people can change this notebook, so read a cell before you run it. Nobody else can run it here.' : 'Only run code you wrote or trust.'}`,
      buttons: ['Run', 'Don’t run'],
      defaultId: 1,
      cancelId: 1,
      ...(shared ? {} : { checkboxLabel: 'Always run this notebook without asking' })
    })
    if (response !== 0) return false
    mayRun.add(docId)
    if (checkboxChecked && !shared) writeSettings({ runTrusted: [...(readSettings().runTrusted || []), docId].slice(-500) })
    return true
  }
  let asking = null // (one question, however many cells wait on it)
  handle('run:cell', async (_e, docId, cell) => {
    const lang = String(cell?.lang || '').toLowerCase()
    if (!LANGUAGES[lang]) throw new Error(`Python and R run here. ${cell?.lang || 'This'} doesn’t yet.`)
    asking ||= agreed(String(docId), lang).finally(() => { asking = null })
    if (!await asking) return false
    await runs.run(String(docId), { lang, dir: folderOf(String(docId)), cellId: String(cell.cellId), code: String(cell.code) })
    return true
  })
  handle('run:stop', (_e, docId) => runs.stop(String(docId)))
  handle('run:restart', (_e, docId) => runs.restart(String(docId)))
  handle('run:state', (_e, docId) => runs.state(String(docId)))
  handle('run:programs', (_e, docId, lang) => (mayRun.has(String(docId)) || readSettings().runTrusted?.includes(String(docId)) ? runs.programs(String(lang), folderOf(String(docId))) : []))
  handle('run:choose', async (_e, docId, lang, file) => {
    const list = await runs.programs(String(lang), folderOf(String(docId)))
    if (!LANGUAGES[lang] || !list.some((p) => p.file === file)) return
    writeSettings({ run: { ...readSettings().run, [lang]: file } })
    runs.restart(String(docId))
  })

  // LaTeX (tex/): the file on disk where there is one, so what it's made of
  // is found beside it; else its text on its own.
  handle('tex:run', async (_e, docId, text, name) => {
    localDocs?.flush(docId)
    const file = localDocs?.has(docId) ? localDocs.pathOf(docId) : drive.diskPath(docId)
    const same = file && fsSync.existsSync(file) && fsSync.readFileSync(file, 'utf8').replace(/\r\n?/g, '\n') === String(text)
    return tex.typeset(String(docId), { file: same ? file : null, text: String(text), name: String(name || 'document.tex') })
  })
  handle('tex:line', (_e, docId, at) => tex.lineAt(String(docId), Number(at?.page), Number(at?.x), Number(at?.y)))
  handle('tex:place', (_e, docId, line) => tex.placeOf(String(docId), Number(line)))
  handle('tex:close', (_e, docId) => tex.close(String(docId)))
  handle('tex:save', (_e, docId) => {
    const pdf = tex.pdfOf(String(docId))
    if (!pdf) throw new Error('There are no pages yet.')
    const file = localDocs?.has(docId) ? localDocs.pathOf(docId) : null
    return saveAs(file ? file.replace(/\.[^.]+$/, '') : drive.describe(String(docId))?.title?.replace(/\.[^.]+$/, '') || 'Document', 'pdf', pdf, 'PDF')
  })

  // commonMail: connecting a mailbox here, fetching, archives, attachments.
  handle('mail:status', (_e, docId) => mail.status(docId))
  handle('mail:connect', (_e, docId, details) => mail.connect(docId, details || {}))
  handle('mail:forget', (_e, docId) => mail.forget(docId))
  handle('mail:sync', (_e, docId) => mail.sync(docId))
  handle('mail:archive', (_e, docId) => mail.readArchive(docId))
  handle('mail:attachment', async (_e, docId, messageId, index) => {
    const a = await mail.attachment(docId, String(messageId), Number(index))
    if (!a) throw new Error('That attachment couldn’t be found.')
    const { canceled, filePath } = await dialog.showSaveDialog(win, { title: 'Save attachment', defaultPath: path.join(app.getPath('downloads'), safeFileName(a.name)) })
    if (canceled || !filePath) return null
    await fs.writeFile(filePath, a.content)
    return path.basename(filePath)
  })
  handle('files:approve', (_e, docId) => drive.approveDownload(docId))
  handle('files:removeCopy', (_e, docId) => drive.removeDownloadedCopy(docId))
  handle('files:save', async (_e, docId) => {
    const st = drive.describe(docId)?.upload
    if (!st?.ready) throw new Error('This file isn’t on this computer yet.')
    const { canceled, filePath } = await dialog.showSaveDialog(win, { defaultPath: path.join(app.getPath('downloads'), safeFileName(st.name)) })
    if (canceled || !filePath) return null
    await drive.uploads.saveTo(docId, filePath)
    return path.basename(filePath)
  })
  // Opens a copy with the program your computer uses for that kind of file.
  // Never for kinds that can run code: those can only be saved.
  handle('files:open', async (_e, docId) => {
    const st = drive.describe(docId)?.upload
    if (!st?.ready) throw new Error('This file isn’t on this computer yet.')
    if (fileKind(st.name).risky) throw new Error('This kind of file can run programs, so commonplace won’t open it. Save a copy instead, and open it only if you trust it.')
    const dir = path.join(app.getPath('temp'), 'commonplace-open', docId)
    await fs.mkdir(dir, { recursive: true })
    const target = await drive.uploads.saveTo(docId, path.join(dir, safeFileName(st.name)))
    const problem = await shell.openPath(target)
    if (problem) throw new Error(problem)
  })
  // A preview inside the window: images, video, audio and PDFs streamed
  // from disk at any size; any text (code included, since it's only shown,
  // never run) highlighted, up to 2 MB of it.
  const previewUpload = (docId) => {
    const st = drive.describe(docId)?.upload
    if (!st?.ready) return null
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
  handle('files:preview', (_e, docId) => previewUpload(docId))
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
        if (!f.upload?.ready) return { why: 'This file isn’t on this computer yet. Open it to see how it’s coming along.' }
        const p = previewUpload(docId)
        return p ? { id: docId, ...p } : {}
      }
      const doc = drive.getDoc(docId)
      const app = APPS.find((a) => a.kind === f?.kind)
      if (!doc || !app) throw new Error('This file isn’t here any more.')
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
    if (!st?.ready) throw new Error('This file isn’t on this computer yet.')
    if (st.size > MAX_CODE_BYTES) throw new Error('This file is too large to edit here. Save a copy and open it in an editor on your computer.')
    const bytes = drive.uploads.read(docId, MAX_CODE_BYTES)
    if (!bytes || !looksLikeText(bytes)) throw new Error('This isn’t a text file.')
    return drive.createFromText('code', st.name, decodeText(bytes), { folderId: drive.describe(docId).folderId })
  })
  // Calls (renderer/calls.js): WebRTC between the people in a file or a
  // shared folder, set up through the file's own connections.
  handle('call:config', () => ({ iceServers: drive.network.get().stun.map((urls) => ({ urls })), relaysOnly: drive.network.get().relaysOnly, me: { userId: drive.identity.userId, deviceId: drive.device.id } }))
  handle('call:signal', (_e, docId, data, to) => drive.engine.signal(String(docId), data, to && typeof to === 'object' ? { userId: String(to.userId), deviceId: to.deviceId ? String(to.deviceId) : null } : null))
  handle('call:screens', async () => (await desktopCapturer.getSources({ types: ['screen', 'window'], thumbnailSize: { width: 320, height: 200 } })).map((s) => ({ id: s.id, name: s.name, thumb: s.thumbnail.toDataURL() })))
  handle('call:pick-screen', (_e, id) => { pickedScreen = typeof id === 'string' ? id : null })
  // Working on PDFs (pdf-tools.js). Changes become a new version of the
  // file (the old ones stay in its versions), or, for someone who can't
  // edit it, a copy in their My Drive. Splitting and merging make new files.
  // (A file on this computer is "local:<folder>:<path>": changed where it
  // is, with what it was before kept in its earlier versions.)
  const onDisk = (target) => { const m = /^local:([0-9a-f]+):([\s\S]+)$/.exec(String(target)); return m && { rootId: m[1], rel: m[2], dir: path.posix.dirname(m[2]).replace(/^\.$/, '') } }
  const pdfBytes = (docId) => {
    const at = onDisk(docId)
    if (at) return localFolders.read(at.rootId, at.rel, 512 * 1024 * 1024).bytes
    const bytes = drive.uploads.read(String(docId), 512 * 1024 * 1024)
    if (!bytes) throw new Error('This PDF isn’t all on this computer yet.')
    return bytes
  }
  const pdfName = (docId) => onDisk(docId) ? path.posix.basename(onDisk(docId).rel) : drive.describe(String(docId))?.upload?.name || `${drive.describe(String(docId))?.title || 'Document'}.pdf`
  const viaFile = async (name, bytes, fn) => {
    const dir = await fs.mkdtemp(path.join(app.getPath('temp'), 'commonplace-pdf-'))
    try {
      const file = path.join(dir, name.replace(/[/\\]/g, '-'))
      await fs.writeFile(file, bytes)
      return await fn(file)
    } finally { fs.rm(dir, { recursive: true, force: true }).catch(() => {}) }
  }
  const pdfResult = async (docId, bytes, { copyName } = {}) => {
    const at = onDisk(docId)
    if (at) {
      if (pdfTools.isSigned(pdfBytes(docId))) throw new Error('This PDF has a digital signature, which any change would break. Make a copy in My Drive to change that instead.')
      localFolders.write(at.rootId, at.rel, bytes)
      return { docId, local: true }
    }
    const d = drive.describe(String(docId))
    if (d && canEdit(d.role)) {
      await viaFile(pdfName(docId), bytes, (file) => drive.uploadVersion(String(docId), file))
      return { docId: String(docId), version: true }
    }
    const name = copyName || pdfName(docId).replace(/\.pdf$/i, ' (your copy).pdf')
    return { docId: await viaFile(name, bytes, (file) => drive.upload(file, {})), copy: true }
  }
  handle('pdf:info', async (_e, docId) => {
    const bytes = pdfBytes(docId)
    return { pages: await pdfTools.pageCount(bytes), fields: await pdfTools.formFields(bytes).catch(() => []) }
  })
  handle('pdf:arrange', async (_e, docId, order) => pdfResult(docId, await pdfTools.arrangePages(pdfBytes(docId), order)))
  handle('pdf:fill', async (_e, docId, values, flatten) => pdfResult(docId, await pdfTools.fillForm(pdfBytes(docId), values, { flatten: Boolean(flatten) }), { copyName: pdfName(docId).replace(/\.pdf$/i, ' (filled in).pdf') }))
  handle('pdf:sign', async (_e, docId, place) => {
    const png = Buffer.from(String(place?.png || '').replace(/^data:image\/png;base64,/, ''), 'base64')
    if (!png.length || png.length > 2 * 1024 * 1024) throw new Error('Draw your signature first.')
    return pdfResult(docId, await pdfTools.placeSignature(pdfBytes(docId), { ...place, png }), { copyName: pdfName(docId).replace(/\.pdf$/i, ' (signed).pdf') })
  })
  // (Always a new file: a version of this one would keep the original beside it.)
  handle('pdf:redact', async (_e, docId, pages) => {
    const bytes = await pdfTools.redactPages(pdfBytes(docId), pages)
    const name = pdfName(docId).replace(/(\.pdf)?$/i, ' (redacted).pdf')
    const at = onDisk(docId)
    if (at) return localFolders.newFile(at.rootId, at.dir, name, bytes)
    return viaFile(name, bytes, (file) => drive.upload(file, { folderId: drive.describe(String(docId))?.folderId || null }))
  })
  handle('pdf:stamp', async (_e, docId, what) => pdfResult(docId, await pdfTools.stampPages(pdfBytes(docId), what || {})))
  handle('pdf:split', async (_e, docId, ranges) => {
    const parts = await pdfTools.splitPages(pdfBytes(docId), ranges)
    const base = pdfName(docId).replace(/\.pdf$/i, '')
    const folderId = drive.describe(String(docId))?.folderId || null
    const at = onDisk(docId)
    const made = []
    for (let i = 0; i < parts.length; i++) {
      const [from, to] = ranges[i]
      const name = `${base} (${from === to ? `page ${from}` : `pages ${from}–${to}`}).pdf`
      made.push(at ? localFolders.newFile(at.rootId, at.dir, name, parts[i]) : await viaFile(name, parts[i], (file) => drive.upload(file, { folderId })))
    }
    return made
  })
  handle('pdf:merge', async (_e, docIds) => {
    const ids = (docIds || []).map(String)
    const bytes = await pdfTools.mergePdfs(ids.map(pdfBytes))
    const names = ids.map((id) => pdfName(id).replace(/\.pdf$/i, ''))
    const name = `${names.length > 2 ? `${names[0]} and ${names.length - 1} more` : names.join(' + ')}.pdf`
    const at = onDisk(ids[0])
    if (at) return localFolders.newFile(at.rootId, at.dir, name, bytes)
    return viaFile(name, bytes, (file) => drive.upload(file, { folderId: drive.describe(ids[0])?.folderId || null }))
  })
  // Highlights in the PDF itself (one on this computer keeps its own).
  handle('pdf:highlights', (_e, docId) => pdfTools.readHighlights(pdfBytes(docId)))
  handle('pdf:highlight', async (_e, docId, h) => pdfResult(docId, await pdfTools.addHighlights(pdfBytes(docId), [{ ...h, author: drive.me().name, at: Date.now() }])))
  handle('pdf:change-highlight', async (_e, docId, which, patch) => pdfResult(docId, await pdfTools.changeHighlight(pdfBytes(docId), which, patch)))
  // commonPhotos: an edited picture, as a new file beside the photo or a
  // copy on disk (the photo itself never changes).
  handle('photos:save', async (_e, docId, name, bytes, where) => {
    const buf = Buffer.from(bytes)
    if (!buf.length || buf.length > 512 * 1024 * 1024) throw new Error('That picture couldn’t be made.')
    const clean = String(name || 'Photo.jpg').replace(/[/\\:*?"<>|]+/g, '-').slice(0, 200)
    const at = onDisk(docId)
    if (at && where !== 'disk') {
      const out = jpegLike(localFolders.read(at.rootId, at.rel, 512 * 1024 * 1024).bytes, buf)
      if (where !== 'file') return localFolders.newFile(at.rootId, at.dir, clean, out)
      localFolders.write(at.rootId, at.rel, out)
      return at.rel
    }
    if (where === 'disk') {
      const ext = path.extname(clean).slice(1) || 'jpg'
      const { canceled, filePath } = await dialog.showSaveDialog(win, { title: 'Save a copy', defaultPath: clean, filters: [{ name: 'Picture', extensions: [ext] }] })
      if (canceled || !filePath) return null
      await fs.writeFile(filePath, buf)
      return path.basename(filePath)
    }
    return viaFile(clean, buf, (file) => drive.upload(file, { folderId: drive.describe(String(docId))?.folderId || null }))
  })
  // One photo's edits put on others that this person can edit.
  handle('photos:edit', (_e, docIds, edits) => {
    for (const id of (docIds || []).map(String)) {
      const doc = drive.getDoc(id)
      if (!doc || !canEdit(drive.describe(id)?.role)) throw new Error('One of those photos can’t be edited by you.')
      pasteEdits(doc.ydoc, edits)
    }
  })
  // Another file this one is compared with, or filled from (other-files.js).
  handle('doc:state', (_e, docId) => {
    const doc = drive.getDoc(String(docId))
    if (!doc) throw new Error('This file is no longer in your Drive.')
    return Y.encodeStateAsUpdate(doc.ydoc)
  })
  handle('other:pick', async (_e, what) => {
    const kind = KINDS[what]
    if (!kind) return null
    const { canceled, filePaths } = await dialog.showOpenDialog(win, { title: what === 'table' ? 'Choose a spreadsheet' : 'Choose a document', properties: ['openFile'], filters: [{ name: kind.name, extensions: kind.extensions }] })
    return canceled || !filePaths[0] ? null : readOther(filePaths[0], what)
  })
  handle('letters:make', async (_e, job, each, docId) => {
    const ydoc = drive.getDoc(String(docId))?.ydoc
    const work = { ...job, look: ydoc ? readLook(ydoc) : null }
    if (!each) { const saved = await saveAs(`${job.title} (letters)`, 'docx', await letters(work), 'Word document'); return saved && `Saved ${saved}` }
    const { canceled, filePaths } = await dialog.showOpenDialog(win, { title: 'Choose a folder for the letters', buttonLabel: 'Put them here', properties: ['openDirectory', 'createDirectory'] })
    if (canceled || !filePaths[0]) return null
    const n = await letterFiles(work, filePaths[0])
    return `Made ${n} file${n === 1 ? '' : 's'} in ${path.basename(filePaths[0])}`
  })
  // A video with its edits, made by the window and written as it comes:
  // over the file on this computer, beside it, next to the upload in the
  // Drive, or where the person picks.
  handle('video:begin', async (_e, docId, name, where, bytes) => {
    const at = onDisk(docId)
    const size = Math.max(0, Number(bytes) || 0)
    if (where === 'disk') {
      const { canceled, filePath } = await dialog.showSaveDialog(win, { title: 'Save a copy', defaultPath: path.join(app.getPath('videos'), String(name).replace(/[/\\:*?"<>|]+/g, '-')), filters: [{ name: 'Video', extensions: [path.extname(String(name)).slice(1) || 'mp4'] }] })
      if (canceled || !filePath) return null
      return videoSaves.begin({ dir: path.dirname(filePath), name, bytes: size, done: async (file) => { await fs.rename(file, filePath); return { name: path.basename(filePath) } } })
    }
    if (at) {
      const dir = path.dirname(localFolders.resolve(at.rootId, at.rel).abs)
      return videoSaves.begin({
        dir,
        name,
        bytes: size,
        done: async (file, clean) => {
          if (where === 'file') return { rel: at.rel, trashed: await localFolders.replaceWith(at.rootId, at.rel, file) }
          const rel = localFolders.moveIn(at.rootId, at.dir, clean, file)
          return { rel, name: path.posix.basename(rel) }
        }
      })
    }
    if (size > drive.policy.get('maxFileBytes') * 1.5) throw new Error('This would be bigger than your largest-file limit for the Drive. Choose a smaller size, or save a copy on this computer.')
    const dir = await fs.mkdtemp(path.join(app.getPath('temp'), 'commonplace-video-'))
    return videoSaves.begin({
      dir,
      name,
      bytes: size,
      done: async (file, clean) => {
        try {
          const named = path.join(dir, clean)
          await fs.rename(file, named)
          return { docId: await drive.upload(named, { folderId: drive.describe(String(docId))?.folderId || null }) }
        } finally { await fs.rm(dir, { recursive: true, force: true }) }
      }
    })
  })
  handle('video:write', (_e, id, at, bytes) => videoSaves.write(String(id), at, bytes))
  handle('video:finish', (_e, id) => videoSaves.finish(String(id)))
  handle('video:cancel', (_e, id) => videoSaves.cancel(String(id)))
  // Highlights out of commonplace: written into a copy of the PDF, or as
  // Markdown or W3C Web Annotations (made by the window), saved where the
  // person picks.
  handle('pdf:export-highlights', async (_e, docId, format, payload) => {
    const base = pdfName(docId).replace(/\.pdf$/i, '')
    const kinds = { pdf: ['PDF', 'pdf', ' (highlighted)'], md: ['Markdown', 'md', ' highlights'], json: ['Web Annotations', 'jsonld', ' highlights'] }
    const [label, ext, suffix] = kinds[format] || kinds.md
    const { canceled, filePath } = await dialog.showSaveDialog(win, { title: 'Save highlights', defaultPath: `${base}${suffix}.${ext}`, filters: [{ name: label, extensions: [ext] }] })
    if (canceled || !filePath) return null
    const bytes = format === 'pdf' ? await pdfTools.addHighlights(pdfBytes(docId), payload) : Buffer.from(String(payload ?? ''), 'utf8')
    await fs.writeFile(filePath, bytes)
    return path.basename(filePath)
  })
  // Text the window made (highlights, say), saved where the person picks.
  handle('files:save-text', async (_e, name, content) => {
    const ext = path.extname(String(name)).slice(1) || 'txt'
    const { canceled, filePath } = await dialog.showSaveDialog(win, { title: 'Save', defaultPath: String(name).replace(/[/\\]/g, '-'), filters: [{ name: ext.toUpperCase(), extensions: [ext] }] })
    if (canceled || !filePath) return null
    await fs.writeFile(filePath, String(content ?? ''), 'utf8')
    return path.basename(filePath)
  })
  // My private highlights and notes on a file.
  handle('notes:mine', (_e, fileId) => drive.myNotes(String(fileId)))
  handle('notes:add', (_e, fileId, note) => drive.addMyNote(String(fileId), note || {}))
  handle('notes:update', (_e, fileId, id, patch) => drive.updateMyNote(String(fileId), String(id), patch || {}))
  handle('notes:remove', (_e, fileId, id) => drive.removeMyNote(String(fileId), String(id)))
  handle('notes:place', (_e, fileId) => drive.myPlace(String(fileId)))
  handle('notes:set-place', (_e, fileId, place) => drive.setMyPlace(String(fileId), place || {}))
  // Chat in shared folders.
  handle('chat:info', (_e, spaceId) => drive.chatInfo(String(spaceId)))
  handle('chat:read', (_e, spaceId) => drive.readChat(String(spaceId)))
  handle('chat:send', (_e, spaceId, text, replaces) => drive.sendChat(String(spaceId), String(text ?? ''), { replaces: typeof replaces === 'string' ? replaces : null }))
  // Open folders: a shared folder (or My Drive: null) as real files.
  handle('open:list', () => drive.listOpenFolders())
  // A folder with files in it already: { notEmpty, root }, for the window
  // to ask, then again with adopt (its files join the space where they are).
  handle('open:start', async (_e, spaceId, options = {}) => {
    let root = options.root
    if (!root) {
      const { canceled, filePaths } = await dialog.showOpenDialog(win, { title: 'Keep as files in…', buttonLabel: 'Keep files here', properties: ['openDirectory', 'createDirectory'] })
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
  handle('relay:local', () => relayState())
  handle('relay:local:set', (_e, patch) => setLocalRelay(patch || {}))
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
  const appSettings = (s = readSettings()) => ({ spellcheck: s.spellcheck !== false, theme: THEMES.includes(s.theme) ? s.theme : 'system' })
  handle('settings:get', () => appSettings())
  handle('settings:set', (_e, patch = {}) => {
    const changes = {}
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
  handle('words:find', (_e, q) => drive.words.find(String(q || '').slice(0, 200)))
  handle('wiki:new-page', (_e, docId, title, options) => links.newPage(String(docId), String(title || ''), options || {}))

  // Recovery: one backup file, kept up to date, opened by a recovery key.
  handle('backup:status', () => backups.status())
  handle('backup:create', async () => {
    const { canceled, filePath } = await dialog.showSaveDialog(win, {
      title: 'Save your backup',
      defaultPath: path.join(app.getPath('documents'), 'commonplace backup.cpbackup'),
      filters: [{ name: 'commonplace backup', extensions: ['cpbackup'] }]
    })
    if (canceled || !filePath) return null
    return backups.create(filePath)
  })
  handle('backup:refresh', () => backups.refresh())
  handle('backup:stop', () => backups.stop())
  handle('backup:pick', async () => {
    const { canceled, filePaths } = await dialog.showOpenDialog(win, {
      title: 'Choose your backup',
      properties: ['openFile'],
      filters: [{ name: 'commonplace backup', extensions: ['cpbackup'] }, { name: 'All files', extensions: ['*'] }]
    })
    return canceled || !filePaths[0] ? null : filePaths[0]
  })
  handle('backup:restore', async (_e, file, recoveryKey) => {
    if (!drive.isEmpty) throw new Error('This computer already has files. A backup can only be restored on a computer with an empty Drive.')
    const { payload, lock } = readBackupFile(file, recoveryKey)
    const result = await restoreBackup({ payload, recoveryKey, dataDir: app.getPath('userData'), beforeInstall: () => { openDocs.clear(); return (mail?.destroy(), drive.stop()) } })
    await startDrive()
    backups.adopt(file, lock)
    win?.webContents.reload()
    return result
  })
  ipcMain.on('docs:shown', (_e, ids) => { shownDocs = new Set(Array.isArray(ids) ? ids.map(String) : []) })
  ipcMain.on('doc:update', (_e, docId, update) => localDocs?.has(docId) ? localDocs.apply(docId, update) : drive.engine.applyLocalUpdate(docId, update, 'renderer'))
  ipcMain.on('cards:update', (_e, id, update) => drive.applyCards(id || null, update))
  ipcMain.on('doc:awareness', (_e, docId, update) => localDocs?.has(docId) ? localDocs.awareness(docId, update) : drive.engine.applyLocalAwareness(docId, update, 'renderer'))
}

let move = null
let backups = null
let forms = null
let links = null
let contacts = null
let reminders = null
let automations = null

// COMMONPLACE_BOOTSTRAP=host:port[,host:port] joins a private DHT instead of
// the public one (for testing, or a group running its own bootstrap node).
function swarmOptions () {
  const list = (process.env.COMMONPLACE_BOOTSTRAP || '').split(',').map((s) => s.trim()).filter(Boolean)
  if (!list.length) return {}
  const bootstrap = list.map((hp) => { const [host, port] = hp.split(':'); return { host, port: Number(port) } })
  // COMMONPLACE_DHT_HOST binds this computer's DHT node to one address (e.g. 127.0.0.1).
  if (process.env.COMMONPLACE_DHT_HOST) return { dht: new DHT({ bootstrap, host: process.env.COMMONPLACE_DHT_HOST }) }
  return { bootstrap }
}

// Moving or linking computers, and this computer's own relay, use network
// connections of their own, with the same bootstrap addresses as the rest.
function ownSwarm () {
  const env = swarmOptions()
  if (env.dht || env.bootstrap) return env
  const { bootstrap } = new NetworkSettings(app.getPath('userData')).swarmOptions()
  return bootstrap ? { bootstrap } : {}
}

// ---- this computer as a relay ----------------------------------------------------

let localRelay = null
let tray = null

const relaySettings = () => ({ on: Boolean(readSettings().relay?.on), quotaGB: cleanQuota(readSettings().relay?.quotaGB) })

async function setLocalRelay ({ on, quotaGB, useForMine = false }) {
  const next = { ...relaySettings(), ...(on !== undefined ? { on: Boolean(on) } : {}), ...(quotaGB !== undefined ? { quotaGB: cleanQuota(quotaGB) } : {}) }
  writeSettings({ relay: next })
  if (next.on) {
    const server = await localRelay.start({ quotaGB: next.quotaGB })
    drive.useLocalRelay(server)
    if (useForMine && !drive.myRelays().some((r) => r.key === server.key)) drive.addMyRelay(server.address)
  } else if (localRelay.on) {
    drive.useLocalRelay(null)
    await localRelay.stop()
  }
  return relayState()
}

const relayState = () => ({ ...localRelay.status(), quotaGB: relaySettings().quotaGB, limits: QUOTA_GB })

// While the relay runs, commonplace lives on in the tray when its window closes.
function updateTray () {
  if (!localRelay?.on) { tray?.destroy(); tray = null; return }
  if (tray) return
  tray = new Tray(nativeImage.createFromPath(ICON).resize({ width: 16, height: 16 }))
  tray.setToolTip('commonplace is keeping files as a relay')
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: 'Open commonplace', click: showWindow },
    { type: 'separator' },
    { label: 'Quit (stops the relay)', click: () => app.quit() }
  ]))
  tray.on('click', showWindow)
}

async function startDrive () {
  // COMMONPLACE_CHECKPOINT_SECONDS shortens the pause before a version is saved (for testing).
  const pause = Number(process.env.COMMONPLACE_CHECKPOINT_SECONDS) * 1000
  // (Spaces are kept as real files in ~/commonplace unless Sealed or stopped.)
  drive = new Drive({ dataDir: app.getPath('userData'), storageKey, filesRoot: process.env.COMMONPLACE_FILES_ROOT || path.join(app.getPath('home'), 'commonplace'), apps: APPS, swarm: swarmOptions(), history: pause ? { idleMs: pause } : {}, makeThumb, readWords: wordsOf, appVersion: app.getVersion() })
  if (localRelay?.server) drive.useLocalRelay(localRelay.server)
  drive.on('error', (err) => console.error('[commonplace]', err))
  mail = new Mail(drive)
  await localDocs?.destroy()
  localFolders = new LocalFolders({ dataDir: app.getPath('userData'), trash: (p) => shell.trashItem(p) })
  localDocs = new LocalDocs({ folders: localFolders, apps: drive.appsByType, send })
  // Another of my computers unlinked this one: sign out and delete it all here.
  drive.on('unlinked', () => {
    pendingNotice = 'This computer was unlinked from your Drive on another computer, so its copy was deleted.'
    signOutAndWipe().catch((err) => console.error('[commonplace]', err))
  })
  // Another of my computers removed this one (protection on): say so, and
  // let the person choose; never wipe on someone else's word.
  drive.on('removed', () => send('drive:removed'))
  drive.on('chat', (spaceId) => send('chat:changed', spaceId))
  drive.on('cards', (projectId, update, origin) => { if (origin !== 'renderer') send('cards:update', projectId, update) })
  drive.on('notes', (fileId) => send('notes:changed', fileId))
  drive.engine.on('signal', (docId, from, data) => send('call:signal', docId, from, data))
  tell?.stop()
  tell = new TellWindow(() => ({ files: drive.list(), rest: [drive.me(), drive.listFolders(), drive.activity.unread(), drive.orgs()] }), (...args) => send('drive:changed', ...args))
  drive.on('changed', () => tell.soon())
  // Mentions, replies and comments on my files: a notification, unless I'm
  // looking at that very file.
  drive.activity.on('new', (items) => {
    for (const item of items) {
      if (['shared', 'overruled'].includes(item.kind) || !Notification.isSupported()) continue
      if (win?.isFocused() && shownDocs.has(item.docId)) continue
      const title = drive.files.get(item.docId)?.title || 'Untitled'
      const head = { automation: item.docId ? `“${title}”` : 'Automations', mention: `${item.byName} mentioned you in “${title}”`, reply: `${item.byName} replied in “${title}”`, comment: `${item.byName} commented on “${title}”`, request: `${item.byName} asked for something in “${title}”`, requestReply: `${item.byName} wrote on a request in “${title}”`, requestState: `Your request: ${String(item.about).toLowerCase()}`, askApprove: `${item.byName} asks you to approve “${title}”`, askRead: `${item.byName} asks you to read “${title}”`, approved: `${item.byName} approved “${title}”`, notYet: `${item.byName} said not yet to “${title}”` }[item.kind]
      // (Locked: that something happened, not what.)
      const n = new Notification(unlocking ? { title: 'Something new in commonplace', body: '', icon: ICON } : { title: head, body: item.text, icon: ICON })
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
  await drive.start()
  drive.words.start()
  backups?.destroy()
  backups = new Backups({ drive, dataDir: app.getPath('userData') })
  forms = formServices(drive)
  links = linkServices(drive)
  contacts = contactServices(drive)
  forms.watch()
  await startAi()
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
  if (last) pendingNotice = last.ok ? 'commonplace was updated to the newest version.' : (app.isPackaged ? `commonplace couldn’t install the new version, and is still on this one. It will try again; what happened is in ${last.log}.` : `commonplace couldn’t update itself. Run the install command again, or see ${last.log}.`)
  registerIpc()
  serveFiles(() => drive)
  servePages(() => drive, () => localDocs)
  serveLocal(() => localFolders)
  localRelay = new LocalRelay({ dataDir: app.getPath('userData'), swarm: ownSwarm, onChange: () => { send('relay:changed', relayState()); updateTray() } })
  if (relaySettings().on) await localRelay.start({ quotaGB: relaySettings().quotaGB }).catch((err) => console.error('[commonplace] relay', err))
  lock = new Lock(app.getPath('userData'))
  storageKey = lock.on ? await askToUnlock() : keychainKey(app.getPath('userData'))
  await startDrive()
  createWindow()
  watchIdle()
  updates.start()
  drive.policy.onChange(() => updates.check()) // checking turned on, or following main

  app.on('activate', showWindow)
})

// Closing the window quits, on every platform, and files stop syncing until
// commonplace is opened again; unless this computer is a relay, which keeps
// running in the tray.
app.on('window-all-closed', () => { if (!localRelay?.on && drive && !unlocking) app.quit() })

let stopping = false
app.on('before-quit', (event) => {
  if (stopping || !drive) return
  event.preventDefault()
  stopping = true
  for (const id of seeing) seen(id)
  videoSaves.cancelAll()
  runs?.destroy()
  tex.destroy()
  Promise.all([databases.destroy(), localDocs?.destroy(), (mail?.destroy(), drive.stop()), localRelay?.stop()]).catch(() => {}).finally(() => {
    updates?.installOnQuit() // (a new version that's downloaded goes in now)
    app.quit()
  })
})
