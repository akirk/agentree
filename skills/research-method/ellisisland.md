# Ellis Island adapter

The Statue of Liberty & Ellis Island Foundation's arrival search (www.statueofliberty.org) covers US arrival records: Ellis Island passenger lists 1892-1925 and other ports' lists and index cards. The index and images come from FamilySearch through the Foundation's site. No account needed. It runs from the command line (`bin/ellisisland.mjs`), so it also works in unattended runs. A browser version (`browser/ellisisland.js`) does the same in a tab.

The Foundation's terms (section 6) forbid robots, scraping and any automatic tool for downloading from the site. The user accepts that risk. Keep requests few and slow, about what a person would make by hand.

Turn it on in `agentree.json`: `"archives": { "ellisisland": { "enabled": true, "pauseSeconds": 3 } }`.

## Steps

1. Search: `node <plugin>/bin/ellisisland.mjs search Rossi --first Pietro --from 1900 --to 1910 --state "New York"`. One line per hit: id, arrival date, name, last residence, record set.
2. Too many hits: `facets` with the same words and options lists what they can be narrowed by (record set, birthplace and residence regions, sex), each with the `--filter` to add. `--filter` can be given more than once.
3. Read a hit: `ellisisland.mjs show ID`. It gives the ship, line number, age, residence, the manifest page's image id and the FamilySearch record.
4. Who travelled with them: `ellisisland.mjs page ID` lists everyone indexed on that passenger's manifest page.
5. Images: `ellisisland.mjs get ID` saves the passenger's manifest page and the next one into the archive at full size. `get ID FROM TO` saves images FROM..TO of the same film. Images already archived are skipped.

| Command | Does |
|---|---|
| `search LAST [options]` | Options: `--first`, `--exact-first`, `--exact-last`, `--sex male\|female`, `--born-from`, `--born-to`, `--from`, `--to` (arrival years), `--state` (US state of arrival), `--residence`, `--ship`, `--filter FIELD=VALUE`, `--count` (20 by default, 100 at most), `--page`. The site shows only the first 2000 matches: narrow the search past that |
| `facets LAST [options]` | What the hits can be narrowed by, with counts and the `--filter` for each. `collection` lists each record set under its type |
| `show ID` | One passenger in full. ID: an id as `search` prints it, or an arrival-details link |
| `page ID` | Everyone indexed on that passenger's manifest page: id, name, last residence |
| `get ID [FROM] [TO]` | Saves manifest images into `<archive>/ellisisland/<ship>-<arrival date>/`. Full size from FamilySearch, using the key the site puts in its own thumbnail links. If that fails, the site's smaller image (1600 px wide or 1200 px high), and it says which |

## In a browser tab

Use the browser version when the command line is refused. On a Mac: `node <plugin>/bin/safari.mjs run ellisisland 'CODE'` in the user's own Safari, after `safari.mjs open https://www.statueofliberty.org/` if no tab is open (`browser.md`). Elsewhere: paste `browser/page.js`, then `browser/ellisisland.js`, each as one evaluate call.

| Helper | Does |
|---|---|
| `search(opts)` | `{ total, page, hits }`. `opts`: `first`, `last` (required), `exactFirst`, `exactLast`, `sex` (`'Male'`, `'Female'`), `bornFrom`, `bornTo`, `arrivedFrom`, `arrivedTo`, `state`, `residence`, `ship`, `filters` (`{ field: value }` or a list of values, from `facets`), `page`, `count` |
| `facets(opts)` | `[{ field, name, values: [{ label, value, count, group }] }]`. Same `opts` as `search` |
| `passenger(id)` | One passenger, as `show` prints it |
| `page(image)` | Everyone indexed on one manifest page: `[{ id, name, arrived, residence }]` |
| `images(image, opts)` | `{ total, images: [{ n, image }] }`: the film's images, `n` as in the site's viewer. `opts`: `from`, `to` |
| `tasks(prefix, images, { full })` | Download `[{ n, image }]` as `<prefix>-<n>.jpg`, full size by default; `full: false` the site's image. Run with `agentree.start(TASKS, pauseSeconds * 1000)`, then `agentree.wait()` until `DONE`, then `downloads.mjs land ellisisland/VOLUME PREFIX` |

Safari holds the first downloads from statueofliberty.org until the user clicks Allow on its prompt, and `wait()` still says `ok`. Before the first batch, ask the user to watch for it.

## Rules

- **The index is a lead, not proof.** Download the manifest page and read the passenger's line before using anything.
- **Later manifests often run over two pages.** The left page has name, age and last residence; later columns (who they are joining, height, birthplace) may be on the next image. `get ID` saves both.
- **Small images.** If `get` reports images at the site's size, full size failed. For a hard reading, get it at full size through `familysearch.md` (the image id is its FamilySearch id; needs the user's sign-in).
- Never print, log or save the FamilySearch key. The adapter keeps it to itself.
- Pause a few seconds between commands. A 429 (too many requests) blocks the site for 30 minutes: the commands refuse until then. Log it.

## Volumes and names

- One volume per ship arrival: `ellisisland/<ship>-<arrival date>`, e.g. `ellisisland/Ship-Y-1905-05-03`. Files: `<volume>-<n>.jpg`, `n` the image number in the site's viewer.
- In register maps, use `ellisisland` as the archive and one image id (`3:1:...`) with its image number in `where`.

## Ledger links

- Passenger: its link (`https://www.statueofliberty.org/arrival-details/?id=<id>`), and the FamilySearch record. Image: `https://www.familysearch.org/ark:/61903/<image>`.
- Source: the collection, the ship and arrival date, the image number, and "Statue of Liberty & Ellis Island Foundation, from FamilySearch".
