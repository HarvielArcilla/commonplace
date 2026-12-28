# Supported files

Any file can be added, shared and stored, up to 100 MB each by default. This page lists what else commonplace can do with each type.

- **Edited in place** means that commonplace opens a file in a folder on your computer and saves changes to the same file, preserving any content it doesn’t support. In the Drive, the same file can be imported as a document to edit together, and exported again.
- **View only** means that the file opens in commonplace for viewing.

An edited type that’s kept in the Drive in its own format opens for viewing in the app that edits it.

## Edited

| Type | Files | In place | Exports |
|---|---|---|---|
| Documents | `.docx` `.docm` `.dotx` `.dotm` `.odt` `.ott` `.md` | yes | `.docx` `.odt` `.pdf` `.md`, a web page |
| Older documents | `.doc` `.dot` `.rtf` | imported, saved in a current format | as above |
| Spreadsheets | `.xlsx` `.xlsm` `.xltx` `.xltm` `.ods` `.ots` `.csv` `.tsv` | yes | `.xlsx` `.ods` `.csv` |
| Older spreadsheets | `.xls` `.xlt` | imported, saved in a current format | as above |
| Presentations | `.pptx` `.pptm` `.potx` `.ppsx` `.ppsm` `.odp` `.otp` | yes | `.pptx` `.odp` `.pdf` |
| Older presentations | `.ppt` `.pps` `.pot` | imported, saved in a current format | as above |
| Notebooks | `.ipynb` `.Rmd` `.qmd` | yes | `.ipynb` |
| Calendars | `.ics` | yes | `.ics` |
| Contacts | `.vcf` | yes | `.vcf` |
| Boards | `.excalidraw` `.drawio` | yes | `.svg` `.png` `.excalidraw` `.drawio` |
| Other diagrams | `.vsdx` `.mmd` | imported as whiteboards | as above |
| Databases | `.sqlite` `.db` `.gpkg` | yes: rows and SQL queries | |
| Code and plain text | more than one hundred languages, [listed here](LANGUAGES.md) | yes | unchanged |
| Photos | `.jpg` `.png` `.webp` | yes, with earlier versions kept | a new image |
| Camera RAW | `.cr2` `.cr3` `.nef` `.arw` `.dng` `.raf` `.rw2` `.orf` `.pef` and more | edited without changing the file | a new image |
| Video | `.mp4` `.mov` `.webm` `.mkv` | yes, with earlier versions kept | a new video, or the timeline for another editor (`.fcpxml` `.edl`) |
| Songs | `.mid` `.musicxml` `.mxl` `.dawproject` | imported as songs | `.wav` `.m4a` `.ogg`, stems, `.mid` `.dawproject` |
| Photoshop | `.psd` `.psb` | imported as paintings with their layers | `.psd` |
| PDF | `.pdf` | pages, forms, notes, signatures, redaction | `.pdf`, highlights as Markdown |
| Tables | Notion databases, and any `.csv` as a new table | | `.csv`, printed records as `.pdf` |
| Designs and publications | `.svg` is imported as shapes | | `.png` `.svg` `.pdf` (including print-ready files and booklets), `.mp4` `.gif` `.webm` for animations |
| Editable 3D models | `.step` `.stp` are imported as solids | | `.step` `.3mf` `.stl` `.obj`, drawings as `.pdf` `.svg` `.dxf` |
| Maps | `.gpx` `.tcx` `.fit` `.kml` `.kmz` `.geojson` `.topojson` are imported as places, routes and areas | | `.gpx` `.kml` `.geojson` `.png` |
| Dashboards | created from the files above | | `.pdf` |
| Notes and pages from other apps | Notion exports (`.zip`), Obsidian vaults with `.canvas`, Google Takeout | imported with their links | |
| Projects | Jira and Trello exports (`.csv`, `.json`) are imported | | `.csv` `.md` |

Text in images and scanned PDFs is searchable and can be copied. Audio and video can be transcribed to a page.

Web pages, Markdown, LaTeX, Graphviz, Mermaid, AsciiDoc and reStructuredText show a live preview while you type.

## View only

| Type | Files |
|---|---|
| Books | `.epub` `.mobi` `.azw3` `.fb2` (without DRM), comics as `.cbz` |
| Other images | `.psd` `.psb` `.tif` `.heic` `.avif` `.gif` `.bmp` `.svg` |
| 3D models | `.stl` `.obj` `.ply` `.3mf` `.glb` `.gltf` `.fbx` `.dae` `.usdz` |
| CAD | `.step` `.iges` `.brep` solids, `.dxf` drawings |
| Maps, routes and rides | `.gpx` `.tcx` `.fit` `.kml` `.kmz` `.geojson` `.topojson` |
| Data | `.parquet` `.arrow` `.feather` `.avro` `.jsonl` `.npy` `.npz` `.safetensors` `.h5` `.nc4` |
| Statistics | Stata `.dta`, SPSS `.sav`, SAS `.sas7bdat` `.xpt`, R `.rds` `.rda`, MATLAB `.mat` |
| Mail | `.eml` `.emlx` `.mbox`, Outlook `.msg` `.pst` `.ost` |
| Audio | `.mp3` `.m4a` `.wav` `.flac` `.ogg` `.opus` `.aif`, and SoundFonts (`.sf2`) |
| Archives | `.zip` `.tar` `.gz` `.bz2` `.xz`, browsed like a folder |
| Fonts | `.ttf` `.otf` `.woff` `.woff2` |
| Embedded previews only | Apple’s `.pages` `.numbers` `.key`, and `.sketch` `.procreate` `.kra` `.ora` `.ai` |

## Stored without a viewer

`.dwg`, `.blend`, `.cbr`, `.7z` and `.rar` can be stored, shared and downloaded, and open in another app.

## Files kept in their own format

Word, Excel, PowerPoint and OpenDocument files, calendars, contacts, maps and diagrams can stay as they are in your Drive. They open for viewing in the app for that type. **Edit together** creates a version that several people can edit, and leaves the original as it is.

SQLite databases on your computer are edited in place, including SQL queries and tables with a million rows.
