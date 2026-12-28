# commonMusic

commonMusic is a studio for songs, podcasts and sound. A song has tracks of clips: instruments, drums and recordings, with a mixer and effects.

![A song in commonMusic with tracks, a piano roll and level meters](../images/music.webp)

## Start a song

Choose **New → Song**, or a template: *Late night*, *Four to the floor*, a set of tracks ready to record a band, or *Podcast*. Then add tracks:

| Track | For |
|---|---|
| Instrument | Notes played by a sound from the library |
| Drums | A step sequencer with a drum kit |
| Recording | A voice, a guitar or an audio file |
| Bus | A group of tracks processed together |

The library has 26 sounds and patterns for beats, bass lines, chords and melodies. Patterns are transposed to the song’s key. SoundFonts (`.sf2`) and your own recordings can be used as instruments.

## Play and edit notes

- **Musical typing** (K) turns your keyboard into a piano. A plays C, W the black key above it, and Z and X change the octave.
- A **MIDI keyboard** works when it’s connected.
- Double-click a clip to open the piano roll. Quantize to a grid fully or by half, fit notes to the scale, humanize, or create arpeggios.

## Record

1. Add a recording track and arm it.
2. Choose the input under **Recording input**.
3. Press R, and Space to stop.

Turn on looping (C) to record several takes in a row. Each is kept. To combine takes, split the clip where you want to switch and choose another take for that part.

A recording can be trimmed, faded, reversed and transposed. **Match song tempo** detects its beat so that it follows the song’s tempo without changing pitch.

## Mix

Press X for the mixer. Each track has volume, pan, mute, solo, and sends to reverb and echo.

Effects are an equalizer, compressor, limiter, drive, bit crusher, filter, chorus, phaser, tremolo, echo, reverb, width, and a ducker that lowers one track under another.

**Automation** draws changes to a parameter over time. Click the line above a track to add a point.

**Measure loudness** compares the song with the level that streaming services use, about −14 LUFS.

## Tempo and structure

Right-click the ruler to add section markers or tempo changes. Set the key, scale, time signature and swing with nothing selected.

## Files

| | Formats |
|---|---|
| Imports | `.mid`, `.musicxml`, `.mxl`, `.dawproject`, `.sf2`, audio files |
| Exports | `.wav` (24-bit), `.m4a`, `.ogg`, stems as `.zip`, `.mid`, `.dawproject` |

A `.dawproject` file opens in Bitwig, Studio One and Cubase with its tracks, clips and levels, but not commonMusic’s own instruments and effects. Recordings must be on your computer before you can export.

## Keyboard shortcuts

| Keys | Action |
|---|---|
| Space | Play or stop |
| Enter | Go to the start |
| R | Record |
| C | Loop on or off |
| M | Metronome |
| K | Musical typing |
| E | Edit the selected clip’s notes |
| X | Mixer |
| S | Split at the playhead |
| 0 | Mute the selected clips |
| Mod+D | Repeat the selected clips |
| ← → | Move the clip or the playhead |
