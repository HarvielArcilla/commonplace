// AI tools let in here (ai/) and automations (automations.js).

import { $t } from '@commonplace/words'
import { addTo, setupFor } from '../ai/setup.js'

export function registerHelpers (handle, main) {
  // AI tools (Settings, ai/access.js).
  const AI_CALLS = {
    list: () => main.ai.access.list(),
    add: (name) => setUp(main.ai.access.add(name)),
    rekey: (id) => setUp(main.ai.access.rekey(String(id))),
    remove: (id) => main.ai.access.remove(String(id)),
    pause: (id, on) => main.ai.access.pause(String(id), on),
    give: (id, what, level) => main.ai.access.give(String(id), what || {}, level),
    askable: (docId) => main.ai.access.askable(String(docId)),
    asked: (docId, threadId, ids) => main.ai.access.asked(String(docId), String(threadId), Array.isArray(ids) ? ids : []),
    putBack: (id) => main.ai.access.putBack(String(id)),
    install: (which) => { if (!main.ai.fresh) throw new Error($t('Set it up again first.')); addTo(String(which), main.ai.fresh); main.ai.fresh = null }
  }
  const setUp = ({ id, key }) => { const { server, ...shown } = setupFor({ bridge: main.ai.bridge, socket: main.ai.server.at, key }); main.ai.fresh = server; return { id, ...shown } }
  // Automations (automations.js): only these can be asked for by name.
  const AUTOMATION_CALLS = ['list', 'choices', 'save', 'preview', 'turn', 'remove']
  handle('automations', (_e, call, ...args) => {
    if (!AUTOMATION_CALLS.includes(call)) throw new Error($t('Unknown action.'))
    return main.automations[call](...args)
  })
  handle('ai', async (_e, call, ...args) => {
    if (!Object.hasOwn(AI_CALLS, call)) throw new Error($t('Unknown action.'))
    const res = await AI_CALLS[call](...args)
    await main.ai.server.keep(main.ai.access.saved.clients.length > 0)
    return res
  })
}
