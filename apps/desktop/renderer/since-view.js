// Catching up on a file: when others have changed it since you last had it
// open, it says so for a moment, and shows what changed beside the page
// (drive/parts/since.js), each a click from its place.

import { el, toast, listNames, plural, cleanError } from './ui.js'
import { icons } from './icons.js'
import { state, cp, when } from './state.js'
import { openPanel, closePanel, openPanelName } from './panel.js'

const SAYS = { added: 'New', changed: 'Changed', look: 'Looks different', removed: 'Taken out' }

// As it opens, and as its tab is shown again after a while (`after`, ms).
export async function offerCatchUp (o, { after = 0 } = {}) {
  const f = state.files.find((x) => x.docId === o.docId)
  if (o.local || !f?.lastSeenAt || !f.lastChangedBy || f.lastChangeAt <= f.lastSeenAt) return
  const since = await cp.sinceLast(o.docId).catch((err) => { console.warn('since:', err); return null })
  if (state.open !== o || !since) return
  o.since = since
  if (Date.now() - since.at < after) return
  const { by, changes, more } = o.since
  toast(`${listNames(by)} changed ${plural(changes.length + more, 'thing')} since you were here`, { label: 'Show me', run: () => showSince(o) }, { timeout: 9000 })
}

export const sinceMenu = (o) => (o.since ? { label: openPanelName() === 'since' ? 'Put away what changed' : 'What changed since you were here', icon: icons.suggest, hint: `By ${listNames(o.since.by)}`, onSelect: () => (openPanelName() === 'since' ? closePanel() : showSince(o)) } : null)

async function showSince (o) {
  if (state.open !== o || openPanelName() === 'since') return
  try {
    // (Again, as it is by now: things may have moved.)
    o.since = await cp.sinceLast(o.docId, o.since.at) || o.since
    if (state.open !== o) return
    const { at, by, changes, more } = o.since
    const body = openPanel('since', { title: 'Since you were here', onClose: () => { if (state.open === o) o.view.markChanges?.([]) } })
    o.view.markChanges?.(changes)
    body.replaceChildren(
      el('p', { class: 'panel-note' }, `What ${listNames(by)} did since ${when(at)}.`),
      el('ul', { class: 'since-list' }, ...changes.map((c) => el('li', {}, el('button', { type: 'button', class: `since-item since-${c.what}`, disabled: c.what === 'removed' || null, onclick: () => goTo(o, c) },
        el('span', { class: 'since-what' }, [SAYS[c.what], c.place].filter(Boolean).join(', ')),
        el('span', { class: 'since-text' }, ...(c.parts ? c.parts.map((p) => (p.in ? el('ins', {}, p.in) : p.out ? el('del', {}, p.out) : p.same)) : [c.text || 'Something without words'])))))),
      more ? el('p', { class: 'panel-note' }, `And ${more.toLocaleString()} more. All of it is in the version history.`) : '')
  } catch (err) { toast(cleanError(err)) }
}

function goTo (o, c) {
  if (o.view.goToChange) o.view.goToChange(c)
  else o.view.find?.(c.text.replace(/…$/, '').slice(0, 60))
}
