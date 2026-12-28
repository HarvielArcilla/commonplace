# commonDesign

commonDesign is for posters, social images, logos, screen mockups and print publications.

![A poster, a square post and a ticket in commonDesign](../images/design.webp)

- **Drawing.** Pen tool, editable points, shape combination, gradients of up to 12 colors, patterns, shadows, blur, blend modes and masks, and named document colors.
- **Lines.** Tapered, brush and broad-pen profiles, arrowheads, custom dashes, caps and joins. Text can run along any outline.
- **Modify.** Simplify, smooth, offset or round a path, join two, convert a line or text to shapes, blend one shape into another in steps, and repeat a selection in a grid, around a point or mirrored.
- **Trace to shapes.** Turns an image, such as a logo or a scan, into editable paths.
- **Layout.** Auto layout arranges objects in rows or columns, and constraints control how objects respond when a frame is resized.
- **Components.** Changing a component updates every instance. Text can be overridden in each instance.
- **Prototypes.** Objects can link to frames, and **Preview prototype** plays the result.
- **Motion.** Objects can enter, exit or loop, or be animated with keyframes: position, size, rotation, skew, opacity, colors, line, blur, shadow and more, each with ready-made easing or a curve you draw. The timeline shows when every object is there; drag a bar to move all it does, or its ends to trim it. Export as video, GIF, or video with a transparent background.
  - *Parent* moves an object with another. *Path* moves it along any shape's outline, turned with it if you like.
  - *Text reveal* brings words in by letter, word or line. *Trim start* and *Trim end* draw a line on and off.
  - *Wiggle* keeps something moving slightly by itself.
  - An animated component plays in each of its instances, with a start and speed of its own.
  - *Motion blur*, under **More**, applies to exports and videos.
- **Opacity masks.** Show an object only where another one is, or by how bright that one is, moving or not.

A design includes 31 typefaces, so it looks the same on every computer. Frames export as `.png`, `.svg` or PDF, or can be copied as CSS.

**Publications** have single or facing pages with margins, columns, bleed and a baseline grid. Master pages repeat elements, and `{page}`, `{pages}`, `{heading}` and `{contents}` are filled in automatically. Text flows between linked frames, and commonplace can add pages for overset text. PDF export supports reading, print shops (bleed, crop marks, black text in black ink only) and folded booklets.
