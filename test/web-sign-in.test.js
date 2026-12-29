// Signing in to Microsoft and Google (apps/desktop/src/web-sign-in.js), with
// a provider made up here.
import test from 'node:test'
import assert from 'node:assert/strict'
import http from 'node:http'
import { createHash } from 'node:crypto'
import { WebSignIn, PROVIDERS } from '../apps/desktop/src/web-sign-in.js'

const note = (who) => `x.${Buffer.from(JSON.stringify(who)).toString('base64url')}.x`

async function setup (t, { answer = null } = {}) {
  const asked = []
  const server = http.createServer(async (req, res) => {
    let body = ''; for await (const d of req) body += d
    const q = Object.fromEntries(new URLSearchParams(body)); asked.push(q)
    const out = answer?.(q) || { access_token: `t${asked.length}`, refresh_token: `r${asked.length}`, expires_in: 3600, id_token: note({ email: 'Maya@Example.org' }) }
    res.writeHead(out.error ? 400 : 200, { 'content-type': 'application/json' }); res.end(JSON.stringify(out))
  })
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  t.after(() => server.close())
  const p = { ...PROVIDERS.microsoft, token: `http://127.0.0.1:${server.address().port}/`, at: '127.0.0.1' }
  let ids = {}
  const pages = []
  const w = new WebSignIn({ open: (url) => pages.push(new URL(url)), saved: { get: () => ids, set: (x) => { ids = x } }, providers: { microsoft: p }, ids: { microsoft: '' } })
  const shown = async () => { for (let i = 0; i < 200 && !pages.length; i++) await new Promise((resolve) => setTimeout(resolve, 10)); return pages.at(-1).searchParams }
  return { w, asked, pages, shown, ids: () => ids }
}

test('nothing is asked without knowing who’s asking', async (t) => {
  const { w, pages } = await setup(t)
  await assert.rejects(w.ask('microsoft', 'mail'), /application ID/)
  await assert.rejects(w.ask('constructor', 'mail'), /Unknown/)
  assert.throws(() => w.setApp('microsoft', { id: 'a b' }), /valid/)
  assert.equal(pages.length, 0)
  assert.equal(w.ways().microsoft.ready, false)
  w.setApp('microsoft', { id: '11111111-2222' })
  assert.deepEqual([w.ways().microsoft.ready, w.ways().microsoft.own], [true, '11111111-2222'])
})

test('the answer to what was asked signs in; any other knock doesn’t', async (t) => {
  const { w, asked, shown } = await setup(t)
  w.setApp('microsoft', { id: '11111111-2222' })
  const going = w.ask('microsoft', 'mail')
  const q = await shown()
  const back = q.get('redirect_uri')
  assert.match(q.get('scope'), /IMAP\.AccessAsUser\.All/)
  assert.equal((await fetch(`${back}?code=theirs&state=wrong`)).status, 404)
  assert.equal((await fetch(`${back}?code=theirs`)).status, 404)
  assert.equal(asked.length, 0)
  assert.equal((await fetch(`${back}?code=mine&state=${q.get('state')}`)).status, 200)
  const got = await going
  assert.deepEqual([got.user, got.token, got.refresh], ['maya@example.org', 't1', 'r1'])
  assert.equal(asked[0].code, 'mine')
  assert.equal(createHash('sha256').update(asked[0].code_verifier).digest('base64url'), q.get('code_challenge'))
  await assert.rejects(fetch(back)) // (the door is shut)
  // It's renewed when it runs out, and not before.
  assert.equal((await w.fresh(got)).token, 't1')
  const later = await w.fresh({ ...got, until: 0 })
  assert.deepEqual([later.token, later.refresh, asked[1].refresh_token], ['t2', 'r2', 'r1'])
})

test('said no, or an account that’s been closed to us, is said in words', async (t) => {
  const { w, shown } = await setup(t, { answer: (q) => (q.grant_type === 'refresh_token' ? { error: 'invalid_grant' } : null) })
  w.setApp('microsoft', { id: '11111111-2222' })
  const going = w.ask('microsoft', 'mail')
  const q = await shown()
  const no = assert.rejects(going, /canceled/)
  await fetch(`${q.get('redirect_uri')}?error=access_denied&state=${q.get('state')}`)
  await no
  await assert.rejects(w.fresh({ provider: 'microsoft', what: 'mail', until: 0, refresh: 'x' }), /expired/)
})
