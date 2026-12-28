# commonSolids

commonSolids makes 3D parts with exact dimensions, for 3D printing and manufacturing. A model is a list of steps. Change one and everything after it is recalculated.

![A flange with a ring of bolt holes in commonSolids](../images/solids.webp)

## Make a part

1. Press S for a sketch and choose a plane or a flat face.
2. Draw a closed shape, and add dimensions until it’s fully constrained.
3. Press E to extrude it.
4. Add holes, fillets and other steps.

Or start from a template: a box with a lid, a bracket, a flange or a knob.

## Sketch

| Tool | Key | | Tool | Key |
|---|---|---|---|---|
| Select and move | V | | Slot | U |
| Line | L | | Point, for holes | `.` |
| Rectangle | R | | Text | T |
| Center rectangle | Shift+R | | Dimension | D |
| Circle | C | | Trim | X |
| Arc | A | | Fillet a corner | F |
| Spline | S | | Mirror | M |
| Ellipse | E | | Project model edges | J |
| Polygon | P | | Construction line | G |

While drawing, type a number to set a length. Items in blue can still move. Items in red have constraints that conflict.

**Constraints** are coincident, on object, midpoint, horizontal, vertical, parallel, perpendicular, tangent, equal, concentric, symmetric and fixed.

### Parameters and formulas

Any dimension can be a formula, with units:

```
width / 2 + wall
3 in
```

Add names such as `width` under **Parameters**. Changing one updates the whole model.

## Steps

| Group | Steps |
|---|---|
| From a sketch | Extrude, revolve, sweep, loft |
| Shaping | Hole, fillet, chamfer, shell, draft, push or pull, thread |
| Patterns | Mirror, linear pattern, circular pattern |
| Bodies | Combine, split, move, scale, mate, remove |
| Ready-made | Box, cylinder, sphere, torus, coil, gear, fastener, a STEP file or another model |

A hole can be plain, tapped, counterbored or countersunk, at standard screw sizes. Steps that add material can join, cut, intersect, or create a new body.

Select a step to edit it. **Suppress** calculates the model without it. Drag a step, or press Alt+↑ or Alt+↓, to change the order. A step with an error is marked with the reason.

## Check the model

Click a face or edge to measure it. With a material chosen, commonSolids shows the weight. **Section view** shows the interior without cutting the model, and **Check interference** finds bodies that overlap.

## Drawings

A drawing is a sheet with views, sections, dimensions, notes and a parts list. They follow the model when it changes. Drawings export as `.pdf`, `.svg` or `.dxf`.

## Files

| Format | Use it for |
|---|---|
| `.step` | Other CAD programs and machine shops. Imports and exports exact geometry |
| `.3mf` | 3D printing, with bodies and colors |
| `.stl` | 3D printing, shape only |
| `.obj` | 3D graphics programs |
| `.dxf` | Laser cutters |

STEP files import as solids you can add to and cut, but without the steps that made them. `.iges`, `.brep`, `.stl`, `.glb` and other 3D files open for viewing.

## Limits

One step can create up to 5,000 copies, and a thread can have up to 200 turns. A step that takes too long is stopped and says so.

## Keyboard shortcuts

| Keys | Action |
|---|---|
| S, E, R | Sketch, extrude, revolve |
| H, F, B | Hole, fillet, chamfer |
| M | Move |
| Home | Isometric view, or look straight at the sketch |
| Enter | Finish the step |
| Esc | Close the step, or deselect |
| Delete | Delete the open step |
