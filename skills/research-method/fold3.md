# Fold3 adapter

Fold3 holds US military and related records: draft cards (WWI, WWII), service and pension files, muster rolls, morning reports, the 1930 census, naturalizations, the Social Security Death Index, and much more. Search is open; images need the user's own Fold3 subscription (Ancestry's All Access includes it). The adapter runs in a signed-in browser tab and calls the site's own addresses (`browser.md`).

Fold3's terms were not checked for automated access. Assume they forbid it. The user accepts that risk, including losing the account. Keep requests few and slow.

Turn it on in `agentree.json`: `"archives": { "fold3": { "enabled": true, "batchSize": 3, "pauseSeconds": 5 } }`.

## Steps

1. On a Mac, run every step in the user's own Safari: `node <plugin>/bin/safari.mjs run fold3 'CODE'` (`browser.md`). If it finds no tab, open one: `safari.mjs open https://www.fold3.com/`. If that lands on a sign-in page, ask the user to sign in there (with Ancestry is fine).
2. Elsewhere: open a tab on www.fold3.com, ask the user to sign in, and paste `browser/page.js`, then `browser/fold3.js`, each as one evaluate call.
3. Search: `return await agentree.f3.search({ name: 'Pietro Rossi', born: 1890, bornRange: 2 })`. `facets()` shows which collections the matches are in; narrow with `collection`.
4. Read a hit: `return await agentree.f3.record(REF)`. It gives the fields, the collection and the image id.
5. Images: `images(record.image, { before, after })` lists the images in the same roll, district or file, in order. Download with `tasks(PREFIX, LIST.images)` through `agentree.start(TASKS, pauseSeconds * 1000)`, then `return await agentree.wait()` until `DONE`.
6. `node <plugin>/bin/downloads.mjs land fold3/VOLUME PREFIX`.

| Helper | Does |
|---|---|
| `search(opts)` | `{ total, hits }`, 20 hits a page. Each hit: `ref`, `type`, `title`, `collection` (an id), `fields`, `image` (an image id or null), `link`. `opts`: `name` (every word must be in the name), `keywords` (any text, such as a place or unit), `collection` (an id or a list), `born`, `died`, `year` (any date on the record; each with `bornRange`, `diedRange`, `yearRange` in years), `page` |
| `facets(opts)` | The collections the matches are in: `[{ id, title, count }]`. Same `opts` |
| `record(ref)` | One hit: `fields`, `collection` (`{ id, title }`), `provider`, `image` (the first image), `images` (how many, for a file), `link`. `ref` is a hit's `ref` or a Fold3 link |
| `images(imageId, opts)` | `{ group, images }`: the roll, district or file (`{ id, title, size }`) and its images `[{ n, id, title }]` around the given one. `opts`: `before`, `after` (20 each by default). `n` is the image's number in the viewer. Takes an image id or an `/image/` link |
| `tasks(prefix, images, { full })` | Download `[{ id, n }]` as `<prefix>-<n>.jpg`. Full size by default; `full: false` gets one picture 1600 px on its longest side |

## Rules

- **Index entries are leads, not proof.** Download the image and read it before using anything.
- **Never buy.** On `not in the subscription`, tell the user; don't try another way.
- **Full size is slow on purpose.** The site gives at most 1600 px per picture, so a full-size image is fetched in pieces and joined in the tab: 16 requests for a census sheet, 4 for a draft card. A batch of 3 takes a few minutes. Use `full: false` to look over many pages; get full size for the ones you read.
- Each helper makes one request; `images` makes one per 60 images. Pause a few seconds between calls. A 429 (too many requests) stops a batch: wait 30 minutes and log it.
- Keep the Fold3 tab in front while a batch runs: Safari slows a background tab, and `wait()` can run past its time. Check with `agentree.progress()`.
- **Safari holds the first downloads from fold3.com** until the user clicks Allow on its prompt, and `wait()` still says `ok`. Before the first batch, ask the user to watch for it. Trust `downloads.mjs list PREFIX`, not `ok`, for what arrived.
- Signed out comes back as `HTTP 401`, a "web page, not data" message, or `not in the subscription (no image token)`: ask the user to check they're signed in.
- A hit of type `INDEX_RECORD` (such as the Social Security Death Index) has no image. A `SUB_IMAGE` is one person on a page: its `image` is the page.

## Volumes and names

- One volume per roll, district or file: `fold3/<collection>-<group title>`, e.g. `fold3/20-12-34` for district 12-34 of the 1930 census (collection 20). Spaces and commas become hyphens.
- Prefix: short letters and digits, no hyphens, e.g. `c1930d1234`.
- In register maps, use `fold3` as the archive and the collection id, group id and one image id in `where`.

## Ledger links

- Hit: its `link`. Image: `https://www.fold3.com/image/<imageId>`.
- Source: the collection title, the provider (often The National Archives) and the link.
