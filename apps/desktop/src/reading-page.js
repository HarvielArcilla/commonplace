// A file as one web page to read anywhere, by someone without commonplace:
// everything's in the page, it asks nothing of the network, and nothing in
// it can run but the few lines here. With a password, what it says is
// encrypted (AES-256-GCM, the key from PBKDF2, which every browser has) and
// even its title isn't given away.
//
// It's a copy as of now: it doesn't change, and can't be taken back.

import { $t, locale, language } from '@commonplace/words'
import crypto from 'node:crypto'

const ROUNDS = 600000
export const MIN_PASSWORD = 8
const esc = (t) => String(t ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]))

const INNER_CSS = `
:root{color-scheme:light}
body{margin:0;background:#fbfaf7;color:#1f1d1a;font:16.5px/1.6 "Source Serif 4",Georgia,"Times New Roman",serif}
main{max-width:44rem;margin:0 auto;padding:1.75rem 1.25rem 5rem;overflow-wrap:anywhere}
main h1{font-size:1.75rem;line-height:1.25;margin:2rem 0 .7rem}main h2{font-size:1.35rem;line-height:1.3;margin:1.7rem 0 .5rem}main h3{font-size:1.1rem;margin:1.4rem 0 .4rem}main>:first-child{margin-top:0}li p{margin:.2rem 0}td p,th p{margin:0}
main.wide{max-width:none}
header{max-width:44rem;margin:0 auto;padding:2rem 1.25rem 0}main.wide+header,header.wide{max-width:none}
header h1{margin:0;font-weight:400;font-size:2rem;line-height:1.2}header p{margin:.3rem 0 0;color:#77726a;font:13px/1.4 system-ui,sans-serif}
img,svg{max-width:100%;height:auto}img.page{display:block;margin:0 auto 1.5rem;box-shadow:0 1px 10px rgba(0,0,0,.12);background:#fff;width:min(100%,60rem)}
table{border-collapse:collapse}td,th{border:1px solid #dcd8cf;padding:.3rem .55rem;vertical-align:top;text-align:left}.sheet{overflow-x:auto;font:14px/1.4 system-ui,sans-serif}.sheet td.n{text-align:right;font-variant-numeric:tabular-nums}
pre{overflow-x:auto;padding:1rem;background:#f3f0e9;font:14px/1.5 ui-monospace,Menlo,Consolas,monospace;white-space:pre-wrap}code{font-family:ui-monospace,Menlo,Consolas,monospace;font-size:.92em}
blockquote{margin:1rem 0;padding-left:1rem;border-left:3px solid #dcd8cf;color:#55514a}a{color:#24604c}main h2.sheet-name{font-weight:400;margin:2rem 0 .6rem}
ul[data-type=taskList]{list-style:none;padding-left:0}ul[data-type=taskList] li{display:flex;gap:.6rem}ul[data-type=taskList] p{margin:0}
@media print{body{background:#fff}}`

// What's inside: html is made by the app from its own editor. (It's shown in
// a frame that can't run scripts or reach anything, whatever is in it.)
export function innerPage ({ title, by, html, wide = false, at = new Date() }) {
  const day = at.toLocaleDateString(locale(), { dateStyle: 'long' })
  return `<!doctype html><html lang="${language().tag}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><base target="_blank"><title>${esc(title)}</title><style>${INNER_CSS}</style></head><body><header${wide ? ' class="wide"' : ''}><h1>${esc(title)}</h1><p>${esc(by ? $t('From {by}, as of {day}', { by, day }) : $t('As of {day}', { day }))}</p></header><main${wide ? ' class="wide"' : ''}>${html}</main></body></html>`
}

// Runs in the reader's browser. (Kept as text: it's part of the page, and
// its hash is the only script the page allows.)
export const OPENER = `
const $ = (id) => document.getElementById(id)
const bytes = (b64) => Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))
const p = JSON.parse($('payload').textContent)
async function read (password) {
  const raw = bytes(p.body)
  if (!p.salt) return new TextDecoder().decode(raw)
  const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(password.normalize('NFKC')), 'PBKDF2', false, ['deriveKey'])
  const key = await crypto.subtle.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt: bytes(p.salt), iterations: p.rounds }, base, { name: 'AES-GCM', length: 256 }, false, ['decrypt'])
  return new TextDecoder().decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: bytes(p.iv) }, key, raw))
}
function show (html) {
  const frame = document.createElement('iframe')
  frame.setAttribute('sandbox', 'allow-popups allow-popups-to-escape-sandbox allow-modals')
  frame.title = p.said.document
  frame.srcdoc = html
  document.body.replaceChildren(frame)
}
if (!p.salt) read('').then(show)
else $('ask').addEventListener('submit', async (e) => {
  e.preventDefault()
  $('go').disabled = true
  $('wrong').textContent = ''
  try { show(await read($('password').value)) } catch { $('wrong').textContent = crypto.subtle ? p.said.wrong : p.said.browser; $('go').disabled = false; $('password').select() }
})
`

const OUTER_CSS = `html,body{height:100%;margin:0;background:#fbfaf7;color:#1f1d1a;font:17px/1.5 Georgia,serif}iframe{display:block;border:0;width:100%;height:100%}form{max-width:20rem;margin:0 auto;padding:20vh 1.25rem 0;display:grid;gap:.9rem}h1{font-weight:400;font-size:1.7rem;line-height:1.25;margin:0}input,button{font:16px system-ui,sans-serif;padding:.6rem .75rem;border-radius:8px;border:1px solid #cfcabf;background:#fff;color:inherit}button{background:#22201c;color:#fff;border:0;cursor:pointer}button:disabled{opacity:.5}p{margin:0;color:#a2331f;font:14px/1.4 system-ui,sans-serif;min-height:1.4em}`

export function readingPage (content, { password = '' } = {}) {
  const inner = Buffer.from(innerPage(content))
  let payload
  if (password) {
    if (String(password).length < MIN_PASSWORD) throw new Error($t('Use a password of at least {MINPASSWORD} characters.', { MINPASSWORD: MIN_PASSWORD }))
    const [salt, iv] = [crypto.randomBytes(16), crypto.randomBytes(12)]
    const c = crypto.createCipheriv('aes-256-gcm', crypto.pbkdf2Sync(String(password).normalize('NFKC'), salt, ROUNDS, 32, 'sha256'), iv)
    const body = Buffer.concat([c.update(inner), c.final(), c.getAuthTag()])
    payload = { salt: salt.toString('base64'), iv: iv.toString('base64'), rounds: ROUNDS, body: body.toString('base64') }
  } else payload = { body: inner.toString('base64') }
  payload.said = { document: $t('Document'), wrong: $t('Incorrect password.'), browser: $t('This browser can’t open the page here. Save the file and open it from your computer.') }
  const hash = crypto.createHash('sha256').update(OPENER).digest('base64')
  const ask = password ? `<form id="ask"><h1>${esc($t('Password required'))}</h1><input id="password" type="password" aria-label="${esc($t('Password'))}" autocomplete="off" autofocus required><button id="go">${esc($t('Open'))}</button><p id="wrong" role="alert"></p></form>` : ''
  return `<!doctype html>
<html lang="${language().tag}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'sha256-${hash}'; style-src 'unsafe-inline'; img-src data:; base-uri 'self'; form-action 'none'"><meta name="robots" content="noindex"><title>${password ? esc($t('Protected file')) : esc(content.title)}</title><style>${OUTER_CSS}</style></head>
<body>${ask}<script type="application/json" id="payload">${JSON.stringify(payload)}</script><script>${OPENER}</script></body></html>`
}

// A spreadsheet's sheets, or records, as tables: [{ name, rows: [[text]],
// more: there are rows this leaves out }].
export function sheetTables (sheets) {
  const number = /^[-+(]?[$€£¥]?\s?[\d,. ]+%?\)?$/
  return sheets.map(({ name, rows, more }) => `${sheets.length > 1 ? `<h2 class="sheet-name">${esc(name)}</h2>` : ''}<div class="sheet"><table>${rows.map((r) => `<tr>${r.map((v) => `<td${v && number.test(v) ? ' class="n"' : ''}>${esc(v)}</td>`).join('')}</tr>`).join('')}</table></div>${more ? `<p>${esc($t('Only the first {n} rows are shown.', { n: rows.length - 1 }))}</p>` : ''}`).join('')
}

// Pages as pictures ([{ src: a data: address, text }]).
export const picturePages = (pages) => pages.filter((p) => /^data:image\/(png|jpeg|webp|gif);base64,[A-Za-z0-9+/=]+$/.test(p.src)).map((p) => `<img class="page" src="${p.src}" alt="${esc(p.text || '')}">`).join('')

export const plainText = (text) => `<pre>${esc(text)}</pre>`
