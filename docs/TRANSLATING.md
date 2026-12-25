# Translating commonplace

commonplace is available in English, Spanish, French and German. The language
follows the computer's, or can be chosen in Settings → Appearance and language.

## How it works

Every message goes through `$t` (`packages/words`), with the English text as the
key:

```js
$t('Share')
$t('{name} invited you', { name })
$t('{n, plural, one {# file} other {# files}}', { n })
...$parts('{who} shared {file}', { who: el('b', {}, who), file }) // with elements inside
```

Messages with values use [ICU MessageFormat](https://unicode-org.github.io/icu/userguide/format_parse/messages/),
the standard that translation tools such as Weblate, Crowdin and Poedit support.
Each language is one JSON file in `packages/words/locales`, from the English message
to its translation. `en.json` is the template.

A message without a translation is shown in English, and so is one whose translation
is broken.

| Command | What it does |
| --- | --- |
| `npm run words` | Updates the catalogs after messages change: removes those no longer used and lists how many are missing |
| `npm run words -- check` | Reports mistakes without changing anything |
| `npm run words -- lacks es` | Lists the messages Spanish is missing |
| `COMMONPLACE_LANG=es npm run dev` | Starts commonplace in Spanish |
| `COMMONPLACE_LANG=en-XA npm run dev` | Starts it with accented letters. Any plain English on screen is text that isn't translatable yet |

The tests fail if a translation leaves out a value, uses one that isn't given, lacks a
plural form its language needs, or changes the numbered tags in a message.

## Translating a message

- Keep names in braces as they are: `{name}`. Move them wherever the sentence needs them.
- Translate the text inside `plural` and `select`, but not the words `plural`, `select`,
  `one`, `other` or `true`. `#` is the number.
- Keep numbered tags such as `<1>` and `</1>` around the matching words.
- Keep app names (commonDocs) and commonplace itself in English and in lowercase.
- Follow [WRITING.md](WRITING.md): short, neutral and specific.

## Adding a language

1. Add it to `LANGUAGES` in `packages/words/src/start.js`, with its own name for itself.
2. Copy `en.json` to a file with its tag, such as `pt.json`, and translate the values.
3. Run `npm run words -- check`, then start commonplace in it.

## Writing code

- Wrap whole sentences. Don't join translated pieces: word order differs between
  languages. Use `select` for a part that varies.
- For lists of things, use `listed()`. For a label inside a sentence, use `within()`.
- For dates and numbers, pass `locale()`: `date.toLocaleDateString(locale(), …)`.
- Never compare translated text, or use it as a key. Give things an `id`.
- If one English word needs two translations, add a context: `$t('verb|Open')`.
