// Requests: asking a group for work, and handling what's asked. The same
// view is a queue's own window, and a project's Requests room. What people
// asked is sealed, so all of it is read and written by the background
// process (drive/parts/requests.js); nothing here edits the file itself.

import { STATES, isOver } from '@commonplace/requests/model'
import { FIELD_TYPES } from '@commonplace/tasks/fields'
import { $, el, svg, ago, plural, dialog, openMenu, toast, cleanError, confirmAction } from './ui.js'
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
  if (!q) { box.replaceChildren(el('p', { class: 'page-hint' }, 'This queue isn’t here yet. It arrives when someone who has it is online.')); return }
  const open = q.requests.find((r) => r.id === v.open)
  const head = el('header', { class: 'queue-head' },
    el('p', { class: 'queue-about' }, q.about || (q.handles ? 'Say what people can ask for here, under Set up.' : 'Ask here for what you need. Only the people who handle it see what you write.')),
    q.asks ? el('button', { type: 'button', class: `btn${q.handles ? '' : ' btn-primary'}`, disabled: q.open ? null : '', onclick: () => { v.asking = true; v.open = null; draw(v) } }, 'Ask for something') : null,
    q.handles && !q.org ? el('button', { type: 'button', class: 'btn btn-primary', onclick: () => shareDialog(q.docId) }, 'Who can ask…') : null,
    q.handles ? el('button', { type: 'button', class: 'btn btn-quiet', onclick: () => setUp(v) }, 'Set up…') : null)
  const groups = q.handles
    ? [['To look at', (r) => r.state === 'new'], ['Waiting for an answer', (r) => r.state === 'waiting'], ['Taken on', (r) => ['accepted', 'doing', 'passed'].includes(r.state)], ['Over', (r) => isOver(r.state)]]
    : [['Going', (r) => !isOver(r.state)], ['Over', (r) => isOver(r.state)]]
  const row = (r) => el('li', {}, el('button', { type: 'button', class: 'request-row', 'aria-current': r === open ? 'true' : null, onclick: () => { v.open = r.id; v.asking = false; draw(v) } },
    el('span', { class: 'request-title' }, r.title),
    chip(r.state, r.mine && !q.handles),
    el('span', { class: 'request-by' }, [q.handles ? r.name : null, q.handles && r.through ? `through ${r.through}` : null, r.kind, r.need ? `by ${dayName(r.need)}` : null, ago(r.at)].filter(Boolean).join(', '))))
  const lists = groups.map(([name, has]) => [name, q.requests.filter(has)]).filter(([, rs]) => rs.length)
  box.replaceChildren(el('div', { class: 'queue' }, head,
    q.open ? '' : el('p', { class: 'project-apart' }, 'It isn’t taking requests at the moment.'),
    el('div', { class: `queue-body${open || v.asking ? ' split' : ''}` },
      el('div', { class: 'queue-list' }, ...(lists.length
        ? lists.map(([name, rs]) => el('section', {}, el('h3', {}, name, el('span', { class: 'page-count' }, ` ${rs.length}`)), el('ul', {}, ...rs.map(row))))
        : [el('p', { class: 'page-hint' }, q.handles ? 'Nobody has asked for anything yet. Share it with the people who may.' : 'You haven’t asked for anything here yet.')])),
      v.asking ? askForm(v) : open ? detail(v, open) : null)))
}

// ---- asking ------------------------------------------------------------------------

function askForm (v) {
  const { q } = v
  const kind = el('select', { name: 'kind' }, ...q.kinds.map((k) => el('option', { value: k.id }, k.name)))
  const details = el('textarea', { name: 'details', rows: '6', maxlength: '20000' })
  const hint = () => { details.placeholder = q.kinds.find((k) => k.id === kind.value)?.hint || 'What it’s for, and anything that helps' }
  kind.addEventListener('change', hint)
  hint()
  const answer = (f) => {
    if (f.type === 'check') return el('label', { class: 'check' }, el('input', { type: 'checkbox', name: f.id }), f.name)
    const input = f.type === 'choice' ? el('select', { name: f.id }, el('option', { value: '' }, '–'), ...f.options.map((o) => el('option', { value: o }, o))) : el('input', { name: f.id, type: { number: 'number', date: 'date' }[f.type] || 'text', step: f.type === 'number' ? 'any' : null, placeholder: f.type === 'link' ? 'https://' : null })
    return el('label', { class: 'field' }, `${f.name}${f.required ? '' : ' (if you like)'}`, input)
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
        toast('Sent. You’ll hear here how it goes.')
        await v.refresh()
      } catch (err) { form.querySelector('.error').textContent = cleanError(err) }
    }
  },
  el('h3', {}, 'Ask for something'),
  q.kinds.length > 1 ? el('label', { class: 'field' }, 'What kind of thing is it?', kind) : null,
  el('label', { class: 'field' }, 'In a few words', el('input', { name: 'title', maxlength: '300', autocomplete: 'off' })),
  el('label', { class: 'field' }, 'Details', details),
  ...q.fields.map(answer),
  el('label', { class: 'field' }, 'Needed by (if there’s a day)', el('input', { type: 'date', name: 'need', min: day() })),
  el('p', { class: 'error', role: 'alert' }),
  el('div', { class: 'request-actions' }, el('button', { type: 'submit', class: 'btn btn-primary' }, 'Send'), el('button', { type: 'button', class: 'btn btn-quiet', onclick: () => { v.asking = false; draw(v) } }, 'Cancel')))
  requestAnimationFrame(() => form.elements.title.focus())
  return form
}

// ---- one request ------------------------------------------------------------------------

function detail (v, r) {
  const { q } = v
  const theirs = q.handles
  const reply = el('textarea', { rows: '3', placeholder: theirs ? `Write to ${r.mine ? 'them' : r.name}` : 'Add something, or answer', 'aria-label': 'Message' })
  const say = async (needsAnswer = false) => { const text = reply.value.trim(); if (!text) return; reply.blur(); await act(v, 'sayOn', q.docId, r.id, text, { needsAnswer }) }
  const going = !isOver(r.state)
  return el('article', { class: 'request-panel' },
    el('header', {}, el('h3', {}, r.title), chip(r.state, !theirs), el('button', { type: 'button', class: 'btn btn-quiet btn-icon', 'aria-label': 'Close', onclick: () => { v.open = null; draw(v) } }, '×')),
    el('p', { class: 'request-by' }, [theirs ? `From ${r.mine && !r.through ? 'you' : r.name}${r.through ? ` through ${r.through}` : ''}` : null, r.kind, new Date(r.at).toLocaleDateString(undefined, { month: 'long', day: 'numeric' }), r.need ? `needed by ${dayName(r.need)}` : null, r.whoName ? `with ${r.whoName}` : null].filter(Boolean).join(', ')),
    r.details ? el('p', { class: 'request-details' }, r.details) : null,
    r.answers.length ? el('dl', { class: 'request-answers' }, ...r.answers.flatMap((a) => [el('dt', {}, a.name), el('dd', {}, a.type === 'link' ? el('a', { href: a.value, target: '_blank', rel: 'noreferrer' }, a.value) : a.type === 'date' ? dayName(a.value) : a.value === true ? 'Yes' : String(a.value))])) : null,
    r.file && state.files.some((f) => f.docId === r.file) ? el('p', { class: 'request-task' }, svg(icons.file), el('button', { type: 'button', class: 'link-button', onclick: () => openFile(r.file) }, state.files.find((f) => f.docId === r.file).title || 'The file')) : null,
    theirs && r.passed ? el('p', { class: 'request-task' }, svg(icons.inbox), `Passed on to ${r.passed.title || 'another group'}. What they say comes back here.`) : null,
    theirs && r.task && !r.task.away ? el('p', { class: 'request-task' }, svg(icons.work), el('button', { type: 'button', class: 'link-button', onclick: () => (r.task.file && state.folders.some((f) => f.id === r.task.doc) ? openFile(r.task.card) : openFile(r.task.doc, { card: r.task.card })) }, `${r.task.key ? `${r.task.key} ` : ''}${r.task.title}`), ` in ${r.task.where}`) : null,
    r.messages.length ? el('ol', { class: 'request-messages' }, ...r.messages.map((m) => el('li', { class: m.team ? 'team' : null }, el('p', { class: 'request-by' }, `${m.by === state.me.userId ? 'You' : m.name}, ${ago(m.at)}`), el('p', {}, m.text)))) : null,
    r.state === 'withdrawn' ? null : reply,
    el('div', { class: 'request-actions' },
      theirs && going && !r.passed && !(r.task && !r.task.away) ? el('button', { type: 'button', class: 'btn btn-primary', onclick: () => accept(v, r) }, 'Take it on…') : null,
      r.state === 'withdrawn' ? null : el('button', { type: 'button', class: 'btn', onclick: () => say() }, 'Send'),
      theirs && going && !r.task && !r.passed && !r.mine ? el('button', { type: 'button', class: 'btn btn-quiet', title: 'It waits until they answer', onclick: () => (reply.value.trim() ? say(true) : reply.focus()) }, 'Ask them') : null,
      el('span', { class: 'spacer' }),
      theirs ? el('button', { type: 'button', class: 'btn btn-quiet btn-icon', 'aria-label': 'More', onclick: (e) => moreMenu(v, e.currentTarget, r) }, svg(icons.more)) : r.mine && going ? el('button', { type: 'button', class: 'btn btn-quiet', onclick: async () => { if (await confirmAction({ title: 'Take this back?', body: 'The group sees that you don’t need it any more.', confirm: 'Take it back' })) act(v, 'takeBack', q.docId, r.id) } }, 'Take it back…') : null))
}

function moreMenu (v, anchor, r) {
  const others = isOver(r.state) || r.passed || r.task ? [] : state.files.filter((f) => f.kind === 'requests' && !f.trashedAt && f.docId !== v.q.docId)
  const set = (patch) => act(v, 'handleRequest', v.q.docId, r.id, patch)
  openMenu(anchor, [
    { heading: 'Who’s looking at it' },
    ...v.q.team.map((m) => ({ label: m.userId === state.me.userId ? `${m.name} (you)` : m.name, checked: m.userId === r.who, onSelect: () => set({ who: m.userId === r.who ? null : m.userId }) })),
    { sep: true },
    r.state === 'new' && !r.task ? { label: 'Start on it here', hint: 'Without making it a task', onSelect: () => set({ state: 'doing', who: r.who || state.me.userId }) } : null,
    others.length ? { label: 'Pass it on…', hint: 'To another group you can ask', onSelect: () => passOn(v, r, others) } : null,
    r.passed ? null : isOver(r.state) ? { label: 'Open it again', disabled: r.state === 'withdrawn', onSelect: () => set({ state: r.task ? 'accepted' : 'new' }) } : { label: 'It’s done', hint: 'Without making it a task', disabled: Boolean(r.task), onSelect: () => set({ state: 'done' }) },
    isOver(r.state) || r.passed ? null : { label: 'Don’t take it on…', danger: true, onSelect: () => decline(v, r) }
  ].filter(Boolean), { align: 'end', label: 'Request' })
}

async function passOn (v, r, others) {
  const res = await dialog({
    title: 'Pass it on',
    body: `You ask there for ${r.mine ? 'them' : r.name}, with everything written so far. What that group says comes back here while your computer’s on.`,
    fields: [el('label', { class: 'field' }, 'To', el('select', { name: 'to' }, ...others.map((f) => el('option', { value: f.docId }, f.title || 'Requests'))))],
    confirm: 'Pass it on'
  })
  if (res) await act(v, 'passOn', v.q.docId, r.id, res.data.to)
}

async function decline (v, r) {
  const res = await dialog({ title: 'Don’t take this on?', fields: [el('label', { class: 'field' }, `Tell ${r.mine ? 'them' : r.name} why`, el('textarea', { name: 'why', rows: '3' }))], confirm: 'Don’t take it on' })
  if (!res) return
  if (res.data.why.trim()) await act(v, 'sayOn', v.q.docId, r.id, res.data.why, {})
  await act(v, 'handleRequest', v.q.docId, r.id, { state: 'declined' })
}

const EDITS = ['owner', 'coowner', 'manager', 'editor']
// The shared folders I can add to that aren't projects.
const folders = () => state.folders.filter((f) => f.shared && !f.project && EDITS.includes(f.role)).map((f) => ({ docId: f.id, title: f.name }))
const choice = (f, chosen) => el('option', { value: f.docId, selected: f.docId === chosen || null }, f.title || 'Untitled')
// Where what's taken on can go.
const canHold = () => state.files.filter((f) => ['project', 'tasks'].includes(f.kind) && !f.trashedAt && EDITS.includes(f.role)).sort((a, b) => (a.kind === 'project' ? 0 : 1) - (b.kind === 'project' ? 0 : 1) || a.title.localeCompare(b.title))

async function accept (v, r) {
  const [places, loose] = [canHold(), folders()]
  if (!places.length && !loose.length) { toast('Start a project first: what you take on becomes a task in it.'); return }
  const res = await dialog({
    title: 'Take it on',
    body: `It becomes a task, and ${r.mine ? 'whoever asked' : r.name} sees how it’s going without seeing the project.`,
    fields: [
      el('label', { class: 'field' }, 'Task', el('input', { name: 'title', value: r.title, maxlength: '500' })),
      el('div', { class: 'field-row' },
        el('label', { class: 'field' }, 'In', el('select', { name: 'into' }, ...places.map((f) => choice(f, v.q.goesTo)), loose.length ? el('optgroup', { label: 'Folders' }, ...loose.map((f) => choice(f, v.q.goesTo))) : null)),
        el('label', { class: 'field' }, 'For', el('select', { name: 'assignee' }, el('option', { value: '' }, 'Nobody yet'), ...v.q.team.map((m) => el('option', { value: m.userId, selected: m.userId === r.who || null }, m.userId === state.me.userId ? `${m.name} (you)` : m.name)))))
    ],
    confirm: 'Take it on',
    validate: (d) => (d.title.trim() ? null : 'Give the task a name.')
  })
  if (res) await act(v, 'acceptRequest', v.q.docId, r.id, { into: res.data.into, title: res.data.title, assignee: res.data.assignee || null })
}

async function setUp (v) {
  const { q } = v
  const kinds = el('textarea', { name: 'kinds', rows: String(Math.max(3, q.kinds.length + 1)), spellcheck: 'true' })
  kinds.value = q.kinds.map((k) => (k.hint ? `${k.name}: ${k.hint}` : k.name)).join('\n')
  const fields = fieldRows(q.fields, { required: true })
  const [places, loose] = [canHold(), folders()]
  const away = (id, known) => (id && !known.some((f) => f.docId === id) ? el('option', { value: id, selected: '' }, 'Somewhere you can’t see') : null)
  const res = await dialog({
    title: 'Set up requests',
    wide: true,
    fields: [
      el('label', { class: 'field' }, 'What people can ask for', el('textarea', { name: 'about', rows: '2', placeholder: 'Pictures, posters and words. We look every morning.' }, q.about)),
      el('label', { class: 'field' }, 'Kinds of request, one on each line. After a colon, what to write about it.', kinds),
      el('p', { class: 'field' }, 'Anything else to ask'), ...fields.nodes,
      el('label', { class: 'field' }, 'What you take on goes to', el('select', { name: 'goesTo' }, el('option', { value: '' }, 'Wherever you choose each time'), away(q.goesTo, [...places, ...loose]), ...places.map((f) => choice(f, q.goesTo)), loose.length ? el('optgroup', { label: 'Folders' }, ...loose.map((f) => choice(f, q.goesTo))) : null)),
      el('label', { class: 'check' }, el('input', { type: 'checkbox', name: 'auto', checked: q.auto || null }), 'Take on every request by itself'),
      el('label', { class: 'field' }, 'Files put in this folder become requests', el('select', { name: 'intake' }, el('option', { value: '' }, 'No folder'), away(q.intake, loose), ...loose.map((f) => choice(f, q.intake)))),
      el('label', { class: 'check' }, el('input', { type: 'checkbox', name: 'open', checked: q.open || null }), 'Taking requests')
    ],
    confirm: 'Save',
    validate: (d) => (!d.kinds.trim() ? 'Write at least one kind.' : d.auto && !d.goesTo ? 'Choose where what you take on goes, to have it happen by itself.' : fields.problem())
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
      page.replaceChildren(el('div', { class: 'empty' }, el('h2', {}, 'No requests'), el('p', {}, 'When a group takes requests, ask it here and see how it’s going. To take them yourself, add a Requests room to a project, or turn them on for a group in your organization.')))
      return
    }
    const mine = queues.flatMap((q) => q.requests.filter((r) => r.mine).map((r) => ({ q, r }))).sort((a, b) => b.r.at - a.r.at)
    const handled = queues.filter((q) => q.handles)
    const row = (q, title, ...rest) => el('li', { class: 'project-link' }, svg(icons.inbox), el('button', { type: 'button', class: 'work-title', onclick: () => openFile(q.docId) }, title), ...rest)
    const section = (title, ...body) => el('section', { class: 'page-section' }, el('h2', {}, title), ...body)
    page.replaceChildren(...[
      handled.length ? section('For you to handle', el('ul', { class: 'project-links' }, ...handled.map((q) => { const n = q.requests.filter((r) => r.state === 'new').length; return row(q, q.title, el('span', { class: 'work-where' }, n ? `${plural(n, 'request')} to look at` : 'Nothing new')) }))) : null,
      queues.some((q) => !q.handles) ? section('Ask a group', el('ul', { class: 'project-links' }, ...queues.filter((q) => !q.handles).map((q) => row(q, q.title, el('span', { class: 'work-where' }, q.open ? q.about.slice(0, 80) : 'Not taking requests now'))))) : null,
      mine.length ? section('What you’ve asked for', el('ul', { class: 'work-list' }, ...mine.map(({ q, r }) => el('li', { class: 'work-task' }, el('button', { type: 'button', class: 'work-open', onclick: () => openFile(q.docId, { request: r.id }) }, el('span', { class: 'work-title' }, r.title), el('span', { class: 'work-where' }, q.title)), chip(r.state, true), el('span', { class: 'work-due' }, ago(r.at)))))) : null
    ].filter(Boolean))
  })
}
