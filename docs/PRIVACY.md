# Who can see what

commonplace has no company behind it and no server of its own. This page says what still leaves your computer, who it reaches, and what you can do about it.

## Your files

Everything sent is encrypted with the file's own key, which only the people with access have. Nobody in between can read it: not your internet provider, not a relay, not the network commonplace finds other computers on. The exception is a [server](../README.md#relays-and-servers) your group chooses to run, which can read the team drives it hosts.

## Your network address

A network (IP) address says roughly where you are and who your internet provider is. Computers that talk directly have to know each other's, so by default these can see yours:

| Who | When | What else they learn |
|---|---|---|
| People who have a file with you | while you're both online | that it's you |
| People you've removed from a file | while you're online, if they go looking | nothing new from the file |
| The public network computers find each other on (a distributed hash table) | while commonplace runs | scrambled numbers that stand for files; not names, contents or people |
| A relay you use | while commonplace runs | how much is stored, and when it changes |
| STUN servers (Cloudflare and Google, unless you change them) | when you join a call | nothing |
| GitHub | when checking for a new version | nothing |
| Google, on Windows and Linux | when the spelling checker fetches its dictionary | which language |
| Your mail provider | if you connect a mailbox | what any mail app tells it |

Someone who shares a file with you can also tell how many files and shared folders you sync, as scrambled numbers; not their names, their contents or who else has them.

People you've removed can still look because a file's first key is also how invite links find it, so everyone stays findable under it. They can't read anything new.

Nothing you open in commonplace (a web page, an email, a document) can load anything from the internet, so a file can't report back that you've read it.

### Keeping it from the people you share with

**Settings → Network → Only connect through relays.** Your computer then neither announces your files nor takes connections from anyone but the [relays](../README.md#relays-and-servers) those files use. Edits still arrive as they're made. This needs a third computer, one that stays on and runs a relay: an old laptop, a Raspberry Pi or a small cloud machine, yours or someone's you trust. commonplace doesn't run any. The Share and Join dialogs say which way it is before anything is shared. Some things to know:

- A file without a relay syncs only on your own network while this is on. The setting says how many of yours that is.
- Guests (people with access only while you're online) and new invites to files without a relay need a direct connection.
- Calls always go directly. commonplace asks before you join one.
- If the relay runs on your own computer, others reach that computer, and see its address. Use one that runs somewhere else.

### Keeping it from everyone

Use a VPN, or a similar service. That covers the public network, relays, calls and update checks too, and commonplace needs no settings for it.

## AI tools

None can see anything unless you let one in, under Settings → AI tools, and choose files for it. It connects through a socket only programs you run on this computer can open, with a key of its own, never over the network. What it reads, it sends to whoever makes it, under their terms; that includes what other people wrote in files they shared with you. Files their owner doesn't let people copy can't be given to one.

## Automations

They run on your computer and are kept there, encrypted as your files are. What they do in a file is done in your name, and seen by the people in that file like anything else you do there. The automation itself isn't: nobody else can see it or change what it does as you.

## What stays on your computer

What you search for, the index of words in your files, your Summary, which files you've read, and your mail password never leave it.
