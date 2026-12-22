// The window that asks for the passphrase (src/lock.js).
const [form, input, problem, button] = ['#unlock', '#passphrase', '#problem', 'button'].map((s) => document.querySelector(s))
form.addEventListener('submit', async (e) => {
  e.preventDefault()
  button.disabled = true
  button.textContent = 'Unlocking…'
  problem.textContent = ''
  const ok = await window.lock.open(input.value)
  if (ok) return // (the window closes)
  button.disabled = false
  button.textContent = 'Unlock'
  problem.textContent = 'That isn’t it. If you’ve forgotten it, a backup and its recovery key bring your Drive back on a fresh install.'
  input.select()
})
