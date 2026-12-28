# Server command

The `commonplace-server` command keeps files available on a computer with no screen, such as a home server, a small cloud server or a Raspberry Pi. [Always-on computers](../guide/always-on.md) explains what it’s for and what it can read.

## Quick start

On Linux, download and start it:

```sh
curl -L https://github.com/HarvielArcilla/commonplace/releases/latest/download/commonplace-server-linux-x64.tar.gz | tar xz
cd commonplace-server
./commonplace-server --name "Office"
```

Use `arm64` instead of `x64` for a 64-bit Raspberry Pi or an ARM server.

It prints a code. In your own commonplace, choose **Settings → Always-on computers → Add a computer…**, enter the code, and check that both show the same three words. Then keep it running after a restart:

```sh
./commonplace-server --install
```

## Other ways to run it

| Where | Command |
|---|---|
| Any installed desktop app | `commonplace --server` |
| A clone of the source | `npm run server -- --name "Office"` |

As root, the desktop app also needs `--no-sandbox` before `--server`, because Electron requires it. No web content runs in this mode.

## Options

| Option | What it does | Default |
|---|---|---|
| `--name <name>` | The name people see | The computer’s name |
| `--relay` | Only keep encrypted copies that this computer can’t read | Can be a relay or a server for each folder |
| `--limit <GB>` | The most it stores in encrypted copies | 50 |
| `--dir <folder>` | Where it stores everything | `~/.commonplace-server` |
| `--code` | Show a code for one more person | |
| `--install` | Run now and after every restart (Linux with systemd) | |
| `--uninstall` | Stop doing that. Stored files stay | |
| `--update` | Install the latest version and continue | |
| `--version` | Show the version | |
| `--help` | List the options | |

`--install` creates a service for your user account. As root, it creates one for the whole computer. To see its output:

```sh
journalctl --user -u commonplace-server -f     # as root, leave out --user
```

A code works once and expires after an hour.

## Environment variables

| Variable | What it does |
|---|---|
| `COMMONPLACE_SERVER_DIR` | The same as `--dir` |
| `COMMONPLACE_BOOTSTRAP` | One or more `host:port` addresses, separated by commas, to use a private network instead of the public one |
| `COMMONPLACE_DHT_HOST` | The address to use on that private network |

## Network

The server makes outgoing connections and needs no open ports on most networks. It uses UDP. If your firewall blocks outgoing UDP, allow it.

### Run your own bootstrap node

commonplace finds other computers through public bootstrap nodes. To depend on none of them, run your own on a computer with a public address:

```sh
npx hyperdht --bootstrap --host <its public IP> --port 49737
```

Then add it in each person’s **Settings → Network**, and set `COMMONPLACE_BOOTSTRAP` for the server.

## Security

- A **relay** stores encrypted copies. It can see their size and when they change, but not names or contents.
- A **server** is a member of the folders assigned to it and can read them. Anyone who controls that computer can, too.
- Its keys and data are in the folder given by `--dir`. Restrict access to that folder, and don’t copy it to a second computer that runs at the same time.
