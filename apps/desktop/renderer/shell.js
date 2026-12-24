// The window is a shell: the Drive, and a tab for each open file. A file's
// tab is a frame of its own (tab.html, tab.js), so two can be on screen at
// once without their shortcuts, menus and toolbars getting in each other's
// way. This is what a frame and the shell know of each other.
//
// Only the shell has the bridge to the background process, and the calls.
// A frame borrows them, and shares the shell's lists of files and people.

const above = window.parent !== window ? window.parent.shell : null

// In a frame: the shell (tabs.js), or null in the shell itself.
export const shell = above || null

// What comes from the shell belongs to its window, and a frame's libraries
// tell a list or bytes by whose they are: so the frame gets its own copy.
const own = (x) => (x && typeof x === 'object' ? structuredClone(x) : x)

function borrowed (bridge) {
  const stops = new Set()
  window.addEventListener('pagehide', () => { for (const stop of stops) stop() })
  const give = (a) => (typeof a === 'function' ? (...args) => a(...args.map(own)) : a)
  return new Proxy({}, {
    get (_t, name) {
      const it = bridge[name]
      if (typeof it !== 'function') return own(it)
      return (...args) => {
        const out = it(...args.map(give))
        if (typeof out?.then === 'function') return Promise.resolve(out).then(own)
        if (typeof out !== 'function') return own(out)
        const stop = () => { stops.delete(stop); out() } // (what it listens to ends with the frame)
        stops.add(stop)
        return stop
      }
    }
  })
}

export const cp = shell ? borrowed(window.parent.commonplace) : window.commonplace

// What both have: the same thing, seen from either.
export function shareState (state) {
  if (!shell) return state
  for (const key of Object.keys(state)) {
    if (key === 'open') continue // (each frame has its own file open)
    Object.defineProperty(state, key, { enumerable: true, get: () => (key === 'me' ? me(shell.state.me) : shell.state[key]), set: (x) => { shell.state[key] = x } })
  }
  return state
}
let mine = [null, null]
const me = (x) => { if (mine[0] !== x) mine = [x, own(x)]; return mine[1] }

// Ctrl+K or ⌘K: go to anything (go.js).
export const isGoKey = (e) => !e.defaultPrevented && e.key?.toLowerCase() === 'k' && !e.shiftKey && !e.altKey && (e.metaKey || e.ctrlKey)

// ---- how a click asks for something to open ----------------------------------------

// With Ctrl or ⌘ it opens behind, with Shift beside what's here.
let last = { at: 0, how: null }
// (Before the click too: a document answers as the button goes down or comes up.)
for (const on of ['pointerdown', 'pointerup', 'click', 'keydown']) window.addEventListener(on, (e) => { last = { at: Date.now(), how: e.metaKey || e.ctrlKey ? 'behind' : e.shiftKey ? 'beside' : null } }, true)
export const howClicked = () => (Date.now() - last.at < 1500 ? last.how : null)

// What's asked of the shell from inside a frame goes up to it.
if (shell) {
  for (const name of ['open', 'folder', 'settings', 'goto', 'relays']) {
    window.addEventListener(`commonplace:${name}`, (e) => shell.asked(name, own(e.detail), howClicked()))
  }
}
