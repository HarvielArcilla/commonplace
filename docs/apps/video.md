# commonVideo

commonVideo edits video on a multitrack timeline, together with other people. Only the edits are sent between computers, never re-encoded video, so changes appear immediately.

![Several clips with titles, an overlay and sound in commonVideo](../images/video.webp)

## Edit a video

Open a video and choose **Edit**. The video you opened becomes the first clip, and the original file isn’t changed.

| Area | What’s there |
|---|---|
| Left | **Media** from the video’s folder, **Titles**, **Effects** and **Captions** |
| Center | The picture and playback controls |
| Right | Settings for the selected item, or for the whole video if nothing is selected |
| Bottom | The timeline |

Put footage, images and music in the same folder as the video, and they appear under **Media**. Drag an item between clips to insert it, or above them to overlay it.

## Cut and arrange

- **Split** at the playhead with S. Drag a clip’s edge to trim it, and the clip itself to reorder.
- **Speed**, **Freeze frame** and **Fade in and out** are in the clip’s settings.
- **Snapping** (N) aligns items to cuts and the playhead.
- **Transitions** go between two adjacent clips: dissolve, dip to black or white, wipe, slide, push, zoom and blur.

## Camera, stabilization and tracking

- **Camera move** zooms or pans across a clip. Drag the ring on the picture to choose where.
- **Stabilize** steadies a shaky clip, smoothly or completely still. It enlarges the picture slightly to hide the edges and shows by how much.
- **Remove background** keeps only the person or object a clip is about, for clips of up to a minute. It’s found on your computer. Put the clip on a track above another to change what’s behind it. It works best with one clear subject. For a filmed green screen, chroma key is more exact.
- **Track an object…** follows something through a clip. Pause where it’s clearly visible and draw a box around it. Then select a title or overlay and choose **Follow an object**. A circular mask can follow one too, for example to blur a license plate.

## Color and effects

Each clip has the color, layer, mask and blur tools of [commonPhotos](photos.md), and **chroma key** to remove a green screen. **Apply this color grade to all clips** copies one clip’s color.

An **adjustment clip** changes everything below it on the timeline.

## Animate a property

The diamond beside a setting adds a keyframe at the playhead. Change the setting at another time, and it moves between the two. **Easing** sets how.

## Sound

| Setting | What it does |
|---|---|
| Bass, Treble | Adjusts tone |
| Remove rumble | Cuts wind and traffic noise |
| Match loudness of all clips | Evens out quiet and loud clips |
| Duck by | Lowers music while someone speaks |

## Titles and captions

**Titles** has large, lower third, rising and typewriter styles, among others. **A design…** adds an animated frame from commonDesign.

**Captions** are text over the video. **Generate captions** transcribes speech on your own computer. You can also open `.srt`, `.vtt` or `.ass` files, or type captions as the video plays. Check generated captions, because names are often wrong.

## Proxies

Proxies are small copies, made on your computer, that make high-resolution footage play smoothly. Exports always use the originals.

## Save

| Choice | Result |
|---|---|
| Save | The video is updated, and the earlier version is kept |
| Save as a new video | A new file next to this one |
| Save a copy… | A file elsewhere on this computer |
| Export timeline for Final Cut or Resolve… | `.fcpxml`, with clips, sound, speeds and dissolves |
| Export timeline as EDL… | `.edl`, with cuts only |

Set the output shape and size, up to 4K, with nothing selected.

## Files

Edits `.mp4`, `.mov`, `.webm` and `.mkv`. Whether a particular video plays depends on the formats your computer can decode. Exporting needs every clip to be on your computer.

## Keyboard shortcuts

| Keys | Action |
|---|---|
| Space | Play or pause |
| ← → | Previous or next frame (Shift for one second) |
| Home, End | Go to the start or end |
| S | Split at the playhead |
| N | Snapping on or off |
| F | Full screen |
| Delete | Delete the selection |
| Esc | Deselect |
