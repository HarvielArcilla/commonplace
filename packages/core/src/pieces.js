// A stream of messages, each with its length in front (u32), put back
// together from however it arrives. Pieces are only joined once a whole
// message is there: a big one costs its size, not its size times the number
// of pieces (nobody can keep us busy by sending one slowly).


export class PieceReader {
  constructor ({ least = 0, most, onPiece }) {
    Object.assign(this, { least, most, onPiece, chunks: [], size: 0, need: null })
  }

  // Throws if a length can't be right: whoever's sending isn't one of us.
  push (chunk) {
    this.chunks.push(chunk)
    this.size += chunk.length
    for (;;) {
      if (this.need == null) {
        if (this.size < 4) return
        if (this.chunks[0].length < 4) this.chunks = [Buffer.concat(this.chunks)]
        const length = this.chunks[0].readUInt32BE(0)
        if (length < this.least || length > this.most) throw new Error('invalid message length')
        this.need = 4 + length
      }
      if (this.size < this.need) return
      const all = this.chunks.length === 1 ? this.chunks[0] : Buffer.concat(this.chunks)
      const rest = all.subarray(this.need)
      const piece = all.subarray(4, this.need)
      this.chunks = rest.length ? [rest] : []
      this.size = rest.length
      this.need = null
      this.onPiece(piece)
    }
  }
}
