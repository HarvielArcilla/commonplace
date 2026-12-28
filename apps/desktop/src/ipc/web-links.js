// Browser links: made and turned off in the Share dialog, and drawn by the
// window (renderer/web-visitors.js) when someone opens one.

import { $t } from '@commonplace/words'
import { clipboard } from 'electron'
import { innerPage } from '../reading-page.js'
import { WebLinkPages } from '../web-links.js'
import { LeftPages } from '../web-links-away.js'
import { pageContents } from './exporting.js'

const TO_DRAW = 5 * 60e3 // without a word from the window

// tell(title): someone waits for my yes. copies: light-copies.js, where the
// window leaves what it makes of a video. setUpForm(docId): forms.js.
// toDraw(fn): runs it with a window there to ask.
export function showThroughLinks (drive, { send, tell, copies, setUpForm, toDraw }) {
  const jobs = new Map() // id -> { done, fail, tell, timer }
  let next = 1
  const draw = async (docId, tell) => {
    const made = await toDraw(() => new Promise((resolve, reject) => {
      const id = next++
      const end = (fn) => (x) => { clearTimeout(jobs.get(id)?.timer); jobs.delete(id); fn(x) }
      const job = { done: end(resolve), fail: end(reject), tell (part) { clearTimeout(job.timer); job.timer = setTimeout(() => job.fail(new Error('late')), TO_DRAW); tell(part) } }
      jobs.set(id, job)
      job.tell(0)
      send('web-links:draw', id, docId)
    }))
    if (made?.failed) throw new Error(made.failed)
    if (made?.media) return { media: made.media, pieces: () => copies.range(made.id, 0, Infinity)?.chunks() || (() => { throw new Error('gone') })() }
    const page = pageContents(drive, docId, made)
    return { html: innerPage({ ...page, html: page.html || `<p>${$t('This file is empty.')}</p>`, at: new Date(drive.describe(docId).lastChangeAt || Date.now()) }) }
  }
  const pages = new WebLinkPages({ drive, draw, setUpForm })
  pages.jobs = jobs
  pages.left = new LeftPages({ drive, pages })
  pages.left.on('changed', () => send('web-links:changed'))
  pages.on('changed', () => send('web-links:changed'))
  pages.on('over', (session) => send('web-links:over', session))
  pages.on('asking', (x) => { send('web-links:asking', x); tell(x.title || $t('Untitled')) })
  return pages
}

export function registerWebLinks (handle, main) {
  const CALLS = {
    list: (docId) => ({
      links: main.drive.webLinks(String(docId)).map((l) => ({ ...l, left: main.webHost.left.stateOf(l.id) })),
      problem: main.drive.webLinkProblem(String(docId), { away: true }),
      awayOnly: Boolean(main.drive.webLinkProblem(String(docId))),
      alwaysOn: main.drive.linkComputers().length > 0,
      online: main.webHost.online,
      looking: main.webHost.looking(String(docId))
    }),
    async make (docId, options) {
      const id = await main.drive.makeWebLink(String(docId), options || {})
      clipboard.writeText(main.drive.webLinkText(id))
      return id
    },
    copy (id) { const link = main.drive.webLinkText(id); if (link) clipboard.writeText(link); return Boolean(link) },
    async stop (id) {
      await main.webHost.left.last(String(id))
      main.drive.stopWebLink(id)
    },
    decide: (session, yes) => main.webHost.decide(String(session), Boolean(yes)),
    // From the window, about something it was asked to draw.
    drawing: (job, part) => main.webHost.jobs.get(job)?.tell(Number(part) || 0),
    drawn: (job, made) => main.webHost.jobs.get(job)?.done(made)
  }
  handle('web-links', (_e, call, ...args) => {
    if (!Object.hasOwn(CALLS, call)) throw new Error($t('Unknown action.'))
    return CALLS[call](...args)
  })
}
