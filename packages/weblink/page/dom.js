// Making things on the page: always from words, never from markup.

export const $ = (id) => document.getElementById(id)

export function el (tag, attrs = {}, ...inside) {
  const n = document.createElement(tag)
  for (const [k, v] of Object.entries(attrs)) {
    if (v == null || v === false) continue
    if (k.startsWith('on')) n.addEventListener(k.slice(2), v)
    else n.setAttribute(k, v === true ? '' : String(v))
  }
  n.append(...inside.filter((x) => x != null))
  return n
}
