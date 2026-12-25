// Comments at a moment of something that plays: a video, a recording, a
// song. What the comments panel asks (comments-view.js), and pins to put
// along whatever shows the time.
//
//   now()          where it is
//   anchorAt(t)    what a comment there is tied to ({ kind: 'time', at, ... })
//   timeOf(a)      where that is now
//   say(t)         0:12
//   go(t)          goes there
//   draw()         the pins may have changed

import { $t } from '@commonplace/words'
import { showThread } from './comments-view.js'
import { el } from './ui.js'

export function timeComments ({ now, anchorAt = (t) => ({ kind: 'time', at: Math.round(t) }), timeOf = (a) => (Number.isFinite(a.at) ? a.at : 0), say, go, draw = () => {} }) {
  let open = []
  let active = null
  return {
    redraw: draw,
    comments: {
      current: () => ({ anchor: anchorAt(now()), label: say(now()) }),
      label: (a) => (a?.kind === 'time' ? say(timeOf(a)) : null),
      reveal: (a) => { if (a?.kind === 'time') go(timeOf(a)) },
      mark (threads, now) { open = threads.filter((t) => t.anchor?.kind === 'time'); active = now; draw() }
    },
    // x(t): how far along, as a CSS length.
    pins: (x) => open.map((t) => {
      const [first] = t.messages
      const at = timeOf(t.anchor)
      return el('button', { type: 'button', class: 'time-pin', 'aria-pressed': String(t.id === active), style: `left:${x(at)}`, title: `${say(at)}: ${first.text.slice(0, 140)}`, 'aria-label': $t('Comment at {say}: {text}', { say: say(at), text: first.text.slice(0, 140) }), onpointerdown: (e) => e.stopPropagation(), onclick: (e) => { e.stopPropagation(); go(at); showThread(t.id) } })
    })
  }
}
