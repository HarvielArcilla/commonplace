// Moving in from another app: how to get your things out of it, then
// everything in one go, and what came (../src/move-in.js does the work).

import { el, dialog, toast, plural, cleanError } from './ui.js'
import { cp, state } from './state.js'
import { refreshLists } from './share.js'

const APPS = {
  notion: {
    name: 'Notion',
    steps: ['In Notion, open Settings, then General, and choose Export all workspace content. (For one page: its ••• menu, then Export.)', 'Pick Markdown & CSV, and include subpages.', 'Notion emails you a .zip. Choose it here as it is.'],
    comes: 'Pages keep their links and pictures. Databases become tables, with each record’s page beside it. Comments aren’t in Notion’s exports.',
    pick: [['zip', 'Choose the .zip']]
  },
  obsidian: {
    name: 'Obsidian',
    steps: ['Choose your vault’s folder. Nothing in it is changed.'],
    comes: 'Notes keep their [[links]], pictures and properties, and canvases become whiteboards. To keep using both, add the vault under On this computer instead.',
    pick: [['folder', 'Choose the vault']]
  },
  google: {
    name: 'Google Drive',
    steps: ['Go to takeout.google.com, choose Deselect all, then tick Drive. (For one folder: right-click it in Google Drive, then Download.)', 'Leave the formats as they are: Word, Excel and PowerPoint.', 'Choose every .zip Google sends you, together.'],
    comes: 'Documents, spreadsheets and slides open here to edit, and links between them are kept where the words are a file’s name. Comments and sharing stay with Google.',
    pick: [['zip', 'Choose the .zip files'], ['folder', 'Choose a folder']]
  }
}

export async function fromAppDialog (folderId, open) {
  let app = 'notion'
  let picked = null
  const about = el('div', { class: 'move-about' })
  const tabs = el('div', { class: 'move-apps', role: 'tablist' }, ...Object.entries(APPS).map(([id, a]) => el('button', { type: 'button', role: 'tab', 'data-app': id, onclick: () => { app = id; draw() } }, a.name)))
  const choose = async (what) => {
    try {
      const paths = await cp.pickToAdd(what)
      if (paths?.length) { picked = paths; about.closest('dialog').close() }
    } catch (err) { toast(cleanError(err)) }
  }
  const draw = () => {
    for (const b of tabs.children) b.setAttribute('aria-selected', String(b.dataset.app === app))
    const a = APPS[app]
    about.replaceChildren(el('ol', {}, ...a.steps.map((s) => el('li', {}, s))), el('p', {}, a.comes),
      el('div', { class: 'move-pick' }, ...a.pick.map(([what, label], i) => el('button', { type: 'button', class: `btn ${i ? 'btn-quiet' : 'btn-primary'}`, onclick: () => choose(what) }, label))))
  }
  draw()
  await dialog({ title: 'Move in from another app', body: el('div', {}, tabs, about), confirm: null, cancel: 'Close', wide: true })
  if (picked) await moveInFrom(app, picked, folderId, open)
}

let going = false
cp.onMoveProgress((says, n, of) => { if (going) toast(`${says} ${(n + 1).toLocaleString()} of ${of.toLocaleString()}…`, null, { timeout: 60000 }) })

export async function moveInFrom (app, paths, folderId, open) {
  if (going) { toast('Something’s already on its way in. Wait for it to finish first.'); return }
  going = true
  toast(`Reading what’s from ${APPS[app].name}…`, null, { timeout: 60000 })
  try {
    const r = await cp.moveIn(paths, app, folderId)
    going = false
    toast('That’s everything in.')
    await refreshLists()
    open(r.folder)
    await said(r)
  } catch (err) { toast(cleanError(err), null, { timeout: 9000 }) } finally { going = false }
}

// What came, and what to know about it.
function said (r) {
  const n = (count, word, many) => (count ? plural(count, word, many).replace(/^\d+/, count.toLocaleString()) : null)
  const came = [n(r.pages, 'page'), n(r.tables, 'table') && `${n(r.tables, 'table')} (${n(r.records, 'record') || 'empty'})`, n(r.boards, 'whiteboard'), n(r.pictures, 'picture'), n(r.files, 'other file')].filter(Boolean)
  const part = (title, items) => (items.length ? el('details', { class: 'move-part' }, el('summary', {}, title), el('ul', {}, ...items.slice(0, 200).map((x) => el('li', {}, x)), items.length > 200 ? el('li', {}, `and ${(items.length - 200).toLocaleString()} more`) : null)) : null)
  return dialog({
    title: `Moved in from ${APPS[r.from]?.name || 'another app'}`,
    body: el('div', {}, el('p', {}, `${came.join(', ')}.${r.links ? ` ${n(r.links, 'link')} between them ${r.links === 1 ? 'works' : 'work'}.` : ''}`),
      state.folders.find((f) => f.id === r.folder)?.shared && r.pages + r.tables + r.boards + r.files > 25 ? el('p', {}, 'It’s in a shared folder, so the others are asked before this many files arrive on their computers. They choose “Sync all” on any of them.') : null,
      part(`${n(r.broken.length, 'link')} went nowhere already`, r.broken.map((b) => `${b.to}, on ${b.on}`)),
      part(`${n(r.left.length, 'file')} left behind`, r.left.map((l) => `${l.name}: ${l.why}`)),
      part(`${n(r.failed.length, 'file')} couldn’t be read`, r.failed)),
    confirm: 'Done',
    cancel: null
  })
}
