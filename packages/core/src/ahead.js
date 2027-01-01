// The order to fetch the parts of something that's being read while it
// arrives, such as a video being watched: what each reader needs next
// first (whoever asked last before the others), then the rest in order.

const AHEAD = 24 // parts from where a reader is

export class Ahead {
  constructor () { this.readers = new Map() } // reader -> the part it's at

  at (reader, part) { this.readers.delete(reader); this.readers.set(reader, part) }
  done (reader) { this.readers.delete(reader) }

  // The parts next to each reader, of `count` in all.
  * first (count) {
    for (const from of [...this.readers.values()].reverse()) for (let i = from; i < Math.min(count, from + AHEAD); i++) yield i
  }
}
