// Automations: the page in Settings that lists them, and the window where
// one is put together as a sentence. What they do is ../src/automations.js.

import { opsFor, needsValue } from '@commonplace/tables/views'
import { $, el, svg, ago, toast, confirmAction, cleanError, plural } from './ui.js'
import { icons } from './icons.js'
import { cp, state, openFile } from './state.js'

const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']
const run = async (work) => { try { return await work() } catch (err) { toast(cleanError(err)); return null } }
const soonOf = (at) => new Date(at).toLocaleString(undefined, { weekday: 'long', day: 'numeric', month: 'long', hour: 'numeric', minute: '2-digit' })

// ---- the page in Settings -------------------------------------------------------------

export async function renderAutomations () {
  const box = $('#automations')
  const rules = await cp.automations('list')
  const open = new Set([...box.querySelectorAll('details[open]')].map((d) => d.dataset.id))
  box.replaceChildren(...rules.map((r) => row(r, open.has(r.id))),
    ...(rules.length ? [] : [el('p', { class: 'fineprint-plain' }, 'None yet. Some to start from:'), el('ul', { class: 'au-ideas' }, ...IDEAS.map((idea) => el('li', {}, el('button', { type: 'button', class: 'link-button', onclick: () => edit(idea.make()) }, idea.says))))]),
    el('button', { type: 'button', class: `btn${rules.length ? '' : ' btn-primary'}`, onclick: () => edit() }, 'New automation…'))
}

const IDEAS = [
  { says: 'When a record in a table changes to something, add a task', make: () => ({ when: { type: 'record', test: {} }, then: [{ do: 'task', title: '{{Name}}' }] }) },
  { says: 'When a form is answered, add it to a table', make: () => ({ when: { type: 'answer' }, then: [{ do: 'record' }] }) },
  { says: 'Every Friday, write how a project is going', make: () => ({ when: { type: 'time', every: 'week', on: 5, at: '16:00' }, then: [{ do: 'report' }] }) },
  { says: 'When a file is approved, say so in the folder’s chat', make: () => ({ when: { type: 'approved' }, then: [{ do: 'chat', text: '“{{File}}” is approved.' }] }) },
  { says: 'When a file is added to a folder, tell me', make: () => ({ when: { type: 'file' }, then: [{ do: 'tell', text: '{{Who}} added it' }] }) }
]

function row (r, open) {
  const last = r.log[0]
  return el('section', { class: `au-one${r.on ? '' : ' off'}` },
    el('header', {},
      el('label', { class: 'au-on', title: r.on ? 'Turn off' : 'Turn on' }, el('input', { type: 'checkbox', checked: r.on || null, 'aria-label': r.on ? 'On' : 'Off', onchange: (e) => run(() => cp.automations('turn', r.id, e.target.checked)) })),
      el('p', { class: 'au-says' }, r.says),
      el('button', { type: 'button', class: 'btn btn-quiet btn-small', onclick: () => edit(r) }, 'Change…'),
      el('button', { type: 'button', class: 'btn btn-quiet btn-small btn-danger', onclick: async () => { if (await confirmAction({ title: 'Delete this automation?', body: `${r.says}. What it’s already done stays.`, confirm: 'Delete' })) run(() => cp.automations('remove', r.id)) } }, 'Delete')),
    r.problem ? el('p', { class: 'au-problem' }, r.problem) : null,
    !r.problem ? el('p', { class: 'au-state' }, !r.on ? 'Off' : r.next ? `Next: ${soonOf(r.next)}` : last ? `Last ran ${ago(last.at)}` : 'Hasn’t had anything to do yet') : null,
    r.log.length ? el('details', { 'data-id': r.id, open: open || null }, el('summary', {}, 'What it’s done'), el('ul', { class: 'au-log' }, ...r.log.map((l) => el('li', { class: l.wrong ? 'wrong' : null }, l.there ? el('button', { type: 'button', class: 'link-button', onclick: () => openFile(l.docId) }, l.text) : el('span', {}, l.text), el('span', { class: 'au-when' }, ago(l.at)))))) : null)
}

// ---- putting one together --------------------------------------------------------------------

const pick = (label, options, value, set) => el('select', { class: 'tl-select', 'aria-label': label, onchange: (e) => set(e.target.value) }, ...options.map(([id, name]) => el('option', { value: id, selected: String(id) === String(value ?? '') || null }, name)))
const WHENS = [['record', 'a record in a table'], ['task', 'a task'], ['answer', 'a form is answered'], ['file', 'a file is added'], ['approved', 'a file is approved'], ['time', 'it’s time']]
const DOES = [['task', 'add a task'], ['record', 'add a record to a table'], ['set', 'set a column of it'], ['page', 'make a page'], ['report', 'write a project’s update'], ['chat', 'say in a folder’s chat'], ['tell', 'tell me']]

// start: an automation to change (with its id), or some of a new one.
export async function edit (start = {}) {
  const [choices, templates] = (await run(() => Promise.all([cp.automations('choices'), cp.listTemplates()]))) || []
  if (!choices) return
  const folders = state.folders.map((f) => [f.id, f.name])
  const pages = templates.filter((t) => ['markdown', 'paged'].includes(t.kind)).map((t) => [t.id, t.name])
  const when = structuredClone(start.when || { type: 'record', test: {} })
  const then = structuredClone(start.then || [{ do: 'task' }])
  let past = false

  const none = (what) => el('span', { class: 'au-none' }, `You have no ${what} yet.`)
  const tables = (edit) => choices.tables.filter((f) => !edit || f.edit).flatMap((f) => f.tables.map((t) => [`${f.docId} ${t.id}`, t.name === f.title || f.tables.length === 1 ? f.title : `${f.title}: ${t.name}`]))
  const tableAt = (x) => choices.tables.find((f) => f.docId === x.docId)?.tables.find((t) => t.id === x.tableId)
  const peopleAt = (docId) => [...choices.tables, ...choices.projects].find((f) => f.docId === docId)?.people || []
  // (Its first table, for a file chosen without one.)
  const first = (x, list) => { if (!list.some(([id]) => id === `${x.docId} ${x.tableId}`) && list[0]) [x.docId, x.tableId] = (list.find(([id]) => id.startsWith(`${x.docId} `)) || list[0])[0].split(' ') }
  const folderOf = (x, list = folders) => { if (!list.some(([id]) => id === x.folderId)) x.folderId = list[0]?.[0] || null }
  const text = (label, x, key, { wide = true, placeholder = '' } = {}) => el('input', { type: 'text', class: `tl-input${wide ? ' au-wide' : ''}`, 'aria-label': label, placeholder: placeholder || label, value: x[key] || '', spellcheck: 'true', onfocus: (e) => { typing = e.target }, oninput: (e) => { x[key] = e.target.value; look() } })
  let typing = null

  // The words that can be put in: what's being watched, by its columns.
  const names = () => [...(when.type === 'record' ? tableAt(when)?.fields.map((f) => f.name) || [] : when.type === 'task' ? ['Task', 'Notes', 'Due', 'List', 'Who'] : when.type === 'time' ? [] : when.type === 'answer' ? ['Who', 'Answered', ...(choices.forms.find((f) => f.docId === when.docId)?.questions || [])] : ['File', 'Who']), 'Date', 'Weekday']

  // ---- when
  const drawWhen = () => {
    const out = [pick('When', WHENS, when.type, (type) => { for (const k of Object.keys(when)) delete when[k]; Object.assign(when, { type }, type === 'time' ? { every: 'week', on: 1, at: '09:00' } : type === 'task' ? { is: 'done' } : type === 'record' ? { test: {} } : {}); for (let i = then.length; i--;) if (then[i].do === 'set' && type !== 'record') then.splice(i, 1); if (!then.length) then.push({ do: 'task' }); draw() })]
    if (when.type === 'record') {
      const all = tables()
      if (!all.length) return [...out, none('tables')]
      first(when, all)
      const fields = tableAt(when).fields
      out.push(el('span', {}, 'in'), pick('Table', all, `${when.docId} ${when.tableId}`, (v) => { [when.docId, when.tableId] = v.split(' '); when.test &&= {}; draw() }))
      const on = when.test && (fields.find((f) => f.id === when.test.field) || fields.find((f) => f.type === 'choice') || fields[0])
      if (on && !when.test.field) when.test = { field: on.id, op: opsFor(on)[0][0], value: '' }
      out.push(pick('What about it', [['', 'is added'], ...fields.map((f) => [f.id, `has ${f.name}`])], on?.id || '', (id) => { const f = fields.find((x) => x.id === id); when.test = f ? { field: f.id, op: opsFor(f)[0][0], value: '' } : null; draw() }))
      if (on) {
        out.push(pick('Test', opsFor(on), when.test.op, (op) => { when.test.op = op; draw() }))
        if (needsValue(on, when.test.op)) {
          const set = (v) => { when.test.value = v; look() }
          const day = ['date', 'created', 'edited'].includes(on.type) && !['within', 'past'].includes(when.test.op)
          out.push(on.options ? pick('Value', [['', '…'], ...on.options.map((o) => [o.id, o.name])], when.test.value, set)
            : on.type === 'person' ? pick('Value', [['', '…'], ...peopleAt(when.docId).map((p) => [p.id, p.name])], when.test.value, set)
              : day ? pick('Day', [['', '…'], ['today', 'today'], ...(when.test.value && when.test.value !== 'today' ? [[when.test.value, when.test.value]] : [])], when.test.value, set)
                : el('input', { type: 'text', class: 'tl-input', 'aria-label': 'Value', value: when.test.value || '', oninput: (e) => set(e.target.value) }))
        }
      }
    } else if (when.type === 'task') {
      const places = [['', 'my inbox'], ...choices.projects.map((p) => [p.docId, p.title])]
      if (when.docId === undefined) when.docId = choices.projects[0]?.docId || null
      const lists = choices.projects.find((p) => p.docId === when.docId)?.lists || []
      out.push(el('span', {}, 'in'), pick('Project', places, when.docId || '', (id) => { when.docId = id || null; when.is = 'done'; draw() }), pick('What about it', [['done', 'is done'], ['new', 'is added'], ...lists.map((l) => [l.id, `is in ${l.name}`])], when.is, (is) => { when.is = is; look() }))
    } else if (when.type === 'answer') {
      if (!choices.forms.length) return [...out, none('forms')]
      if (!choices.forms.some((f) => f.docId === when.docId)) when.docId = choices.forms[0].docId
      out.push(el('span', {}, ':'), pick('Form', choices.forms.map((f) => [f.docId, f.title]), when.docId, (id) => { when.docId = id; draw() }))
    } else if (when.type === 'time') {
      out.push(pick('How often', [['day', 'every day'], ['weekday', 'every weekday'], ['week', 'every week'], ['month', 'every month']], when.every, (every) => { Object.assign(when, { every, on: 1 }); draw() }))
      if (when.every === 'week') out.push(el('span', {}, 'on'), pick('Day', DAYS.map((d, i) => [i, d]), when.on, (d) => { when.on = Number(d); look() }))
      if (when.every === 'month') out.push(el('span', {}, 'on day'), pick('Day of the month', Array.from({ length: 28 }, (_, i) => [i + 1, i + 1]), when.on, (d) => { when.on = Number(d); look() }))
      out.push(el('span', {}, 'at'), el('input', { type: 'time', class: 'tl-input', 'aria-label': 'Time', value: when.at, oninput: (e) => { when.at = e.target.value; look() } }))
    } else {
      // (An approval can be watched on one file, from its own menu.)
      if (when.docId) out.push(el('em', {}, state.files.find((f) => f.docId === when.docId)?.title || 'a file'))
      else if (!folders.length) return [...out, none('folders')]
      else { folderOf(when); out.push(el('span', {}, when.type === 'file' ? 'to' : 'in'), pick('Folder', folders, when.folderId, (id) => { when.folderId = id; look() })) }
    }
    return out
  }

  // ---- then
  const drawDo = (a, i) => {
    const out = [pick('Do', DOES.filter(([id]) => id !== 'set' || when.type === 'record'), a.do, (what) => { then[i] = { do: what }; draw() })]
    const more = []
    if (a.do === 'task') {
      const places = choices.projects.filter((p) => p.edit)
      if (a.docId === undefined) a.docId = places[0]?.docId || null
      const at = places.find((p) => p.docId === a.docId)
      out.push(el('span', {}, 'to'), pick('Project', [['', 'my inbox'], ...places.map((p) => [p.docId, p.title])], a.docId || '', (id) => { Object.assign(a, { docId: id || null, list: null, assignee: null }); draw() }))
      if (at) out.push(el('span', {}, 'in'), pick('List', at.lists.map((l) => [l.id, l.name]), a.list || at.lists[0]?.id, (id) => { a.list = id; look() }))
      more.push(text('What’s to be done', a, 'title'))
      more.push(el('div', { class: 'au-line' }, ...(at ? [el('span', {}, 'for'), pick('Who', [['', 'nobody yet'], ...at.people.map((p) => [p.id, p.name])], a.assignee, (id) => { a.assignee = id || null; look() })] : []), el('span', {}, 'due in'), el('input', { type: 'number', min: '0', max: '3650', class: 'tl-input au-days', 'aria-label': 'Days until it’s due', placeholder: '–', value: a.dueIn ?? '', oninput: (e) => { a.dueIn = e.target.value; look() } }), el('span', {}, 'days')))
    } else if (a.do === 'record') {
      const all = tables(true)
      if (!all.length) return [el('div', { class: 'au-line' }, ...out, none('tables you can change'))]
      first(a, all)
      a.values ||= {}
      out.push(pick('Table', all, `${a.docId} ${a.tableId}`, (v) => { [a.docId, a.tableId] = v.split(' '); a.values = {}; draw() }))
      more.push(el('div', { class: 'au-values' }, ...tableAt(a).fields.filter((f) => f.set).flatMap((f) => [el('span', {}, f.name), text(f.name, a.values, f.id, { placeholder: 'Leave empty' })])))
    } else if (a.do === 'set') {
      const fields = (tableAt(when)?.fields || []).filter((f) => f.set)
      a.field = fields.some((f) => f.id === a.field) ? a.field : fields.at(-1)?.id
      const f = fields.find((x) => x.id === a.field)
      out.push(pick('Column', fields.map((x) => [x.id, x.name]), a.field, (id) => { Object.assign(a, { field: id, value: '' }); draw() }), el('span', {}, 'to'),
        f?.options ? pick('Value', [['', 'nothing'], ...f.options.map((o) => [o.name, o.name])], a.value, (v) => { a.value = v; look() }) : text('Value', a, 'value', { wide: false }))
    } else if (a.do === 'page') {
      if (a.folderId === undefined) a.folderId = when.folderId || folders[0]?.[0] || null
      out.push(el('span', {}, 'from'), pick('Template', [['', 'an empty page'], ...pages], a.template, (id) => { a.template = id || null; look() }), el('span', {}, 'in'), pick('Folder', [['', 'My Drive'], ...folders], a.folderId || '', (id) => { a.folderId = id || null; look() }))
      more.push(text('Its name', a, 'title'))
    } else if (a.do === 'report') {
      const places = choices.projects.filter((p) => p.edit)
      if (!places.length) return [el('div', { class: 'au-line' }, ...out, none('projects'))]
      if (!places.some((p) => p.docId === a.docId)) a.docId = places[0].docId
      out.push(el('span', {}, 'for'), pick('Project', places.map((p) => [p.docId, p.title]), a.docId, (id) => { a.docId = id; look() }))
    } else if (a.do === 'chat') {
      const shared = state.folders.filter((f) => f.shared).map((f) => [f.id, f.name])
      if (!shared.length) return [el('div', { class: 'au-line' }, ...out, none('shared folders'))]
      a.folderId ||= when.folderId
      folderOf(a, shared)
      out.push(pick('Folder', shared, a.folderId, (id) => { a.folderId = id; look() }))
      more.push(text('What to say', a, 'text'))
    } else more.push(text('What to tell you', a, 'text'))
    if (then.length > 1) out.push(el('span', { class: 'spacer' }), el('button', { type: 'button', class: 'btn btn-quiet btn-icon', 'aria-label': 'Take this out', title: 'Take this out', onclick: () => { then.splice(i, 1); draw() } }, svg(icons.trash)))
    return [el('div', { class: 'au-line' }, ...out), ...more]
  }

  const whenBox = el('div', { class: 'au-line' })
  const thenBox = el('div', { class: 'au-thens' })
  const words = el('div', { class: 'au-words' })
  const shown = el('div', { class: 'au-shown', role: 'status' })
  const error = el('p', { class: 'error', role: 'alert' })
  const draw = () => {
    typing = null
    whenBox.replaceChildren(...drawWhen())
    thenBox.replaceChildren(...then.map((a, i) => el('div', { class: 'au-do' }, ...drawDo(a, i))), then.length < 5 ? el('button', { type: 'button', class: 'btn btn-quiet btn-small', onclick: () => { then.push({ do: 'tell' }); draw() } }, 'And then…') : '')
    // (Mousedown, so the box being typed in keeps its place.)
    words.replaceChildren(el('span', {}, 'Put in'), ...names().map((n) => el('button', { type: 'button', class: 'au-word', onmousedown: (e) => { e.preventDefault(); const box = typing?.isConnected ? typing : thenBox.querySelector('input[type=text]'); if (!box) return; box.focus(); box.setRangeText(`{{${n}}}`, box.selectionStart, box.selectionEnd, 'end'); box.dispatchEvent(new Event('input')) } }, n)))
    look()
  }

  // What it would do, as it's put together.
  let wait = 0
  const look = () => {
    error.textContent = ''
    clearTimeout(wait)
    wait = setTimeout(async () => {
      const p = await cp.automations('preview', { when, then }).catch(() => null)
      if (!p) { shown.replaceChildren(); return } // (not finished yet)
      const changed = !start.id || JSON.stringify(when) !== JSON.stringify(start.when)
      shown.replaceChildren(
        p.next ? el('p', {}, `First on ${soonOf(p.next)}.`) : '',
        p.n && changed ? el('p', {}, `${plural(p.n, { record: 'record', task: 'task', answer: 'answer' }[when.type] || 'file')} already ${p.n === 1 ? 'matches' : 'match'}, and ${p.n === 1 ? 'is' : 'are'} left alone.`, ' ', el('label', {}, el('input', { type: 'checkbox', checked: past || null, onchange: (e) => { past = e.target.checked } }), p.n === 1 ? ' Do it for that too' : ' Do it for those too')) : '',
        p.example && (p.n || p.next) ? el('p', { class: 'au-example' }, p.n ? 'For the first, it would: ' : 'It would: ', p.example.map((s) => s[0].toLowerCase() + s.slice(1)).join('; ')) : '')
    }, 250)
  }

  const d = el('dialog', { class: 'dialog dialog-wide au-edit' }, el('form', { method: 'dialog', novalidate: true, onsubmit: async (e) => {
    e.preventDefault()
    try { await cp.automations('save', { id: start.id || null, when, then, past }); d.close(); toast(start.id ? 'Changed' : 'It’s on. You’ll find it in Settings, under Automations.') } catch (err) { error.textContent = cleanError(err) }
  } },
  el('h2', {}, start.id ? 'Change this automation' : 'New automation'),
  el('h3', {}, 'When'), whenBox, el('h3', {}, 'Then'), thenBox, words, shown,
  el('p', { class: 'fineprint-plain' }, 'It runs on this computer, in your name, while commonplace is open. What it missed while closed, it does when you’re back.'),
  error,
  el('div', { class: 'dialog-actions' }, el('span', { class: 'spacer' }), el('button', { type: 'button', class: 'btn btn-quiet', onclick: () => d.close() }, 'Cancel'), el('button', { type: 'submit', class: 'btn btn-primary' }, start.id ? 'Save' : 'Turn it on'))))
  d.addEventListener('close', () => { clearTimeout(wait); d.remove() })
  draw()
  document.body.append(d)
  d.showModal()
}

// ---- from a file's or a folder's menu ----------------------------------------------------------

// when: what the menu's thing can set off.
const FROM = { table: (f) => ({ type: 'record', docId: f.docId, tableId: null, test: {} }), form: (f) => ({ type: 'answer', docId: f.docId }), project: (f) => ({ type: 'task', docId: f.docId, is: 'done' }), folder: (f) => ({ type: 'file', folderId: f.id }), other: (f) => ({ type: 'approved', docId: f.docId }) }
export const automateEntry = (kind, f) => ({ label: 'Automate…', icon: icons.clock, onSelect: () => edit({ when: (FROM[kind] || FROM.other)(f) }) })

export function initAutomations () {
  cp.onAutomationsChanged(() => { if ($('#profile-dialog').open && !document.querySelector('.au-edit')) renderAutomations().catch(() => {}) })
  cp.onAutomationsOpen(() => window.dispatchEvent(new CustomEvent('commonplace:settings', { detail: { page: 'automations' } })))
}
