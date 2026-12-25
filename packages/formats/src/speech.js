// Speech on its way to being words: sound cut where people pause, what's
// heard in it made tidy, and subtitles made of it. What listens is
// apps/desktop/src/speech-worker.js. Sound is 16,000 samples a second, one
// channel, -1..1. No DOM code.

export const RATE = 16000
const FRAME = 480 // 30 ms
const PAUSE = 0.6 // seconds of quiet that end a piece, once it's
const ENOUGH = 9 // this long: more to go on is fewer mistakes
const END = 1.6 // ...or this much quiet, however short it is
const LONGEST = 28 // (it listens to 30 seconds at a time)
const SHORTEST = 0.35
const BEFORE = 0.25 // kept from before the first sound
const AFTER = 0.3 // ...and after the last
const QUIETEST = 0.0025

// Give it sound as it comes; it gives pieces with speech in them, each
// { start (seconds), sound }. Quiet stretches are left out: listened to,
// they come back as words nobody said.
export function cutter (onPiece) {
  let left = new Float32Array(0)
  let frames = [] // { sound, loud } of the piece being gathered
  let speaking = false
  let quiet = 0
  let at = 0 // frames so far
  let floor = 0.01 // how loud nothing is, here
  const seconds = (n) => (n * FRAME) / RATE

  function give (n = frames.length) {
    const taken = frames.splice(0, n)
    const last = taken.findLastIndex((f) => f.said) + 1 + AFTER / seconds(1)
    const [from, whole] = [seconds(at - frames.length - taken.length), taken.length]
    if (last < whole) taken.length = Math.ceil(last)
    if (seconds(taken.filter((f) => f.said).length) < SHORTEST) return
    const sound = new Float32Array(taken.length * FRAME)
    taken.forEach((f, i) => sound.set(f.sound, i * FRAME))
    onPiece({ start: from, sound })
  }

  function frame (sound) {
    let sum = 0
    for (const x of sound) sum += x * x
    const loud = Math.sqrt(sum / sound.length)
    // Quiet is learned at once and forgotten slowly.
    floor = loud < floor ? loud * 0.3 + floor * 0.7 : floor + Math.min(loud - floor, 0.01) * 0.002
    const said = loud > Math.max(QUIETEST, floor * 2.5)
    at++
    frames.push({ sound, loud, said })
    if (said) { speaking = true; quiet = 0 } else quiet++
    if (!speaking) { if (seconds(frames.length) > BEFORE) frames.shift(); return }
    if (seconds(quiet) >= (seconds(frames.length) >= ENOUGH ? PAUSE : END)) { give(); speaking = false; quiet = 0; return }
    if (seconds(frames.length) < LONGEST) return
    // Someone who doesn't pause: cut where it's quietest in the last third.
    let cut = frames.length - 1
    for (let i = Math.floor(frames.length * 0.67); i < frames.length; i++) if (frames[i].loud < frames[cut].loud) cut = i
    give(cut)
  }

  return {
    push (sound) {
      const all = left.length ? joined(left, sound) : sound
      let i = 0
      for (; i + FRAME <= all.length; i += FRAME) frame(all.slice(i, i + FRAME))
      left = all.slice(i)
    },
    // When what's being said now began (Infinity: nothing is).
    get since () { return speaking ? seconds(at - frames.length) : Infinity },
    end () { if (speaking) give(); frames = []; speaking = false }
  }
}

const joined = (a, b) => { const out = new Float32Array(a.length + b.length); out.set(a); out.set(b, a.length); return out }

// What it says when it hears no words: "[BLANK_AUDIO]", "(music)", "♪".
const NOISE = /^[\s♪.…-]*(?:[[(*][^\])*]*[\])*][\s♪.…-]*)*$/
// ...and what it's prone to say over near-silence, learned from subtitles.
const LEARNED = /^(thanks? (you )?(so much )?for watching[.!]*|you[.!]?|(please )?(like and )?subscribe.*|subtitles by .*|bye[.!]*)$/i

// The lines worth keeping of what was heard: { text, start, end, noise
// (0..1: how likely it's not speech), words }.
export function sensible (lines) {
  const out = []
  for (const l of lines) {
    const text = String(l.text || '').replace(/\s+/g, ' ').trim()
    if (!text || NOISE.test(text) || (LEARNED.test(text) && (l.noise ?? 0) > 0.2) || (l.noise ?? 0) > 0.85) continue
    // (Stuck, it says one thing over and over.)
    if (/(.{3,60}?)\1{4,}/.test(text) || (out.length > 1 && out.at(-1).text === text && out.at(-2).text === text)) continue
    out.push({ ...l, text })
  }
  return out
}

// Lines as they'd be written: what one person says without a break is one
// paragraph. lines: [{ who, at (seconds), end, text }], in order.
export function paragraphs (lines) {
  const out = []
  for (const l of lines) {
    const last = out.at(-1)
    if (last && last.who === l.who && l.at - last.end < 2.5 && last.text.length < 420) { last.text += ` ${l.text}`; last.end = l.end } else out.push({ ...l })
  }
  return out
}

const WIDE = 42 // letters in a line of subtitles, two to a caption
const HOLD = 6 // seconds
// Subtitles from lines that know when each word was said (words: [{ text,
// start, end }]): broken after sentences and at pauses, never too long.
export function cuesFrom (lines) {
  const cues = []
  let cur = null
  const flush = () => { if (cur) cues.push({ start: cur.start, end: cur.end, text: twoLines(cur.text) }); cur = null }
  for (const l of lines) {
    for (const w of l.words?.length ? l.words : [{ text: l.text, start: l.start, end: l.end }]) {
      const text = w.text.trim()
      if (!text) continue
      if (cur && (`${cur.text} ${text}`.length > WIDE * 2 || w.end - cur.start > HOLD || w.start - cur.end > 0.8 || (/[.!?…。！？]["”’)]?$/.test(cur.text) && cur.text.length > 12))) flush()
      if (cur) { cur.text += ` ${text}`; cur.end = Math.max(cur.end, w.end) } else cur = { text, start: w.start, end: w.end }
    }
  }
  flush()
  // (Long enough to read, without running into the next.)
  cues.forEach((c, i) => { c.end = Math.min(Math.max(c.end, c.start + 0.9), cues[i + 1]?.start ?? Infinity) })
  return cues.filter((c) => c.end > c.start)
}

function twoLines (text) {
  if (text.length <= WIDE) return text
  const middle = text.length / 2
  let cut = -1
  for (let i = text.indexOf(' '); i >= 0; i = text.indexOf(' ', i + 1)) if (cut < 0 || Math.abs(i - middle) < Math.abs(cut - middle)) cut = i
  return cut < 0 ? text : `${text.slice(0, cut)}\n${text.slice(cut + 1)}`
}
