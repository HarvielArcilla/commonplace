// How each kind of file is shown, by its extension. (Only what's what: the
// home server asks too, with no window to show anything in.)

import { MAP_FILES, RAW_FILES } from '@commonplace/core/file-exts'
import { fileKind } from '@commonplace/drive'
import { DATA_EXTS } from '@commonplace/formats/data'
import { packFor } from './local-packs.js'

// What the window can show, by extension.
export const VIEWABLE = {
  png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', avif: 'image/avif', bmp: 'image/bmp', ico: 'image/x-icon', svg: 'image/svg+xml',
  mp4: 'video/mp4', m4v: 'video/mp4', webm: 'video/webm', mov: 'video/quicktime', mkv: 'video/x-matroska', ogv: 'video/ogg',
  mp3: 'audio/mpeg', m4a: 'audio/mp4', wav: 'audio/wav', ogg: 'audio/ogg', oga: 'audio/ogg', flac: 'audio/flac', opus: 'audio/ogg', aac: 'audio/aac', weba: 'audio/webm', aif: 'audio/aiff', aiff: 'audio/aiff', sf2: 'audio/sf2',
  pdf: 'application/pdf',
  ai: 'application/pdf', // (Illustrator keeps a PDF of itself inside)
  epub: 'application/epub+zip',
  // (Kindle and FictionBook: made into an ePub in the window as they open.)
  mobi: 'application/x-mobipocket-ebook', azw3: 'application/x-mobipocket-ebook', azw: 'application/x-mobipocket-ebook', prc: 'application/x-mobipocket-ebook', fb2: 'application/x-fictionbook+xml'
}

// How the window shows each: image, video, audio, pdf or book (commonBooks).
export const viewerFor = (ext) => {
  const type = VIEWABLE[ext]
  if (!type) return null
  return type === 'application/pdf' ? 'pdf' : type === 'application/epub+zip' || type === 'application/x-mobipocket-ebook' || type === 'application/x-fictionbook+xml' ? 'book' : type.split('/')[0]
}

// What can be played before all of it is here.
export const playsEarly = (ext) => ['video', 'audio'].includes(viewerFor(ext)) && ext !== 'sf2'

// The kind of viewer a file needs here, by its extension (or null).
const KINDS = {
  database: 'sqlite sqlite3 db db3 s3db gpkg',
  table: DATA_EXTS.join(' '),
  picture: 'psd psb tif tiff heic heif',
  raw: RAW_FILES.join(' '),
  model: 'stl obj ply 3mf glb gltf fbx dae usdz step stp iges igs brep',
  drawing: 'dxf',
  map: MAP_FILES.join(' '),
  archive: 'zip tar tgz gz tbz tbz2 bz2 txz xz',
  notebook: 'ipynb',
  comic: 'cbz',
  apple: 'pages numbers key sketch procreate kra ora',
  font: 'ttf otf woff woff2'
}
const KIND_OF = new Map(Object.entries(KINDS).flatMap(([k, list]) => list.split(' ').map((e) => [e, k])))
export const viewerKind = (ext) => KIND_OF.get(String(ext || '').toLowerCase()) || null

// Text inside, but shown as what it is (a map, a 3D model, a calendar, mail)
// rather than as its text: such a file is kept as it came.
const WHOLE = new Set(['eml', 'mbox', 'emlx', 'tsv'])
export function shownWhole (name) {
  const { ext } = fileKind(name)
  return Boolean(viewerKind(ext) || viewerFor(ext) || packFor(ext) || WHOLE.has(ext))
}
