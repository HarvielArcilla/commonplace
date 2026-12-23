// A page in the Drive that isn't a list of files (My work, Summary): drawn
// from what the background process works out, and again, not more than
// every couple of seconds, while things change.

import { el, cleanError } from './ui.js'

const REST_MS = 2000
let now = null // { name, page, draw, timer, at }

// draw(page, again) fills the page; again() draws it once more at once.
export function drawnPage (list, name, draw) {
  if (now?.name !== name) { clearTimeout(now?.timer); now = { name, page: el('div', { class: `drive-page page-${name}` }), timer: null, at: 0 } }
  now.draw = draw
  list.className = 'ledger ledger-page'
  if (list.firstChild !== now.page || list.childElementCount > 1) list.replaceChildren(now.page)
  const v = now
  if (v.timer) return
  v.timer = setTimeout(() => { v.timer = null; run(v) }, Math.max(0, v.at + REST_MS - Date.now()))
}

async function run (v) {
  if (v !== now || !v.page.isConnected) return
  v.at = Date.now()
  try { await v.draw(v.page, () => run(v)) } catch (err) { v.page.replaceChildren(el('p', { class: 'fineprint-plain' }, cleanError(err))) }
}
