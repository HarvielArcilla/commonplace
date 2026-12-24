// Approvals and "have you read this": asking people about a file, a card
// that asks them when they open it, and a panel with everyone's answers
// (packages/drive/src/parts/signoff.js).

import { el, svg, dialog, toast, plural, ago, cleanError, confirmAction } from './ui.js'
import { icons } from './icons.js'
import { state, cp } from './state.js'
import { openPanel, openPanelName, closePanel } from './panel.js'
import { dayName, day } from './work-view.js'

const fileOf = (docId) => state.files.find((f) => f.docId === docId)
const VERB = { approve: 'approve', read: 'read' }

// ---- asking -----------------------------------------------------------------------

export async function askDialog (docId, kind = 'approve') {
  const f = fileOf(docId)
  const others = (f?.members || []).filter((m) => m.userId !== state.me.userId && !m.pending && m.role !== 'respondent')
  const can = others.filter((m) => m.role !== 'viewer')
  const cant = others.length - can.length
  if (!can.length) { toast(others.length ? 'Everyone else here can only view this. Let them comment, in Share, so they can answer.' : 'Share this with someone first, then you can ask them about it.'); return }
  const choice = (value, label, hint) => el('label', { class: 'choice' }, el('input', { type: 'radio', name: 'kind', value, checked: value === kind || null }), el('span', {}, el('span', {}, label), el('span', { class: 'hint' }, hint)))
  const all = el('input', { type: 'checkbox', checked: true, onchange: () => { list.hidden = all.checked } })
  const list = el('div', { class: 'so-people', hidden: true }, ...can.map((m) => el('label', { class: 'check-row' }, el('input', { type: 'checkbox', value: m.userId }), m.name)))
  const res = await dialog({
    title: `Ask about “${f.title || 'Untitled'}”`,
    fields: [
      el('fieldset', { class: 'choices', 'aria-label': 'What to ask' },
        choice('approve', 'To approve it', 'Each person says yes, or not yet and why.'),
        choice('read', 'To read it', 'Each person says when they have. Nobody is tracked: it’s theirs to say.')),
      el('label', { class: 'check-row' }, all, `Everyone who can comment or edit (${can.length})`), list,
      cant ? el('p', { class: 'field-note' }, `${plural(cant, 'person', 'people')} can only view this, so ${cant === 1 ? 'isn’t' : 'aren’t'} asked.`) : null,
      el('div', { class: 'field-row' },
        el('label', { class: 'field' }, 'By', el('input', { type: 'date', name: 'due', min: day() })),
        el('label', { class: 'field' }, 'A note', el('input', { type: 'text', name: 'note', maxlength: '500', placeholder: 'Check the numbers on page 2', autocomplete: 'off' })))
    ].filter(Boolean),
    confirm: 'Ask',
    validate: () => (all.checked || list.querySelector('input:checked') ? null : 'Choose who to ask.')
  })
  if (res?.action !== 'confirm') return
  try {
    await cp.work('askSignoff', docId, { kind: res.data.kind, people: all.checked ? null : [...list.querySelectorAll('input:checked')].map((i) => i.value), due: res.data.due || null, note: res.data.note })
    toast('Asked. Their answers show here as they come.')
  } catch (err) { toast(cleanError(err)) }
}

// ---- answering ---------------------------------------------------------------------

async function answer (docId, ask, yes) {
  let note = ''
  if (!yes) {
    const res = await dialog({ title: 'Not yet', body: 'What needs to change? Everyone with this file can read it.', fields: [el('label', { class: 'field' }, 'What needs to change', el('textarea', { name: 'note', rows: '3', maxlength: '1000' }))], confirm: 'Say so' })
    if (res?.action !== 'confirm') return false
    note = res.data.note
  }
  try { await cp.work('answerSignoff', docId, ask.id, { yes, note }); toast(yes ? (ask.kind === 'read' ? 'Thanks. They’ll see that you’ve read it.' : 'Approved') : 'They’ll see what you’d change.'); return true } catch (err) { toast(cleanError(err)); return false }
}

const buttons = (docId, ask, after = () => {}) => {
  const go = (yes) => async () => { if (await answer(docId, ask, yes)) after() }
  return [el('button', { type: 'button', class: 'btn btn-primary', onclick: go(true) }, ask.kind === 'read' ? 'I’ve read it' : 'Approve'), ask.kind === 'approve' ? el('button', { type: 'button', class: 'btn', onclick: go(false) }, 'Not yet…') : null]
}
const by = (ask) => (ask.due ? (ask.due < day() ? `, due ${dayName(ask.due)}` : ` by ${dayName(ask.due)}`) : '')

// The card over an open file that's waiting for you, until you answer or put
// it off (for as long as it's open).
export function drawAsk (o) {
  const f = fileOf(o.docId)
  const ask = o.closePreview ? null : f?.signoff?.mine?.find((a) => !o.later?.has(a.id))
  if (o.askCard?.dataset.id === ask?.id) return
  o.askCard?.remove()
  o.askCard = null
  if (!ask) return
  o.askCard = el('section', { class: 'so-card', 'data-id': ask.id, 'aria-label': 'You’re asked' },
    el('p', {}, el('strong', {}, ask.byName), ` asks you to ${VERB[ask.kind]} this${by(ask)}.`), ask.note ? el('p', { class: 'so-note' }, `“${ask.note}”`) : null,
    el('div', { class: 'so-go' }, ...buttons(o.docId, ask), el('button', { type: 'button', class: 'btn btn-quiet', onclick: () => { (o.later ||= new Set()).add(ask.id); drawAsk(o) } }, 'Later')))
  document.querySelector('.doc-body').append(o.askCard)
}

// In the bar: how what was asked stands, a click from everyone's answers.
export function signoffMark (f) {
  const s = f?.signoff?.approve || f?.signoff?.read
  if (!s) return null
  const kind = f.signoff.approve ? 'approve' : 'read'
  const says = s.state === 'changes' ? 'Not yet' : s.state === 'done' ? (kind === 'read' ? 'Read by all' : 'Approved') : `${s.done} of ${s.of} ${kind === 'read' ? 'read it' : 'approved'}`
  return el('button', { type: 'button', class: `btn btn-quiet so-mark ${s.state}`, 'data-panel': 'signoff', title: 'See everyone’s answers', onclick: () => signoffPanel(f.docId) }, says)
}

// ---- the panel -----------------------------------------------------------------------

export async function signoffPanel (docId) {
  if (openPanelName() === 'signoff') { closePanel(); return }
  let last = ''
  const again = () => draw().catch(() => {})
  window.addEventListener('commonplace:files', again)
  const body = openPanel('signoff', { title: 'Who’s answered', onClose: () => window.removeEventListener('commonplace:files', again) })
  const draw = async () => {
    const s = await cp.work('signoff', docId)
    const sig = JSON.stringify(s)
    if (sig === last || !body.isConnected) return
    last = sig
    const [open, before] = [s.asks.filter((a) => !a.ended), s.asks.filter((a) => a.ended)]
    body.replaceChildren(
      ...open.map((a) => askNode(docId, a, s)),
      s.canAsk ? el('button', { type: 'button', class: 'btn so-new', onclick: () => askDialog(docId) }, open.length ? 'Ask something else…' : 'Ask people…') : '',
      before.length ? el('details', { class: 'so-before' }, el('summary', {}, `Before (${before.length})`), ...before.map((a) => askNode(docId, a, { ...s, canAsk: false }))) : '')
  }
  await draw()
}

function askNode (docId, a, { canAsk, canAnswer }) {
  const mine = a.people.find((p) => p.me)
  const act = async (call, ...args) => { try { await cp.work(call, docId, a.id, ...args) } catch (err) { toast(cleanError(err)) } }
  const changed = a.people.some((p) => p.answer?.since && p.answer.yes)
  return el('section', { class: 'so-ask' },
    el('p', { class: 'so-what' }, el('strong', {}, a.by.userId === state.me.userId ? 'You' : a.by.name), ` asked ${a.everyone ? 'everyone' : plural(a.people.length, 'person', 'people')} to ${VERB[a.kind]} this${by(a)}`, el('span', { class: 'so-when' }, ` ${ago(a.at)}`)),
    a.note ? el('p', { class: 'so-note' }, `“${a.note}”`) : null,
    el('ul', { class: 'so-list' }, ...a.people.map((p) => {
      const x = p.answer
      return el('li', { class: x ? (x.yes ? 'yes' : 'no') : 'waiting' },
        el('span', { class: 'so-tick', 'aria-hidden': 'true' }, x ? (x.yes ? '✓' : '!') : ''),
        el('div', {}, el('span', { class: 'so-name' }, p.me ? 'You' : p.name),
          el('span', { class: 'so-says' }, x ? `${x.yes ? (a.kind === 'read' ? 'Read it' : 'Approved') : 'Not yet'}, ${ago(x.at)}` : p.can === false ? 'Can only view this now' : 'Hasn’t answered'),
          x?.note ? el('p', { class: 'so-note' }, x.note) : null,
          x?.since ? el('p', { class: 'so-since' }, `It’s changed since ${p.me ? 'you' : 'they'} said so.`) : null))
    })),
    !a.ended && mine && canAnswer ? el('div', { class: 'so-go' }, ...(mine.answer ? [el('button', { type: 'button', class: 'btn btn-quiet btn-small', onclick: () => answer(docId, a, !mine.answer.yes) }, mine.answer.yes ? (a.kind === 'read' ? null : 'Change to not yet…') : 'Approve after all')].filter((b) => b.textContent) : buttons(docId, a))) : null,
    canAsk && !a.ended ? el('div', { class: 'so-go' },
      changed || a.state === 'changes' ? el('button', { type: 'button', class: 'btn btn-small', onclick: () => act('askAgain') }, 'Ask again, as it is now') : null,
      el('button', { type: 'button', class: 'btn btn-quiet btn-small', onclick: async () => { if (await confirmAction({ title: 'Stop asking?', body: 'Nobody’s asked any more. The answers so far stay, under Before.', confirm: 'Stop asking', danger: false })) act('endSignoff') } }, 'Stop asking')) : null)
}

// For the ••• menu.
export const signoffItems = (o) => {
  const f = fileOf(o.docId)
  if (!f || o.local) return []
  return [
    ['owner', 'coowner', 'manager', 'editor'].includes(f.role) ? { label: 'Ask for approval, or to read it…', icon: icons.tick, onSelect: () => askDialog(f.docId) } : null,
    f.signoff ? { label: 'Who’s answered', icon: icons.person, onSelect: () => signoffPanel(f.docId) } : null
  ].filter(Boolean)
}

// ---- in My work -------------------------------------------------------------------------

// What's waiting for your answer, from every file. Null when nothing is.
export async function waitingSection (again) {
  const waiting = await cp.work('waitingForMe')
  if (!waiting.length) return null
  return el('section', { class: 'page-section' }, el('h2', {}, 'Waiting for your answer', el('span', { class: 'page-count' }, String(waiting.length))),
    el('ul', { class: 'work-list' }, ...waiting.map((w) => el('li', { class: 'work-task' }, el('span', { class: 'so-tick' }, svg(icons.tick)),
      el('button', { type: 'button', class: 'work-open', 'data-peek': w.docId, onclick: () => window.dispatchEvent(new CustomEvent('commonplace:open', { detail: { docId: w.docId } })) },
        el('span', { class: 'work-title' }, w.title), el('span', { class: 'work-where' }, `${w.byName} asks you to ${VERB[w.kind]} it${w.note ? `: ${w.note}` : ''}`)),
      w.kind === 'read' ? el('button', { type: 'button', class: 'btn btn-quiet btn-small', onclick: async () => { if (await answer(w.docId, w, true)) again() } }, 'I’ve read it') : null,
      el('span', { class: `work-due${w.due && w.due < day() ? ' late' : ''}` }, w.due ? dayName(w.due) : '')))))
}
