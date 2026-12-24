// What's on the clipboard, between files here: boxes from a slide, cells or
// a chart that know where they're from (embed.js), and pictures.

import { cleanFrom } from '@commonplace/core/embed'

export const BOXES = 'application/x-commonplace-boxes' // a Y.Doc's state, as base64 (slides/model.js, copyElements)

export const picturesIn = (data) => [...(data?.files || [])].filter((f) => f.type.startsWith('image/'))

export const toText = (bytes) => { let out = ''; for (let i = 0; i < bytes.length; i += 8192) out += String.fromCharCode(...bytes.subarray(i, i + 8192)); return btoa(out) }
export const toBytes = (text) => Uint8Array.from(atob(text), (ch) => ch.charCodeAt(0))

// The things in it from another file: [{ from, src (a picture's) }].
export function embedsInHtml (html) {
  if (!html?.includes('data-from')) return []
  const page = new DOMParser().parseFromString(html, 'text/html')
  return [...page.querySelectorAll('[data-from]')].map((n) => ({ from: cleanFrom(n.getAttribute('data-from')), src: n.getAttribute('src') })).filter((x) => x.from)
}

// Whether the page's own words are worth more than the picture beside them:
// a copied picture often comes with a web address of itself and nothing else.
export function onlyPicture (html) {
  if (!html) return true
  const page = new DOMParser().parseFromString(html, 'text/html')
  return !page.body.textContent.trim() && page.querySelectorAll('img').length <= 1 && !page.querySelector('[data-from], table')
}

export const readPicture = (file) => new Promise((resolve, reject) => {
  const r = new FileReader()
  r.onload = () => resolve(r.result)
  r.onerror = () => reject(r.error)
  r.readAsDataURL(file)
})
