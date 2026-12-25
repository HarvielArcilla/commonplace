// Moving in from another app: how to get your things out of it, then
// everything in one go, and what came (../src/move-in.js does the work).

import { $t, locale } from '@commonplace/words'
import { el, dialog, toast, cleanError } from './ui.js'
import { cp, state } from './state.js'
import { refreshLists } from './share.js'

const APPS = {
  notion: {
    name: $t('Notion'),
    steps: [$t('In Notion, open Settings, then General, and choose Export all workspace content. (For one page: its ••• menu, then Export.)'), $t('Choose Markdown & CSV, and include subpages.'), $t('Notion emails you a .zip file. Choose it here without unpacking it.')],
    comes: $t('Pages keep their links and images. Databases become tables, with each record’s page linked. Comments aren’t included in Notion’s exports.'),
    pick: [['zip', $t('Choose the .zip')]]
  },
  obsidian: {
    name: $t('Obsidian'),
    steps: [$t('Choose your vault’s folder. Nothing in it is changed.')],
    comes: $t('Notes keep their [[links]], images and properties, and canvases become whiteboards. To keep using both apps, add the vault under On this computer instead.'),
    pick: [['folder', $t('Choose the vault')]]
  },
  google: {
    name: $t('Google Drive'),
    steps: [$t('Go to takeout.google.com, choose Deselect all, then select Drive. (For one folder: right-click it in Google Drive, then choose Download.)'), $t('Keep the default formats: Word, Excel and PowerPoint.'), $t('Choose all of the .zip files that Google sends you together.')],
    comes: $t('Documents, spreadsheets and slides become editable here. Links between them are preserved when the link text is a file’s name. Comments and sharing settings aren’t transferred.'),
    pick: [['zip', $t('Choose the .zip files')], ['folder', $t('Choose a folder')]]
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
  await dialog({ title: $t('Import from another app'), body: el('div', {}, tabs, about), confirm: null, cancel: $t('Close'), wide: true })
  if (picked) await moveInFrom(app, picked, folderId, open)
}

let going = false
cp.onMoveProgress((says, n, of) => { if (going) toast($t('{says} {n} of {of}…', { says, n: (n + 1).toLocaleString(locale()), of: of.toLocaleString(locale()) }), null, { timeout: 60000 }) })

export async function moveInFrom (app, paths, folderId, open) {
  if (going) { toast($t('Another import is in progress. Wait for it to finish.')); return }
  going = true
  toast($t('Importing from {name}…', { name: APPS[app].name }), null, { timeout: 60000 })
  try {
    const r = await cp.moveIn(paths, app, folderId)
    going = false
    toast($t('Import complete.'))
    await refreshLists()
    open(r.folder)
    await said(r)
  } catch (err) { toast(cleanError(err), null, { timeout: 9000 }) } finally { going = false }
}

// What came, and what to know about it.
function said (r) {
  const came = [
    r.pages && $t('{n, plural, one {# page} other {# pages}}', { n: r.pages }),
    r.tables && $t('{n, plural, one {# table} other {# tables}} ({records, plural, one {# record} other {# records}})', { n: r.tables, records: r.records || 0 }),
    r.boards && $t('{n, plural, one {# whiteboard} other {# whiteboards}}', { n: r.boards }),
    r.pictures && $t('{n, plural, one {# image} other {# images}}', { n: r.pictures }),
    r.files && $t('{n, plural, one {# other file} other {# other files}}', { n: r.files })
  ].filter(Boolean)
  const part = (title, items) => (items.length ? el('details', { class: 'move-part' }, el('summary', {}, title), el('ul', {}, ...items.slice(0, 200).map((x) => el('li', {}, x)), items.length > 200 ? el('li', {}, $t('and {itemsCount} more', { itemsCount: (items.length - 200).toLocaleString(locale()) })) : null)) : null)
  return dialog({
    title: $t('Imported from {name}', { name: APPS[r.from]?.name || $t('another app') }),
    body: el('div', {}, el('p', {}, `${came.join(', ')}.${r.links ? ` ${$t('{n, plural, one {# link between them works} other {# links between them work}}.', { n: r.links })}` : ''}`),
      state.folders.find((f) => f.id === r.folder)?.shared && r.pages + r.tables + r.boards + r.files > 25 ? el('p', {}, $t('This is a shared folder, so other people are asked before this many files download to their computers. They can choose “Sync all” on any of them.')) : null,
      part($t('{n, plural, one {# link} other {# links}} already had no destination', { n: r.broken.length }), r.broken.map((b) => $t('{to}, on {on}', { to: b.to, on: b.on }))),
      part($t('{n, plural, one {# file} other {# files}} not imported', { n: r.left.length }), r.left.map((l) => `${l.name}: ${l.why}`)),
      part($t('{n, plural, one {# file} other {# files}} couldn’t be read', { n: r.failed.length }), r.failed)),
    confirm: $t('Done'),
    cancel: null
  })
}
