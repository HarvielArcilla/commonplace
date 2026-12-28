// Browser links: made and turned off in the Share dialog, and shown through
// the window's connections (renderer/web-host.js).

import { $t } from '@commonplace/words'
import { clipboard } from 'electron'
import { innerPage } from '../reading-page.js'
import { WebHost } from '../web-links.js'
import { pageContents } from './exporting.js'

// tell(title): someone waits for my yes.
export function showThroughLinks (drive, send, tell) {
  const host = new WebHost({
    drive,
    makePage (file, made) { const page = pageContents(drive, file, made); return { title: page.title, by: page.by, html: innerPage({ ...page, html: page.html || `<p>${$t('This file is empty.')}</p>` }) } }
  })
  for (const on of ['offer', 'over', 'asking', 'newer', 'changed']) host.on(on, (...args) => send(`web-links:${on}`, ...args))
  host.on('asking', ({ title }) => tell(title || $t('Untitled')))
  return host
}

export function registerWebLinks (handle, main) {
  const CALLS = {
    list: (docId) => ({ links: main.drive.webLinks(String(docId)), problem: main.drive.webLinkProblem(String(docId)), online: main.webHost.online, looking: main.webHost.looking(String(docId)) }),
    async make (docId, options) {
      const id = await main.drive.makeWebLink(String(docId), options || {})
      clipboard.writeText(main.drive.webLinkText(id))
      return id
    },
    copy (id) { const link = main.drive.webLinkText(id); if (link) clipboard.writeText(link); return Boolean(link) },
    stop: (id) => main.drive.stopWebLink(id),
    // The rest is asked by web-host.js, about one browser each.
    answered: (session, answer) => main.webHost.answered(String(session), answer),
    hello: (session) => main.webHost.hello(String(session)),
    admit: (session, given) => main.webHost.admit(String(session), given || {}),
    decide: (session, yes) => main.webHost.decide(String(session), yes),
    file: (session) => main.webHost.fileFor(String(session)),
    page: (session, made) => main.webHost.page(String(session), made),
    end: (session) => main.webHost.end(String(session))
  }
  handle('web-links', (_e, call, ...args) => {
    if (!Object.hasOwn(CALLS, call)) throw new Error($t('Unknown action.'))
    return CALLS[call](...args)
  })
}
