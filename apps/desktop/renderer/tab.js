// A tab: one file, open, in a frame of its own (shell.js). It's made empty,
// and told which file to open. Bundled into renderer/dist/tab.js.

import { $t } from '@commonplace/words'
import { dress } from '@commonplace/words/page'
import { $ } from './ui.js'
import { shell, isGoKey } from './shell.js'
import { state, cp } from './state.js'
import { initDocView, openDocument, openLocalFile, closeDocument, renderDocMargin } from './doc-view.js'
import { showThread } from './comments-view.js'
import { followed, follow, setPen, drawing, onFollowChanged } from './follow.js'
import { holdToLooking } from './access-view.js'
import { setTheme } from './theme.js'
import { watchHeads } from './view-heads.js'
import { watchPeeks } from './peek.js'
import { offerCatchUp } from './since-view.js'

dress(document, $t)

// ---- the margin ------------------------------------------------------------------
// It's each file's navigator (see renderDocMargin); files that use the width
// have none. It folds to a narrow rail, one choice for every file, remembered.

const FOLD_KEY = 'commonplace.marginFolded'
const fold = $('[data-action="fold"]')
function setFolded (folded, save = true) {
  document.body.classList.toggle('margin-folded', folded)
  fold.textContent = folded ? '›' : '‹'
  fold.title = folded ? $t('Show side panel') : $t('Hide side panel')
  fold.setAttribute('aria-label', fold.title)
  fold.setAttribute('aria-expanded', String(!folded))
  if (save) try { localStorage.setItem(FOLD_KEY, folded ? '1' : '0') } catch {}
}
const wasFolded = () => { try { return localStorage.getItem(FOLD_KEY) === '1' } catch { return false } }
// (Beside another file there's little room, so it starts folded.)
const narrow = window.matchMedia('(max-width: 860px)')
const asRoom = () => setFolded(narrow.matches || wasFolded(), false)
asRoom()
narrow.addEventListener('change', asRoom)
fold.addEventListener('click', () => setFolded(!document.body.classList.contains('margin-folded'), !narrow.matches))
window.addEventListener('storage', (e) => { if (e.key === FOLD_KEY) asRoom() })

// (What the file does with it comes first.)
window.addEventListener('keydown', (e) => { if (isGoKey(e)) { e.preventDefault(); shell.go() } })

watchHeads()
watchPeeks()
initDocView({ onBack: () => shell.closed(window) })
holdToLooking()
cp.getSettings().then((x) => setTheme(x.theme)).catch(() => {})
for (const on of ['pointerdown', 'focusin']) window.addEventListener(on, () => shell.focused(window), true)

// What the shell asks of a tab.
const copy = (x) => (x == null ? x : structuredClone(x))
// (Brought to something in it, not back to where I was: left-off.js.)
const placed = () => { if (state.open) state.open.placed = true }
window.tab = {
  // Resolves once it's open; to false if it can't be here.
  open: (docId, options) => openDocument(docId, copy(options) || {}),
  openLocalFile: (at) => openLocalFile(copy(at)),
  close: closeDocument,
  // Goes to something in the file that's open already.
  async show (content) {
    if (state.open?.view?.show?.(copy(content))) return
    await openDocument(state.open.docId, { initialContent: copy(content) })
  },
  showThread: (id) => { placed(); return showThread(id) },
  find: (text) => { placed(); return state.open?.view?.find?.(text) },
  goToLine: (line) => { placed(); return state.open?.view?.goTo?.(line) },
  focus: () => state.open?.view?.focus?.(),
  changed () { renderDocMargin(); window.dispatchEvent(new CustomEvent('commonplace:files')) },
  backAgain: () => state.open && offerCatchUp(state.open, { after: 5 * 60e3 }),
  setTheme,
  followed, follow, setPen, drawing,
  touched: () => Boolean(state.open?.touched) // (something was done here: tabs.js)
}
onFollowChanged(() => shell.followChanged(window))
shell.ready(window)
