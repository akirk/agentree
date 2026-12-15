# Findmypast adapter

Findmypast holds records from England, Wales, Scotland and Ireland: censuses 1841–1921, the 1939 Register, parish registers, Irish Catholic parish registers, and much more. Transcripts and images need the user's own subscription. The adapter runs in a signed-in browser tab and calls the site's own addresses (`browser.md`).

Findmypast's terms were not checked for automated access. Assume they forbid it. The user accepts that risk, including losing the account. Keep requests few and slow.

Turn it on in `agentree.json`: `"archives": { "findmypast": { "enabled": true, "batchSize": 5, "pauseSeconds": 5 } }`.

## Steps

1. On a Mac, run every step in the user's own Safari: `node <plugin>/bin/safari.mjs run findmypast 'CODE'` (`browser.md`). If it finds no tab, open one: `safari.mjs open https://www.findmypast.com/`. If that lands on a sign-in page, ask the user to sign in there.
2. Elsewhere: open a tab on www.findmypast.com, ask the user to sign in, and paste `browser/page.js`, then `browser/findmypast.js`, each as one evaluate call.
3. Search: `return await agentree.fmp.search({ last: 'Rossi', first: 'Pietro', born: 1861, bornRange: 2, place: 'Town X' })`. Narrow with `category` or `set`; `facets()` shows the categories.
4. Read a hit: `return await agentree.fmp.record(ID)`. It gives the transcript fields, the household, and the image id and set.
5. Images: `images(record.image.id, { before, after })` lists the images around it in order. Download with `tasks(PREFIX, IMAGES, { parent: record.id, set: record.image.set })` through `agentree.start(TASKS, pauseSeconds * 1000)`, then `return await agentree.wait()` until `DONE`.
6. `node <plugin>/bin/downloads.mjs land findmypast/VOLUME PREFIX`.

| Helper | Does |
|---|---|
| `search(opts)` | `{ total, pages, hits }`, 20 hits a page. Each hit: `id`, `set`, `dataset`, `category`, `year`, `name`, `place`, `image` (`{ id, set }` or null), `link`. `opts`: `last`, `first`, `variants` (name variants, default off), `year`, `born`, `died` (each with `yearRange`, `bornRange`, `diedRange` in years), `place`, `keywords`, `others` (other first names on the record), `category` (`'parish baptisms'`), `collection`, `country`, `set` (a hit's `set`, e.g. `'1891gbc'`), `page` |
| `facets(opts)` | How the matches split by `categories` and `collections`, with counts. Same `opts` |
| `record(id)` | One record: `fields` (labels as on the site, in its order), `household` (the others on the record, with their ids), `image`, `link`. `id` is a record id or a transcript link |
| `images(imageId, opts)` | The images around one, in order: `[{ n, id }]`. `opts`: `before`, `after` (20 each by default). `n` is the number at the end of the image id |
| `tasks(prefix, images, { parent, set })` | Download `[{ id, n }]` at full size as `<prefix>-<n>.jpg`. `parent`: any record id from the same record set; `set`: the image set from `record(...).image.set` |

## Rules

- **Transcripts are leads, not proof.** Download the image and read it before using anything.
- **Never buy.** `record()` reads only what the subscription covers. On `not in the subscription`, tell the user; don't try another way.
- Search finds at most about 1,500 hits (75 pages). Narrow the search instead of paging far.
- Each helper makes one or two requests; `images` makes one per 20 images, and each download two. Pause a few seconds between calls. A 429 (too many requests) stops a batch: wait 30 minutes and log it.
- **Safari holds the first downloads from findmypast.com** until the user clicks Allow on its prompt, and `wait()` still says `ok`. Before the first batch, ask the user to watch for it. Trust `downloads.mjs list PREFIX`, not `ok`, for what arrived.
- Signed out comes back as `HTTP 401` or a "web page, not data" message: ask the user to sign in again in the same tab.
- A download that fails with `parent/set wrong`: use the record id and `image.set` from `record()` for that same image's record set.

## Volumes and names

- One volume per piece, film or register: the image id without its last part, slashes as hyphens, e.g. `findmypast/GBC-1891-0001` for images `GBC/1891/0001/0304`.
- Prefix: short letters and digits, no hyphens, e.g. `c1891p0001`.
- In register maps, use `findmypast` as the archive and the image id stem and image set in `where`.

## Ledger links

- Record: `https://www.findmypast.com/transcript?id=<id>` (the id URL-encoded). Image: `https://search.findmypast.com/record?id=<imageId>&parentid=<id>`.
- Source: record set name, archive reference (from `fields`), and the link.
