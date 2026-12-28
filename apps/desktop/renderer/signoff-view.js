// Approvals and "have you read this": asking people about a file, a card
// that asks them when they open it, and a panel with everyone's answers
// (packages/drive/src/parts/signoff.js).

import { $parts, $t } from '@commonplace/words'
import { el, svg, dialog, toast, ago, cleanError, confirmAction } from './ui.js'
import { icons } from './icons.js'
import { state, cp } from './state.js'
import { openPanel, openPanelName, closePanel } from './panel.js'
import { dayName, day } from './work-view.js'

const fileOf = (docId) => state.files.find((f) => f.docId === docId)

// ---- asking -----------------------------------------------------------------------

export async function askDialog (docId, kind = 'approve') {
  const f = fileOf(docId)
  const others = (f?.members || []).filter((m) => m.userId !== state.me.userId && !m.pending && m.role !== 'respondent')
  const can = others.filter((m) => m.role !== 'viewer')
  const cant = others.length - can.length
  if (!can.length) { toast(others.length ? $t('Everyone else can only view this file. To let them respond, give them comment access in Share.') : $t('Share this file first. Then you can request approval.')); return }
  const choice = (value, label, hint) => el('label', { class: 'choice' }, el('input', { type: 'radio', name: 'kind', value, checked: value === kind || null }), el('span', {}, el('span', {}, label), el('span', { class: 'hint' }, hint)))
  const all = el('input', { type: 'checkbox', checked: true, onchange: () => { list.hidden = all.checked } })
  const list = el('div', { class: 'so-people', hidden: true }, ...can.map((m) => el('label', { class: 'check-row' }, el('input', { type: 'checkbox', value: m.userId }), m.name)))
  const res = await dialog({
    title: $t('Request a response for “{title}”', { title: f.title || $t('Untitled') }),
    fields: [
      el('fieldset', { class: 'choices', 'aria-label': $t('Request type') },
        choice('approve', $t('Approval'), $t('Each person approves, or requests changes and explains why.')),
        choice('read', $t('Read confirmation'), $t('Each person confirms that they’ve read it. commonplace doesn’t track reading.'))),
      el('label', { class: 'check-row' }, all, $t('Everyone who can comment or edit ({canCount})', { canCount: can.length })), list,
      cant ? el('p', { class: 'field-note' }, $t('{cant, plural, one {# person} other {# people}} can only view this file, so {cant, plural, one {isn’t} other {aren’t}} asked.', { cant })) : null,
      el('div', { class: 'field-row' },
        el('label', { class: 'field' }, $t('Answer by'), el('input', { type: 'date', name: 'due', min: day() })),
        el('label', { class: 'field' }, $t('Note'), el('input', { type: 'text', name: 'note', maxlength: '500', placeholder: $t('Check the numbers on page 2'), autocomplete: 'off' })))
    ].filter(Boolean),
    confirm: $t('Send'),
    validate: () => (all.checked || list.querySelector('input:checked') ? null : $t('Select at least one person.'))
  })
  if (res?.action !== 'confirm') return
  try {
    await cp.work('askSignoff', docId, { kind: res.data.kind, people: all.checked ? null : [...list.querySelectorAll('input:checked')].map((i) => i.value), due: res.data.due || null, note: res.data.note })
    toast($t('Request sent. Responses appear here.'))
  } catch (err) { toast(cleanError(err)) }
}

// ---- answering ---------------------------------------------------------------------

async function answer (docId, ask, yes) {
  let note = ''
  if (!yes) {
    const res = await dialog({ title: $t('Changes requested'), body: $t('What needs to change? Everyone with this file can see your response.'), fields: [el('label', { class: 'field' }, $t('What needs to change'), el('textarea', { name: 'note', rows: '3', maxlength: '1000' }))], confirm: $t('Submit') })
    if (res?.action !== 'confirm') return false
    note = res.data.note
  }
  try { await cp.work('answerSignoff', docId, ask.id, { yes, note }); toast(yes ? (ask.kind === 'read' ? $t('Thanks. Your confirmation was sent.') : $t('Approved')) : $t('Your feedback was sent.')); return true } catch (err) { toast(cleanError(err)); return false }
}

const buttons = (docId, ask, after = () => {}) => {
  const go = (yes) => async () => { if (await answer(docId, ask, yes)) after() }
  return [el('button', { type: 'button', class: 'btn btn-primary', onclick: go(true) }, ask.kind === 'read' ? $t('I’ve read it') : $t('Approve')), ask.kind === 'approve' ? el('button', { type: 'button', class: 'btn', onclick: go(false) }, $t('Request changes…')) : null]
}
const by = (ask) => (ask.due ? (ask.due < day() ? $t(', due {dayName}', { dayName: dayName(ask.due) }) : $t(' by {dayName}', { dayName: dayName(ask.due) })) : '')

// The card over an open file that's waiting for you, until you answer or put
// it off (for as long as it's open).
export function drawAsk (o) {
  const f = fileOf(o.docId)
  const ask = o.closePreview ? null : f?.signoff?.mine?.find((a) => !o.later?.has(a.id))
  if (o.askCard?.dataset.id === ask?.id) return
  o.askCard?.remove()
  o.askCard = null
  if (!ask) return
  o.askCard = el('section', { class: 'so-card', 'data-id': ask.id, 'aria-label': $t('You have a request') },
    el('p', {}, ...$parts('{who} asks you to {isRead, select, true {read} other {approve}} this{by}.', { who: el('strong', {}, ask.byName), isRead: ask.kind === 'read', by: by(ask) })), ask.note ? el('p', { class: 'so-note' }, `“${ask.note}”`) : null,
    el('div', { class: 'so-go' }, ...buttons(o.docId, ask), el('button', { type: 'button', class: 'btn btn-quiet', onclick: () => { (o.later ||= new Set()).add(ask.id); drawAsk(o) } }, $t('Later'))))
  document.querySelector('.doc-body').append(o.askCard)
}

// In the bar: how what was asked stands, a click from everyone's answers.
export function signoffMark (f) {
  const s = f?.signoff?.approve || f?.signoff?.read
  if (!s) return null
  const kind = f.signoff.approve ? 'approve' : 'read'
  const says = s.state === 'changes' ? $t('Changes requested') : s.state === 'done' ? (kind === 'read' ? $t('Read by everyone') : $t('Approved')) : $t('{done} of {of} {isRead, select, true {confirmed} other {approved}}', { done: s.done, of: s.of, isRead: kind === 'read' })
  return el('button', { type: 'button', class: `btn btn-quiet so-mark ${s.state}`, 'data-panel': 'signoff', title: $t('View responses'), onclick: () => signoffPanel(f.docId) }, says)
}

// ---- the panel -----------------------------------------------------------------------

export async function signoffPanel (docId) {
  if (openPanelName() === 'signoff') { closePanel(); return }
  let last = ''
  const again = () => draw().catch(() => {})
  window.addEventListener('commonplace:files', again)
  const body = openPanel('signoff', { title: $t('Responses'), onClose: () => window.removeEventListener('commonplace:files', again) })
  const draw = async () => {
    const s = await cp.work('signoff', docId)
    const sig = JSON.stringify(s)
    if (sig === last || !body.isConnected) return
    last = sig
    const [open, before] = [s.asks.filter((a) => !a.ended), s.asks.filter((a) => a.ended)]
    body.replaceChildren(
      ...open.map((a) => askNode(docId, a, s)),
      s.canAsk ? el('button', { type: 'button', class: 'btn so-new', onclick: () => askDialog(docId) }, open.length ? $t('New request…') : $t('Request a response…')) : '',
      before.length ? el('details', { class: 'so-before' }, el('summary', {}, $t('Previous ({beforeCount})', { beforeCount: before.length })), ...before.map((a) => askNode(docId, a, { ...s, canAsk: false }))) : '')
  }
  await draw()
}

function askNode (docId, a, { canAsk, canAnswer }) {
  const mine = a.people.find((p) => p.me)
  const act = async (call, ...args) => { try { await cp.work(call, docId, a.id, ...args) } catch (err) { toast(cleanError(err)) } }
  const changed = a.people.some((p) => p.answer?.since && p.answer.yes)
  return el('section', { class: 'so-ask' },
    el('p', { class: 'so-what' }, ...$parts('{who} asked {everyone, select, true {everyone} other {{n, plural, one {# person} other {# people}}}} to {isRead, select, true {read} other {approve}} this{by}', { who: el('strong', {}, a.by.userId === state.me.userId ? $t('You') : a.by.name), n: a.everyone ? 0 : a.people.length, everyone: Boolean(a.everyone), isRead: a.kind === 'read', by: by(a) }), el('span', { class: 'so-when' }, ` ${ago(a.at)}`)),
    a.note ? el('p', { class: 'so-note' }, `“${a.note}”`) : null,
    el('ul', { class: 'so-list' }, ...a.people.map((p) => {
      const x = p.answer
      return el('li', { class: x ? (x.yes ? 'yes' : 'no') : 'waiting' },
        el('span', { class: 'so-tick', 'aria-hidden': 'true' }, x ? (x.yes ? '✓' : '!') : ''),
        el('div', {}, el('span', { class: 'so-name' }, p.me ? $t('You') : p.name),
          el('span', { class: 'so-says' }, x ? $t('{hasYes, select, true {{isRead, select, true {Read} other {Approved}}} other {Changes requested}}, {ago}', { isRead: x.yes && a.kind === 'read', hasYes: Boolean(x.yes), ago: ago(x.at) }) : p.can === false ? $t('Can now only view') : $t('No response yet')),
          x?.note ? el('p', { class: 'so-note' }, x.note) : null,
          x?.since ? el('p', { class: 'so-since' }, $t('The file has changed since {hasMe, select, true {you} other {they}} responded.', { hasMe: Boolean(p.me) })) : null))
    })),
    !a.ended && mine && canAnswer ? el('div', { class: 'so-go' }, ...(mine.answer ? [el('button', { type: 'button', class: 'btn btn-quiet btn-small', onclick: () => answer(docId, a, !mine.answer.yes) }, mine.answer.yes ? (a.kind === 'read' ? null : $t('Request changes instead…')) : $t('Approve instead'))].filter((b) => b.textContent) : buttons(docId, a))) : null,
    canAsk && !a.ended ? el('div', { class: 'so-go' },
      changed || a.state === 'changes' ? el('button', { type: 'button', class: 'btn btn-small', onclick: () => act('askAgain') }, $t('Ask again for the current version')) : null,
      el('button', { type: 'button', class: 'btn btn-quiet btn-small', onclick: async () => { if (await confirmAction({ title: $t('Cancel this request?'), body: $t('No one is asked to respond any more. Responses so far are kept under Previous.'), confirm: $t('Cancel request'), danger: false })) act('endSignoff') } }, $t('Cancel request'))) : null)
}

// For the ••• menu.
export const signoffItems = (o) => {
  const f = fileOf(o.docId)
  if (!f || o.local) return []
  return [
    ['owner', 'coowner', 'manager', 'editor'].includes(f.role) ? { label: $t('Request approval or confirmation…'), icon: icons.tick, onSelect: () => askDialog(f.docId) } : null,
    f.signoff ? { label: $t('Responses'), icon: icons.person, onSelect: () => signoffPanel(f.docId) } : null
  ].filter(Boolean)
}

// ---- in My work -------------------------------------------------------------------------

// What's waiting for your answer, from every file. Null when nothing is.
export async function waitingSection (again) {
  const waiting = await cp.work('waitingForMe')
  if (!waiting.length) return null
  return el('section', { class: 'page-section' }, el('h2', {}, $t('Awaiting your response'), el('span', { class: 'page-count' }, String(waiting.length))),
    el('ul', { class: 'work-list' }, ...waiting.map((w) => el('li', { class: 'work-task' }, el('span', { class: 'so-tick' }, svg(icons.tick)),
      el('button', { type: 'button', class: 'work-open', 'data-peek': w.docId, onclick: () => window.dispatchEvent(new CustomEvent('commonplace:open', { detail: { docId: w.docId } })) },
        el('span', { class: 'work-title' }, w.title), el('span', { class: 'work-where' }, $t('{byName} asks you to {isRead, select, true {read} other {approve}} it{hasNote, select, true {: {note}} other {}}', { byName: w.byName, isRead: w.kind === 'read', note: w.note || '', hasNote: Boolean(w.note) }))),
      w.kind === 'read' ? el('button', { type: 'button', class: 'btn btn-quiet btn-small', onclick: async () => { if (await answer(w.docId, w, true)) again() } }, $t('I’ve read it')) : null,
      el('span', { class: `work-due${w.due && w.due < day() ? ' late' : ''}` }, w.due ? dayName(w.due) : '')))))
}
