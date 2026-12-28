# commonMaps

commonMaps holds places, routes and areas with names, notes and colors. Everyone the map is shared with can edit it, and it opens the route files that watches and map apps save.

![A walk from Zurich’s main station to Zollikon in commonMaps, with its distance and elevation](../images/map.webp)

## Add to a map

| Tool | How to use it |
|---|---|
| Add a place | Click where it is |
| Draw a route | Click along it, then double-click to finish |
| Draw an area | Click around it, then double-click to finish |
| Measure a distance | Click from point to point. Nothing is added to the map |

Press Enter to finish a route or an area, Backspace to remove its last point, and Esc to cancel. Afterward, drag a point to move it.

**Search places** finds 23,000 towns and cities without a connection. It also accepts coordinates, such as `47.37, 8.54`.

## Organize with layers

Layers group places. Show or hide one, or choose **Add new items here** to make it the destination for what you add. Each imported file becomes its own layer.

## See the details

Select a route to see its length and elevation gain, or an area to see its size and perimeter. Any item can have notes.

## The background

Zoomed out, the world is a globe. Zoomed in, it’s a street map, if you allow it. The first time, commonplace asks **Show streets**.

> [!NOTE]
> Streets come from [OpenFreeMap](https://openfreemap.org), a free service that receives your IP address and the area you view. The area around a file’s own places is saved, so opening it again requests nothing.

Without streets, the map still shows coastlines, borders and towns. To turn streets off, or keep the map flat on a slower computer, open **Settings → Appearance and language → Maps**.

## Use routes from other apps

| From | Save as |
|---|---|
| Garmin Connect, Strava, Komoot, AllTrails, most watches | `.gpx`, `.tcx` or `.fit` |
| Google Earth, Google My Maps | `.kml` |
| QGIS and other mapping software | `.geojson` |

Add the file to your Drive to see its distance, elevation and time. **Edit together** creates a map from it that you can change.

Google Maps and Apple Maps don’t save directions as a file. For Google, draw the route in [Google My Maps](https://www.google.com/mymaps) and export it as KML. commonMaps doesn’t calculate walking or driving directions.

## Put a map in another file

In a document, spreadsheet, presentation, whiteboard or design, choose **From another file…** and select the map. It’s updated only when someone chooses to update it.

## Files and limits

| | Formats |
|---|---|
| Imports | `.gpx`, `.tcx`, `.fit`, `.kml`, `.kmz`, `.geojson`, `.topojson` |
| Exports | `.gpx`, `.kml`, `.geojson`, `.png` |

One file can add up to 5,000 items, and one route can have up to 100,000 points.
