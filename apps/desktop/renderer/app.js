// Window entry point: wires commonDrive and commonDocs to the background process.
// Bundled by build.mjs into renderer/dist/app.js.

import { arrive, wayTo } from './arrive.js'
import { $t } from '@commonplace/words'
import { dress } from '@commonplace/words/page'
import { $, el, toast, confirmAction, cleanError } from './ui.js'
import { formatBytes, state, cp } from './state.js'
import { initDrive, renderDrive, findHere, doings, addFiles } from './drive-view.js'
import { howClicked, isGoKey } from './shell.js'
import { initGo, openGo } from './go.js'
import { JOT_KEY, openJot } from './jot.js'
import { VIEWS, manyOf } from './more.js'
import { icons, kindIcon } from './icons.js'
import { initTabs, openFiles, openTab, show as showTab, showDrive, driveShown, localOf, restoreTabs, filesChanged, eachTab, tellFollowers } from './tabs.js'
import { initAi, renderAi } from './ai-view.js'
import { initAutomations, renderAutomations } from './automations-view.js'
import { openLocal, goLocal, localRoots } from './local-view.js'
import { joinCall, callIn, callLabel, onCallsChanged, movedTo } from './calls.js'
import { watchHeads } from './view-heads.js'
import { renderAlwaysOn, initWords } from './always-on-view.js'
import { renderOrgs } from './orgs-view.js'
import { goFolder, goApp, goView, loadLayout, renderNav, tabSets, openKept, keepTabs } from './drive-nav.js'
import { renderStorage, renderLimits, renderNetwork } from './settings-view.js'
import { renderOverview, renderSharing, clearFind } from './settings-home.js'
import { moveOutDialog, moveInDialog, refreshLists } from './share.js'
import { renderRecovery, restoreDialog } from './recovery-view.js'
import { openActivity, showActivityCount } from './activity-view.js'
import { openOrg } from './orgs-view.js'
import { showShortcuts } from './shortcuts.js'
import { renderRoom, roomChanged, tellOnlyHere } from './room-view.js'
import { openStory } from './story.js'
import { initMessages } from './messages-view.js'
import { colorChoices, openWelcome } from './welcome.js'
import { fromAppDialog } from './move-in-view.js'
import { renderComputers, watchRemoval } from './computers-view.js'
import { askPurpose } from './home-view.js'
import { setTheme } from './theme.js'
import { renderSecurity } from './access-view.js'
import { initWebVisitors } from './web-visitors.js'

dress(document, $t)
document.body.classList.toggle('mac', cp.platform === 'darwin')

watchHeads()
initWebVisitors()

// Opens a file in its tab. how: see tabs.js.
// find: words to go to in it.
async function open (docId, { how = howClicked(), find = null, ...options } = {}) {
  // (Looking through tasks doesn't leave a tab for each: tabs.js.)
  const passing = state.files.find((f) => f.docId === docId)?.kind === 'task'
  const tab = await openTab(docId, { how, passing, ...options })
  if (find) tab?.find(find)
  return tab
}

async function goToFolder (folderId, how = null) {
  if ($('#profile-dialog').open) $('#profile-dialog').close()
  state.folders = await cp.listFolders()
  showTab('drive', how)
  goFolder(folderId || null)
}

// From anywhere, a file's tab too: a file (a chip, a link, a task on a
// calendar), a folder, a page of the settings.
const ASKED = {
  open: (d, how) => { if (d?.docId) open(d.docId, { how: d.how === 'front' ? null : d.how || how, ...(d.initialContent ? { initialContent: d.initialContent } : {}) }) },
  folder: (id, how) => goToFolder(id, how),
  goto: (d) => goToFolder(d?.folderId),
  settings: (d) => openProfileDialog(d?.page || null)
}
for (const [name, fn] of Object.entries(ASKED)) window.addEventListener(`commonplace:${name}`, (e) => fn(e.detail, howClicked()))

initTabs({
  drawDrive: () => { renderDrive(); loadLayout() },
  moved: movedTo,
  followChanged: tellFollowers,
  calls: { joinCall, callIn, callLabel, onCallsChanged },
  asked: (name, detail, how) => ASKED[name](detail, how),
  openLocal: (rootId, rel, options, how) => openLocal(rootId, rel, options, how),
  localRoots,
  goLocal: (...args) => { showDrive(); goLocal(...args) }
})
window.addEventListener('keydown', (e) => { if (isGoKey(e)) { e.preventDefault(); openGo() } })
initGo({ open, folder: (id) => goToFolder(id), all: (q) => { showDrive(); findHere(q) }, commands })
initAi()
initWords()
initAutomations()
initDrive({ openDocument: open, openJoinDialog, localOf, driveShown, showDrive })

// What the box (go.js) can do besides finding a file.
function commands () {
  const place = (go) => () => { if ($('#profile-dialog').open) $('#profile-dialog').close(); showDrive(); go() }
  const pages = [...document.querySelectorAll('#settings-nav [data-page]')]
  return [
    { name: $t('Write a quick note'), icon: icons.plus, note: JOT_KEY, words: 'capture note task inbox quick write', run: () => openJot({ open }) },
    ...doings().map((x) => ({ ...x, run: place(x.run) })),
    ...Object.entries(VIEWS).map(([id, v]) => ({ name: v.name, icon: v.icon, note: $t('Go to'), run: place(() => goView(id)) })),
    ...state.apps.map((a) => ({ name: manyOf(a), icon: kindIcon(a.kind), note: $t('Go to'), run: place(() => goApp(a.kind)) })),
    ...tabSets().map((p) => ({ name: p.name, icon: icons.tabs, note: $t('Open these tabs'), words: 'tabs set', run: () => openKept(p) })),
    ...(openFiles().length > 1 ? [{ name: $t('Save tabs as a group'), icon: icons.tabs, words: 'save group workspace', run: () => keepTabs() }] : []),
    { name: $t('Activity'), icon: icons.clock, note: $t('Go to'), words: 'notifications news comments', run: () => openActivity({ openThread }) },
    ...pages.map((b) => ({ name: b.textContent, icon: icons.settings, note: $t('Settings'), words: document.querySelector(`.settings-page[data-page="${b.dataset.page}"]`)?.dataset.words || '', run: () => openProfileDialog(b.dataset.page) })),
    { name: $t('How commonplace works'), icon: icons.info, words: 'relay server always-on peer sync offline recovery tutorial explain', run: () => openStory() },
    { name: $t('Introduction'), icon: icons.info, words: 'welcome tour help getting started tutorial', run: introduce },
    { name: $t('Keyboard shortcuts'), icon: icons.settings, words: 'keys help', run: () => showShortcuts() }
  ]
}

// From the activity list or a notification: the file, and the thread in it.
async function openThread (docId, threadId) {
  if (state.orgs?.some((o) => o.id === docId)) { openOrg(docId); return }
  const file = state.files.find((f) => f.docId === docId)
  if (!file) return
  if (file.kind === 'folder') { goToFolder(docId); return }
  const tab = await open(docId, { how: null })
  if (threadId) tab?.showThread(threadId)
}
$('[data-action="activity"]').addEventListener('click', () => openActivity({ openThread }))
initMessages({ counted: () => renderNav() })
window.addEventListener('commonplace:view', (e) => { showDrive(); goView(e.detail.view) })
window.addEventListener('commonplace:folder', (e) => { showDrive(); goToFolder(e.detail.id) })
cp.onActivityOpen((docId, threadId) => openThread(docId, threadId))
cp.listActivity().then((items) => showActivityCount(items.filter((i) => !i.read).length)).catch(() => {})

// ---- join with invite ------------------------------------------------------

function openJoinDialog (prefill = '') {
  const d = $('#join-dialog')
  $('#join-input').value = typeof prefill === 'string' ? prefill : ''
  $('#join-error').textContent = ''
  $('#join-password').value = ''
  $('#join-password-field').hidden = !/cp3\./.test($('#join-input').value)
  // (The same as sharing says: share.js.)
  cp.getNetwork().then((n) => { $('#join-address').textContent = n.relaysOnly ? $t('You connect only through always-on computers, so this works if one of them keeps the file or if you’re on the same network. Your IP address stays hidden from the other people.') : $t('You’ll connect directly to the people who have it, so you’ll be able to see each other’s IP addresses. You can hide yours in Settings → Network.') })
  d.showModal()
  $('#join-input').focus()
}

$('#join-form').addEventListener('submit', async (e) => {
  e.preventDefault()
  try {
    const link = $('#join-input').value
    const field = $('#join-password-field')
    if (/cp3\./.test(link) && field.hidden) { field.hidden = false; $('#join-password').focus(); return }
    await cp.joinWithInvite(link, state.folderId, $('#join-password').value)
    $('#join-dialog').close()
    toast($t('Added to your Drive. Its content arrives when someone who has it is online.'))
  } catch (err) {
    $('#join-error').textContent = cleanError(err)
  }
})
$('#join-input').addEventListener('input', () => { $('#join-error').textContent = ''; $('#join-password-field').hidden = !/cp3\./.test($('#join-input').value) })
$('#join-password').addEventListener('input', () => { $('#join-error').textContent = '' })
document.querySelectorAll('[data-close]').forEach((b) => b.addEventListener('click', () => b.closest('dialog').close()))

// ---- profile -----------------------------------------------------------------

const PAGE_KEY = 'commonplace.settingsPage'

// Settings: one page at a time, chosen on the left.
function openProfileDialog (page = null) {
  const d = $('#profile-dialog')
  $('#profile-name').value = state.me.name
  const colors = $('#profile-colors')
  colors.querySelectorAll('label').forEach((l) => l.remove())
  colors.append(...colorChoices(state.me.color))
  $('#profile-id').textContent = $t('Your ID: {userId}', { userId: state.me.userId })
  clearFind()
  let saved = null
  try { saved = localStorage.getItem(PAGE_KEY) } catch {}
  showSettingsPage(page || saved || 'overview')
  cp.getSettings().then((x) => {
    $('#setting-spellcheck').checked = x.spellcheck
    $('#setting-pictures').checked = x.readPictures
    $('#setting-maps').checked = x.onlineMaps === true
    $('#setting-globe').checked = x.globeMaps
    for (const r of document.querySelectorAll('#setting-theme input')) r.checked = r.value === x.theme
    setTheme(x.theme)
  }).catch(() => {})
  cp.speech().then(showSpeech).catch(() => {})
  for (const draw of Object.values(PAGE_RENDER)) draw() // (all of them, so any setting can be found)
  if (!d.open) d.showModal()
}

// The introduction (welcome.js), the first time and whenever it's asked for.
const introduce = () => {
  if ($('#profile-dialog').open) $('#profile-dialog').close()
  openWelcome({
    drawn: renderDrive,
    showDrive: () => { showDrive(); goToFolder(null) },
    openFolder: async (id) => { await refreshLists(); goToFolder(id) },
    addFiles: () => { showDrive(); return addFiles('files') },
    importFrom: () => { showDrive(); return fromAppDialog(null, goToFolder) },
    join: openJoinDialog,
    restore: restoreDialog,
    moveHere: moveInDialog
  })
}
$('#open-welcome').addEventListener('click', introduce)
$('#open-story').addEventListener('click', () => { $('#profile-dialog').close(); openStory() })
cp.onRoom(() => roomChanged().catch(() => {}))
setTimeout(() => tellOnlyHere().catch(() => {}), 60000)

function showSettingsPage (key) {
  const pages = [...document.querySelectorAll('#profile-dialog .settings-page')]
  if (!pages.some((p) => p.dataset.page === key)) key = 'overview'
  const shown = pages.find((p) => p.dataset.page === key)
  const from = pages.find((p) => !p.hidden)
  for (const p of pages) p.hidden = p !== shown
  if (from && from !== shown) arrive(shown, 0, wayTo(pages, from, shown) * 10)
  for (const b of document.querySelectorAll('#settings-nav button[data-page]')) b.setAttribute('aria-current', String(b.dataset.page === key))
  $('#profile-dialog .settings-body').scrollTop = 0
  try { localStorage.setItem(PAGE_KEY, key) } catch {}
}

const PAGE_RENDER = { overview: renderOverview, sharing: renderSharing, updates: renderLimits, security: renderSecurity, computers: renderComputers, recovery: renderRecovery, relays: renderAlwaysOn, organization: renderOrgs, network: renderNetwork, automations: renderAutomations, ai: renderAi, storage: () => { renderStorage(); renderRoom() }, limits: renderLimits }
$('#open-shortcuts').addEventListener('click', () => showShortcuts())
$('#settings-nav').addEventListener('click', (e) => {
  const b = e.target.closest('button[data-page]')
  if (!b) return
  showSettingsPage(b.dataset.page)
  PAGE_RENDER[b.dataset.page]?.() // each page shows what's true now
})

$('#profile-form').addEventListener('submit', async (e) => {
  e.preventDefault()
  const name = $('#profile-name').value.trim()
  if (!name) { $('#profile-error').textContent = $t('Enter a name first.'); return }
  const color = $('#profile-form').querySelector('input[name=color]:checked')?.value
  state.me = await cp.setProfile({ name, color })
  $('#profile-dialog').close()
  renderDrive()
})
$('#profile-name').addEventListener('input', () => { $('#profile-error').textContent = '' })
// These take effect as soon as they change.
// What it listens with (speech.js), if it's been downloaded.
function showSpeech (s) {
  $('#speech-kept').replaceChildren(s.have
    ? el('p', { class: 'fineprint-plain' }, $t('Transcription: the speech model is on this computer ({formatBytes}).', { formatBytes: formatBytes(s.size) }) + ' ', el('button', { type: 'button', class: 'btn btn-quiet', onclick: () => cp.speechForget().then(showSpeech) }, $t('Remove')))
    : el('p', { class: 'fineprint-plain' }, $t('Transcribing calls, recordings and videos requires a one-time download of {formatBytes}. You’re asked the first time.', { formatBytes: formatBytes(s.size) })))
}
$('#setting-pictures').addEventListener('change', (e) => cp.setSettings({ readPictures: e.target.checked }))
// What's said is fixed as the app starts, so another language needs a restart.
cp.language().then(({ languages, chosen }) => {
  const pick = $('#setting-language')
  pick.append(el('option', { value: '' }, $t('Match system')), ...Object.entries(languages).map(([tag, name]) => el('option', { value: tag, lang: tag }, name)))
  pick.value = chosen || ''
  pick.addEventListener('change', async () => {
    await cp.setLanguage(pick.value || null)
    if (await confirmAction({ title: $t('Restart to change the language?'), body: $t('The new language is used the next time commonplace starts. Your open files are saved and reopen after the restart.'), confirm: $t('Restart now'), cancel: $t('Later'), danger: false })) cp.restart()
  })
})
$('#setting-globe').addEventListener('change', (e) => cp.setSettings({ globeMaps: e.target.checked }))
$('#setting-maps').addEventListener('change', (e) => cp.setSettings({ onlineMaps: e.target.checked }))
$('#setting-spellcheck').addEventListener('change', (e) => cp.setSettings({ spellcheck: e.target.checked }))
$('#setting-theme').addEventListener('change', (e) => { setTheme(e.target.value); eachTab((tab) => tab.setTheme(e.target.value)); cp.setSettings({ theme: e.target.value }) })
$('[data-action="profile"]').addEventListener('click', () => openProfileDialog())
$('#move-out').addEventListener('click', () => {
  $('#profile-dialog').close()
  moveOutDialog({ keep: false })
})
$('#link-out').addEventListener('click', () => {
  $('#profile-dialog').close()
  moveOutDialog({ keep: true })
})
cp.onBackup(() => { if ($('#profile-dialog').open && !$('#profile-recovery').hidden) renderRecovery() })
cp.onNotice((text) => toast(text))

// ---- updates -------------------------------------------------------------------

let toldAboutUpdate = false
function showUpdate (u) {
  const note = $('#update-note')
  if (u?.problem && !u.available) {
    note.replaceChildren(el('span', {}, u.problem), el('button', { type: 'button', class: 'btn', onclick: () => cp.openUpdatePage() }, $t('View release')))
    note.hidden = false
    return
  }
  if (!u?.available) { note.hidden = true; return }
  // Installing by itself: nothing to do until it's ready, then a choice
  // of now or whenever commonplace next quits.
  if (u.selfInstall && u.auto && !u.installing) {
    if (!u.ready) { note.hidden = true; return }
    note.title = u.changes.length ? $t('What\'s new:\n{changes}', { changes: u.changes.join('\n') }) : ''
    note.replaceChildren(
      el('span', {}, $t('commonplace {version} is ready. It installs when you quit.', { version: u.ready.version })),
      el('button', { type: 'button', class: 'btn btn-primary', onclick: () => cp.installUpdate() }, $t('Restart now')),
      el('button', { type: 'button', class: 'btn', onclick: () => cp.openUpdatePage() }, $t('What’s new')))
    note.hidden = false
    return
  }
  const what = u.channel === 'main' && u.behind ? $t('{n, plural, one {# change} other {# changes}}', { n: u.behind }) : u.changes[0] || $t('A new version')
  const installer = Boolean(u.asset) && !u.selfInstall
  note.title = u.changes.length ? $t('What\'s new:\n{changes}', { changes: u.changes.join('\n') }) : ''
  note.replaceChildren(
    el('span', {}, u.installing ? (u.selfInstall ? $t('Restarting to update…') : installer ? $t('Downloading the new version…') : $t('Updating commonplace…')) : u.downloaded ? $t('The new version has been downloaded and verified. Its installer is open.') : $t('A new version of commonplace is available ({what}).{hasVerified, select, true { Signed by the project.} other {}}', { what, hasVerified: Boolean(u.verified) })),
    u.problem ? el('span', { class: 'update-problem' }, u.problem) : '',
    u.installing || u.downloaded ? '' : u.canInstall
      ? el('button', { type: 'button', class: 'btn btn-primary', onclick: () => confirmUpdate(installer) }, installer ? $t('Download and install') : $t('Update and restart'))
      : el('button', { type: 'button', class: 'btn', onclick: () => cp.openUpdatePage() }, $t('What’s new')))
  note.hidden = false
  if (!toldAboutUpdate && !u.installing) { toldAboutUpdate = true; toast($t('A new version of commonplace is available.')) }
}
async function confirmUpdate (installer) {
  const ok = await confirmAction(installer
    ? { title: $t('Download and install?'), body: $t('commonplace downloads the new installer, verifies the project’s signature and opens it. Quit commonplace when the installer asks.'), confirm: $t('Download and install'), danger: false }
    : { title: $t('Update and restart?'), body: $t('commonplace closes, downloads the new version and reopens in a minute or two. Your files aren’t affected.'), confirm: $t('Update and restart'), danger: false })
  if (ok) cp.installUpdate()
}
cp.onUpdates(showUpdate)
cp.updateState().then(showUpdate)
cp.getPolicy().then((p) => { state.trashDays = p.values.trashDays }).catch(() => {})
cp.getSettings().then((x) => setTheme(x.theme)).catch(() => {})
watchRemoval()
askPurpose()

// ---- boot ----------------------------------------------------------------------

let loaded = false
let missed = false // something changed before the first list was here

// (Only the files that changed come: src/tell-window.js.)
cp.onDriveChanged(({ changed, gone }, me, folders, unread, orgs) => {
  if (!loaded) { missed = true; return }
  const files = new Map(state.files.map((f) => [f.docId, f]))
  for (const f of changed) files.set(f.docId, f)
  for (const id of gone) files.delete(id)
  state.files = [...files.values()]
  state.me = me
  if (folders) state.folders = folders
  if (orgs) state.orgs = orgs
  if (unread != null) showActivityCount(unread)
  if ($('#profile-dialog').open && !$('#profile-computers').hidden) renderComputers()
  if ($('#profile-dialog').open && !$('#profile-relays').hidden && !document.activeElement?.closest('#always-on :is(select, input)')) renderAlwaysOn()
  window.dispatchEvent(new CustomEvent('commonplace:files'))
})

window.addEventListener('commonplace:files', () => {
  if (driveShown()) { renderDrive(); loadLayout() } // (the sidebar may have changed on another computer)
  filesChanged()
})

cp.onInvite((url) => openJoinDialog(url))

// Keep "5 min ago" labels honest without a reload.
setInterval(() => { if (driveShown()) renderDrive(); filesChanged() }, 30000)

;(async () => {
  do {
    missed = false
    ;[state.me, state.files, state.folders, state.apps, state.orgs] = await Promise.all([cp.me(), cp.listFiles(), cp.listFolders(), cp.listApps(), cp.org('orgs')])
  } while (missed)
  loaded = true
  renderDrive()
  restoreTabs({ calm: location.hash === '#calm' })
  if (!state.me.hasChosenName) introduce()
  cp.localReady() // (a file it was opened with, if any)
})()
