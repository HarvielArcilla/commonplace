# Privacy

commonplace has no company behind it and operates no servers. This page describes what information leaves your computer, who receives it, and how to limit it.

## Your files

Everything sent is encrypted with the file’s own key, which only people with access have. No one in between can read it, including your internet provider, relays and the peer-to-peer network. The exception is an [always-on computer](guide/always-on.md) that someone has chosen to keep a full copy of a folder. It’s a member of the folder, it’s listed under Share, and the person who operates it could read the folder’s contents.

## Your IP address

An IP address indicates your approximate location and your internet provider. Computers that connect directly must know each other’s address. By default, the following parties can see yours:

| Who | When | What else they learn |
|---|---|---|
| People who share a file with you | While you’re both online | Your identity in commonplace |
| People you’ve removed from a file | No longer | Nothing new from the file |
| The public network that computers use to find each other (a distributed hash table) | While commonplace is running | Opaque identifiers for files, but no names, contents or people |
| Your [home server](guide/home-server.md), if you have one | While commonplace is running | Everything in your Drive, and the folders of it that you choose to open from your other computers. It’s your own computer |
| An always-on computer that keeps your files | While commonplace is running | As a relay, their size and when they change. As a server, their contents |
| STUN servers (Cloudflare and Google by default) | When you join a call, or someone opens a browser link | Nothing. With an always-on computer that shows the link, they see its address |
| People who open a [browser link](guide/browser-links.md) you created | While it’s turned on and you’re online. While you’re offline, they see your always-on computer’s address if it shows the link | The file you chose, as a page |
| Introduction servers (three public Nostr relays by default) | While you have a browser link turned on | Random identifiers and encrypted messages. No file, name or link |
| GitHub | When checking for updates | Nothing |
| Google, on Windows and Linux | When the spell checker downloads a dictionary | The language |
| [OpenFreeMap](https://openfreemap.org/privacy/), delivered through Cloudflare | If you choose to show streets on maps | The area you view, but not the file. Its access logs contain no IP addresses |
| Hugging Face | Once, if you download the transcription model | Nothing. Transcription runs on your computer |
| Your mail provider | If you connect a mailbox | What any mail app provides |
| Your calendar provider, or the site a calendar link is on | If you connect an online calendar | What any calendar app provides. The site of a link sees that it’s checked every half hour |
| Microsoft or Google | If you sign in with them | That commonplace connected, under the application ID you use |
| Your company’s sign-in service | If your organization asks for a company account | That you signed in to commonplace, and when. Admins’ computers fetch its public keys |

Someone who shares a file with you can also determine how many files and shared folders you sync, but not their names, their contents or who else has them.

When you remove someone, the remaining members move to a new network address for the file, which only they can derive, and disconnect from that person. If your computer was offline at the time, it follows as soon as it receives the change.

Content that you open in commonplace, such as a web page, email or document, can’t load anything from the internet, so it can’t report that you opened it. The streets under a map are requested by commonplace, not by the file, and only from OpenFreeMap. The area around a file’s routes and places is saved, encrypted, the first time you open it, so opening it again requests nothing.

The page that a browser link opens is hosted by GitHub Pages. GitHub sees that someone opened it, but not which link, because browsers don’t send the part after `#`. The page has no analytics and stores nothing.

What someone submits in a form or a comment through a browser link is encrypted in their browser for you. A form records the time and the name of the link, and nothing else about the person: not their IP address, browser or location.

### Hiding your address from people you share with

Turn on **Settings → Network → IP address privacy → Connect only through always-on computers**. Your computer then stops announcing your files, and connects only to your [home server](guide/home-server.md) and the [always-on computers](guide/always-on.md) that keep them. Edits still arrive in real time. This requires a third computer that stays on, operated by you or someone you trust. The Share and Join dialogs indicate which mode is in use before anything is shared.

While this setting is on:

- Files that aren’t kept by an always-on computer sync only on your local network. The setting shows how many files this affects.
- Guest access, and new invites to files that no always-on computer keeps, require a direct connection.
- Browser links work only through an always-on computer, whose address is then visible to the people who open them. Other links stop working.
- Calls always connect directly. commonplace asks before you join one.
- If the always-on computer is in your home, others can see that address. Use one in another location.

### Hiding your address from everyone

Use a VPN or a similar service. It also covers the public network, always-on computers, calls and update checks, and requires no configuration in commonplace.

### Pairing codes

Adding an always-on computer, or linking another of your computers, uses a short code that only helps the two computers find each other. Before any data is sent, both show three words derived from the connection, and you confirm that they match. Someone who intercepts the code can’t reproduce the words: they have one attempt with a chance of one in sixteen million. A code works once and expires after an hour (15 minutes when linking your Drive).

## AI tools

An AI tool can’t access anything until you connect it under Settings → AI tools and select files for it. It connects through a local socket with its own key, never over the network. Content that it reads is sent to the company that provides it, under that company’s terms. This includes content that other people wrote in files they shared with you. Files whose owner has turned off copying can’t be made available to an AI tool.

## Organizations

An organization can ask its members’ apps to record which of its files they open. It’s off unless an admin turns it on, every member can see that it’s on under **Rules**, and it covers only the organization’s files. The record goes to admins’ computers and nowhere else: who, which file, and when. See [Organizations](guide/organizations.md#record-who-opens-files).

If members sign in with a company account, everyone in the organization can see each member’s company email address.

## Automations

Automations run on your computer and are stored there, encrypted like your files. Changes they make to a file appear in your name and are visible to everyone with that file. The automation itself is visible only to you.

## Data that never leaves your computer

Searches, the search index (including text recognized in images and scans), audio being transcribed, video proxies, your Summary, your reading history, and passwords and sign-ins for mail and calendars. Recording a talk captures only commonplace’s own window, and saves the video as a file in your Drive.
