# commonDesign

commonDesign is a vector editor for posters, social images, logos, screen mockups, animations and print publications.

![A poster, a square post and a ticket in commonDesign](../images/design.webp)

## Start a design

Everything is drawn on **frames**. Add one from the toolbar at a standard size (poster, social post, story, phone, tablet, laptop, slide), or press F and drag for any size. A design can hold many frames, for example every size of one campaign.

### Tools

| Tool | Key |
|---|---|
| Select | V |
| Pan | H |
| Frame | F |
| Rectangle | R |
| Ellipse | O |
| Polygon or star | S |
| Text | T |
| Line | L |
| Pen: click for corners, drag for curves | P |
| Freehand | B |

## Style objects

Select an object to see its settings on the right.

- **Fill** can be solid, a gradient of up to 12 colors, a pattern or an image.
- **Line** has width, dashes, arrowheads, caps, joins, and profiles such as tapered, brush and broad pen.
- **Appearance** has opacity, blend mode, blur, shadow and masks.
- **Text** has 31 typefaces, which look the same on every computer, and can run along a shape’s outline.

**Document colors** are named colors. Changing one updates everything that uses it.

## Edit shapes

Double-click a path to edit its points. The **Modify** menu can:

| Command | Result |
|---|---|
| Combine | Joins, subtracts, intersects or excludes shapes |
| Simplify, Smooth, Round corners, Offset | Changes the path’s points |
| Outline stroke | Turns a line into a filled shape |
| Convert text to shapes | Makes letters editable as paths |
| Join paths | Connects two open paths |
| Blend steps | Creates shapes in between two others |
| Repeat… | Copies in a grid, around a point, or mirrored |
| Trace to shapes… | Turns an image, such as a logo or a scan, into paths |

**Use the bottom layer as a mask** clips other layers to a shape. An **opacity mask** shows an object only where another one is, or by how bright it is.

## Lay out automatically

- **Auto layout** arranges the objects in a frame in a row or column with an even gap and padding, and adjusts when content changes. Under **Layout**, choose a direction.
- **Constraints** decide what an object does when its frame is resized: stay left, stay right, center, stretch or scale.

## Reuse with components

Select objects and choose **Create component**, then insert instances of it. Changing the component updates every instance. Each instance can have its own text. **Detach** turns one back into ordinary shapes.

## Prototype

Under **On click**, link an object to another frame with a transition. **Preview the prototype** plays it.

## Animate

Choose **Animate the objects on a frame** to open the timeline.

1. Select an object and choose how it enters, exits or loops.
2. For more control, move the playhead and change the object, which adds a keyframe. Position, size, rotation, color, blur and most other properties can be animated.
3. Drag a bar to move an animation, or its ends to trim it.

| Setting | What it does |
|---|---|
| Easing | How the change speeds up and slows down, from presets or a curve you draw |
| Parent | Moves with another object |
| Path | Moves along the outline of a shape |
| Text reveal | Shows text by letter, word or line |
| Trim start, Trim end | Draws a line on and off |
| Wiggle | Keeps an object moving slightly |
| Motion blur | Applied to exports |

An animated component plays in each instance, with its own start and speed. Animated frames can be placed in [commonVideo](video.md).

## Publications

**New → Publication** is for newsletters, booklets and reports. It adds pages in order, single or facing, with margins, columns, bleed and a baseline grid.

- **Masters** repeat elements such as page numbers. `{page}`, `{pages}`, `{heading}` and `{contents}` are filled in automatically.
- **Text frame** adds a box for text. Text frames link together, so a story flows from one to the next. If there’s more text than space, commonplace offers to add pages.
- **Import a document…** brings in a commonDocs document as a story, which you can update later.

### Print

| Purpose | What the PDF contains |
|---|---|
| For reading or sending | One page per sheet, or facing pages side by side |
| For a print shop | Bleed, optional crop marks, and black text in black ink only |
| Folded booklet | Pages ordered for printing on both sides and folding |

## Files and limits

| | Formats |
|---|---|
| Imports | `.svg` as editable shapes |
| Exports | `.png`, `.svg`, `.pdf`, `.mp4`, `.gif`, `.webm` with a transparent background, CSS for one object |

A publication can have up to 400 pages.

## Keyboard shortcuts

| Keys | Action |
|---|---|
| Mod+D | Duplicate |
| Mod+G, Mod+Shift+G | Group, ungroup |
| Mod+Alt+C, Mod+Alt+V | Copy and paste style |
| `]` and `[` | Bring to front, send to back |
| Enter | Edit text |
| Space | Hold to pan, or play an animation in the timeline |
