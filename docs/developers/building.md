# Build from source

commonplace is written in JavaScript and runs on Electron. You need Git and Node.js 20 or later.

## Run it

```sh
git clone https://github.com/HarvielArcilla/commonplace.git
cd commonplace
npm install
npm start
```

On Windows, if PowerShell says that running scripts is disabled, use `npm.cmd` instead of `npm`.

## Commands

| Command | What it does |
|---|---|
| `npm start` | Builds the window’s code and opens the app |
| `npm test` | Runs all tests, on a private network of their own |
| `npx eslint .` | Checks code style |
| `npm run words` | Updates the translation catalogs after you change any text |
| `npm run docs` | Updates the parts of the documentation that come from the code |
| `npm run site` | Builds this website into `site/out` |
| `npm run server` | Runs the [server command](server.md) |

To run one test file: `node --test test/sheets.test.js`.

## Test with two people

Start a second copy with its own identity and files:

```sh
COMMONPLACE_PROFILE=bob npm start                 # macOS and Linux
$env:COMMONPLACE_PROFILE="bob"; npm.cmd start     # Windows PowerShell
```

Create a document in one window, choose **Share**, copy a link, and open it in the other with **Join with an invite…**.

## Environment variables

| Variable | What it does |
|---|---|
| `COMMONPLACE_PROFILE` | A separate identity and set of files, by name |
| `COMMONPLACE_FILES_ROOT` | Where folders are kept as files, instead of `~/commonplace` |
| `COMMONPLACE_LANG` | The language, such as `fr` |
| `COMMONPLACE_BOOTSTRAP` | `host:port` addresses for a private network |
| `COMMONPLACE_DHT_HOST` | The address to use on that private network |
| `COMMONPLACE_NO_UPDATE_CHECK=1` | Doesn’t check for updates |

## Find your way around

The [Layout section of the README](../../README.md#layout) lists every folder. In short:

- `packages/core` has identity, encryption, storage and sync, and knows nothing about particular apps.
- `packages/drive` has the file index, folders, search and history.
- Each app’s data model and file formats are in a package of their own, without any interface code.
- `apps/desktop/src` is the background process, and `apps/desktop/renderer` is the interface.

[How it works](../ARCHITECTURE.md) explains the design, and [How changes merge](../CRDTS.md) has the rule for each kind of data.

## Contribute

- **Report a problem** in [GitHub issues](https://github.com/HarvielArcilla/commonplace/issues). Include your system, the version from **Settings → Updates**, and the steps.
- **Report a security problem** as [Security](../SECURITY.md) describes.
- **Fix or add something** with a pull request. Include a test, and run the tests and `npx eslint .` first.
- **Improve a translation** by following [Translating](../TRANSLATING.md).
- **Improve this documentation** with **Suggest a change to this page** at the end of any page. [Writing style](../WRITING.md) describes how commonplace words things.
