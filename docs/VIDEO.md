# commonVideo

A video opens with a player. **Edit** puts a timeline under it. What you do
there is kept beside the video, never in it: the upload stays as it came,
everyone with the video sees the edits as they're made, and saving makes a
new video.

(The first design had a timeline as a file of its own, pointing at footage.
Editing a video where it is needs no new kind of file, and works the same
for a video on this computer.)

## What's sent

The edits, and never a video drawn again. The original goes to each person
once; a change is a few bytes, there at once, and each computer draws it.
Sending finished pictures would cost a whole encode for every change, lose a
little each time, and leave nothing to merge when two people edit.

## The edits (`packages/video/src/model.js`)

- `video.clips`: clips in order, one after another. The video itself is the
  clip `first`, there without being written down. Others are cut from it, or
  come from videos and pictures in the same folder.
- `video.over`: what's over the clips (videos, pictures, a clip that only
  changes what's under it), placed by time, in rows.
- `video.drawings`: frames of designs laid over it, as they were when they
  were put there, each a small design of its own.
- `video.keys`: values that change over time, `'<id>.<field>.<moment>'`. The
  moment is in the name, so two people setting the same thing at the same
  moment make one key.
- `video.paths`: how a clip shakes, or where a thing in it goes, as bytes: 20
  for each picture. In the time of the file it's from, so nothing done to a
  clip changes it.
- `video.titles` and `video.sound`: placed by time. A title stays with the
  picture it was put on when what's before it changes; a sound stays put.
- `video.frame`: the finished shape and size.
- `video.captions`: a value each, since there can be thousands. A subtitle
  file is of the video as filmed, so each line is put where that moment is
  now, and what was cut out has none. Like titles, they move with the picture.
- A clip's camera is where it goes and how close. One that's cut goes on
  across the cut: each half knows which part of the move it is.
- A sound can dip under talk. Talk is where the clips stand out of what's
  around them, from the loudness the timeline shows (`talk.js`): a voice, but
  any loud thing in the clips counts.
- A clip's color, curves and crop are commonPhotos' edits, under the clip's
  id. Its panel and its shader are used as they are.

Every field is a value of its own (`<id>.<field>`), so two people changing
different things about a clip never collide. Times are whole microseconds. A
clip's order is a number between its neighbors'.

## The editor (`renderer/video-view.js`)

What there is to add (`video-library.js`), the picture, what's picked
(`video-panels.js`) with its tools in a rail, and the timeline under them
(`video-timeline.js`), the way people know it from other editors. The rail,
folding parts, sliders and the dark look are `studio.js` and `studio.css`,
which commonPhotos, commonPaint and commonDesign share: dark and without
color, so nothing round a picture changes how its colors look.

A clip is shown by itself while it's cropped, masked or a color is picked
from it. With nothing picked, the panel is the whole video's: its shape (any,
as text, `video.frame`'s `shape`) and size.

## Steadying, and following things

Points that stand out are found again in the next picture (Lucas and Kanade,
from a small copy to a large one, and back again to be sure), and what most
of them did is what the picture, or the thing in the box, did
(`packages/video/src/follow.js`). A followed thing is also held against how it
looked at first, so small errors don't add up. It runs in a thread, on
pictures 480 or 800 pixels wide, as fast as they're decoded.

Steadying is worked out from that as it plays (`paths.js`), so how smooth is a
slider and needs nothing analyzed again. The picture is made larger by just as
much as hides its edges.

`place.js` is the one place that says where a clip's picture goes: cropped,
steadied, under a camera move, and put somewhere. So what follows a thing in
it, the marks on the video and the box you draw all agree, and so does what's
saved.

## Playing (`renderer/video-play.js`)

Each clip near the playhead has a `<video>` of its own, ready before its cut.
Frames go through the photo shader (a clip nobody graded skips it) onto one
canvas, titles over them. Overlays are drawn in their rows, each through the same shader. When a
computer can't keep up, the picture is drawn smaller until it can, and at
full size when it stops. Sound goes through Web Audio. The clip leads the
clock, so a slow computer waits rather than losing step.

## Saving (`renderer/video-media.js`, `src/video-save.js`)

Mediabunny (MPL) reads and writes the files; the browser's own decoders and
encoders do the work, on the graphics card where there is one. No ffmpeg.
Frames are drawn by the same function as on screen, at full size. The sound
is mixed in pieces of a second: brought to 48 kHz, stretched without changing
its pitch, faded and added (`packages/video/src/sound.js`).

The file keeps its kind (.mp4, .mov, .webm, .mkv) where this computer can
make it, and the bitrate follows the original's. It's written as it's made,
under a hidden name beside where it's going, after checking there's room, and
takes its own name once it's whole. Saved over a video on this computer, how
that was is kept: as an earlier version, or in the Trash when it's over
100 MB.

## Limits

- Making a video always encodes it again, even where nothing but the ends
  was cut.
- On Linux, sound is Opus: there's no free AAC encoder in Chromium there.
- What the computer can't play it can't edit (ProRes, some HEVC).
- Clips come from the same folder, so everyone who has the video has them.
- An upload is at most 100 MB unless the limit is changed in Settings.
- Captions are drawn into the picture of a saved video, not kept as a track
  that can be turned off. (**Save as .srt** gives them as a file.)

## Later

- Cutting without encoding again, where the cuts allow it.
- Big uploads that play before they're all here, by the ranges asked for.
