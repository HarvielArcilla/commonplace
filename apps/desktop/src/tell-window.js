// Tells the window what changed in the Drive: only the files that did, and,
// when there are so many that finding out takes a while, not all the time.

const REST = 4 // for every ms spent finding out, this many before the next

export class TellWindow {
  // read() -> { files, rest }; send({ changed, gone }, ...rest)
  constructor (read, send) {
    Object.assign(this, { read, send, told: new Map(), timer: null, again: false })
  }

  // The whole list, when the window asks for it.
  all (files) {
    this.told = new Map(files.map((f) => [f.docId, JSON.stringify(f)]))
    return files
  }

  soon () {
    if (this.timer) { this.again = true; return }
    const started = Date.now()
    const { files, rest } = this.read()
    const told = new Map()
    const changed = []
    for (const f of files) {
      const now = JSON.stringify(f)
      if (this.told.get(f.docId) !== now) changed.push(f)
      told.set(f.docId, now)
    }
    const gone = [...this.told.keys()].filter((id) => !told.has(id))
    this.told = told
    this.send({ changed, gone }, ...rest)
    this.timer = setTimeout(() => {
      this.timer = null
      if (this.again) { this.again = false; this.soon() }
    }, (Date.now() - started) * REST)
  }

  stop () { clearTimeout(this.timer) }
}
