// The window that asks for the passphrase (src/lock.js).
import { $t } from '@commonplace/words'
import { dress } from '@commonplace/words/page'

const [form, input, problem, button] = ['#unlock', '#passphrase', '#problem', 'button'].map((s) => document.querySelector(s))
dress(document, $t)
form.addEventListener('submit', async (e) => {
  e.preventDefault()
  button.disabled = true
  button.textContent = $t('Unlocking…')
  problem.textContent = ''
  const ok = await window.lock.open(input.value)
  if (ok) return // (the window closes)
  button.disabled = false
  button.textContent = $t('Unlock')
  problem.textContent = $t('Incorrect passphrase. If you’ve forgotten it, you can restore your Drive on a new installation with a backup and its recovery key.')
  input.select()
})
