// Requests: asking a group for work, and handling what's asked. The same
// view is a queue's own window, and a project's Requests room. What people
// asked is sealed, so all of it is read and written by the background
// process (drive/parts/requests.js); nothing here edits the file itself.

import { $t, locale } from '@commonplace/words'
import { STATES, isOver } from '@commonplace/requests/model'
import { FIELD_TYPES } from '@commonplace/tasks/fields'
import { $, el, svg, ago, dialog, openMenu, toast, cleanError, confirmAction } from './ui.js'
import { icons } from './icons.js'
import { state, cp, openFile } from './state.js'
import { setToolbar } from './toolbar.js'
import { drawnPage } from './drive-page.js'
import { dayName, day } from './work-view.js'
import { fieldRows } from './task-setup.js'
import { shareDialog } from './share.js'

const onScreen = (box) => box.contains(document.activeElement) && document.activeElement.matches('input, textarea, select')
const chip = (state, mine) => el('span', { class: `chip request-state s-${state}` }, STATES[state][mine ? 'says' : 'name'])

// Draws a queue in `box` and keeps it current. Returns stop().
export function requestsPanel (box, queueId, { request = null } = {}) {
  const v = { box, id: queueId, open: request, asking: false, q: null }
  v.refresh = async (force = true) => {
    const [q] = await cp.work('queues', queueId).catch(() => [])
    if (!box.isConnected) return
    v.q = q || null
    if (force || !onScreen(box)) draw(v)
  }
  let timer = 0
  const soon = () => { timer ||= setTimeout(() => { timer = 0; v.refresh(false) }, 250) }
  window.addEventListener('commonplace:files', soon)
  v.refresh()
  return () => { clearTimeout(timer); window.removeEventListener('commonplace:files', soon) }
}

async function act (v, ...call) {
  try { const r = await cp.work(...call); await v.refresh(); return r } catch (err) { toast(cleanError(err)); return null }
}

function draw (v) {
  const { q, box } = v
  if (!q) { box.replaceChildren(el('p', { class: 'page-hint' }, $t('This queue hasn’t arrived yet. It syncs when someone who has it is online.'))); return }
  const open = q.requests.find((r) => r.id === v.open)
  const head = el('header', { class: 'queue-head' },
    el('p', { class: 'queue-about' }, q.about || (q.handles ? $t('Under Set up, define what people can request.') : $t('Send a request. Only the people who handle requests can see it.'))),
    q.asks ? el('button', { type: 'button', class: `btn${q.handles ? '' : ' btn-primary'}`, disabled: q.open ? null : '', onclick: () => { v.asking = true; v.open = null; draw(v) } }, $t('New request')) : null,
    q.handles && !q.org ? el('button', { type: 'button', class: 'btn btn-primary', onclick: () => shareDialog(q.docId) }, $t('Manage access…')) : null,
    q.handles ? el('button', { type: 'button', class: 'btn btn-quiet', onclick: () => setUp(v) }, $t('Set up…')) : null)
  const groups = q.handles
    ? [[$t('To review'), (r) => r.state === 'new'], [$t('Awaiting reply'), (r) => r.state === 'waiting'], [$t('Accepted'), (r) => ['accepted', 'doing', 'passed'].includes(r.state)], [$t('Closed'), (r) => isOver(r.state)]]
    : [[$t('In progress'), (r) => !isOver(r.state)], [$t('Closed'), (r) => isOver(r.state)]]
  const row = (r) => el('li', {}, el('button', { type: 'button', class: 'request-row', 'aria-current': r === open ? 'true' : null, onclick: () => { v.open = r.id; v.asking = false; draw(v) } },
    el('span', { class: 'request-title' }, r.title),
    chip(r.state, r.mine && !q.handles),
    el('span', { class: 'request-by' }, [q.handles ? r.name : null, q.handles && r.through ? `through ${r.through}` : null, r.kind, r.need ? `by ${dayName(r.need)}` : null, ago(r.at)].filter(Boolean).join(', '))))
  const lists = groups.map(([name, has]) => [name, q.requests.filter(has)]).filter(([, rs]) => rs.length)
  box.replaceChildren(el('div', { class: 'queue' }, head,
    q.open ? '' : el('p', { class: 'project-apart' }, $t('This queue isn’t accepting requests right now.')),
    el('div', { class: `queue-body${open || v.asking ? ' split' : ''}` },
      el('div', { class: 'queue-list' }, ...(lists.length
        ? lists.map(([name, rs]) => el('section', {}, el('h3', {}, name, el('span', { class: 'page-count' }, ` ${rs.length}`)), el('ul', {}, ...rs.map(row))))
        : [el('p', { class: 'page-hint' }, q.handles ? $t('No requests yet. Share this queue with the people who can send them.') : $t('You haven’t sent any requests here yet.'))])),
      v.asking ? askForm(v) : open ? detail(v, open) : null)))
}

// ---- asking ------------------------------------------------------------------------

function askForm (v) {
  const { q } = v
  const kind = el('select', { name: 'kind' }, ...q.kinds.map((k) => el('option', { value: k.id }, k.name)))
  const details = el('textarea', { name: 'details', rows: '6', maxlength: '20000' })
  const hint = () => { details.placeholder = q.kinds.find((k) => k.id === kind.value)?.hint || $t('Describe the purpose, and anything else that helps') }
  kind.addEventListener('change', hint)
  hint()
  const answer = (f) => {
    if (f.type === 'check') return el('label', { class: 'check' }, el('input', { type: 'checkbox', name: f.id }), f.name)
    const input = f.type === 'choice' ? el('select', { name: f.id }, el('option', { value: '' }, '–'), ...f.options.map((o) => el('option', { value: o }, o))) : el('input', { name: f.id, type: { number: 'number', date: 'date' }[f.type] || 'text', step: f.type === 'number' ? 'any' : null, placeholder: f.type === 'link' ? 'https://' : null })
    return el('label', { class: 'field' }, $t('{name}{hasRequired, select, true {} other { (optional)}}', { name: f.name, hasRequired: Boolean(f.required) }), input)
  }
  const form = el('form', {
    class: 'request-panel ask-form',
    onsubmit: async (e) => {
      e.preventDefault()
      const d = Object.fromEntries(new FormData(form))
      const answers = Object.fromEntries(q.fields.map((f) => [f.id, f.type === 'check' ? form.elements[f.id].checked : d[f.id]]))
      try {
        await cp.work('ask', q.docId, { title: d.title, kind: d.kind, details: d.details, need: d.need, answers })
        v.asking = false
        document.activeElement?.blur()
        toast($t('Request sent. Updates appear here.'))
        await v.refresh()
      } catch (err) { form.querySelector('.error').textContent = cleanError(err) }
    }
  },
  el('h3', {}, $t('New request')),
  q.kinds.length > 1 ? el('label', { class: 'field' }, $t('Type of request'), kind) : null,
  el('label', { class: 'field' }, $t('Title'), el('input', { name: 'title', maxlength: '300', autocomplete: 'off' })),
  el('label', { class: 'field' }, $t('Details'), details),
  ...q.fields.map(answer),
  el('label', { class: 'field' }, $t('Needed by (optional)'), el('input', { type: 'date', name: 'need', min: day() })),
  el('p', { class: 'error', role: 'alert' }),
  el('div', { class: 'request-actions' }, el('button', { type: 'submit', class: 'btn btn-primary' }, $t('Send')), el('button', { type: 'button', class: 'btn btn-quiet', onclick: () => { v.asking = false; draw(v) } }, $t('Cancel'))))
  requestAnimationFrame(() => form.elements.title.focus())
  return form
}

// ---- one request ------------------------------------------------------------------------

function detail (v, r) {
  const { q } = v
  const theirs = q.handles
  const reply = el('textarea', { rows: '3', placeholder: theirs ? $t('Write to {hasMine, select, true {them} other {{name}}}', { name: !(r.mine) ? r.name : '', hasMine: Boolean(r.mine) }) : $t('Write a reply'), 'aria-label': $t('Message') })
  const say = async (needsAnswer = false) => { const text = reply.value.trim(); if (!text) return; reply.blur(); await act(v, 'sayOn', q.docId, r.id, text, { needsAnswer }) }
  const going = !isOver(r.state)
  return el('article', { class: 'request-panel' },
    el('header', {}, el('h3', {}, r.title), chip(r.state, !theirs), el('button', { type: 'button', class: 'btn btn-quiet btn-icon', 'aria-label': $t('Close'), onclick: () => { v.open = null; draw(v) } }, '×')),
    el('p', { class: 'request-by' }, [theirs ? $t('From {hasMine, select, true {you} other {{name}}}{hasThrough, select, true { through {through}} other {}}', { name: !(r.mine && !r.through) ? r.name : '', hasMine: Boolean(r.mine && !r.through), through: r.through ? r.through : '', hasThrough: Boolean(r.through) }) : null, r.kind, new Date(r.at).toLocaleDateString(locale(), { month: 'long', day: 'numeric' }), r.need ? $t('needed by {dayName}', { dayName: dayName(r.need) }) : null, r.whoName ? `with ${r.whoName}` : null].filter(Boolean).join(', ')),
    r.details ? el('p', { class: 'request-details' }, r.details) : null,
    r.answers.length ? el('dl', { class: 'request-answers' }, ...r.answers.flatMap((a) => [el('dt', {}, a.name), el('dd', {}, a.type === 'link' ? el('a', { href: a.value, target: '_blank', rel: 'noreferrer' }, a.value) : a.type === 'date' ? dayName(a.value) : a.value === true ? $t('Yes') : String(a.value))])) : null,
    r.file && state.files.some((f) => f.docId === r.file) ? el('p', { class: 'request-task' }, svg(icons.file), el('button', { type: 'button', class: 'link-button', onclick: () => openFile(r.file) }, state.files.find((f) => f.docId === r.file).title || $t('The file'))) : null,
    theirs && r.passed ? el('p', { class: 'request-task' }, svg(icons.inbox), $t('Forwarded to {title}. Their replies appear here.', { title: r.passed.title || $t('another group') })) : null,
    theirs && r.task && !r.task.away ? el('p', { class: 'request-task' }, svg(icons.work), el('button', { type: 'button', class: 'link-button', onclick: () => openFile(state.files.some((f) => f.docId === r.task.card) ? r.task.card : r.task.doc) }, `${r.task.key ? `${r.task.key} ` : ''}${r.task.title}`), ' ' + $t('in {where}', { where: r.task.where })) : null,
    r.messages.length ? el('ol', { class: 'request-messages' }, ...r.messages.map((m) => el('li', { class: m.team ? 'team' : null }, el('p', { class: 'request-by' }, $t('{isBy, select, true {You} other {{name}}}, {ago}', { name: !(m.by === state.me.userId) ? m.name : '', isBy: m.by === state.me.userId, ago: ago(m.at) })), el('p', {}, m.text)))) : null,
    r.state === 'withdrawn' ? null : reply,
    el('div', { class: 'request-actions' },
      theirs && going && !r.passed && !(r.task && !r.task.away) ? el('button', { type: 'button', class: 'btn btn-primary', onclick: () => accept(v, r) }, $t('Accept…')) : null,
      r.state === 'withdrawn' ? null : el('button', { type: 'button', class: 'btn', onclick: () => say() }, $t('Send')),
      theirs && going && !r.task && !r.passed && !r.mine ? el('button', { type: 'button', class: 'btn btn-quiet', title: $t('Pauses the request until they answer'), onclick: () => (reply.value.trim() ? say(true) : reply.focus()) }, $t('Ask a question')) : null,
      el('span', { class: 'spacer' }),
      theirs ? el('button', { type: 'button', class: 'btn btn-quiet btn-icon', 'aria-label': $t('More'), onclick: (e) => moreMenu(v, e.currentTarget, r) }, svg(icons.more)) : r.mine && going ? el('button', { type: 'button', class: 'btn btn-quiet', onclick: async () => { if (await confirmAction({ title: $t('Withdraw this request?'), body: $t('The group sees that it’s no longer needed.'), confirm: $t('Withdraw') })) act(v, 'takeBack', q.docId, r.id) } }, $t('Withdraw…')) : null))
}

function moreMenu (v, anchor, r) {
  const others = isOver(r.state) || r.passed || r.task ? [] : state.files.filter((f) => f.kind === 'requests' && !f.trashedAt && f.docId !== v.q.docId)
  const set = (patch) => act(v, 'handleRequest', v.q.docId, r.id, patch)
  openMenu(anchor, [
    { heading: $t('Assignee') },
    ...v.q.team.map((m) => ({ label: m.userId === state.me.userId ? $t('{name} (you)', { name: m.name }) : m.name, checked: m.userId === r.who, onSelect: () => set({ who: m.userId === r.who ? null : m.userId }) })),
    { sep: true },
    r.state === 'new' && !r.task ? { label: $t('Start work'), hint: $t('Without creating a task'), onSelect: () => set({ state: 'doing', who: r.who || state.me.userId }) } : null,
    others.length ? { label: $t('Forward…'), hint: $t('To another group you can send requests to'), onSelect: () => passOn(v, r, others) } : null,
    r.passed ? null : isOver(r.state) ? { label: $t('Reopen'), disabled: r.state === 'withdrawn', onSelect: () => set({ state: r.task ? 'accepted' : 'new' }) } : { label: $t('Mark as done'), hint: $t('Without creating a task'), disabled: Boolean(r.task), onSelect: () => set({ state: 'done' }) },
    isOver(r.state) || r.passed ? null : { label: $t('Decline…'), danger: true, onSelect: () => decline(v, r) }
  ].filter(Boolean), { align: 'end', label: $t('Request') })
}

async function passOn (v, r, others) {
  const res = await dialog({
    title: $t('Forward'),
    body: $t('You send the request on behalf of {hasMine, select, true {them} other {{name}}}, including everything written so far. Replies from that group appear here while your computer is on.', { name: !(r.mine) ? r.name : '', hasMine: Boolean(r.mine) }),
    fields: [el('label', { class: 'field' }, $t('To'), el('select', { name: 'to' }, ...others.map((f) => el('option', { value: f.docId }, f.title || $t('Requests')))))],
    confirm: $t('Forward')
  })
  if (res) await act(v, 'passOn', v.q.docId, r.id, res.data.to)
}

async function decline (v, r) {
  const res = await dialog({ title: $t('Decline this request?'), fields: [el('label', { class: 'field' }, $t('Reason, visible to {hasMine, select, true {them} other {{name}}}', { name: !(r.mine) ? r.name : '', hasMine: Boolean(r.mine) }), el('textarea', { name: 'why', rows: '3' }))], confirm: $t('Decline') })
  if (!res) return
  if (res.data.why.trim()) await act(v, 'sayOn', v.q.docId, r.id, res.data.why, {})
  await act(v, 'handleRequest', v.q.docId, r.id, { state: 'declined' })
}

const EDITS = ['owner', 'coowner', 'manager', 'editor']
// The shared folders I can add to that aren't projects.
const folders = () => state.folders.filter((f) => f.shared && !f.project && EDITS.includes(f.role)).map((f) => ({ docId: f.id, title: f.name }))
const choice = (f, chosen) => el('option', { value: f.docId, selected: f.docId === chosen || null }, f.title || $t('Untitled'))
// Where what's taken on can go.
const canHold = () => state.files.filter((f) => f.kind === 'project' && !f.trashedAt && EDITS.includes(f.role)).sort((a, b) => (a.title || '').localeCompare(b.title || ''))

async function accept (v, r) {
  const [places, loose] = [canHold(), folders()]
  if (!places.length && !loose.length) { toast($t('Create a project first. Accepted requests become tasks in a project.')); return }
  const res = await dialog({
    title: $t('Accept'),
    body: $t('Creates a task. {hasMine, select, true {the requester} other {{name}}} can follow its progress without seeing the project.', { name: !(r.mine) ? r.name : '', hasMine: Boolean(r.mine) }),
    fields: [
      el('label', { class: 'field' }, $t('Task'), el('input', { name: 'title', value: r.title, maxlength: '500' })),
      el('div', { class: 'field-row' },
        el('label', { class: 'field' }, $t('In'), el('select', { name: 'into' }, ...places.map((f) => choice(f, v.q.goesTo)), loose.length ? el('optgroup', { label: $t('Folders') }, ...loose.map((f) => choice(f, v.q.goesTo))) : null)),
        el('label', { class: 'field' }, $t('Assign to project'), el('select', { name: 'assignee' }, el('option', { value: '' }, $t('No one yet')), ...v.q.team.map((m) => el('option', { value: m.userId, selected: m.userId === r.who || null }, m.userId === state.me.userId ? $t('{name} (you)', { name: m.name }) : m.name)))))
    ],
    confirm: $t('Accept'),
    validate: (d) => (d.title.trim() ? null : $t('Enter a task name.'))
  })
  if (res) await act(v, 'acceptRequest', v.q.docId, r.id, { into: res.data.into, title: res.data.title, assignee: res.data.assignee || null })
}

async function setUp (v) {
  const { q } = v
  const kinds = el('textarea', { name: 'kinds', rows: String(Math.max(3, q.kinds.length + 1)), spellcheck: 'true' })
  kinds.value = q.kinds.map((k) => (k.hint ? `${k.name}: ${k.hint}` : k.name)).join('\n')
  const fields = fieldRows(q.fields, { required: true })
  const [places, loose] = [canHold(), folders()]
  const away = (id, known) => (id && !known.some((f) => f.docId === id) ? el('option', { value: id, selected: '' }, $t('A project you can’t see')) : null)
  const res = await dialog({
    title: $t('Set up requests'),
    wide: true,
    fields: [
      el('label', { class: 'field' }, $t('What people can request'), el('textarea', { name: 'about', rows: '2', placeholder: $t('Images, posters and copy. We review requests every morning.') }, q.about)),
      el('label', { class: 'field' }, $t('Request types, one per line. Add instructions after a colon.'), kinds),
      el('p', { class: 'field' }, $t('Additional questions')), ...fields.nodes,
      el('label', { class: 'field' }, $t('Accepted requests go to'), el('select', { name: 'goesTo' }, el('option', { value: '' }, $t('Choose each time')), away(q.goesTo, [...places, ...loose]), ...places.map((f) => choice(f, q.goesTo)), loose.length ? el('optgroup', { label: $t('Folders') }, ...loose.map((f) => choice(f, q.goesTo))) : null)),
      el('label', { class: 'check' }, el('input', { type: 'checkbox', name: 'auto', checked: q.auto || null }), $t('Accept every request automatically')),
      el('label', { class: 'field' }, $t('Create requests from files added to this folder'), el('select', { name: 'intake' }, el('option', { value: '' }, $t('No folder')), away(q.intake, loose), ...loose.map((f) => choice(f, q.intake)))),
      el('label', { class: 'check' }, el('input', { type: 'checkbox', name: 'open', checked: q.open || null }), $t('Accepting requests'))
    ],
    confirm: $t('Save'),
    validate: (d) => (!d.kinds.trim() ? $t('Enter at least one type.') : d.auto && !d.goesTo ? $t('To accept requests automatically, choose where they go.') : fields.problem())
  })
  if (!res) return
  const had = new Map(q.kinds.map((k) => [k.name, k.id]))
  const list = res.data.kinds.split('\n').map((l) => { const [name, ...hint] = l.split(':'); return { id: had.get(name.trim()), name: name.trim(), hint: hint.join(':').trim() } }).filter((k) => k.name)
  act(v, 'setUpQueue', q.docId, { about: res.data.about, open: res.data.open, goesTo: res.data.goesTo || null, intake: res.data.intake || null, auto: res.data.auto, kinds: list, fields: fields.read().map((f) => ({ ...f, type: FIELD_TYPES[f.type] ? f.type : 'text' })) })
}

// ---- a queue's own window -------------------------------------------------------------------

export function mountRequests (o, { initialContent = null } = {}) {
  const box = el('div', { class: 'queue-page' })
  $('#desk').replaceChildren(box)
  setToolbar([])
  const stop = requestsPanel(box, o.docId, { request: initialContent?.request || null })
  return { focus: () => {}, margin: false, noToolbar: true, noHistory: true, setEditable () {}, notes: () => [], exportFormats: {}, comments: false, destroy: stop }
}

// ---- every queue, in the Drive ----------------------------------------------------------------

export function drawRequests (list) {
  drawnPage(list, 'requests', async (page) => {
    const queues = await cp.work('queues')
    if (!queues.length) {
      page.replaceChildren(el('div', { class: 'empty' }, el('h2', {}, $t('No requests')), el('p', {}, $t('When a group accepts requests, you can send them here and follow their progress. To receive requests, add the Requests section to a project, or turn them on for a group in your organization.'))))
      return
    }
    const mine = queues.flatMap((q) => q.requests.filter((r) => r.mine).map((r) => ({ q, r }))).sort((a, b) => b.r.at - a.r.at)
    const handled = queues.filter((q) => q.handles)
    const row = (q, title, ...rest) => el('li', { class: 'project-link' }, svg(icons.inbox), el('button', { type: 'button', class: 'work-title', onclick: () => openFile(q.docId) }, title), ...rest)
    const section = (title, ...body) => el('section', { class: 'page-section' }, el('h2', {}, title), ...body)
    page.replaceChildren(...[
      handled.length ? section($t('Assigned to your groups'), el('ul', { class: 'project-links' }, ...handled.map((q) => { const n = q.requests.filter((r) => r.state === 'new').length; return row(q, q.title, el('span', { class: 'work-where' }, n ? $t('{n, plural, one {# request} other {# requests}} to review', { n }) : $t('No new requests'))) }))) : null,
      queues.some((q) => !q.handles) ? section($t('Send a request'), el('ul', { class: 'project-links' }, ...queues.filter((q) => !q.handles).map((q) => row(q, q.title, el('span', { class: 'work-where' }, q.open ? q.about.slice(0, 80) : $t('Not accepting requests')))))) : null,
      mine.length ? section($t('Your requests'), el('ul', { class: 'work-list' }, ...mine.map(({ q, r }) => el('li', { class: 'work-task' }, el('button', { type: 'button', class: 'work-open', onclick: () => openFile(q.docId, { request: r.id }) }, el('span', { class: 'work-title' }, r.title), el('span', { class: 'work-where' }, q.title)), chip(r.state, true), el('span', { class: 'work-due' }, ago(r.at)))))) : null
    ].filter(Boolean))
  })
}
