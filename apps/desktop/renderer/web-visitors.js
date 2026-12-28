// The window's part in browser links: drawing a file for the background
// process (src/web-links.js), which seals it and sends it, and asking me who
// may look.

import { $t } from '@commonplace/words'
import { cleanError, confirmAction } from './ui.js'
import { state, cp } from './state.js'
import { drawn, linkable, plays } from './reading-view.js'

export function initWebVisitors () {
  cp.onWebLinks('draw', (job, docId) => { drawing = drawing.then(() => draw(job, docId)).catch(() => {}) })
  cp.onWebLinks('asking', (x) => { waiting.add(x.session); asking = asking.then(() => ask(x)).catch(() => {}) })
  cp.onWebLinks('over', (session) => waiting.delete(session))
}

// (One at a time: a video takes all the computer has.)
let drawing = Promise.resolve()
async function draw (job, docId) {
  try {
    const f = state.files.find((x) => x.docId === docId)
    if (!linkable(f)) throw new Error($t('This type of file can’t be shown in a browser.'))
    let told = 0
    const tell = (part) => { if (Date.now() - told > 500) { told = Date.now(); cp.webLinks('drawing', job, part).catch(() => {}) } }
    await cp.webLinks('drawn', job, plays(f) ? await (await import('./web-media.js')).mediaOf(f, tell) : await drawn(f))
  } catch (err) { await cp.webLinks('drawn', job, { failed: cleanError(err) }) }
}

// Someone's at the door: one question at a time.
const waiting = new Set()
let asking = Promise.resolve()
async function ask ({ session, title, name, talks }) {
  if (!waiting.has(session)) return
  const what = title || $t('Untitled')
  const yes = await confirmAction({
    title: name ? $t('Let {name} view “{title}”?', { name, title: what }) : $t('Let someone view “{title}”?', { title: what }),
    body: `${$t('They opened your browser link. They typed this name themselves, so check with them if you’re not sure.')} ${talks ? $t('They’ll be able to view this file and comment on it.') : $t('They’ll only be able to view this file.')}`,
    confirm: $t('Allow'),
    danger: false
  })
  waiting.delete(session)
  await cp.webLinks('decide', session, Boolean(yes))
}
