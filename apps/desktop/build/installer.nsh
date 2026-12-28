; "Open with commonplace" in Explorer, for the files it opens. It's offered
; beside what a file already opens with, and never made the default: that's
; for the person to choose. (The same list as the Mac's, in package.json;
; test/opens.test.js keeps the two alike.)

!macro offer ext
  WriteRegStr SHELL_CONTEXT "Software\Classes\.${ext}\OpenWithProgids" "commonplace.File" ""
  WriteRegStr SHELL_CONTEXT "Software\Classes\Applications\${APP_EXECUTABLE_FILENAME}\SupportedTypes" ".${ext}" ""
!macroend
!macro withdraw ext
  DeleteRegValue SHELL_CONTEXT "Software\Classes\.${ext}\OpenWithProgids" "commonplace.File"
!macroend

!macro eachKind Do
  !insertmacro ${Do} docx
  !insertmacro ${Do} docm
  !insertmacro ${Do} dotx
  !insertmacro ${Do} doc
  !insertmacro ${Do} odt
  !insertmacro ${Do} ott
  !insertmacro ${Do} rtf
  !insertmacro ${Do} md
  !insertmacro ${Do} markdown
  !insertmacro ${Do} xlsx
  !insertmacro ${Do} xlsm
  !insertmacro ${Do} xltx
  !insertmacro ${Do} xls
  !insertmacro ${Do} ods
  !insertmacro ${Do} ots
  !insertmacro ${Do} csv
  !insertmacro ${Do} tsv
  !insertmacro ${Do} pptx
  !insertmacro ${Do} pptm
  !insertmacro ${Do} potx
  !insertmacro ${Do} ppsx
  !insertmacro ${Do} ppt
  !insertmacro ${Do} odp
  !insertmacro ${Do} otp
  !insertmacro ${Do} pdf
  !insertmacro ${Do} ics
  !insertmacro ${Do} vcf
  !insertmacro ${Do} ipynb
  !insertmacro ${Do} rmd
  !insertmacro ${Do} qmd
  !insertmacro ${Do} drawio
  !insertmacro ${Do} dio
  !insertmacro ${Do} excalidraw
  !insertmacro ${Do} epub
  !insertmacro ${Do} mobi
  !insertmacro ${Do} azw3
  !insertmacro ${Do} fb2
  !insertmacro ${Do} cbz
  !insertmacro ${Do} jpg
  !insertmacro ${Do} jpeg
  !insertmacro ${Do} png
  !insertmacro ${Do} webp
  !insertmacro ${Do} gif
  !insertmacro ${Do} heic
  !insertmacro ${Do} tif
  !insertmacro ${Do} tiff
  !insertmacro ${Do} psd
  !insertmacro ${Do} dng
  !insertmacro ${Do} cr2
  !insertmacro ${Do} cr3
  !insertmacro ${Do} nef
  !insertmacro ${Do} arw
  !insertmacro ${Do} raf
  !insertmacro ${Do} orf
  !insertmacro ${Do} rw2
  !insertmacro ${Do} eml
  !insertmacro ${Do} emlx
  !insertmacro ${Do} mbox
  !insertmacro ${Do} msg
  !insertmacro ${Do} parquet
  !insertmacro ${Do} arrow
  !insertmacro ${Do} feather
  !insertmacro ${Do} avro
  !insertmacro ${Do} jsonl
  !insertmacro ${Do} sqlite
  !insertmacro ${Do} sqlite3
  !insertmacro ${Do} sav
  !insertmacro ${Do} dta
  !insertmacro ${Do} sas7bdat
  !insertmacro ${Do} rds
  !insertmacro ${Do} h5
  !insertmacro ${Do} npy
  !insertmacro ${Do} npz
  !insertmacro ${Do} stl
  !insertmacro ${Do} obj
  !insertmacro ${Do} ply
  !insertmacro ${Do} 3mf
  !insertmacro ${Do} glb
  !insertmacro ${Do} gltf
  !insertmacro ${Do} step
  !insertmacro ${Do} stp
  !insertmacro ${Do} iges
  !insertmacro ${Do} igs
  !insertmacro ${Do} dxf
  !insertmacro ${Do} gpx
  !insertmacro ${Do} kml
  !insertmacro ${Do} kmz
  !insertmacro ${Do} geojson
  !insertmacro ${Do} topojson
  !insertmacro ${Do} tcx
  !insertmacro ${Do} fit
  !insertmacro ${Do} txt
  !insertmacro ${Do} log
  !insertmacro ${Do} json
  !insertmacro ${Do} yaml
  !insertmacro ${Do} yml
  !insertmacro ${Do} toml
  !insertmacro ${Do} xml
  !insertmacro ${Do} tex
  !insertmacro ${Do} bib
  !insertmacro ${Do} r
  !insertmacro ${Do} jl
  !insertmacro ${Do} sql
  !insertmacro ${Do} css
  !insertmacro ${Do} ts
  !insertmacro ${Do} tsx
  !insertmacro ${Do} jsx
  !insertmacro ${Do} go
  !insertmacro ${Do} rs
  !insertmacro ${Do} java
  !insertmacro ${Do} c
  !insertmacro ${Do} h
  !insertmacro ${Do} cpp
  !insertmacro ${Do} hpp
  !insertmacro ${Do} cs
  !insertmacro ${Do} swift
  !insertmacro ${Do} kt
  !insertmacro ${Do} lua
!macroend

!macro customInstall
  WriteRegStr SHELL_CONTEXT "Software\Classes\commonplace.File" "" "commonplace"
  WriteRegStr SHELL_CONTEXT "Software\Classes\commonplace.File\DefaultIcon" "" "$INSTDIR\${APP_EXECUTABLE_FILENAME},0"
  WriteRegStr SHELL_CONTEXT "Software\Classes\commonplace.File\shell\open\command" "" '"$INSTDIR\${APP_EXECUTABLE_FILENAME}" "%1"'
  WriteRegStr SHELL_CONTEXT "Software\Classes\Applications\${APP_EXECUTABLE_FILENAME}\shell\open\command" "" '"$INSTDIR\${APP_EXECUTABLE_FILENAME}" "%1"'
  !insertmacro eachKind offer
  System::Call 'shell32::SHChangeNotify(i 0x08000000, i 0, i 0, i 0)'
!macroend

!macro customUnInstall
  !insertmacro eachKind withdraw
  DeleteRegKey SHELL_CONTEXT "Software\Classes\commonplace.File"
  DeleteRegKey SHELL_CONTEXT "Software\Classes\Applications\${APP_EXECUTABLE_FILENAME}"
  System::Call 'shell32::SHChangeNotify(i 0x08000000, i 0, i 0, i 0)'
!macroend
