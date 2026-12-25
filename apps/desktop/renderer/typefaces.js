// The typefaces commonplace comes with (packages/type), and those installed
// on this computer: loading them, in the window and in pages of their own
// (a book's), and carrying them along in a drawing.

import { cp } from './state.js'
import { FACES, KINDS, faceNamed, stackOf } from '@commonplace/type'
import { filesOf } from '@commonplace/type/files'

const at = (file) => new URL(`dist/type/${file}`, document.baseURI).href

function rules (name, urlOf) {
  const face = faceNamed(name)
  return face ? filesOf(face.id).map((f) => `@font-face{font-family:"${face.name}";font-style:${f.style};font-weight:${f.weight};font-display:block;src:url("${urlOf(f.file)}") format("woff2");unicode-range:${f.range}}`).join('\n') : ''
}

// The styles that load some faces. (Only the ones in use: each is several
// files, though a file is only read once a letter needs it.)
export const cssFor = (names) => [...new Set(names)].filter(Boolean).map((n) => rules(n, at)).join('\n')

// Makes faces ready to use in this window.
const here = new Set()
export function useFaces (names) {
  const more = [...new Set(names)].filter((n) => !here.has(n) && faceNamed(n))
  if (!more.length) return
  for (const n of more) here.add(n)
  document.head.append(Object.assign(document.createElement('style'), { textContent: cssFor(more) }))
}
export const useAllFaces = () => useFaces(FACES.map((f) => f.name))

// Loaded, not only asked for: what's measured before then is measured wrong.
export async function facesReady (names, styles = ['', 'italic ', '700 ']) {
  useFaces(names)
  await Promise.all(names.filter(faceNamed).flatMap((n) => styles.map((s) => document.fonts.load(`${s}20px "${n}"`).catch(() => {}))))
}

// For what draws again when it can: true, or a promise of when it's loaded.
const loaded = new Map() // 'name weight' -> true, or the promise
export function faceFor (name, weight = 400) {
  if (!faceNamed(name)) return true
  const key = `${name} ${weight}`
  if (!loaded.has(key)) loaded.set(key, facesReady([name], [`${weight} `]).then(() => { loaded.set(key, true) }))
  return loaded.get(key)
}

// The same inside a picture: an SVG drawn as an image can't load anything, so
// the faces go in with it. Only the plain letters (the first range).
const kept = new Map()
export async function carried (names) {
  const out = []
  for (const name of new Set(names)) {
    const face = faceNamed(name)
    if (!face) continue
    if (!kept.has(name)) {
      kept.set(name, Promise.all(filesOf(face.id).filter((f) => f.range.startsWith('U+0')).map(async (f) => {
        const url = `data:font/woff2;base64,${(await cp.typeFile(f.file)).toBase64()}`
        return `@font-face{font-family:"${face.name}";font-style:${f.style};font-weight:${f.weight};src:url("${url}") format("woff2")}`
      })).then((list) => list.join('')))
    }
    out.push(await kept.get(name))
  }
  return out.join('')
}

export const withFaces = async (svg, names) => { const css = await carried(names); return css ? svg.replace(/^(<svg[^>]*>)/, `$1<style>${css}</style>`) : svg }

// What's installed on this computer, by name (asked for once).
let installed = null
export async function installedFaces () {
  if (!installed) {
    try { installed = [...new Set((await window.queryLocalFonts()).map((f) => f.family))].filter((n) => !faceNamed(n)).sort((a, b) => a.localeCompare(b)) } catch { installed = [] }
  }
  return installed
}

// For a menu: [[what kind, [[name, how it's written]]]].
export const facesByKind = () => Object.entries(KINDS).map(([kind, label]) => [label, FACES.filter((f) => f.kind === kind).map((f) => [f.name, stackOf(f.name)])])
export { FACES, KINDS, faceNamed, stackOf }
