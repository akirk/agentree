# Find a Grave adapter

Find a Grave holds memorials made by volunteers: a person's dates, burial place, plot, often a headstone photo, sometimes a bio, an obituary transcript and links to family memorials. No account needed. The site refuses the command line, so the adapter runs in a browser tab on www.findagrave.com and reads the site's own pages (`browser.md`).

Find a Grave runs under Ancestry's terms. They forbid automated access beyond normal human use, and using the site's content to train AI models. The user accepts that risk. Keep requests few and slow, about what a person would make by hand.

Turn it on in `agentree.json`: `"archives": { "findagrave": { "enabled": true, "batchSize": 5, "pauseSeconds": 3 } }`.

## Steps

1. On a Mac, run every step in the user's own Safari: `node <plugin>/bin/safari.mjs run findagrave 'CODE'` (`browser.md`). If it finds no tab, open one: `safari.mjs open https://www.findagrave.com/`. No sign-in needed.
2. Elsewhere: open a tab on www.findagrave.com and paste `browser/page.js`, then `browser/findagrave.js`, each as one evaluate call.
3. Place, if needed: `return await agentree.fg.locations('Town X')` gives ids such as `city_123`.
4. Search: `return await agentree.fg.search({ first: 'Pietro', last: 'Rossi', born: 1880, bornRange: 5, location: 'city_123' })`. To search one cemetery, pass `cemetery`: its id, from a hit or from `cemeteries({ name: 'Saint Mary', location: 'city_123' })`.
5. Read a memorial: `return await agentree.fg.memorial(ID)`. Follow `family` ids to the relatives' memorials.
6. Photos: `photos(ID)` lists them. Download with `agentree.start(agentree.fg.tasks(PREFIX, LIST), pauseSeconds * 1000)`, then `return await agentree.wait()` until `DONE`.
7. `node <plugin>/bin/downloads.mjs land findagrave/VOLUME PREFIX`.

| Helper | Does |
|---|---|
| `locations(text)` | Places that match: `[{ id, name }]` |
| `cemeteries(opts)` | Cemeteries by name: `{ page, more, hits: [{ id, name, place, memorials, link }] }`, 20 a page. `opts`: `name`, `location` (an id from `locations`), `page`. The site gives no total; `more` says there may be another page |
| `search(opts)` | `{ total, page, pages, hits }`, 20 hits a page. Each hit: `id`, `name`, `dates`, `cemetery` (`{ id, name }`), `place`, `plot`, `link`. `opts`: `first`, `middle`, `last`, `born`, `died` (a year), `bornRange`, `diedRange` (`'exact'` (the default), `'before'`, `'after'`, or 1, 3, 5, 10, 25 years either way), `location` (an id from `locations`), `cemetery` (a cemetery id), `maiden` (true: match maiden names too), `page` |
| `memorial(id)` | One memorial: `name`, `veteran`, `famous`, `birth` and `death` (`{ date, place }`), `burial` (`{ cemetery, place, plot, gps }`), `inscription`, `bio`, `family` (`{ Parents: [{ id, name, born, died }], Spouse, Siblings, Children, ... }`), `createdBy`, `added`, `citation`, `link`. Takes an id or a memorial link |
| `photos(id)` | Every photo on the memorial (30 at most): `[{ n, photoId, url, type, caption, addedBy, added }]`. `type` is Grave, Person, Family, Document or Other |
| `tasks(prefix, photos)` | Download photos at full size as `<prefix>-<n>.jpg` |

## Rules

- **A memorial is a lead, not proof.** Volunteers type the dates, bios and family links, often from memory or other trees. Only a headstone photo you read yourself is a record, and then only of what the stone says. Check dates and family against civil, church or census records.
- **Read the headstone photo, not the memorial's text.** The typed dates can differ from the stone. Log what the stone says.
- **Family links are someone's claim.** Use them to find leads; don't add a relationship to the tree from them alone.
- One request per helper. Pause a few seconds between calls. A 429 (too many requests) stops a batch: wait 30 minutes and log it.
- A bot check or a 403 comes back as a message: ask the user to open findagrave.com in that tab and pass the check.

## Volumes and names

- One volume per memorial: `findagrave/<memorial id>`.
- Prefix: `fg` and the memorial id, e.g. `fg12345`.

## Ledger links

- Memorial: its `link`. Source: the memorial's `citation` (it has today's date as the access date).
