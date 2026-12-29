# Relays and servers

By default, files sync directly between the people who have them, and a change waits until two of them are online together. A computer that’s always on holds it in between. If that’s a computer of your own, make it your [home server](home-server.md): it’s simpler and keeps everything.

This page is about always-on computers that aren’t signed in as you, such as a rented server, a Raspberry Pi, or one that several people or an organization share. They’re optional, and the project operates none. **Settings → How commonplace works** shows this in pictures.

## Setup

1. Install commonplace on the computer. Turn on **Settings → Relays and servers → Keep files for others on this computer**, then choose **Show a code**. For a computer without a screen, use the [server download](#computers-without-a-screen).
2. In your own commonplace, choose **Settings → Relays and servers → Add a computer** and enter the code.
3. Both computers show the same three words. Confirm that they match.

The code works once, expires after an hour and contains none of your data. Anyone who intercepts it can’t reach your files: the words won’t match, or the code will be reported as already used.

## What it keeps

What it keeps is your choice for each file or folder, under **Share**:

| | Can it read the content? | What it does |
|---|---|---|
| **Not kept** | | Changes sync while someone who has the file is online |
| **Relay** | No | Stores encrypted copies and passes changes on. It can’t forge changes, because each one is signed |
| **Server** | Yes | Is a member of the folder: keeps every file available, admits people and distributes keys while you’re away |

You can switch at any time. The previous arrangement stays in place until the new one is complete. An organization can make an always-on computer an admin, so that people are admitted and given their folders at any hour. Either way, it keeps every folder of the [organization](organizations.md) and holds messages between members, which stay sealed.

## Browser links while you’re away

An always-on computer can show your [browser links](browser-links.md#while-your-computers-are-off) and hold form responses while your own computers are off. It can’t read either, so a relay is enough. Choose **Keep it working while my computers are off** when you create the link.

## Computers without a screen

For a home server, a small cloud server or a Raspberry Pi, use the server command. On Linux:

```sh
curl -L https://github.com/HarvielArcilla/commonplace/releases/latest/download/commonplace-server-linux-x64.tar.gz | tar xz
cd commonplace-server
./commonplace-server --name "Office"     # shows a code, then keeps files until stopped
./commonplace-server --install           # starts automatically after every restart
```

[Server command](../developers/server.md) lists every option, how to update it, and how to run it on a private network.

## Turn one off

Choose **Stop using** in its menu under **Settings → Relays and servers**. Your files stay with everyone who has them and sync directly again. If the computer is offline, turn it on first: it may hold changes that haven’t reached you yet.
