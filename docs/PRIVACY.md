# Who can see what

commonplace has no company behind it and no server of its own. This page says what still leaves your computer, who it reaches, and what you can do about it.

## Your files

Everything sent is encrypted with the file's own key, which only the people with access have. Nobody in between can read it: not your internet provider, not a relay, not the network commonplace finds other computers on. The exception is an [always-on computer](../README.md#always-on-computers) that someone chooses to have keep a full copy of a folder: it's one of the folder's members, listed under Share, and whoever runs it could read what's in it.

## Your network address

A network (IP) address says roughly where you are and who your internet provider is. Computers that talk directly have to know each other's, so by default these can see yours:

| Who | When | What else they learn |
|---|---|---|
| People who have a file with you | while you're both online | that it's you |
| People you've removed from a file | not any more | nothing new from the file |
| The public network computers find each other on (a distributed hash table) | while commonplace runs | scrambled numbers that stand for files; not names, contents or people |
| An always-on computer that keeps your files | while commonplace runs | with sealed copies, how much there is and when it changes; with full copies, what's in them |
| STUN servers (Cloudflare and Google, unless you change them) | when you join a call | nothing |
| GitHub | when checking for a new version | nothing |
| Google, on Windows and Linux | when the spelling checker fetches its dictionary | which language |
| Hugging Face | once, if you download the model that writes down what's said | nothing about you or what's said; that happens on your computer |
| Your mail provider | if you connect a mailbox | what any mail app tells it |

Someone who shares a file with you can also tell how many files and shared folders you sync, as scrambled numbers; not their names, their contents or who else has them.

When you remove someone, everyone else moves to a new meeting place that only those who are still in can work out, and their computers let go of that person's. (If your computer was off at the time, it moves as soon as it hears of it.)

Nothing you open in commonplace (a web page, an email, a document) can load anything from the internet, so a file can't report back that you've read it.

### Keeping it from the people you share with

**Settings → Network → Only connect through always-on computers.** Your computer then neither announces your files nor takes connections from anyone but the [always-on computers](../README.md#always-on-computers) that keep those files. Edits still arrive as they're made. This needs a third computer, one that stays on: an old laptop, a Raspberry Pi or a small cloud machine, yours or someone's you trust. commonplace doesn't run any. The Share and Join dialogs say which way it is before anything is shared. Some things to know:

- A file that no always-on computer keeps syncs only on your own network while this is on. The setting says how many of yours that is.
- Guests (people with access only while you're online) and new invites to files that none keeps need a direct connection.
- Calls always go directly. commonplace asks before you join one.
- If the always-on computer is at your home, others reach it there, and see that address. Use one that's somewhere else.

### Keeping it from everyone

Use a VPN, or a similar service. That covers the public network, always-on computers, calls and update checks too, and commonplace needs no settings for it.

### Codes for adding a computer

Adding an always-on computer, or linking another computer of yours, takes a short code from one screen to the other. The code only helps them find each other. Before anything is sent, both show three words made from the connection itself, and you say whether they're the same. Someone who read the code can't match them: they get one blind try in sixteen million, with you looking. A code works once, for an hour (15 minutes for your Drive).

## AI tools

None can see anything unless you let one in, under Settings → AI tools, and choose files for it. It connects through a socket only programs you run on this computer can open, with a key of its own, never over the network. What it reads, it sends to whoever makes it, under their terms; that includes what other people wrote in files they shared with you. Files their owner doesn't let people copy can't be given to one.

## Automations

They run on your computer and are kept there, encrypted as your files are. What they do in a file is done in your name, and seen by the people in that file like anything else you do there. The automation itself isn't: nobody else can see it or change what it does as you.

## What stays on your computer

What you search for, the index of words in your files (the ones read from pictures and scans too), sound that's being written down, lighter copies of videos, your Summary, which files you've read, and your mail password never leave it.
