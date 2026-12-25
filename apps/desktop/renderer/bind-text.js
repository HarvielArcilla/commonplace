// A plain box of text tied to shared words (a Y.Text): typing changes only
// what changed, so two people can type in one at once, and somebody else's
// change leaves your cursor where it was in the text. Returns what unties it.

export function bindText (box, ytext, { oninput = null } = {}) {
  box.value = ytext.toString()
  const typed = () => {
    const before = ytext.toString()
    const after = box.value
    let a = 0
    while (a < before.length && a < after.length && before[a] === after[a]) a++
    let b = 0
    while (b < before.length - a && b < after.length - a && before[before.length - 1 - b] === after[after.length - 1 - b]) b++
    ytext.doc.transact(() => {
      if (before.length - a - b > 0) ytext.delete(a, before.length - a - b)
      if (after.length - a - b > 0) ytext.insert(a, after.slice(a, after.length - b))
    })
    oninput?.()
  }
  const changed = (event) => {
    if (box.value === ytext.toString()) return // (what was typed here)
    const at = [box.selectionStart, box.selectionEnd]
    let i = 0
    let shift = [0, 0]
    for (const d of event.delta) {
      if (d.retain) i += d.retain
      else if (d.insert) {
        shift = shift.map((s, k) => s + (i <= at[k] ? d.insert.length : 0))
        i += d.insert.length
      } else if (d.delete) shift = shift.map((s, k) => s - (i < at[k] ? Math.min(d.delete, at[k] - i) : 0))
    }
    box.value = ytext.toString()
    box.setSelectionRange(at[0] + shift[0], at[1] + shift[1])
  }
  box.addEventListener('input', typed)
  ytext.observe(changed)
  return () => { box.removeEventListener('input', typed); ytext.unobserve(changed) }
}
