# Security, as tested

What we've attacked in commonplace, what gave way, and what hasn't been tried. [PRIVACY.md](PRIVACY.md) says who can see what; this is about somebody who means harm. We did this ourselves: it isn't an outside review, and one is still to be had.

Found something? Open an issue, or write to the maintainer first if it could be used against people.

## Who it's about

| Who | What they can send |
|---|---|
| **Someone whose file you open** | A file made to break the program that reads it, or a web page |
| **Someone who writes to you** | An email |
| **Someone in a file with you** | Any change at all, not only the ones the app would make, and any message |
| **A stranger on the network** | Anything, to a computer that takes connections (a relay above all) |
| **Another program on your computer** | What it can say to commonplace. A program running as you can already read your files, so this only covers not making it worse |

## December 2026 (0.7.2)

Found and fixed, worst first:

| What | What it did | Now |
|---|---|---|
| A web page in a folder you open | It could read the files beside it, and tell the network your address through a video-call connection, though it isn't allowed the network | It's shown with no origin of its own, and without what makes such connections. It still loads its own parts and keeps what it saves |
| A shape on a board or a design | A number, a color or a name could hold markup that became part of the drawing, and of an exported `.svg` | Numbers are numbers and colors are colors when they're read |
| A change with the wrong kinds of values, from someone who can edit | The file couldn't be opened by anyone (19 kinds of file) | Every kind of file opens with whatever is in it, and leaves out what makes no sense (`core/maps.js`) |
| A table cell two billion columns wide, in a Word file or from someone in the document | Took all the memory there is | 200 columns at most |
| An email of blank lines, or of nested or unclosed tags | Held the app up for seconds to minutes | Read once from beginning to end |
| A calendar, a contact, subtitles, a drawing of drawings, Office files with unclosed tags | The same | The same |
| A pattern of many stars, in a folder's rules or a formula | The same, for everyone in it | Steps in proportion to the length. For rules, that it says the same as before is proved ([Glob.lean](../proofs/Glob.lean)) |
| A relay asked for the same thing over and over, by someone who reads none of it | Filled its memory | It answers no faster than it's listened to |
| A relay given millions of boxes with nothing in them | Filled its disk with files its limit didn't count | Each counts for what it takes |
| A message that isn't a request, on the AI tools' socket | Stopped the app | Answered as a mistake |
| Someone's cursor color | Could hold any style | Is a color |
| Libraries with known holes, Electron's certificates among them | | Updated |

The packaged app also no longer takes options that make Electron load other code, or that attach a debugger to it.

What held: windows have no way to the system but the list of things they may ask for; nothing from a file runs in them; links only open web and mail addresses; a page or a zip can't reach outside its folder; zips unpack to no more than they say; Python objects in data files aren't loaded; someone who can only read can't change anything, whatever they send.

## Since then (for 0.8.0)

- **Books are laid out in a window of their own**, never shown, with no way to ask for anything but the book it's given. It closes when it's been idle, and when commonplace locks.
- **Which typefaces are on your computer** can only be asked by the app's own pages, for choosing one. Sites and files can't.
- **A dashboard keeps what its tiles came to**, so people without the file behind one still see the figure. It's the total that's shown, never the rows, but it is something from that file: put a tile on a shared dashboard only if its total is fine to share. The same goes for a design laid over a video: only what's on that frame goes along, not the rest of the design.
- Dashboards, records on paper, publications and motion are read the same careful way as everything else (`test/dashboard`, `table-pages`, `publication`, `motion`).

## Kept from coming back

- `test/hostile-files.test.js`: files that ask for a lot, files with bytes changed, every app with values of the wrong kinds, and drawings and charts with markup in every field.
- `test/hostile-peers.test.js`: 6,000 messages of nonsense from someone in a file, damaged changes, presence, and a relay's strangers.
- [Pieces.lean](../proofs/Pieces.lean): a stream says the same however it's cut up.

By hand, before a release: 35 kinds of file with 1,500 random changes each, 60 files made to ask for a lot, and a page that tries every way we know to reach the network.

## Known, and not fixed

- **A Markdown file can be written to hold the app up for some seconds.** The library that reads it takes far longer for a few odd patterns.
- **An animated or a very large picture** is decoded by Chromium, and as safe as that is.
- **Anyone who is, or was, in a file a relay keeps** can add to its box, up to the relay's limit.
- **Someone removed from a file** can still see who's online with it, and their addresses ([DEBT.md](DEBT.md)).
- **A notebook's code runs as you.** It asks first, each time a notebook is new to you. It isn't in a box.
- **The builds aren't signed with a paid certificate**, and updates install by themselves only once a release key is set up ([README](../README.md#signed-releases)).

## Not tried

macOS and Windows (everything above was on Linux), the cryptography itself beyond its own tests, Hyperswarm and Chromium, and somebody with your computer in hand while it's unlocked.
