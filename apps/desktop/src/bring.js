// Files and folders from this computer, copied into the Drive: what's in
// them first, so the window can ask how they should come in, then the files
// themselves, in folders like the ones they were in.

import { $t, locale } from '@commonplace/words'
import fs from 'node:fs'
import path from 'node:path'
import { looksLikeText, MAX_CODE_BYTES } from '@commonplace/code'
import { fileKind } from '@commonplace/drive'

export const MOST = 1000 // files at once
export const SKIP = /^(\..*|~\$.*|desktop\.ini|thumbs\.db|icon\r|node_modules|__pycache__|.*\.(tmp|swp))$/i
const OWN = new Set('docx dotx docm dotm odt ott rtf doc dot md markdown xlsx xltx xlsm xltm ods ots xls xlt csv tsv pptx potx pptm potm odp otp ppt pps pot ipynb ics vcf vcard drawio dio vsdx vsdm vstx vstm excalidraw mmd mermaid mid midi rmi musicxml mxl dawproject'.split(' '))
const TEXT = new Set(['text', 'webpage'])

// Something one of the apps here edits: by its name, or for a kind that isn't
// known by its name (code, in any language), by being text.
function ownKind ({ file, name, size }) {
  const { ext, kind } = fileKind(name)
  if (OWN.has(ext) || TEXT.has(kind)) return true
  return (kind === 'other' || kind === 'program') && size > 0 && size <= MAX_CODE_BYTES && looksLikeText(startOf(file))
}

function startOf (file) {
  const fd = fs.openSync(file, 'r')
  try { const b = Buffer.alloc(4096); return b.subarray(0, fs.readSync(fd, b, 0, b.length, 0)) } finally { fs.closeSync(fd) }
}

// [{ file, dir: ['Folder', 'Inside'], name }], leaving out what a computer
// keeps for itself. Links aren't followed.
export function filesIn (paths) {
  const out = []
  const add = (at, dir) => {
    if (out.length > MOST) return
    const st = fs.lstatSync(at, { throwIfNoEntry: false })
    const name = path.basename(at)
    if (st?.isFile()) out.push({ file: at, dir, name, size: st.size })
    else if (st?.isDirectory()) for (const n of fs.readdirSync(at).sort((a, b) => a.localeCompare(b, undefined, { numeric: true }))) if (!SKIP.test(n)) add(path.join(at, n), [...dir, name])
  }
  for (const p of paths || []) if (typeof p === 'string' && path.isAbsolute(p)) add(p, [])
  return out
}

export function lookAt (paths) {
  const list = filesIn(paths)
  if (list.length > MOST) throw new Error($t('This folder contains more than {MOST} files. Add a few folders at a time, or use “Add a folder” under On this computer to work with the files in place.', { MOST: MOST.toLocaleString(locale()) }))
  return { files: list.length, folders: new Set(list.filter((f) => f.dir.length).map((f) => f.dir[0])).size, own: list.filter(ownKind).length, name: list.length === 1 ? list[0].name : null }
}

// convert(file, name, folderId, alone): makes it a file of one of the apps
// here, or null when it isn't one. Resolves to { done, failed, first }.
export async function bring (drive, paths, { folderId = null, together = false, convert, progress = () => {} }) {
  const list = filesIn(paths).slice(0, MOST)
  const made = new Map()
  const folderFor = async (dir) => {
    if (!dir.length) return folderId
    const key = JSON.stringify(dir)
    if (!made.has(key)) {
      const parent = await folderFor(dir.slice(0, -1))
      made.set(key, drive.shared.isFolder(folderId) ? await drive.createSharedFolder(dir.at(-1), parent) : drive.createFolder(dir.at(-1), parent))
    }
    return made.get(key)
  }
  const res = { done: 0, failed: [], first: null }
  for (const [i, f] of list.entries()) {
    progress(i, list.length)
    try {
      const at = await folderFor(f.dir)
      const as = together && ownKind(f) ? await convert(f.file, f.name, at, list.length === 1) : null
      const one = as || { docId: await drive.upload(f.file, { folderId: at }), content: null, warnings: 0, whole: true }
      res.first ||= one
      res.done++
    } catch (err) { res.failed.push(`${f.name}: ${err.message}`) }
  }
  return res
}
