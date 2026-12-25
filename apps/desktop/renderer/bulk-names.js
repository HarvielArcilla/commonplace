// New names for several files at once, worked out before anything changes.

// how: { way: 'replace', find, to, exact } | { way: 'add', before, after }
//   | { way: 'number', name, from }
// files: [{ title, whole }]: whole files (uploads) keep their extension.
export function newNames (files, how) {
  const digits = String((Number(how.from) || 0) + files.length - 1).length
  const find = how.way === 'replace' && how.find ? new RegExp(how.find.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), how.exact ? 'g' : 'gi') : null
  return files.map(({ title, whole }, i) => {
    const [stem, ext] = whole ? split(title) : [title, '']
    let next = stem
    if (how.way === 'replace') next = find ? stem.replace(find, () => how.to || '') : stem
    else if (how.way === 'add') next = `${how.before || ''}${stem}${how.after || ''}`
    else if (how.way === 'number') next = `${(how.name || '').trim() || stem} ${String((Number(how.from) || 0) + i).padStart(digits, '0')}`
    next = next.trim()
    return next ? (next + ext).slice(0, 200) : title
  })
}

// "photo.jpg" -> ['photo', '.jpg']; ".gitignore" has no extension.
export function split (title) {
  const ext = /^.+(\.[a-z0-9]{1,12})$/i.exec(title)?.[1] || ''
  return [title.slice(0, title.length - ext.length), ext]
}
