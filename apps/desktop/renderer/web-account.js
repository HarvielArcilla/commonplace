// Signing in with Microsoft or Google: in the person's own browser. If
// commonplace doesn't have an application ID for one, a company's own can be
// put in (docs/guide/sign-in.md).

import { $t } from '@commonplace/words'
import { cleanError, dialog, el, toast } from './ui.js'
import { cp } from './state.js'

const GUIDE = 'https://harvielarcilla.github.io/commonplace/guide/sign-in.html'

// go(): starts it, and is there when it's done. -> what go() gave, or null.
export async function signInWith (provider, ways, { go }) {
  const { name, ready } = ways[provider]
  if (!ready && !await askForApp(provider, name)) return null
  const waiting = dialog({
    title: $t('Continue in your browser'),
    body: el('p', {}, $t('Sign in to {name} on the page that opened, and allow access. commonplace never sees your password.', { name })),
    confirm: null
  })
  const d = [...document.querySelectorAll('dialog[open]')].at(-1)
  let over = false
  waiting.then(() => { if (!over) cp.signInStop() })
  try { return await go() } catch (err) {
    if (!over) toast(cleanError(err), null, { timeout: 9000 })
    return null
  } finally { over = true; d?.close() }
}

async function askForApp (provider, name) {
  const res = await dialog({
    title: $t('Set up sign-in with {name}', { name }),
    body: el('p', {}, $t('{name} asks every app for an application ID. Someone who manages your organization can create one for free and give it to everyone.', { name }) + ' ', el('button', { type: 'button', class: 'link-button', onclick: () => cp.openLink(GUIDE) }, $t('How to create an ID'))),
    confirm: $t('Continue'),
    fields: [
      el('label', { class: 'field' }, $t('Application (client) ID'), el('input', { name: 'id', autocomplete: 'off', spellcheck: 'false' })),
      provider === 'google' ? el('label', { class: 'field' }, $t('Client secret'), el('input', { name: 'secret', autocomplete: 'off', spellcheck: 'false' })) : null
    ].filter(Boolean),
    validate: (x) => (x.id.trim() ? null : $t('Enter the application ID.'))
  })
  if (res?.action !== 'confirm') return false
  try { await cp.signInApp(provider, res.data); return true } catch (err) { toast(cleanError(err)); return false }
}
