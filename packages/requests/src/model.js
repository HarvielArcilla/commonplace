// A queue: where people ask a group for work, on top of the file's Y.Doc.
// No DOM code, and no keys (read.js opens what's sealed).
//
//   ydoc.getMap('queue')     { about: text, open: bool, goesTo: the project
//                              or shared folder what's taken on goes to, or
//                              null; auto: bool, each is taken on by itself;
//                              intake: a shared folder, or null: each file
//                              put in it since `intakeSince` is a request }
//   ydoc.getMap('kinds')     id -> { name, hint, pos }
//   ydoc.getMap('fields')    what else to ask (@commonplace/tasks/fields)
//   ydoc.getMap('responses') what people sent, sealed to the queue's editors
//                            and to whoever sent it (core/answers.js):
//                            { v, box, mine }, never changed afterwards
//   ydoc.getMap('handled')   requestId -> { state, who, at, by, task:
//                              { doc, card } or null, passed: { queue, id,
//                              title } or null: the queue it was passed to }
//   ydoc.getMap('replies')   id -> { on: requestId, at, team, them }: a
//                            message from the group, sealed twice
//
// People who ask are respondents: they add requests and messages of their
// own, and read only those. The group (whoever can edit the queue) reads
// them all. Everyone with the queue can see that someone asked for
// something and how it stands, but not what it was.

export const QUEUE = 'queue'
export const KINDS = 'kinds'
export const HANDLED = 'handled'
export const REPLIES = 'replies'

// Where a request can be, and how it's put to whoever asked.
export const STATES = {
  new: { name: 'New', says: 'Sent' },
  waiting: { name: 'Waiting for them', says: 'They need something from you' },
  passed: { name: 'Passed on', says: 'Passed on' },
  accepted: { name: 'Accepted', says: 'Accepted' },
  doing: { name: 'In progress', says: 'In progress' },
  done: { name: 'Done', says: 'Done' },
  declined: { name: 'Not taken on', says: 'Not taken on' },
  withdrawn: { name: 'Withdrawn', says: 'You took it back' }
}
export const isOver = (state) => ['done', 'declined', 'withdrawn'].includes(state)

const text = (v, max) => String(v ?? '').trim().slice(0, max)
const newId = () => Math.random().toString(36).slice(2, 10)

export function initQueue (ydoc) {
  ydoc.transact(() => {
    ydoc.getMap(QUEUE).set('open', true)
    const kinds = [['Something new', 'What you need, and what it’s for'], ['Something’s wrong', 'What happened, and what you expected'], ['A question', '']]
    kinds.forEach(([name, hint], pos) => ydoc.getMap(KINDS).set(newId(), { name, hint, pos }))
  })
}

export function readQueue (ydoc) {
  const q = ydoc.getMap(QUEUE)
  return {
    about: text(q.get('about'), 2000),
    open: q.get('open') !== false,
    goesTo: /^[0-9a-f]{32}$/.test(q.get('goesTo') || '') ? q.get('goesTo') : null,
    auto: Boolean(q.get('auto')),
    intake: /^[0-9a-f]{32}$/.test(q.get('intake') || '') ? q.get('intake') : null,
    intakeSince: Number(q.get('intakeSince')) || 0,
    kinds: [...ydoc.getMap(KINDS)].filter(([, k]) => k && text(k.name, 60)).map(([id, k]) => ({ id, name: text(k.name, 60), hint: text(k.hint, 200), pos: Number(k.pos) || 0 })).sort((a, b) => a.pos - b.pos || (a.id < b.id ? -1 : 1))
  }
}

export function setQueue (ydoc, patch) {
  const q = ydoc.getMap(QUEUE)
  ydoc.transact(() => {
    if ('about' in patch) q.set('about', text(patch.about, 2000))
    if ('open' in patch) q.set('open', Boolean(patch.open))
    if ('goesTo' in patch) q.set('goesTo', patch.goesTo || null)
    if ('auto' in patch) q.set('auto', Boolean(patch.auto))
    if ('intake' in patch && (patch.intake || null) !== (q.get('intake') || null)) { q.set('intake', patch.intake || null); q.set('intakeSince', Date.now()) }
    // (All its kinds at once, in order: [{ id?, name, hint }].)
    if (patch.kinds) {
      const kinds = ydoc.getMap(KINDS)
      const keep = patch.kinds.map((k, pos) => ({ id: k.id || newId(), name: text(k.name, 60), hint: text(k.hint, 200), pos })).filter((k) => k.name).slice(0, 30)
      for (const id of [...kinds.keys()]) if (!keep.some((k) => k.id === id)) kinds.delete(id)
      for (const { id, ...k } of keep) if (JSON.stringify(kinds.get(id)) !== JSON.stringify(k)) kinds.set(id, k)
    }
  })
}

// A request as it's sent, checked: what's asked for here and nothing else.
export function cleanRequest (ydoc, fields, clean, { title, kind, details, need, answers = {} }) {
  const q = readQueue(ydoc)
  const r = { what: 'request', title: text(title, 300), kind: q.kinds.find((k) => k.id === kind)?.name || null, details: text(details, 20000), need: need || null, answers: [] }
  if (!r.title) throw new Error('Say in a few words what you need.')
  for (const f of fields) {
    const v = clean(f, answers[f.id])
    if (v == null && f.required) throw new Error(`“${f.name}” needs an answer.`)
    if (v != null) r.answers.push({ name: f.name, type: f.type, value: v })
  }
  return r
}

export const setHandled = (ydoc, id, value) => ydoc.getMap(HANDLED).set(id, value)
