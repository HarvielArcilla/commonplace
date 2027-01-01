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

## December 2026 (0.8.1)

Another round: a dozen kinds of file with their numbers made absurd by someone who can edit them, opened in the running app, and everything new since 0.8.0.

| What | What it did | Now |
|---|---|---|
| A mailbox shared with someone | They could change the server it names, and your computer would have given it your password | The password only goes to the servers you signed in to, kept on your computer with it |
| Someone taken out of a file | Could still look up who was online with it, and their addresses | Everyone moves to a meeting place only those still in it can work out |
| A table cell that takes up less than nothing | The document stopped the window, and again each time commonplace started | At least one, at most 200 columns |
| A painting's stroke with a point a very long way off | The same | Marks are kept near the painting, and none draws more than a set number of dabs |
| Any other file that stops the window | Opened again at the next start | It's left closed, and says so. A window that stops answering can be opened again without its files |
| Markdown with thousands of marks and nothing closing them | Held the app up for seconds to minutes | Past more than anyone writes in a paragraph, they're letters |

What held: everything in the drawings, designs, songs, sheets, tables, notebooks and 3D models made absurd; a subject or a name with lines of its own in an email; invitations that try to change an event that isn't theirs; scans that say they're enormous. Reading scans, writing down speech and working out solids each happen in a thread that's stopped if it takes too long.

What it means that others can write to a file you have hasn't changed: they can make a mess of that file, and you can put it back from its history.

## Browser links

[Browser links](guide/browser-links.md) let someone without commonplace view a file, answer a form or comment. There were three questions: whether a link gives access to the file itself, whether something sent from a browser can do more than it should, and whether an always-on computer that shows a page can read it. We found no way that any of them happens.

What each party has:

| Who | Has | Can | Can’t |
|---|---|---|---|
| Someone with the link | The link’s own secret | View the page while the link is on. Answer the form, or comment once approved | Get the file, its keys, its history, membership or responses. Change anything else. Read what others send. Pose as your computer |
| An introduction server | IP addresses, random identifiers, sealed messages | Drop messages, so the link doesn’t open | Read them, change them, or stand between the browser and your computer |
| An always-on computer that shows the page while you’re off | The sealed page, how large it is, when it expires, when it’s opened and from which address, sealed answers, a hash of the password’s proof, and the key that signs for the link | Show an older version of the page than you last sent. Withhold it, or an answer | Read or change the page. Read or forge an answer without the link. Learn the password. See links left by someone else who uses the same computer |
| The website that hosts the page | The page’s own code | **Serve a different page, which could then read a link opened in it.** Host the page yourself to rule this out | Learn which link was opened from the published page |
| Someone who gets hold of an old link | A link that’s off | Nothing. Your computer doesn’t answer, and has deleted the link’s keys | |

What was tried, in `test/web-links.test.js` against a hostile introduction server, and in the running app with a real browser:

- The link’s bytes are compared with every key of the file. It isn’t an invite, and using it doesn’t change who has access.
- Answers signed by someone else with the link, answers to another request, and answers with any part changed are all refused by the browser. So are messages sent back, repeated or altered.
- A page with any byte changed, cut short, in another order, or made for another link doesn’t open. With a password, it doesn’t open without it, even for someone who has the link and everything on the always-on computer.
- Before someone is let in, nothing is sent except whether a password or approval is needed. The title isn’t either.
- Passwords allow 5 attempts per connection and 30 per hour per link, however many browsers are used, counted before each is checked. The password is turned into two unrelated values in the browser: one proves it, the other opens the page. Only a hash of the first is stored.
- A link ends at once when it’s turned off or expires, when the file is moved to Trash, when copying is turned off, when you lose the right to share, and when commonplace locks.
- One link can open 8 connections at a time and 40 in ten minutes. Audio and video connections are refused.
- The page is shown in a frame with no scripts, forms, storage or origin, under a bar that says who shared it.

What comes back from a browser:

- Form answers are checked against the questions by your computer: unknown questions, options that aren’t offered, wrong types and missing required answers are dropped or refused, and text is limited to 10,000 characters. They’re stored as text and shown as text.
- An answer sent twice is stored once, and can’t be passed on under another name.
- A browser can send 30 answers or comments in ten minutes, of up to 96 KB each. A form takes 20,000 through browser links.
- Comments are accepted only from people you approved, only through a link that allows them, and only in threads that began through that link. They’re marked as coming from outside, for you and for AI tools you’ve connected, which are told that those aren’t your requests.

What an always-on computer accepts:

- Its whole disk is searched for the file’s title, questions, your name, the link’s secret, the password’s proof and the answers. None is there.
- Someone else who looks after the same computer can’t list, change, collect or remove your links.
- Pages that are too large, malformed, incomplete or name an address that isn’t an introduction server are refused. Pages and answers count toward its storage limit, and one link holds at most 2,000 answers or 20 MB.

Found and fixed while building it:

| What | What it did | Now |
|---|---|---|
| An expired link | Was still answered for up to a minute, though it couldn’t be used | Checked when the request arrives |
| Exported web pages of documents | Kept the identifiers of comments, linked files and people who suggested changes, and the rows hidden in a spreadsheet | Only a fixed list of elements and attributes is kept, and hidden rows are left out |
| A table cell two billion columns wide, in a document read without opening it | Stopped the window: the limit added in 0.7.2 applied only to open documents | It applies wherever a document is read |
| A comment from a browser named after an existing thread | Replaced that thread. The names are random, so it couldn’t be guessed, but nothing prevented it | Your computer names each comment itself |

What remains: whoever can view a page can copy it. A visitor’s name, when you approve each person, is whatever they typed. Anyone with a form’s link can answer it as often as the limits allow. A link you turn off while your always-on computer is unreachable goes on working there until the two connect, or until it expires. And the page is on this project’s website, so someone could share a page or a form that claims to be from commonplace. The bar above it, which the page can’t cover, is what tells them apart, and every form says not to enter passwords or card numbers.

## Accounts elsewhere, and organizations

Added since: signing in to Microsoft and Google, online calendars, company sign-in, records of opened files, and files in form answers.

- Signing in happens in the person’s own browser. The answer comes to an address on their own computer that’s open for five minutes at most, and counts only with a random value sent with the question. The code in it is useless without a second secret that never leaves the computer (PKCE).
- A sign-in note from a company’s service is checked for its signature, the service, the app, its age, and a value made from the organization and the person. So one can’t be used by anyone else, in another organization, or after it expires. Notes without a signature, or signed with the public key as if it were a password, are refused.
- Tokens and passwords are kept in the system’s keychain and never in a shared file. Without a keychain, accounts can’t be connected.

Found and fixed while building it:

| What | What it did | Now |
|---|---|---|
| A received email with the identifier of an older one | Took the older one’s place in the mailbox, so someone could replace a message that had already been read | Both are kept, unless they’re the same message |
| Two presses of Send in quick succession | Could send a message twice | The second one does nothing |

What remains: records of opened files, and an organization’s limits on copying, are kept by each member’s app. Someone who changes the app can avoid them. Removing access doesn’t depend on that: it’s signed by admins and checked by everyone.

## Kept from coming back

- `test/web-sign-in.test.js` and `test/org-care.test.js`: every way we could think of to pass off a sign-in as someone else’s.
- `test/hostile-files.test.js`: files that ask for a lot, files with bytes changed, every app with values of the wrong kinds, and drawings and charts with markup in every field.
- `test/hostile-peers.test.js`: 6,000 messages of nonsense from someone in a file, damaged changes, presence, and a relay's strangers.
- [Pieces.lean](../proofs/Pieces.lean): a stream says the same however it's cut up. [Once.lean](../proofs/Once.lean): an email goes once, whoever asks and whatever stops.
- `test/finding.test.js`: someone taken out finds nobody, and [Finding.lean](../proofs/Finding.lean) proves it: no topic they could work out is one that anybody still in waits under. [Delivery.lean](../proofs/Delivery.lean): what an always-on computer passes on stays sealed to it, and nobody is told that something arrived before it has. `test/mail-send.test.js`: where a password goes.
- [Messages.lean](../proofs/Messages.lean): nobody writes as someone else, a blocked person gets nothing in, and a message said to be delivered was. `test/messages.test.js`: an always-on computer that holds messages can't read them.
- [Room.lean](../proofs/Room.lean): making room never loses a file, whenever it's cut off.

By hand, before a release: 35 kinds of file with 1,500 random changes each, 60 files made to ask for a lot, and a page that tries every way we know to reach the network.

## Known, and not fixed

- **An animated or a very large picture** is decoded by Chromium, and as safe as that is.
- **Anyone who is, or was, in a file a relay keeps** can add to its box, up to the relay's limit.
- **Messages don't have forward secrecy.** Their keys come from the two people's encryption keys, so someone who gets hold of one person's keys can read the conversation, earlier messages too. Everything in commonplace is like that, since files have to open years later.
- **A message deleted for everyone** stops being shown, and its text stays in the conversation's history on each computer.
- **A photo’s small copy stays in the conversation**, like the text, when you stop sharing the photo itself.
- **After everyone has moved a file off**, the home server or always-on computer has the only copy, and if that computer breaks, the file is gone. Pinning a file (*Always keep on this computer*) prevents it. It’s only relied on after reading every piece of the file from its disk just then (`test/home-server.test.js`), so a disk that has gone bad doesn’t count. Only your home server, your own always-on computers and your organization's are relied on for this, not one that somebody in a shared folder says keeps it.
- **A recovery key opens everything**, by itself, once an always-on computer keeps what it needs. It has 125 bits, so it can't be guessed; it can be stolen.
- **A home server is signed in as you**, so whoever controls that computer can read and change everything you have. It takes any file that one of your computers has taken; nobody else can make it take something past your limits, because only your computers write in your Drive's index. It keeps one network address, which only your own computers are told.
- **The folders of a home server that you choose can be read by every computer of yours**, including one that was stolen, until you remove it. They're chosen on the home server only, nothing outside them can be asked for (links that lead out and hidden files included), and nothing in them can be changed from elsewhere (`test/home-server.test.js`). A file you open is copied into commonplace's folder on the computer you open it on, as it is, until commonplace closes.
- **A home server that runs with nobody signed in** has the key to your files on its disk, in a file only your account can read, because the system's keychain is closed then. Someone who takes the disk could read your files unless the disk is encrypted. It's off until you turn it on, it can't be combined with a passphrase, and the key is deleted when you turn it off.
- **A large upload that's also in a folder kept as files** isn't encrypted separately: commonplace's own copy shares the space of the file beside it, which anyone who can open that folder can read anyway. Every piece of it is checked against its hash when it's read. In the Trash, or once the folder is no longer kept as files, it's encrypted again.
- **Locking a laptop while it goes to sleep** can take until it wakes to forget the key. Someone able to read the memory of a sleeping computer could get it.
- **A notebook's code runs as you.** It asks first, each time a notebook is new to you. It isn't in a box.
- **The builds aren't signed with a paid certificate**, and updates install by themselves only once a release key is set up ([README](../README.md#signed-releases)).

## Not tried

macOS and Windows (everything above was on Linux), the cryptography itself beyond its own tests, Hyperswarm and Chromium, and somebody with your computer in hand while it's unlocked.
