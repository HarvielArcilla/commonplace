// commonMusic: the sounds a song plays, kept as files beside it, and music
// from other programs (MIDI, MusicXML, DAWproject).

import { $t } from '@commonplace/words'
import { dialog } from 'electron'
import fs from 'node:fs/promises'
import path from 'node:path'
import { canEdit } from '@commonplace/core'
import { orDamaged } from '@commonplace/formats/damaged'
import { readMidi } from '@commonplace/music/midi'
import { readMusicXml } from '@commonplace/music/musicxml'
import { readDawProject } from '@commonplace/music/dawproject'

const SOUNDS = 'wav mp3 m4a ogg oga opus flac aac aif aiff sf2'.split(' ')
const SONGS = 'mid midi rmi musicxml mxl xml dawproject'.split(' ')
const extOf = (name) => path.extname(String(name)).slice(1).toLowerCase()
export const isSong = (ext) => SONGS.includes(ext) && ext !== 'xml'

// A song file as something to put in one of ours (@commonplace/music/into).
// keep(name, bytes): keeps a recording it holds, and says what it's called now.
export const readSongFile = orDamaged(async (name, bytes, keep) => {
  const ext = extOf(name)
  if (ext === 'mid' || ext === 'midi' || ext === 'rmi') return readMidi(bytes)
  if (ext !== 'dawproject') return readMusicXml(bytes)
  const { song, files } = await readDawProject(bytes)
  const kept = new Map()
  for (const f of files) kept.set(f.path, await keep(path.posix.basename(f.path), f.bytes))
  for (const t of song.tracks) for (const c of t.clips) if (c.source) c.source = kept.get(c.source)
  return song
})

export function registerMusic (handle, main) {
  const beside = (docId) => {
    const about = main.drive.describe(String(docId))
    if (about?.kind !== 'music' || !canEdit(about.role)) throw new Error($t('You don’t have permission to edit this song.'))
    return about.folderId || null
  }
  // What a file becomes: a sound beside the song, or tracks to put in it.
  const take = async (docId, name, bytes) => {
    const folderId = beside(docId)
    const ext = extOf(name)
    const keep = (n, b) => main.withFile(n, b, (file) => main.drive.upload(file, { folderId }))
    if (SONGS.includes(ext)) return { name, song: await readSongFile(name, bytes, keep) }
    if (!SOUNDS.includes(ext)) throw new Error($t('commonMusic doesn’t support “{name}” files.', { name }))
    return { name, source: await keep(name, bytes), font: ext === 'sf2' }
  }
  handle('music:take', (_e, docId, name, bytes) => take(docId, String(name), Buffer.from(bytes)))
  handle('music:bring', async (_e, docId, only) => {
    const folderId = beside(docId)
    const { canceled, filePaths } = await dialog.showOpenDialog(main.win, { properties: ['openFile', 'multiSelections'], filters: [{ name: only === 'sounds' ? $t('Audio files and SoundFonts') : $t('Music'), extensions: only === 'sounds' ? SOUNDS : [...SOUNDS, ...SONGS] }] })
    const out = []
    for (const file of canceled ? [] : filePaths) {
      const name = path.basename(file)
      if (SOUNDS.includes(extOf(name))) out.push({ name, source: await main.drive.upload(file, { folderId }), font: extOf(name) === 'sf2' })
      else out.push(await take(docId, name, await fs.readFile(file)))
    }
    return out
  })
}
