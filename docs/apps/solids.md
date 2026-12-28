# commonSolids

commonSolids creates parametric 3D parts. A model is a list of steps, and changing one updates everything that follows.

![A flange with a ring of bolt holes in commonSolids](../images/solids.webp)

- **Sketches** contain lines, arcs, circles, slots and polygons with constraints and dimensions. Dimensions can be formulas in any unit and use named parameters: `width / 2 + wall`.
- **Steps** include extrude, revolve, sweep, loft, fillet, chamfer, shell, draft, threads, standard holes and fasteners, gears, patterns, mirrors and combined bodies. Bodies can be mated to each other and checked for interference.
- **Drawings** show views, sections and dimensions that follow the model, and a parts list. They export as PDF, SVG or DXF.

Models export as STEP, `.3mf`, `.stl` or `.obj`. STEP files import as editable solids.
