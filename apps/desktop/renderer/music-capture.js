// Records what a microphone or an instrument gives, sample by sample, and
// hands it over in pieces (it runs on the audio thread: music-record.js).

class Capture extends AudioWorkletProcessor { // eslint-disable-line no-undef
  constructor () { super(); this.held = []; this.n = 0; this.on = true; this.port.onmessage = () => { this.on = false } }
  process ([input]) {
    if (input.length) {
      this.held.push(input.map((x) => x.slice()))
      this.n += input[0].length
      if (this.n >= 4096 || !this.on) { this.port.postMessage({ at: currentTime, pieces: this.held }); this.held = []; this.n = 0 } // eslint-disable-line no-undef
    }
    if (!this.on) this.port.postMessage({ done: true })
    return this.on
  }
}
registerProcessor('capture', Capture) // eslint-disable-line no-undef
