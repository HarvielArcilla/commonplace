// Moving in from another app: an Obsidian vault, a Notion export, or files
// from Google Drive (a Takeout, or a folder downloaded from it), as a folder
// here with the links between things still working.
//
// Everything is made first and written second, so a page can link to one
// that comes after it. The text itself is docs/from-apps.js's; tables are
// tables/notion.js's. This file knows which file is which.

import { $t, locale } from '@commonplace/words'
import fs from 'node:fs'
import path from 'node:path'
import { readPage, fillPage, relink } from '@commonplace/docs/from-apps'
import { importCanvas } from '@commonplace/whiteboard/canvas'
import { importNotionTable } from '@commonplace/tables/notion'
import { zipIndex, unzipTo } from '@commonplace/formats/unzip'
import { parseCsv } from '@commonplace/sheets/convert'
import { SKIP } from './bring.js'

export const MOST_MOVED = 5000
const ID = /[ _-]([\da-f]{32})(?=(_all)?(\.\w+)?$)/i // (Notion puts one after every name)
const PICTURE = /\.(png|jpe?g|gif|webp|avif|svg|bmp)$/i
const POINTER = /\.(gdoc|gsheet|gslides|gdraw|gform|gmap|gsite|gscript|gjam|gtable)$/i
const LEFT = { '.base': $t('an Obsidian base, a saved search of your notes'), '.canvas': null }
const APPS = { notion: $t('Notion'), obsidian: $t('Obsidian'), google: $t('Google Drive') }

const stem = (name) => name.replace(/\.[^.]+$/, '')
const key = (p) => p.normalize('NFC').toLowerCase()
const isZip = (p) => /\.zip$/i.test(p)

// Which app some files or a folder came from, or null: by what each leaves
// in them. (A zip's list is read, not the zip.)
export function movesFrom (paths) {
  const names = []
  for (const p of paths || []) {
    const st = fs.statSync(p, { throwIfNoEntry: false })
    if (st?.isDirectory()) {
      if (fs.existsSync(path.join(p, '.obsidian'))) return 'obsidian'
      let n = 0
      const look = (dir, deep) => { for (const e of fs.readdirSync(dir, { withFileTypes: true })) { if (n++ > 500) return; names.push(path.join(dir, e.name)); if (e.isDirectory() && deep && !SKIP.test(e.name)) look(path.join(dir, e.name), deep - 1) } }
      try { look(p, 3) } catch {}
    } else if (st && isZip(p)) try { names.push(...zipIndex(p).slice(0, 3000).map((e) => e.name)) } catch {}
  }
  if (names.some((n) => /(^|[\\/])\.obsidian[\\/]/.test(n))) return 'obsidian'
  if (names.some((n) => ID.test(path.basename(n)) && /\.(md|csv|html)$/i.test(n)) || names.some((n) => /ExportBlock-[\da-f-]+.*\.zip$/i.test(n))) return 'notion'
  if (names.some((n) => /(^|[\\/])Takeout[\\/]/.test(n) || POINTER.test(n))) return 'google'
  return null
}

// options: { drive, folderId, paths, from, tmp (a folder of our own to unpack
// in), convert(file, name, folderId), picture(file) -> data URL, progress(says, n, of) }
export async function moveIn ({ drive, folderId = null, paths, from = movesFrom(paths), tmp, convert, picture, progress = () => {} }) {
  const report = { from, folder: null, pages: 0, tables: 0, records: 0, boards: 0, pictures: 0, files: 0, links: 0, broken: [], left: [], failed: [] }
  const all = await gather(paths, tmp, progress)
  const top = topName(paths, from)
  const things = sort(all, from, report)
  if (!things.length) throw new Error(report.left.length ? report.left[0].why : $t('There’s nothing to import in this folder.'))
  if (things.length > MOST_MOVED) throw new Error($t('This import contains {thingsCount} files. commonplace imports up to {MOSTMOVED} at a time, so split it into parts.', { thingsCount: things.length.toLocaleString(locale()), MOSTMOVED: MOST_MOVED.toLocaleString(locale()) }))

  const find = finder(things)
  pickRowPages(things, find)
  const asLink = (x) => !x ? null : x.what === 'picture' ? { picture: x, ref: x.docId, kind: 'file', label: x.name } : { ref: x.docId || x.table?.docId || '', kind: x.what === 'page' && !x.skip ? 'page' : 'file', label: x.title }
  // What's drawn on a page goes in it, and isn't a file of its own as well.
  const reading = (t) => readPage(t.text, { from, find: (target, how) => asLink(find(target, t, how)) })
  for (const t of things) if (t.what === 'page') { t.text = fs.readFileSync(t.file, 'utf8'); t.title = from === 'notion' ? reading(t).title || t.title : t.title }
  const shown = new Set()
  const linked = new Set()
  for (const t of things) if (t.what === 'page' && !t.skip) readPage(t.text, { from, find: (target, how) => { const x = find(target, t, how); if (x) (x.what === 'picture' ? shown : linked).add(x); return asLink(x) } })
  const makes = things.filter((t) => !t.skip && !(t.what === 'picture' && shown.has(t)))

  // ---- made ------------------------------------------------------------------------
  const folders = new Map()
  const folderFor = async (dir) => {
    if (!dir.length) return report.folder
    const k = JSON.stringify(dir.map(key))
    if (!folders.has(k)) folders.set(k, await newFolder(drive, dir.at(-1), await folderFor(dir.slice(0, -1))))
    return folders.get(k)
  }
  report.folder = await newFolder(drive, top, folderId)
  for (const [i, t] of makes.entries()) {
    progress($t('Creating'), i, makes.length)
    try {
      const at = await folderFor(t.dir)
      if (t.what === 'page') t.docId = await drive.create('markdown', t.title, { folderId: at, build: () => {} })
      else if (t.what === 'table') t.docId = await drive.create('table', t.title, { folderId: at })
      else if (t.what === 'board') t.docId = await drive.create('whiteboard', t.title, { folderId: at })
      else {
        t.docId = (t.what === 'picture' ? null : await convert(t.file, t.name, at))?.docId || await drive.upload(t.file, { folderId: at, name: t.name })
        report.files++
      }
    } catch (err) { report.failed.push(`${t.name}: ${err.message}`) }
    if (i % 20 === 19) await new Promise((resolve) => setImmediate(resolve)) // (the rest of the app gets a turn)
  }

  // ---- written ---------------------------------------------------------------------
  const pictures = new Map()
  const dataOf = async (x) => { if (!pictures.has(x)) pictures.set(x, await picture(x.file).catch(() => null)); return pictures.get(x) }
  for (const [i, t] of makes.entries()) {
    progress($t('Writing'), i, makes.length)
    if (!t.docId) continue
    try {
      const ydoc = drive.getDoc(t.docId)?.ydoc
      if (t.what === 'page') {
        const page = reading(t)
        if (t.rowOf) page.body = withoutProps(page.body, t.rowOf.columns)
        const images = []
        for (const x of page.pictures) images.push(await dataOf(x))
        fillPage(ydoc, page, images)
        report.pages++
        report.links += page.links.filter((l) => l.ref).length
        report.broken.push(...page.broken.map((b) => ({ on: t.title, to: b })))
      } else if (t.what === 'table') {
        const pages = new Map(things.filter((x) => x.rowOf === t && x.docId).map((x) => [key(x.title), x]))
        const said = (x) => (x?.docId ? { id: x.docId, name: x.title } : null)
        const { records, links } = importNotionTable(ydoc, fs.readFileSync(t.file, 'utf8'), { name: t.title, find: (p) => said(find(p, t, {})), pageOf: (name) => said(pages.get(key(name))) })
        report.tables++
        report.records += records
        report.links += links
      } else if (t.what === 'board') {
        importCanvas(ydoc, fs.readFileSync(t.file, 'utf8'))
        report.boards++
      } else if (/\.(docx|odt)$/i.test(t.name) && ydoc) report.links += relink(ydoc, (href, words) => googleLink(href, words, things))
    } catch (err) { report.failed.push(`${t.name}: ${err.message}`) }
    if (i % 20 === 19) await new Promise((resolve) => setImmediate(resolve))
  }
  report.pictures = shown.size
  return report
}

const newFolder = (drive, name, parent) => (drive.shared.isFolder(parent) ? drive.createSharedFolder(name, parent) : drive.createFolder(name, parent))

// ---- what there is ----------------------------------------------------------------

// Every file, zips (and zips in them) unpacked: [{ file, at: ['Folder', 'name.md'] }]
async function gather (paths, tmp, progress) {
  const out = []
  let n = 0
  const walk = (dir, at) => { for (const e of fs.readdirSync(dir, { withFileTypes: true })) if (!SKIP.test(e.name)) { if (e.isDirectory()) walk(path.join(dir, e.name), [...at, e.name]); else if (e.isFile()) out.push({ file: path.join(dir, e.name), at: [...at, e.name] }) } }
  const unzip = async (file, at, deep) => {
    const index = zipIndex(file)
    const { bavail, bsize } = await fs.promises.statfs(tmp)
    const need = index.reduce((s, e) => s + e.size, 0)
    if (need * 2 + 512 * 1024 * 1024 > bavail * bsize) throw new Error($t('This needs {need} GB when unpacked, and this computer doesn’t have enough free space.', { need: (need / 1e9).toFixed(1) }))
    const dir = path.join(tmp, String(n++))
    for (const e of await unzipTo(file, dir, { index, wanted: (x) => !x.split('/').some((s) => SKIP.test(s)), progress: (i, of) => progress($t('Unpacking'), i, of) })) {
      const names = e.name.split('/')
      if (deep && isZip(e.name) && names.length === 1) await unzip(e.file, at, false)
      else out.push({ file: e.file, at: [...at, ...names] })
    }
  }
  for (const p of paths) {
    const st = fs.statSync(p)
    if (st.isDirectory()) walk(p, [])
    else if (isZip(p)) await unzip(p, [], true)
    else out.push({ file: p, at: [path.basename(p)] })
  }
  return out
}

const topName = (paths, from) => (from !== 'obsidian' && APPS[from] ? $t('From {APPS}', { APPS: APPS[from] }) : path.basename(paths[0], isZip(paths[0]) ? path.extname(paths[0]) : ''))

// Each file with what it will be: a page, a table, a board, a picture or a
// file; and what's left behind, with why.
function sort (all, from, report) {
  const strip = from === 'notion' ? [/^Export-[\da-f-]+$/i] : from === 'google' ? [/^Takeout$/, /^(Drive|Google Drive|My Drive)$/] : []
  const whole = new Set(from === 'notion' ? all.map((f) => key(f.at.join('/'))) : [])
  const out = []
  // (A vault in a zip is a folder in it: that's the folder's name already.)
  const root = from === 'obsidian' && all.length && all.every((f) => f.at.length > 1 && f.at[0] === all[0].at[0]) && !fs.existsSync(path.join(path.dirname(all[0].file), '.obsidian')) ? 1 : 0
  for (const f of all) {
    let at = f.at.slice(root)
    for (const re of strip) if (at.length > 1 && re.test(at[0])) at = at.slice(1)
    const name = at.at(-1)
    const ext = path.extname(name).toLowerCase()
    const t = { file: f.file, name, at, dir: at.slice(0, -1), title: stem(name), what: 'file' }
    if (from === 'google' && (/^archive_browser\.html$/i.test(name) || /-info\.json$/i.test(name))) continue
    if (POINTER.test(name)) {
      let id = null
      try { id = JSON.parse(fs.readFileSync(f.file, 'utf8')).doc_id } catch {}
      report.left.push({ name, id, why: $t('This is a shortcut to a file on Google’s servers. Download the file from Google Drive as Word, Excel or PowerPoint, then import it.') })
      continue
    }
    if (LEFT[ext]) { report.left.push({ name, why: $t('It’s {LEFT}.', { LEFT: LEFT[ext] }) }); continue }
    if (from === 'notion') {
      t.id = ID.exec(name)?.[1].toLowerCase() || null
      t.name = name.replace(ID, '')
      t.title = stem(t.name).replace(/_all$/, '')
      t.dir = t.dir.map((d) => d.replace(ID, ''))
      // (Every row, whatever the view on the page left out.)
      if (ext === '.csv' && !/_all\.csv$/i.test(name) && whole.has(key(f.at.join('/').replace(/\.csv$/i, '_all.csv')))) continue
    }
    if (ext === '.md' || ext === '.markdown') t.what = 'page'
    else if (from === 'notion' && ext === '.csv') t.what = 'table'
    else if (ext === '.canvas') t.what = 'board'
    else if (PICTURE.test(name)) t.what = 'picture'
    out.push(t)
  }
  return out
}

// Finds what a link points at, from the file it's in: by path, by Notion's
// ids, or (in Obsidian) by name, the nearest one first.
function finder (things) {
  const byPath = new Map()
  const byName = new Map()
  const byId = new Map()
  for (const t of things) {
    const p = key(t.at.join('/'))
    byPath.set(p, t)
    if (/_all\.csv$/.test(p)) byPath.set(p.replace(/_all\.csv$/, '.csv'), t)
    if (t.what === 'page') byPath.set(p.replace(/\.(md|markdown)$/, ''), byPath.get(p.replace(/\.(md|markdown)$/, '')) || t)
    if (t.id) byId.set(t.id, t)
    for (const n of new Set([key(t.at.at(-1)), ...(t.what === 'page' ? [key(stem(t.at.at(-1)))] : [])])) byName.set(n, [...(byName.get(n) || []), t])
  }
  return (target, t, { wiki = false } = {}) => {
    if (/^https:/i.test(target)) return byId.get(/([\da-f]{32})(?:[?#]|$)/i.exec(target.replace(/-/g, ''))?.[1].toLowerCase()) || null
    const clean = key(target.replace(/\\/g, '/').split('#')[0].replace(/\?.*$/, ''))
    if (!clean) return null
    const from = key(t.at.slice(0, -1).join('/'))
    const got = byPath.get(path.posix.normalize(path.posix.join(from, clean))) || byPath.get(clean.replace(/^\//, ''))
    if (got) return got
    const id = ID.exec(clean)?.[1]
    if (id && byId.has(id)) return byId.get(id)
    if (!wiki && clean.includes('/')) return byName.get(clean.split('/').pop())?.find((x) => key(x.at.join('/')).endsWith(clean)) || null
    const named = byName.get(clean.split('/').pop()) || []
    return named.find((x) => key(x.at.slice(0, -1).join('/')) === from) || named.find((x) => key(x.at.join('/')).includes(clean)) || (wiki && !clean.includes('/') ? named[0] : null) || null
  }
}

// The pages of a Notion database's records are in a folder with its name.
// One that only repeats its row isn't made; what links to it finds the table.
function pickRowPages (things) {
  const tables = things.filter((t) => t.what === 'table')
  const folderOf = (t) => key([...t.at.slice(0, -1), t.title].join('/'))
  const by = new Map(tables.map((t) => [folderOf({ ...t, at: t.at.map((s) => s.replace(ID, '')) }), t]))
  for (const t of tables) t.columns = (parseCsv(fs.readFileSync(t.file, 'utf8').replace(/^\uFEFF/, '').slice(0, 20000)))[0] || []
  for (const t of things) {
    if (t.what !== 'page') continue
    const table = by.get(key(t.dir.join('/')))
    if (!table) continue
    t.rowOf = table
    const { title, body } = readPage(fs.readFileSync(t.file, 'utf8'), { from: 'notion' })
    t.title = title || t.title
    if (!withoutProps(body, table.columns)) { t.skip = true; t.table = table }
  }
}

// A record's page starts with its columns, a line each; they're in the table.
function withoutProps (body, columns) {
  const names = new Set(columns.map((c) => String(c).trim()))
  const lines = body.split('\n')
  let i = 0
  while (i < lines.length && (!lines[i].trim() || names.has(/^([^:]+):/.exec(lines[i])?.[1].trim()))) i++
  return lines.slice(i).join('\n').trim()
}

// A link to a Google Doc, by the words it's on: Google's exports don't say
// which file an address is, but a link to one is nearly always its name.
function googleLink (href, words, things) {
  if (!/^https:\/\/(docs|drive|sheets|slides)\.google\.com\//.test(href)) return null
  const w = key(words.trim())
  if (!w) return null
  const same = things.filter((t) => t.docId && (key(t.title) === w || key(t.name) === w))
  return same.length === 1 ? { ref: same[0].docId, kind: 'file', label: same[0].title } : null
}
