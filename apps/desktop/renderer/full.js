// Any file on the whole screen: just the file, with the line at the foot
// there when the pointer moves. Esc goes back.

import { $t } from '@commonplace/words'
import { el, svg } from './ui.js'
import { icons } from './icons.js'

const AWAKE = 2200
let timer = 0
const wake = () => {
  document.body.classList.add('awake')
  clearTimeout(timer)
  timer = setTimeout(() => document.body.classList.remove('awake'), AWAKE)
}

// what: the part of the page that fills the screen.
export function toggleFull (what = document.documentElement) {
  if (document.fullscreenElement) { document.exitFullscreen().catch(() => {}); return }
  document.body.classList.add('full')
  what.classList.add('full-screen')
  const over = () => {
    if (document.fullscreenElement) return
    document.body.classList.remove('full', 'awake')
    what.classList.remove('full-screen')
    document.removeEventListener('fullscreenchange', over)
    window.removeEventListener('pointermove', wake)
  }
  document.addEventListener('fullscreenchange', over)
  window.addEventListener('pointermove', wake)
  wake()
  what.requestFullscreen().catch(over)
}

export const FULL_KEY = $t('Mod Shift Enter')
export const isFullKey = (e) => e.key === 'Enter' && e.shiftKey && (e.metaKey || e.ctrlKey) && !e.altKey

export const fullButton = (what) => el('button', { type: 'button', class: 'tool', title: $t('Full screen (Ctrl or ⌘ Shift Enter; Esc to leave)'), 'aria-label': $t('Full screen'), onclick: () => toggleFull(what?.()) }, svg(icons.full))
