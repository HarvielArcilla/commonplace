# Code languages

commonCode opens any text file under 8 MB. It picks the language from the file's name, the same way for everyone editing it, and shows it in the status line. A file it doesn't recognise opens as plain text: still editable and synced, just without colours. Nothing runs in commonCode; Python and R run in commonNotebook.

Some text is written to be drawn. Web pages, Graphviz (.dot, .gv), Mermaid (.mmd, .mermaid), R Markdown and Quarto (.Rmd, .qmd), AsciiDoc (.adoc, .asciidoc, .asc), reStructuredText (.rst) and LaTeX (.tex, .ltx, .latex) open side by side with what they look like, and that follows your edits. LaTeX shows its words, structure and maths (drawn with KaTeX) until you press Typeset, then its real pages, made by the TeX on your computer.

The list comes from CodeMirror's language data (`@codemirror/language-data`), bundled into the app, so it works offline. When that package is updated, regenerate this list.

## Full support

Parsed, not just coloured: highlighting that understands the structure, code folding, and smarter indentation. HTML, CSS and SQL also suggest tags, properties and keywords as you type.

| Language | File names |
|---|---|
| C | .c, .h, .ino |
| C++ | .cpp, .c++, .cc, .cxx, .hpp, .h++, .hh, .hxx |
| CQL | .cql |
| CSS | .css |
| Go | .go |
| HTML | .html, .htm, .handlebars, .hbs |
| Java | .java |
| JavaScript | .js, .mjs, .cjs |
| Jinja | .j2, .jinja, .jinja2 |
| JSON | .json, .map |
| JSX | .jsx |
| LESS | .less |
| Liquid | .liquid |
| Markdown | .md, .markdown, .mkd |
| PHP | .php, .php3, .php4, .php5, .php7, .phtml |
| PLSQL | .pls |
| Python | .BUILD, .bzl, .py, .pyw · files named BUCK or BUILD |
| Rust | .rs |
| Sass | .sass |
| SCSS | .scss |
| SQL | .sql |
| TSX | .tsx |
| TypeScript | .ts, .mts, .cts |
| Vue | .vue |
| WebAssembly | .wat, .wast |
| XML | .xml, .xsl, .xsd, .svg |
| YAML | .yaml, .yml |

## Highlighting

Coloured by CodeMirror's older line-by-line modes: keywords, strings, comments and numbers. No folding or structure-aware indentation.

| Language | File names |
|---|---|
| APL | .dyalog, .apl |
| ASN.1 | .asn, .asn1 |
| Asterisk | files named extensions.conf |
| Brainfuck | .b, .bf |
| C# | .cs |
| Clojure | .clj, .cljc, .cljx |
| ClojureScript | .cljs |
| Closure Stylesheets (GSS) | .gss |
| CMake | .cmake, .cmake.in · files named CMakeLists.txt |
| Cobol | .cob, .cpy |
| CoffeeScript | .coffee |
| Common Lisp | .cl, .lisp, .el |
| Crystal | .cr |
| Cypher | .cyp, .cypher |
| Cython | .pyx, .pxd, .pxi |
| D | .d |
| Dart | .dart |
| diff | .diff, .patch |
| Dockerfile | files named Dockerfile |
| DTD | .dtd |
| Dylan | .dylan, .dyl, .intr |
| ECL | .ecl |
| edn | .edn |
| Eiffel | .e |
| Elm | .elm |
| Erlang | .erl |
| F# | .fs |
| Factor | .factor |
| Forth | .forth, .fth, .4th |
| Fortran | .f, .for, .f77, .f90, .f95 |
| Gas | .s |
| Gherkin | .feature |
| Groovy | .groovy, .gradle · files named Jenkinsfile |
| Haskell | .hs |
| Haxe | .hx |
| HXML | .hxml |
| IDL | .pro |
| JSON-LD | .jsonld |
| Julia | .jl |
| Kotlin | .kt, .kts |
| LaTeX | .text, .ltx, .tex |
| LiveScript | .ls |
| Lua | .lua |
| Mathematica | .m, .nb, .wl, .wls |
| Mbox | .mbox |
| mIRC | .mrc |
| Modelica | .mo |
| MscGen | .mscgen, .mscin, .msc |
| MsGenny | .msgenny |
| MUMPS | .mps |
| Nginx | files named nginx….conf |
| NSIS | .nsh, .nsi |
| NTriples | .nt, .nq |
| Objective-C | .m |
| Objective-C++ | .mm |
| OCaml | .ml, .mli, .mll, .mly |
| Octave | .m |
| Oz | .oz |
| Pascal | .p, .pas |
| Perl | .pl, .pm |
| PGP | .asc, .pgp, .sig |
| Pig | .pig |
| PowerShell | .ps1, .psd1, .psm1 |
| Properties files | .properties, .ini, .in |
| ProtoBuf | .proto |
| Pug | .pug, .jade |
| Puppet | .pp |
| Q | .q |
| R | .r, .R |
| RPM Spec | .spec |
| Ruby | .rb · files named Gemfile or Rakefile |
| SAS | .sas |
| Scala | .scala |
| Scheme | .scm, .ss |
| Shell | .sh, .ksh, .bash · files named PKGBUILD |
| Sieve | .siv, .sieve |
| Smalltalk | .st |
| SML | .sml, .sig, .fun, .smackspec |
| SPARQL | .rq, .sparql |
| Squirrel | .nut |
| Stylus | .styl |
| Swift | .swift |
| SystemVerilog | .v, .sv, .svh |
| Tcl | .tcl |
| Textile | .textile |
| TOML | .toml |
| Troff | .1, .2, .3, .4, .5, .6, .7, .8, .9 |
| TTCN | .ttcn, .ttcn3, .ttcnpp |
| TTCN_CFG | .cfg |
| Turtle | .ttl |
| VB.NET | .vb |
| VBScript | .vbs |
| Velocity | .vtl |
| Verilog | .v |
| VHDL | .vhd, .vhdl |
| Web IDL | .webidl |
| XQuery | .xy, .xquery, .xq, .xqm, .xqy |
| Xù | .xu |
| Yacas | .ys |
| Z80 | .z80 |

## Notes

- `.sql` files use general SQL. CodeMirror also knows MySQL, MariaDB, PostgreSQL, SQLite and MS SQL, but a file name can't say which one a file is written for, so those aren't picked yet.
- A few languages CodeMirror knows (EBNF, HTTP, Angular templates and others) have no file name of their own, so they never come up.

## Everything else

Any other text file (.txt, .log, .env, config files without a known name and so on) opens as plain text. Files that aren't text, or are over 8 MB, are kept as uploads instead.
