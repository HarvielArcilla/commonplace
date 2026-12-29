// Whether someone has signed in with their company's account, for an
// organization that asks for it (parts/org-care.js). The company's sign-in
// service (Microsoft Entra, Google Workspace, Okta, any that speaks OpenID
// Connect) gives a signed note saying who they are. The note carries a word
// (nonce) made from the organization and the person here, so one can't be
// used by anybody else, or anywhere else. Anyone can check it against the
// keys the service publishes; no server of ours is asked.

import { $t } from '@commonplace/words'
import crypto from 'node:crypto'

const DAY = 864e5
const SLACK = 5 * 60e3
const KEYS_FOR = 6 * 3600e3 // how long published keys are kept
const MOST = 512 * 1024
const HASH = { RS256: 'RSA-SHA256', RS384: 'RSA-SHA384', RS512: 'RSA-SHA512', ES256: 'sha256', ES384: 'sha384' }
const word = (v, max) => String(v ?? '').trim().slice(0, max)

export const nonceFor = (orgId, userId) => crypto.createHash('sha256').update(`commonplace company sign-in\n${orgId}\n${userId}`).digest('base64url')

// What an admin fills in, checked: { issuer, client, secret, domain, days }.
export function cleanCompany (v) {
  let issuer
  try { issuer = new URL(word(v?.issuer, 300)) } catch { throw new Error($t('Enter the address of your company’s sign-in service, starting with https://')) }
  if (issuer.protocol !== 'https:' || issuer.search || issuer.hash || issuer.username) throw new Error($t('Enter the address of your company’s sign-in service, starting with https://'))
  const client = word(v.client, 200)
  if (!/^[\w.:/-]{4,200}$/.test(client)) throw new Error($t('This application ID isn’t valid.'))
  const domain = word(v.domain, 200).toLowerCase().replace(/^@/, '')
  if (domain && !/^[\w-]+(\.[\w-]+)+$/.test(domain)) throw new Error($t('Enter a domain such as example.com.'))
  return { issuer: issuer.href.replace(/\/(\.well-known\/openid-configuration)?$/, ''), client, secret: word(v.secret, 300), domain, days: Math.min(90, Math.max(1, Math.round(Number(v.days)) || 7)) }
}

// Reads what a service publishes: a small JSON file from its own address.
async function read (get, url) {
  if (new URL(url).protocol !== 'https:') throw new Error($t('The sign-in service gave an address that isn’t secure.'))
  const res = await get(url, { redirect: 'error', signal: AbortSignal.timeout(20e3), headers: { accept: 'application/json' } })
  if (!res.ok) throw new Error($t('The sign-in service answered with an error ({status}).', { status: res.status }))
  const text = await res.text()
  if (text.length > MOST) throw new Error($t('The sign-in service’s answer is too long.'))
  return JSON.parse(text)
}

export class Company {
  constructor ({ get = (...a) => fetch(...a) } = {}) { Object.assign(this, { get, known: new Map(), keys: new Map() }) }

  // Where to ask, by the service's own description of itself.
  async about (issuer) {
    if (!this.known.has(issuer)) {
      const d = await read(this.get, `${issuer}/.well-known/openid-configuration`)
      const same = String(d.issuer || '').replace(/\/$/, '')
      // (Microsoft's shared address says {tenantid} in place of a company.)
      if (same !== issuer) throw new Error($t('This address belongs to another sign-in service ({same}).', { same: same.slice(0, 120) }))
      for (const k of ['authorization_endpoint', 'token_endpoint', 'jwks_uri']) if (!/^https:\/\//.test(d[k] || '')) throw new Error($t('This address isn’t a sign-in service commonplace can use.'))
      this.known.set(issuer, { ask: d.authorization_endpoint, token: d.token_endpoint, keys: d.jwks_uri })
    }
    return this.known.get(issuer)
  }

  async _key (issuer, kid) {
    const had = this.keys.get(issuer)
    const find = (k) => k?.list.find((x) => x.kid === kid || (!kid && k.list.length === 1))
    // (A key that isn't known may be a new one: asked again, but not all the time.)
    if (had && Date.now() - had.at < (find(had) ? KEYS_FOR : 60e3)) return find(had)
    const { keys } = await read(this.get, (await this.about(issuer)).keys)
    this.keys.set(issuer, { at: Date.now(), list: (Array.isArray(keys) ? keys : []).filter((k) => k && typeof k === 'object' && k.use !== 'enc') })
    return find(this.keys.get(issuer))
  }

  // Checks a note. Returns { email, at }, or throws why it won't do.
  async check (note, { company, orgId, userId }, now = Date.now()) {
    const parts = String(note).split('.')
    const no = () => new Error($t('This sign-in couldn’t be verified.'))
    if (parts.length !== 3 || note.length > 20000) throw no()
    let head, says
    try { [head, says] = parts.slice(0, 2).map((p) => JSON.parse(Buffer.from(p, 'base64url').toString('utf8'))) } catch { throw no() }
    if (!head || !says || !Object.hasOwn(HASH, head.alg)) throw no()
    if (String(says.iss || '').replace(/\/$/, '') !== company.issuer) throw no()
    if (![says.aud].flat().includes(company.client) || (says.azp && says.azp !== company.client)) throw no()
    if (says.nonce !== nonceFor(orgId, userId)) throw no()
    const at = Number(says.iat) * 1000
    if (!(at > 0) || at > now + SLACK) throw no()
    const jwk = await this._key(company.issuer, head.kid)
    const ec = head.alg.startsWith('ES')
    if (!jwk || jwk.kty !== (ec ? 'EC' : 'RSA')) throw no()
    const key = crypto.createPublicKey({ key: jwk, format: 'jwk' })
    if (!ec && key.asymmetricKeyDetails.modulusLength < 2048) throw no()
    if (!crypto.verify(HASH[head.alg], Buffer.from(`${parts[0]}.${parts[1]}`), ec ? { key, dsaEncoding: 'ieee-p1363' } : key, Buffer.from(parts[2], 'base64url'))) throw no()
    const email = [says.email, says.preferred_username, says.upn].find((x) => /^[^\s@]+@[^\s@]+$/.test(x || ''))?.toLowerCase().slice(0, 200) || ''
    if (says.email_verified === false && !says.preferred_username) throw new Error($t('The email address of this account isn’t confirmed.'))
    if (company.domain && !email.endsWith(`@${company.domain}`)) throw new Error($t('Sign in with your @{domain} account.', { domain: company.domain }))
    if (at + company.days * DAY < now) throw new Error($t('This sign-in has expired. Sign in again.'))
    return { email, at }
  }
}
