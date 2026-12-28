# commonBoard

commonBoard is an open canvas for sticky notes, diagrams and drawing. You see everyone’s cursor, and connectors stay attached when you move shapes.

![A flowchart in commonBoard](../images/board.webp)

## Tools

| Tool | Key | Use it to |
|---|---|---|
| Select | V | Move, resize and select. Drag across an empty area to select several |
| Pan | H | Move the canvas. Holding Space does the same |
| Sticky note | S | Add a note |
| Rectangle | R | Draw a box |
| Ellipse | O | Draw an ellipse |
| Text | T | Add text. Double-clicking an empty area does the same |
| Arrow | A | Draw a loose arrow |
| Line | L | Draw a line |
| Connector | C | Join two shapes with a line that follows them |
| Draw | P | Draw freehand |

**From another file…** adds an image, chart, slide, map or design.

## Make a diagram

**Shapes** has sets for flowcharts, organization charts, and networks and cloud services. Drag between shapes with the connector tool to join them. **Connector style** sets a straight or elbow line and which ends have arrows.

**Auto-arrange** lays out connected shapes from top to bottom or left to right.

**Diagram from text** converts a Mermaid flowchart to shapes you can edit:

```
flowchart TD
  Idea --> Review{Approved?}
  Review -- Yes --> Build
  Review -- No --> Idea
```

Only Mermaid flowcharts can be converted. Other Mermaid diagrams can be written and previewed in [commonCode](code.md).

## Behavior when working together

Everyone can move and edit different shapes at once. If two people move the same shape at the same moment, one position is used for everyone. Text inside a shape merges like a document. Undo reverses only your own changes.

## Files

| | Formats |
|---|---|
| Opens and saves in place | `.excalidraw`, `.drawio` |
| Imports | `.vsdx` (Visio), `.mmd` (Mermaid flowcharts) |
| Exports | `.png` (at twice the size), `.svg`, `.drawio`, `.excalidraw` |

## Keyboard shortcuts

| Keys | Action |
|---|---|
| Mod+D | Duplicate |
| Mod+C, Mod+V | Copy and paste |
| Enter | Edit the text in a shape |
| `]` and `[` | Bring to front, send to back |
| Delete | Delete the selection |
| Esc | Deselect |
