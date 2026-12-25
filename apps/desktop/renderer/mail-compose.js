// Writing a message in a shared mailbox: who it's to, its words (typed
// together, live), what goes with it, and sending it.

import { attach, detach, dropDraft, filesOf, DRAFT, FAILED, GOING, notReady, peopleIn, readDraft, setDraft, typedAs, UNSURE, WAITING, wordsFor } from '@commonplace/mail/drafts'
import { bindText } from './bind-text.js'
import { contacts, pickContact } from './people.js'
import { cleanError, confirmAction, el, toast } from './ui.js'
import { cp } from './state.js'

const size = (n) => (n < 1024 ** 2 ? `${Math.max(1, Math.round(n / 1024))} KB` : `${(n / 1024 ** 2).toFixed(1)} MB`)

// The computers that can send, as the mailbox tells it.
export const keepers = (ydoc) => [...ydoc.getMap('account').entries()].filter(([k, v]) => k.startsWith('keeper:') && v?.name).map(([k, v]) => ({ id: k.slice(7), ...v }))

// compose({ v, id, done }) -> { element, redraw, destroy }. id: the draft's.
// v: the mailbox's view (mail-view.js).
export function compose ({ v, id, done }) {
  const { ydoc } = v
  const words = wordsFor(ydoc, id)
  const people = el('datalist', { id: `mail-people-${id}` })
  contacts().then((all) => people.replaceChildren(...all.flatMap((c) => c.emails.map((address) => el('option', { value: typedAs([{ name: c.name, address }]) })))))
  const line = (field, label, more = {}) => {
    const box = el('input', { type: 'text', 'aria-label': label, autocomplete: 'off', spellcheck: field === 'subject' ? 'true' : 'false', ...more })
    box.addEventListener('input', () => setDraft(ydoc, id, { [field]: box.value }))
    // (Off it, what isn't an address says so.)
    if (field !== 'subject') box.addEventListener('blur', () => { const { wrong } = peopleIn(box.value); box.setAttribute('aria-invalid', String(wrong.length > 0)); box.title = wrong.length ? `“${wrong[0]}” isn’t an email address.` : '' })
    return box
  }
  const boxes = { to: line('to', 'To', { list: people.id }), cc: line('cc', 'Cc', { list: people.id }), bcc: line('bcc', 'Bcc', { list: people.id }), subject: line('subject', 'Subject') }
  const row = (field, label, ...more) => el('div', { class: 'mail-line', 'data-line': field }, el('label', {}, label), boxes[field], ...more)
  const copies = el('button', { type: 'button', class: 'btn btn-quiet btn-small', onclick: () => { showCopies = true; redraw(); boxes.cc.focus() } }, 'Cc, Bcc')
  const from = el('button', { type: 'button', class: 'btn btn-quiet btn-small', onclick: async () => {
    const c = await pickContact({ title: 'Send to', confirm: 'Add' })
    if (!c) return
    setDraft(ydoc, id, { to: [boxes.to.value.trim().replace(/[,;]$/, ''), typedAs([{ name: c.name, address: c.email }])].filter(Boolean).join(', ') })
    redraw()
  } }, 'Contacts')
  const text = el('textarea', { class: 'mail-write', 'aria-label': 'Message', placeholder: 'Write your message', rows: '10' })
  const grow = () => { text.style.height = 'auto'; text.style.height = `${text.scrollHeight + 4}px` }
  const unbind = words ? bindText(text, words, { oninput: grow }) : () => {}
  const quote = el('details', { class: 'mail-quote' }, el('summary', {}, 'What you’re answering goes under it'), el('pre', {}))
  const files = el('ul', { class: 'mail-files', 'aria-label': 'Attachments' })
  const says = el('p', { class: 'mail-note', role: 'status' })
  const actions = el('div', { class: 'mail-send' })
  const picker = el('input', { type: 'file', multiple: true, hidden: true, onchange: async () => { await take(picker.files); picker.value = '' } })
  const element = el('section', { class: 'mail-compose', 'aria-label': 'Message you’re writing' }, people, picker,
    row('to', 'To', from, copies), row('cc', 'Cc'), row('bcc', 'Bcc'), row('subject', 'Subject'), text, quote, files, says, actions)
  element.addEventListener('dragover', (e) => { if (e.dataTransfer.types.includes('Files')) e.preventDefault() })
  element.addEventListener('drop', (e) => { if (e.dataTransfer.files.length) { e.preventDefault(); e.stopPropagation(); take(e.dataTransfer.files) } })
  element.addEventListener('keydown', (e) => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); send() } })

  let showCopies = false
  let sending = false

  async function take (list) {
    try { for (const f of list) attach(ydoc, id, { name: f.name, bytes: new Uint8Array(await f.arrayBuffer()) }) } catch (err) { toast(cleanError(err)) }
  }
  async function send () {
    if (sending) return
    const d = readDraft(ydoc, id)
    const why = d && notReady(d)
    if (why) { toast(why); boxes.to.focus(); return }
    if (!d.subject?.trim() && !(await confirmAction({ title: 'Send it without a subject?', confirm: 'Send', danger: false }))) return
    if (/\battach(ed|ing|ment)\b/i.test(words?.toString() || '') && !filesOf(ydoc, id).length && !(await confirmAction({ title: 'Nothing is attached', body: 'Your message mentions an attachment.', confirm: 'Send anyway', danger: false }))) return
    sending = true
    redraw()
    try {
      const how = await cp.mailSend(v.o.docId, id)
      if (how === 'sent') { toast('Sent.'); done?.('sent') } else if (how === 'asked') toast('It goes when the computer that has the account sends it.')
    } catch (err) { toast(cleanError(err), null, { timeout: 8000 }) } finally { sending = false; redraw() }
  }

  function redraw () {
    const d = readDraft(ydoc, id)
    if (!d) return
    for (const [field, box] of Object.entries(boxes)) if (document.activeElement !== box && box.value !== (d[field] || '')) box.value = d[field] || ''
    const more = showCopies || Boolean(d.cc || d.bcc)
    for (const f of ['cc', 'bcc']) element.querySelector(`[data-line="${f}"]`).hidden = !more
    copies.hidden = more
    const going = sending || d.state === GOING
    const still = going || !v.writable
    for (const b of [...Object.values(boxes), text]) b.readOnly = still
    quote.hidden = !d.quote
    quote.querySelector('pre').textContent = d.quote || ''
    quote.querySelector('summary').textContent = d.answers ? 'The message you’re answering goes under it' : 'The message you’re forwarding goes under it'
    files.replaceChildren(...filesOf(ydoc, id).map((f) => el('li', {}, el('span', { class: 'mail-file' }, f.name, el('span', { class: 'mail-size' }, ` ${size(f.size)}`),
      still ? null : el('button', { type: 'button', class: 'icon-btn', 'aria-label': `Take off ${f.name}`, onclick: () => detach(ydoc, f.id) }, '×')))),
    ...(d.ics ? [el('li', {}, el('span', { class: 'mail-file' }, 'Invitation'))] : []))
    const mine = v.status
    const all = keepers(ydoc)
    const keeper = all.find((k) => k.id === d.keeper)?.name || all[0]?.name
    const asks = d.state === WAITING && mine.sends
    says.textContent = going ? 'Sending…'
      : d.state === WAITING ? (asks ? `${d.askedName || 'Someone'} would like this sent from this computer.` : `Waiting for ${keeper || 'the computer that has the account'} to send it.`)
        : [FAILED, UNSURE].includes(d.state) ? d.error || 'It didn’t go.'
          : mine.sends ? '' : keeper ? `It goes from ${keeper}, which has the account.` : 'No computer with this account can send yet.'
    says.classList.toggle('mail-error', [FAILED, UNSURE].includes(d.state) && !going)
    actions.replaceChildren(...(v.writable ? [
      d.state === WAITING && !asks
        ? el('button', { type: 'button', class: 'btn', onclick: () => setDraft(ydoc, id, { state: DRAFT, keeper: null }) }, 'Don’t send yet')
        : el('button', { type: 'button', class: 'btn btn-primary', disabled: going || null, title: 'Ctrl or ⌘ and Enter', onclick: send }, d.state === UNSURE ? 'Send again' : 'Send'),
      el('button', { type: 'button', class: 'btn btn-quiet', disabled: going || null, onclick: () => picker.click() }, 'Attach a file'),
      el('span', { class: 'spacer' }),
      el('button', { type: 'button', class: 'btn btn-quiet', disabled: going || null, onclick: async () => {
        if ((words?.length || filesOf(ydoc, id).length) && !(await confirmAction({ title: 'Throw this message away?', body: 'It goes for everyone in the mailbox.', confirm: 'Throw away' }))) return
        dropDraft(ydoc, id)
        done?.('gone')
      } }, 'Throw away')
    ] : []))
    requestAnimationFrame(grow)
  }
  redraw()
  return { element, redraw, focus: () => (boxes.to.value ? text : boxes.to).focus(), destroy: unbind }
}
