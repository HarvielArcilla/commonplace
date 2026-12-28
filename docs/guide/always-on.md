# Always-on computers

An always-on computer is optional. By default, files sync directly between the people who have them, and a change waits until two of them are online together. A computer that’s always on holds it in between. Use a desktop, a mini PC, a Raspberry Pi or a small server; a laptop left plugged in all the time can wear out or swell its battery. It belongs to you; the project operates no servers. **Settings → How commonplace works** shows this in pictures.

## Setup

1. Install commonplace on the computer. Turn on **Settings → Always-on computers → Keep files for others on this computer**, then choose **Show a code**. For a computer without a screen, use the [server download](#computers-without-a-screen).
2. In your own commonplace, choose **Settings → Always-on computers → Add a computer** and enter the code.
3. Both computers show the same three words. Confirm that they match.

The code works once, expires after an hour and contains none of your data. Anyone who intercepts it can’t reach your files: the words won’t match, or the code will be reported as already used.

## What it keeps

What it keeps is your choice for each file or folder, under **Share**:

| | Can it read the content? | What it does |
|---|---|---|
| **Not kept** | | Changes sync while someone who has the file is online |
| **Relay** | No | Stores encrypted copies and passes changes on. It can’t forge changes, because each one is signed |
| **Server** | Yes | Is a member of the folder: keeps every file available, admits people and distributes keys while you’re away |

You can switch at any time. The previous arrangement stays in place until the new one is complete. An organization can make an always-on computer an admin, so that people are admitted and given their folders at any hour. Either way, it keeps every folder of the organization and holds messages between members, which stay sealed.

## Computers without a screen

For Linux, use the 45 MB download, which includes everything it needs. Choose `arm64` for a 64-bit Raspberry Pi or an ARM server, and `x64` otherwise:

```sh
curl -L https://github.com/HarvielArcilla/commonplace/releases/latest/download/commonplace-server-linux-x64.tar.gz | tar xz
cd commonplace-server
./commonplace-server --name "Office"     # shows a code, then keeps files until stopped
./commonplace-server --install           # starts automatically after every restart (as root: for the entire computer)
./commonplace-server --update            # installs the latest version, verified against GitHub’s checksum
./commonplace-server --help
```

Add `--relay` to allow it to be a relay only. Settings → Always-on computers shows when a computer runs an older version than yours.

The desktop app includes the same server: `commonplace --server` on any system, or `npm run server` from a clone. As root, add `--no-sandbox` before `--server`; Electron requires it, and no web content runs in this mode.

## Bootstrap nodes

commonplace joins the network through Hyperswarm’s public bootstrap nodes, then remembers the computers it meets. To avoid depending on public nodes, run your own (`npx hyperdht --bootstrap --host <its public IP> --port 49737`) and add it under Settings → Network.
