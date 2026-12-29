// Signing in to Microsoft or Google the way they ask for: in the person's own
// browser, on the provider's own page. commonplace never sees the password.
// It's given a token that opens what was agreed to, which it keeps sealed
// (mail.js, calendars.js), and which can be taken back in the account.
//
// The answer comes to a door this computer opens for it on itself for a few
// minutes (RFC 8252). `state` shows it's the answer to what was asked, and
// the code it brings is no use to anyone else who sees it (PKCE, RFC 7636).
//
// A provider wants to know which app is asking, by a number it gives out for
// free. IDS has commonplace's own, where there is one. A company can use its
// own instead (docs/guide/sign-in.md).

import { $t } from '@commonplace/words'
import http from 'node:http'
import { createHash, randomBytes } from 'node:crypto'

const IDS = { microsoft: '', google: '' }

export const PROVIDERS = {
  microsoft: {
    name: 'Microsoft',
    ask: 'https://login.microsoftonline.com/common/oauth2/v2.0/authorize',
    token: 'https://login.microsoftonline.com/common/oauth2/v2.0/token',
    scopes: {
      mail: ['https://outlook.office.com/IMAP.AccessAsUser.All', 'https://outlook.office.com/SMTP.Send'] // (its calendars have no open way in)
    },
    always: ['openid', 'email', 'profile', 'offline_access'],
    extra: { prompt: 'select_account' },
    at: 'localhost',
    imap: { host: 'outlook.office365.com', port: 993 },
    smtp: { host: 'smtp.office365.com', port: 587 }
  },
  google: {
    name: 'Google',
    ask: 'https://accounts.google.com/o/oauth2/v2/auth',
    token: 'https://oauth2.googleapis.com/token',
    scopes: { mail: ['https://mail.google.com/'], calendar: ['https://www.googleapis.com/auth/calendar'] },
    always: ['openid', 'email'],
    extra: { access_type: 'offline', prompt: 'consent select_account' },
    at: '127.0.0.1',
    imap: { host: 'imap.gmail.com', port: 993 },
    smtp: { host: 'smtp.gmail.com', port: 465 }
  }
}

const WAIT = 5 * 60e3
export const COMPANY_PORT = 47811 // for a company's own service (docs/guide/organizations.md)
const word = (n) => randomBytes(n).toString('base64url')
const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;')
const page = (title, says) => `<!doctype html><meta charset="utf-8"><title>commonplace</title><style>body{font:16px/1.6 system-ui,sans-serif;background:#fdfcf9;color:#23211e;display:grid;place-items:center;min-height:90vh;text-align:center}h1{font:400 34px Georgia,serif;margin:0 0 8px}</style><main><h1>${esc(title)}</h1><p>${esc(says)}</p></main>`

export class WebSignIn {
  // open(url): shows a page in the browser. saved: { get(), set(ids) }, the
  // numbers people put in themselves.
  constructor ({ open, saved, providers = PROVIDERS, ids = IDS, get = fetch }) {
    Object.assign(this, { open, saved, providers, ids, get })
    this.busy = null
  }

  // Which providers can be used: { microsoft: { ready, own }, … }.
  ways () {
    const own = this.saved.get()
    return Object.fromEntries(Object.entries(this.providers).map(([id, p]) => [id, { name: p.name, ready: Boolean(own[id]?.id || this.ids[id]), own: own[id]?.id || '' }]))
  }

  setApp (provider, { id = '', secret = '' } = {}) {
    if (!Object.hasOwn(this.providers, provider)) throw new Error($t('Unknown action.'))
    const clean = String(id).trim()
    if (clean && !/^[\w.-]{8,200}$/.test(clean)) throw new Error($t('This application ID isn’t valid.'))
    this.saved.set({ ...this.saved.get(), [provider]: clean ? { id: clean, secret: String(secret).trim().slice(0, 200) } : undefined })
  }

  _app (provider) {
    const own = this.saved.get()[provider]
    const app = own?.id ? own : { id: this.ids[provider] }
    if (!app.id) throw new Error($t('commonplace needs an application ID to sign in with {name}. See “Sign in with Microsoft or Google” in the guide.', { name: this.providers[provider].name }))
    return app
  }

  stop () { this.busy?.(new Error($t('Sign-in was canceled.'))) }

  // Asks, and waits for the answer. what: 'mail' or 'calendar'.
  // -> { provider, what, user, token, refresh, until }
  async ask (provider, what, { user = '' } = {}) {
    const p = Object.hasOwn(this.providers, provider) ? this.providers[provider] : null
    if (!p?.scopes[what]) throw new Error($t('Unknown action.'))
    const scope = [...p.always, ...p.scopes[what]].join(' ')
    const got = await this._browse(p, this._app(provider), { scope, ...p.extra, ...(user ? { login_hint: user } : {}) }, provider === 'microsoft' ? { scope } : {})
    if (!got.refresh) throw new Error($t('{name} didn’t allow commonplace to stay signed in. Try again.', { name: p.name }))
    return { provider, what, user: whoIs(got.who) || user, token: got.token, refresh: got.refresh, until: got.until }
  }

  // Signs in with a company's own service only to show who it is (drive/
  // company.js). -> the note it gives, which is checked there. Nothing that
  // opens the account is kept.
  async prove ({ ask, token, client, secret, nonce, issuer }) {
    const p = { name: new URL(issuer).hostname, ask, token, at: /(^|\.)microsoftonline\.com$/.test(new URL(issuer).hostname) ? 'localhost' : '127.0.0.1', port: COMPANY_PORT }
    const got = await this._browse(p, { id: client, secret }, { scope: 'openid email profile', nonce })
    if (typeof got.who !== 'string') throw new Error($t('{name} didn’t say who signed in.', { name: p.name }))
    return got.who
  }

  // Shows the provider's page in the browser and takes what it answers.
  // params: what to ask for. fields: more to say when the code is changed
  // for a token.
  async _browse (p, app, params, fields = {}) {
    this.stop()
    const state = word(24)
    const secret = word(48)
    const door = http.createServer()
    const listen = (port) => new Promise((resolve, reject) => { door.once('error', reject); door.listen(port, p.at, () => { door.off('error', reject); resolve() }) })
    // (Some services want to know the door's number beforehand. If it's taken, any other.)
    await listen(p.port || 0).catch((err) => { if (!p.port) throw err; return listen(0) })
    const back = `http://${p.at}:${door.address().port}/`
    try {
      const answer = new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error($t('Sign-in wasn’t completed in time. Try again.'))), WAIT)
        this.busy = (err) => { clearTimeout(timer); reject(err) }
        door.on('request', (req, res) => {
          const say = (code, title, says) => { res.writeHead(code, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'referrer-policy': 'no-referrer', connection: 'close' }); res.end(page(title, says)) }
          const q = new URL(req.url, back)
          // (Anything on this computer can knock. Only the answer to what was asked counts.)
          if (req.method !== 'GET' || q.pathname !== '/' || q.searchParams.get('state') !== state) return say(404, $t('Nothing here'), $t('You can close this page.'))
          const code = q.searchParams.get('code')
          clearTimeout(timer)
          if (code) { say(200, $t('You’re signed in'), $t('Return to commonplace. You can close this page.')); resolve(code) } else { say(200, $t('Not signed in'), $t('Return to commonplace. You can close this page.')); reject(new Error(refusal(q.searchParams, p.name))) }
        })
      })
      answer.catch(() => {})
      const url = new URL(p.ask)
      for (const [k, v] of Object.entries({ client_id: app.id, response_type: 'code', redirect_uri: back, state, code_challenge: createHash('sha256').update(secret).digest('base64url'), code_challenge_method: 'S256', ...params })) url.searchParams.set(k, v)
      this.open(url.href)
      const code = await answer
      return await this._token(p, app, { grant_type: 'authorization_code', code, redirect_uri: back, code_verifier: secret, ...fields })
    } finally { this.busy = null; door.close(); door.closeAllConnections?.() }
  }

  // A token that's good now. kept: what ask() gave. -> the same, or renewed.
  async fresh (kept) {
    if (kept.until > Date.now() + 2 * 60e3) return kept
    const p = this.providers[kept.provider]
    const got = await this._token(p, this._app(kept.provider), { grant_type: 'refresh_token', refresh_token: kept.refresh, ...(kept.provider === 'microsoft' ? { scope: [...p.always, ...p.scopes[kept.what]].join(' ') } : {}) })
    return { ...kept, token: got.token, refresh: got.refresh || kept.refresh, until: got.until }
  }

  async _token (p, app, fields) {
    let res
    let body = {}
    try {
      res = await this.get(p.token, { method: 'POST', redirect: 'error', signal: AbortSignal.timeout(30e3), headers: { accept: 'application/json' }, body: new URLSearchParams({ client_id: app.id, ...(app.secret ? { client_secret: app.secret } : {}), ...fields }) })
      body = await res.json()
    } catch (err) { if (!res) throw new Error($t('{name} couldn’t be reached. Check your connection.', { name: p.name }), { cause: err }) }
    if (typeof body.access_token !== 'string') throw Object.assign(new Error(body.error === 'invalid_grant' ? $t('The sign-in to {name} has expired. Connect the account again.', { name: p.name }) : $t('{name} refused the sign-in: {why}', { name: p.name, why: String(body.error_description || body.error || res.status).split('\n')[0].slice(0, 200) })), { authenticationFailed: body.error === 'invalid_grant' })
    return { token: body.access_token, refresh: typeof body.refresh_token === 'string' ? body.refresh_token : null, until: Date.now() + (Number(body.expires_in) || 3600) * 1000, who: body.id_token }
  }
}

const refusal = (q, name) => (/access_denied/.test(q.get('error') || '') && !/admin/i.test(q.get('error_description') || '')
  ? $t('Sign-in was canceled.')
  : $t('{name} refused the sign-in: {why}', { name, why: String(q.get('error_description') || q.get('error') || '').split('\n')[0].slice(0, 200) }))

// Whose account it is, by the note that comes with a token. (It came straight
// from the provider, so there's no signature to check.)
function whoIs (note) {
  try { const w = JSON.parse(Buffer.from(String(note).split('.')[1], 'base64url').toString()); return [w.email, w.preferred_username].find((x) => /^[^\s@]+@[^\s@]+$/.test(x || ''))?.toLowerCase() || '' } catch { return '' }
}
