# Interface language

Choose **Settings → Language** in the toolbar. English is the default; Simplified Chinese is applied immediately and persisted in the webview's local storage. Changing language does not reopen documents or alter their data.

- `zh-CN.json` maps complete English source messages to Simplified Chinese. In React, call `message('English source')` at render time. The catalog is type-checked for these calls. Use indexed placeholders (e.g. `message('Open {0}', [name])`) for file names and other data. Keep singular/plural variants as complete messages when word order differs.
- For static option tables, keep IDs, values, and labels separate. Translate the display labels at render time with `localizeLabel`; do not pass document data, qualifiers, sequence content, or scientific identifiers into the catalog.
- `App` and the separate desktop workspace subscribe to the language store. New React roots displaying translated UI should subscribe with `useLanguage()` too. Imperative callers may use `translate(english, chinese)` without React.
- Guide/tutorial content, exported reports, operating-system UI, and raw parser/backend errors are not comprehensively localized. Keep them separate from translated interface copy.
