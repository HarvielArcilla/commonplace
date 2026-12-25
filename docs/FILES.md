# Kinds of file

Any file can be added, shared and kept, up to 100 MB each (a setting). This is what commonplace does with each kind besides that.

- **Edited in place** means a file in a folder of your own: commonplace opens it, and saves to that same file, leaving what it doesn't understand as it was. In the Drive, the same file comes in as a document people edit together, and can be exported again.
- **Shown** means it opens in commonplace, to look at.

## Edited

| Kind | Files | In place | Exports |
|---|---|---|---|
| Documents | `.docx` `.docm` `.dotx` `.dotm` `.odt` `.ott` `.md` | yes | `.docx` `.odt` `.pdf` `.md`, a web page |
| Older documents | `.doc` `.dot` `.rtf` | read, saved as a new kind | as above |
| Spreadsheets | `.xlsx` `.xlsm` `.xltx` `.xltm` `.ods` `.ots` `.csv` `.tsv` | yes | `.xlsx` `.ods` `.csv` |
| Older spreadsheets | `.xls` `.xlt` | read, saved as a new kind | as above |
| Presentations | `.pptx` `.pptm` `.potx` `.ppsx` `.ppsm` `.odp` `.otp` | yes | `.pptx` `.odp` `.pdf` |
| Older presentations | `.ppt` `.pps` `.pot` | read, saved as a new kind | as above |
| Notebooks | `.ipynb` `.Rmd` `.qmd` | yes | `.ipynb` |
| Calendars | `.ics` | yes | `.ics` |
| Contacts | `.vcf` | yes | `.vcf` |
| Boards | `.excalidraw` `.drawio` | yes | `.svg` `.png` `.excalidraw` `.drawio` |
| Diagrams from elsewhere | `.vsdx` `.mmd` | come in as boards | as above |
| Databases | `.sqlite` `.db` `.gpkg` | yes: rows, and questions in SQL | |
| Code and plain text | over a hundred languages, [listed here](LANGUAGES.md) | yes | as it is |
| Photos | `.jpg` `.png` `.webp` | yes, earlier versions kept | a new picture |
| Video | `.mp4` `.mov` `.webm` `.mkv` | yes, earlier versions kept | a new video, or the cut for another editor (`.fcpxml` `.edl`) |
| Songs | `.mid` `.musicxml` `.mxl` `.dawproject` | come in as songs | `.wav` `.m4a` `.ogg`, a file for each track, `.mid` `.dawproject` |
| Photoshop | `.psd` `.psb` | come in as paintings, layer for layer | `.psd` |
| PDF | `.pdf` | pages, forms, notes, signatures, redaction | `.pdf`, highlights as Markdown |
| Tables | Notion databases, and any `.csv` as a new table | | `.csv`, records laid out as `.pdf` |
| Designs and publications | `.svg` comes in as shapes | | `.png` `.svg` `.pdf` (for a print shop, or to fold), `.mp4` `.gif` `.webm` when it moves |
| 3D models to change | `.step` `.stp` come in as solids to go on from | | `.step` `.3mf` `.stl` `.obj`, drawings as `.pdf` `.svg` `.dxf` |
| Dashboards | made from the files above | | `.pdf` |
| Notes and pages from elsewhere | Notion exports (`.zip`), Obsidian vaults with `.canvas`, Google Takeout | come in with their links | |
| Projects | Jira and Trello exports (`.csv`, `.json`) come in | | `.csv` `.md` |

The words in pictures and scanned PDFs are found by search, and can be copied out. What's said in a sound or a video can be written down as a page.

Text written to be drawn (web pages, Markdown, LaTeX, Graphviz, Mermaid, AsciiDoc, reStructuredText) shows beside what it looks like as you type.

## Shown

| Kind | Files |
|---|---|
| Books | `.epub` `.mobi` `.azw3` `.fb2` (without DRM), comics as `.cbz` |
| Camera RAW | `.cr2` `.cr3` `.nef` `.arw` `.dng` `.raf` `.rw2` `.orf` `.pef` and more |
| Other pictures | `.psd` `.psb` `.tif` `.heic` `.avif` `.gif` `.bmp` `.svg` |
| 3D models | `.stl` `.obj` `.ply` `.3mf` `.glb` `.gltf` `.fbx` `.dae` `.usdz` |
| CAD | `.step` `.iges` `.brep` solids, `.dxf` drawings |
| Maps and tracks | `.gpx` `.kml` `.kmz` `.geojson` `.topojson` |
| Data | `.parquet` `.arrow` `.feather` `.avro` `.jsonl` `.npy` `.npz` `.safetensors` `.h5` `.nc4` |
| Statistics | Stata `.dta`, SPSS `.sav`, SAS `.sas7bdat` `.xpt`, R `.rds` `.rda`, MATLAB `.mat` |
| Mail | `.eml` `.emlx` `.mbox`, Outlook `.msg` `.pst` `.ost` |
| Sound | `.mp3` `.m4a` `.wav` `.flac` `.ogg` `.opus` `.aif`, and SoundFonts (`.sf2`) to play |
| Archives | `.zip` `.tar` `.gz` `.bz2` `.xz`, looked into like a folder |
| Fonts | `.ttf` `.otf` `.woff` `.woff2` |
| Previews saved inside the file | Apple's `.pages` `.numbers` `.key`, and `.sketch` `.procreate` `.kra` `.ora` `.ai` |

## Kept, but not shown yet

`.dwg`, `.blend`, `.cbr`, `.7z` and `.rar` are stored, shared and downloaded like the rest, and open in the app you have for them.
