// Subtitles (.srt, .vtt, .ass, .ssa) as cues: [{ start, end, text }], in
// seconds, plain text. Styling and positions aren't kept.

import { $t } from '@commonplace/words'

const seconds = (s) => {
  const m = /^(?:(\d+):)?(\d{1,2}):(\d{1,2})[.,](\d{1,3})$/.exec(String(s).trim())
  return m ? Number(m[1] || 0) * 3600 + Number(m[2]) * 60 + Number(m[3]) + Number(m[4].padEnd(3, '0')) / 1000 : null
}
const plain = (s) => s.replace(/<[^<>]*>/g, '').replace(/\{\\[^{}]*\}/g, '').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').trim()

export const SUBTITLES = new Set(['srt', 'vtt', 'ass', 'ssa'])
const MAX_CUES = 50000

export function parseSubtitles (text, ext) {
  const lines = String(text || '').replace(/^\ufeff/, '').replace(/\r\n?/g, '\n').split('\n')
  const cues = []
  const add = (start, end, t) => { if (start != null && end != null && end > start && t && cues.length < MAX_CUES) cues.push({ start, end, text: t }) }
  if (ext === 'ass' || ext === 'ssa') {
    let fields = ['Layer', 'Start', 'End', 'Style', 'Name', 'MarginL', 'MarginR', 'MarginV', 'Effect', 'Text']
    let events = false
    for (const line of lines) {
      if (/^\[/.test(line)) { events = /^\[events\]/i.test(line); continue }
      if (!events) continue
      if (/^Format:/i.test(line)) { fields = line.slice(7).split(',').map((f) => f.trim()); continue }
      if (!/^Dialogue:/i.test(line)) continue
      // (The words come last, and may have commas of their own.)
      const parts = line.slice(9).split(',')
      const v = [...parts.slice(0, fields.length - 1), parts.slice(fields.length - 1).join(',')]
      const get = (name) => v[fields.indexOf(name)]
      add(seconds(get('Start')), seconds(get('End')), plain(String(get('Text') || '').replace(/\\[Nn]/g, '\n').replace(/\\h/g, ' ')))
    }
  } else {
    for (let i = 0; i < lines.length; i++) {
      const m = /^\s*([\d:.,]+)\s*-->\s*([\d:.,]+)/.exec(lines[i])
      if (!m) continue
      const words = []
      while (i + 1 < lines.length && lines[i + 1].trim()) words.push(lines[++i])
      add(seconds(m[1]), seconds(m[2]), plain(words.join('\n')))
    }
  }
  return cues.sort((a, b) => a.start - b.start)
}

// Cues as a .srt file, which nearly everything reads.
export function writeSrt (cues) {
  const time = (s) => { const ms = Math.round(s * 1000); const two = (n) => String(n).padStart(2, '0'); return `${two(Math.floor(ms / 3600000))}:${two(Math.floor(ms / 60000) % 60)}:${two(Math.floor(ms / 1000) % 60)},${String(ms % 1000).padStart(3, '0')}` }
  // (An empty line would end the cue.)
  return cues.map((c, i) => `${i + 1}\n${time(c.start)} --> ${time(c.end)}\n${c.text.replace(/\n\s*\n/g, '\n').trim()}\n`).join('\n')
}

// The subtitles that go with a video: files beside it with its name
// ("film.srt", "film.en.srt"). -> [{ name, label }]
export function subtitlesFor (video, names) {
  const base = video.replace(/\.[^.]+$/, '').toLowerCase()
  return names.filter((n) => SUBTITLES.has((/\.([^.]+)$/.exec(n)?.[1] || '').toLowerCase())).flatMap((name) => {
    const own = name.replace(/\.[^.]+$/, '')
    if (own.toLowerCase() === base) return [{ name, label: $t('Subtitles') }]
    return own.toLowerCase().startsWith(`${base}.`) ? [{ name, label: own.slice(base.length + 1) }] : []
  }).slice(0, 20)
}
