# Working on this repository

For coding agents, and people new here. [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) says how it works, [the README](README.md#layout) what's in each folder.

## Commands

```sh
npm install
npm start                               # build the window and open the app
node --test test/sheets.test.js         # one test file (npm test runs all, about 10 minutes)
npx eslint .                            # style
npm run words                           # after changing any text people read
npm run docs                            # after changing tools, functions, shortcuts or languages
npm run site                            # build the website into site/out
```

`COMMONPLACE_PROFILE=bob npm start` opens a second copy with its own identity, to test sharing.

## Where things go

- `packages/core` is identity, encryption, storage and sync. It knows nothing about any app.
- `packages/drive` is files, folders, sharing, search and history.
- Each app has a package for its model and file formats, with no interface code, so it runs in tests and on a server.
- `apps/desktop/src` is the background process: the only part that touches the disk or the network. `apps/desktop/renderer` is the interface, and asks for things through `preload.cjs`.
- A new kind of file gets an app of its own. A different way of working with a kind there is goes in the app that has it.

## Rules

- **Files are Yjs documents.** Anyone who can edit one can write any value into it. Read through `packages/core/src/maps.js` or check types, and expect absurd numbers. Describe new shared data in [docs/CRDTS.md](docs/CRDTS.md).
- **What people read goes through `$t('…')`**, as a whole sentence. [docs/WRITING.md](docs/WRITING.md) has the tone: plain, short and professional. App names start with a lowercase "common".
- **Nothing leaves the computer unless the person did something that needs it.** Whatever does is listed in [docs/PRIVACY.md](docs/PRIVACY.md).
- **No accounts, no paid services, and no server of ours.** The app has to work without any.
- **Leave no debt.** Replace old code instead of adding a second way beside it. What can't be done now goes in [docs/DEBT.md](docs/DEBT.md). Before 1.0 there's no need to support older versions.
- **Every fix gets a test** that fails without it. Security findings also go in [docs/SECURITY.md](docs/SECURITY.md).
- Plain JavaScript modules, no TypeScript, no framework in the window, and a new dependency only when it does a lot.
- Don't change the version in `apps/desktop/package.json`: on `main`, that publishes a release.
