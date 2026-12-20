# commonVideo: a design

commonVideo is for cutting video together: a shared timeline that several
people edit at once, over footage that never leaves their own computers
except to reach the people they share it with. This is the design, written
before any of it is built. Large files are the hard part, so most of it is
about them.

## What it does (the first version)

- A timeline of tracks: video tracks stacked over each other, and audio
  tracks under them.
- Clips cut from uploaded footage: trim the start and end, split, move,
  ripple delete, and snap to other clips' edges and to the playhead.
- Titles (text over the picture), fades and cross-dissolves, a clip's
  volume and fade in and out, and a still image as a clip.
- Playback in the window, and export to an .mp4 or .webm file.
- Everyone's playhead and selection, as in the other apps, and comments
  pinned to a moment on the timeline.

Later, not first: colour (it can use commonPhotos' adjustments), speed
changes, keyframed motion, more transitions, captions from a file, and
audio meters and mixing.

## Where the footage is

A video file is just an upload, like any other (`docs/MODEL.md`): its
bytes are in the space's store and reach the people in the space as files
do now, in pieces, resumed after a break. A timeline never holds footage;
it points at uploads by file id.

So the size of the footage is the files' problem, and it's already
bounded: an upload is at most 100 MB today. For video that has to change.
The plan is to raise the limit for video uploads (to a few GB) only after
two things are true:

1. **Pieces are fetched on demand.** Today a file comes down whole. For
   video, a peer asks for the byte ranges it needs (the moov box, then the
   part being played), the same ranges the `<video>` element asks the
   local stream for. A clip's footage plays before the whole file is here.
2. **Space is asked for.** Before a big file is fetched, the app says how
   big it is and asks; Settings has a cap on how much video is kept for
   others, and the least recently played footage that isn't the user's own
   is let go first (it's fetched again when needed).

Neither changes the model: these are the files' own rules, and they help
every big upload, not only video.

## Proxies: editing small, exporting big

Scrubbing and playing a timeline of 4K clips by seeking in full-size files
is slow on most computers. Each computer makes its own small copy of each
clip it uses (a proxy): 540p, keyframe every half second, made with the
`VideoEncoder` and `VideoDecoder` in Chromium (WebCodecs), in a worker, in
the background, and kept in the app's own cache folder. Proxies are never
synced (each computer can make its own, and they'd cost everyone disk
space for nothing) and can be deleted at any time.

The timeline plays from proxies; export reads the originals. Until a
clip's proxy is made, it plays from the original.

## The timeline document

A Video file is a Y.Doc, like the other apps:

- `tracks`: a Y.Array of tracks `{ id, kind: 'video' | 'audio', name,
  muted, hidden }`, top track first.
- `clips`: a Y.Map of clips, each a Y.Map:
  `{ track, start, source: fileId, in, out, volume, fadeIn, fadeOut,
  transitionIn }`, times in microseconds as integers (never floats, so two
  edits can't disagree about a frame). A title is a clip with `text`,
  `style` and no `source`.
- `settings`: frame size and rate (picked from the first clip, changeable).

Clips are keyed by id and say which track they're on, rather than living
in an array per track, so two people moving clips at once never fight over
array positions. A clip's place is its `start`: two people moving the same
clip end with one of their moves, which is what they'd expect. Ripple edits
(closing a gap) are one transaction that moves the clips after the cut;
if someone else moved one of them at the same time, the later edit wins
for that clip, and the timeline shows any overlap that results as a red
band to fix, rather than resolving it silently.

Conflict units (for review and history) are clips, as shapes are on a
board.

## Playing

A `<canvas>` in the window, drawn from `VideoFrame`s decoded from the
proxies, for the clips under the playhead on each visible track, top track
on top; audio through Web Audio, scheduled ahead. Titles and dissolves are
drawn on the canvas (WebGL2, as in commonPhotos). Decoders are kept per
clip around the playhead and started ahead of a cut, so cuts play without a
stall.

## Exporting

Export reads the original files, decodes them (`VideoDecoder`), draws each
output frame the way playback does but at full size, encodes it
(`VideoEncoder`, H.264 or VP9 as the computer supports, AAC or Opus for
sound) and writes the file with a small muxer (mp4 or webm). It runs in a
worker, frame by frame, so it never holds more than a few frames in memory
and can be cancelled. No ffmpeg: the app stays small and doesn't ship a
second media stack.

If an original isn't on this computer yet, export asks for it first and
says how big it is.

## What isn't decided

- The muxer: write one (mp4 is a few hundred lines for this subset) or
  use a small MIT library.
- Whether audio waveforms are drawn from proxies' audio (made with the
  proxy) or computed on the fly.
- How much of commonPhotos' rendering to share: probably the adjustment
  shader, as a clip's colour.

## Order of work

1. Byte-range fetching for uploads, and the space prompt and cap. These
   help every large file.
2. The timeline document, editing (no playback): tracks, clips, trimming,
   snapping, with tests.
3. Proxies and playback.
4. Export.
5. Titles, transitions, audio fades.
