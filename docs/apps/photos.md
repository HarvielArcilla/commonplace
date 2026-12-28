# commonPhotos

commonPhotos adjusts, crops and retouches photos, and develops camera RAW files. Edits are stored beside the photo, so the original never changes, and several people can work on one photo at the same time.

![A mountain photo in commonPhotos with its light and color adjustments](../images/photo.webp)

## Edit a photo

Open a photo and choose **Edit**. The tools are at the side:

| Tool | Key | What it’s for |
|---|---|---|
| Adjust | A | Light, color and detail across the photo |
| Presets | L | A ready-made look, or a `.cube` LUT you import |
| Crop | C | Shape, rotation and perspective |
| Heal | H | Removing specks, blemishes and wires |
| Layers | Y | Changes to part of the photo, text and images |

Hold the compare button to see the original. **Revert to original** removes every edit.

## Adjust

- **Light:** exposure, contrast, highlights, shadows and fade. **Auto** sets them for you.
- **Color:** warmth, tint, saturation and vibrance. **Pick neutral gray** corrects a color cast from a spot that should be gray.
- **Color wheels** tint shadows, midtones and highlights separately.
- **Curve** adjusts tones overall or for red, green and blue.
- **HSL by color** changes the hue, saturation or lightness of one color, such as only the blues.
- Detail and effects are clarity, sharpness, dehaze, noise reduction, bloom, vignette and grain.

A histogram, waveform, RGB parade and color wheel show how tones are distributed.

## Adjust part of a photo

A layer changes only the area under its mask.

1. Under **Layers**, choose how to select the area: **Subject**, **Background**, **Brush**, **Lasso**, **Linear gradient**, **Radial gradient** or **Color range…**.
2. Set its light, color, detail or blur.
3. Refine the mask with **Paint** and **Erase**, or hold Alt while painting to erase.

**Subject and background** finds the subject on your own computer. It can remove the background, replace it with a color, or blur it.

Layers can also hold text, images, colors and gradients, with 12 blend modes.

## Crop

Choose a standard shape or enter your own. **Straighten**, **Vertical perspective**, **Horizontal perspective** and **Lens distortion** correct the picture, and **Crop out empty corners** tidies the result.

## Heal

Click a blemish and it’s filled to match its surroundings. Drag the dotted circle to copy from somewhere else.

## Edit many photos

**Apply to other photos…** copies the light, color and preset to other photos in the folder, with or without the crop. Each is saved as a new image.

## Develop RAW photos

A RAW file holds everything the camera’s sensor measured, so highlights and shadows that look lost can often be brought back. commonPhotos develops RAW files from Canon, Nikon, Sony, Fujifilm, Panasonic, Olympus, Pentax, Leica and others, and any `.dng`.

- The photo opens with the brightness and color the camera chose, so your edits start from what you saw.
- **Exposure** and **Highlights** use the light beyond white that a JPEG would have discarded.
- At first the photo is shown from a smaller version. It’s developed at full size when you zoom in or save.
- The RAW file is never changed. Save a copy as a new image.

Everything happens on your computer. If a camera isn’t supported yet, commonPhotos says so and edits the preview that the camera stored in the file.

> [!NOTE]
> commonPhotos uses the camera’s white balance as the starting point and doesn’t have lens profiles for particular cameras. Correct distortion by hand under **Crop**.

## Save

| Choice | Result |
|---|---|
| Save | The photo is updated, and the earlier version is kept in its history |
| Save as a new image | A new file next to this one |
| Save a copy… | Choose the format, quality and longest side |

Exports are `.jpg`, `.png` and `.webp`. Use `.png` or `.webp` to keep a transparent background.

## Files and limits

Edits `.jpg`, `.png`, `.webp` and camera RAW files (`.cr2`, `.cr3`, `.nef`, `.arw`, `.dng`, `.raf`, `.rw2`, `.orf`, `.pef` and more). A photo can have up to 24 layers and 300 corrections.

## Keyboard shortcuts

| Keys | Action |
|---|---|
| A, L, C, H, Y | Adjust, Presets, Crop, Heal, Layers |
| Mod+0, Mod+1 | Fit to window, actual size |
| Space, then drag | Move around while zoomed in |
| Mod+Z | Undo |
