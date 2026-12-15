# Ancestry adapter

Ancestry (www.ancestry.com) holds indexes and images for US census, vital, immigration and military records, and much more. Records and images need the user's own subscription. The adapter runs in a signed-in browser tab and reads the site's own pages (`browser.md`).

Ancestry's terms forbid automated access. The user accepts that risk, including losing the account. Keep requests few and slow.

Turn it on in `agentree.json`: `"archives": { "ancestry": { "enabled": true, "batchSize": 10, "pauseSeconds": 5 } }`.

## Steps

1. On a Mac, run every step below in the user's own Safari: `node <plugin>/bin/safari.mjs run ancestry 'CODE'` (`browser.md`). It loads the helpers itself. If it finds no tab, open one: `safari.mjs open https://www.ancestry.com/`. If that lands on a sign-in page, ask the user to sign in there.
2. Elsewhere: open a tab on www.ancestry.com, ask the user to sign in there (never handle their password), and paste `browser/page.js`, then `browser/ancestry.js`, each as one evaluate call.
3. Search: `return await agentree.anc.search({ name: 'Given_Surname', birth: '1880' }, WHERE)`. Each hit gives `collection`, `record`, `title`, `images` and the index `fields`. A hit with a `photo` field is a photo or story from a member's tree, not a record: read it with `photo(hit.photo.tree, hit.photo.media)`, as a lead. A search across all records returns many of these.
4. Read a record: `return await agentree.anc.record(COLLECTION, RECORD)` gives every index field, household tables (census), the source `citation` and the record's image ids.
5. Download images: `agentree.start(agentree.anc.tasks('PREFIX', COLLECTION, IMAGE_ID, COUNT), PAUSE_MS)`, with `COUNT` up to `batchSize` and `pauseSeconds * 1000` as `PAUSE_MS` (`agentree.json`), then `return await agentree.wait()` until `DONE`. Files are saved as `<prefix>-<n>.jpg`, with `n` the image number in the viewer.
6. `node <plugin>/bin/downloads.mjs land ancestry/VOLUME PREFIX`.

| Helper | Does |
|---|---|
| `search(params, where)` | Search results: `{ total, hits }`. `params` are Ancestry's own URL fields (below). `where`: omit for all records, `'cat:34'` for a category, or a collection id |
| `record(collection, record)` | One record: `{ fields, tables, citation, images }`. A repeated label comes back as `Label (2)` |
| `image(collection, imageId)` | One image: `{ id, n, count, next, prev, path, url }`. `path` is the browse path (e.g. county, year, month); `n` of `count` is the image's place in it |
| `browse(collection, path)` | The collection's browse list (the drop-downs on its search page), one level below `path`: `[{ name, image }]`. `path` is `[]` for the top level, then the names chosen, e.g. `['State X', 'Town X', '1910', 'TITLE']`. `image` is the first image id under that name; at the last level the names are image numbers, with every image's id |
| `tasks(prefix, collection, imageId, count)` | Download `count` images from `imageId` on, following the viewer's next image |
| `exportTasks(tree, name)` | One task for `agentree.start()`: runs Ancestry's own GEDCOM export of a tree the user owns and saves it as `<name>.zip`. Takes a minute or so. Import it with `tree.mjs import`, or save it as a new version and see what changed with `tree.mjs keep` (`tree.md`) |

### GEDCOM citations

`tree.mjs sources GED "NAME"` lists a person's citations in an Ancestry export, with each one's `_APID` (collection, then record).
- An `_APID` with collection `1030` (e.g. `1,1030::…`) cites another member's tree, and `62476` a Geneanet tree. Neither is a record: treat the fact as someone's claim.
- Attached-image titles like "Antenati image 52" often say exactly where the record is. Find that image and read it.

## Hints

Ancestry suggests records, photos and other members' trees for people in the user's tree. They are leads, never proof. Read them; **save (accept) or ignore a hint on the site only when the user asks** (see "Saving and ignoring hints" below).

| Helper | Does |
|---|---|
| `trees()` | The user's trees: `[{ id, name, owner }]` |
| `hintCounts(tree)` | How many hints of each kind are waiting |
| `hints(tree, kind, opts)` | One page of hints, grouped by person in the user's tree. `kind`: `all`, `record`, `photo`, `tree` (other members' trees), `story`. `opts`: `{ page, size (max 25), given, surname, skip }`, e.g. `{ surname: 'Rossi' }` for one family. `skip` is a list of hint ids to leave out; with it, the result is `{ skipped, people }` |
| `photo(tree, media)` | A hinted photo or document: title, date, place, who shared it, `origin` (e.g. the newspaper clipping it came from) and the full-size `url` |
| `person(tree, person)` | A person in another member's tree: facts (each with the ids of the sources it cites), parents, spouses, children, siblings, and `sources` |
| `photoTasks(prefix, [{ tree, media }], from)` | Download hinted photos as `<prefix>-<from>.jpg`, `<prefix>-<from+1>.jpg` ... |
| `allHints(tree, kind, opts)` | Every hint of one kind, merged from two passes at different page sizes: `{ total, listed, skipped, people }`. `total` is the site's count; if `listed` is lower, some rows never came back. `opts`: `{ given, surname, skip, pauseMs }`. Takes minutes on a big tree: start it without `await` (see "Running long jobs in the tab") |
| `saveHint(tree, person, hint, opts)` | Save one photo hint to the user's tree, or a record hint as a source only (`person` and `hint` as `hints()` gives them). Saves only when the page names a person of exactly that name. `opts.dryRun` checks without saving |
| `saveTasks(tree, [{ person, hint }], opts)` | `saveHint` tasks for `agentree.start()` |
| `ignoreHint(tree, person, hint, opts)` | Ignore one photo or record hint. For a photo, same name check as `saveHint`, then clicks Ignore and waits for the site to confirm. `opts.dryRun` checks without ignoring |
| `ignoreTasks(tree, [{ person, hint }], opts)` | `ignoreHint` tasks for `agentree.start()` |

Two ways to work: for the person the current question is about (the default), or a sweep of the whole tree when the user asks for one (below). Either way, for each hint:

1. Get the hint ids already logged: `node <plugin>/bin/ledger.mjs hints`. Pass that list as `skip`: `hints(tree, 'all', { given, surname, skip })` for that person. Pause `pauseSeconds` between pages.
2. **Record hint:** `compare` says how the record differs from the tree (`Birth Different: 1881, Town X`). Read it with `record(collection, record)` and download the image with `tasks(prefix, collection, image)`. Log a ledger line like any record.
3. **Photo hint:** `photo(tree, media)`, then download it with `photoTasks`. A document photo (obituary, certificate, clipping) is a record image someone else saved: log it like a record, with `origin` in `source` when there is one. A portrait is a lead for the person, not proof of anything; log it from its title, date and place without reading the image.
   - Don't open record images or document photos in this session. Give them to reader subagents (`briefs/README.md`), with each hinted person as a target. Check each hit yourself on its tight crop, as with any reader's find.
4. **Tree hint:** `person(tree, person)`. Facts with no `sources` are someone's claim: log them as a lead with `reading_by: "member tree"`. For each source with a `collection` and `record`, fetch that record and its image and judge it yourself. The record is the find, not the other tree.
5. Log every hint you look at in the ledger, including rejected ones, so the next session doesn't redo it. Put the hint's own id, its kind and the ids it points to in `source` (e.g. `Ancestry hint 1008: member tree 70, person 80`).

### Hint sweep

When the user asks to crawl hints across the tree (e.g. "go through all photo hints"), sweep one kind at a time. A sweep runs over many sessions.

1. Pick the kind the user named (`photo`, `record`, `tree`). Without one, start with `photo`: those are most often documents nobody has read.
2. Get the logged hint ids once (`bin/ledger.mjs hints`), then page through `hints(tree, kind, { page, size: 25, skip })` with a pause between pages. Add each hint id you log to `skip`.
3. Handle each new hint as in steps 2–4 above, and log it (step 5). Download a page's images, then hand them to readers together. Keep each one short: read, log, move on. Don't chase every lead now.
4. When a hint fits and gives something new (a new person, a new place, a date that conflicts with the tree), score it (below) and log it as a `lead` with the score. Give it an open question only if it scores 6 or more, or it is on a direct line.
5. Stop at the session's budget, or when a page comes back with no new hints and nothing skipped (`people` empty and `skipped` 0). A page where every hint was skipped is done; go on to the next page. In `COVERAGE.md`, keep one row per kind: Record type `Ancestry <kind> hints`, Read `pages 1–N, <count> hints logged`, Date.

Pages shift as hints are added, accepted or ignored, so the ledger's hint ids, not page numbers, say what's done. Next session, jump to the last page in coverage to carry on, then check page 1 for new hints.

- The site's paging skips some rows. To check for new hints, list them with `allHints` and compare `listed` with `total`. A gap of a few percent can remain; say so in the log rather than calling the list complete.
- Ancestry sometimes gives the same suggestion a new hint id. For photo hints, also compare the `media` id with the photos you already logged before calling one new.

### Saving and ignoring hints

Only when the user asks to save (accept) or ignore hints, for example to clear the queue after a sweep:

1. Ask which ones. The safe default: save only hints whose record you checked and that fit the standard of proof, for a person already confirmed. Ignore a hint only when its record is clearly about a different person (different parents, spouse or name on the record). Leave unsure readings, conflicts and people not on the tree in the queue. A record that belongs to the family but sits on the wrong person (e.g. the in-laws' marriage on the wife) is not "not ours": leave it.
2. List the hints with `allHints`, pick the ones to save or ignore, and keep each one's `person` and `hint` together.
3. Try one with `saveHint(tree, person, hint, { dryRun: true })` (or `ignoreHint`), then one for real. Check that the hint is gone from that person's hints (`hints(tree, kind, { given, surname })`, every page). Don't go by `hintCounts`: a save often brings new hints, so the count can stay the same or go up.
4. Run the rest as one batch: `agentree.start(agentree.anc.saveTasks(tree, list), pauseMs)` (or `ignoreTasks`), then `agentree.wait()` until `DONE`. Each one takes a few seconds. Any result other than `<id>:ok` was not done; say why in the log.
5. Afterwards, list the hints again and check that none of the saved or ignored ones are still waiting. Log what was saved, ignored and left, and why.

Photo and record hints can be saved or ignored this way, not tree hints. A record hint is saved as a source only: the record is cited on the person's existing facts, and no new facts, dates, places or relatives are added. If the site would add anything else, `saveHint` sends nothing and says what (`<id>:not saved: ...`). Add facts from the record to the tree yourself, after checking them. Both can be undone on the site: ignored hints can be restored, saved photos can be removed from the person's gallery, and saved records from the person's sources.

## Running long jobs in the tab

- With `safari.mjs`, a job that runs past `--timeout` keeps running; check on it with the `safari.mjs wait` line it prints.
- A browser tool call times out after about 30 seconds. Start a long job with `agentree.start()` (or your own loop, started without `await`), return right away, and check on it in later calls.
- Run one batch at a time. `start()` refuses a second batch while one is running. If you write your own loop, guard it with a flag the same way. Two loops at once repeat every request.
- Don't load another page in the tab while a job runs (with `safari.mjs`, ask the user to leave their Ancestry tab alone). Everything the job keeps (`window.agentree`, its progress, your lists) is lost when the page changes. To look at another page, open a new tab.

### Scoring a lead

Add three scores, 0 to 3 each, for a total of 0 to 9:

| | 3 | 2 | 1 | 0 |
|---|---|---|---|---|
| **Evidence:** what you actually read | Original record image or document photo, read yourself | Index or transcription only | Member tree that cites records | Member tree with no sources, or a portrait |
| **Value:** what it adds to the tree | Goes past the direct-line frontier (a new ancestor) | A direct ancestor's spouse, children or siblings, or a conflict with a direct-line fact | A collateral relative (cousin, aunt, uncle) | In-laws of collaterals, or nothing new |
| **Cost:** what settling it takes | One more indexed record or a known image | A search in a named collection or register | Page-by-page reading, or an archive that isn't online | No way to settle it online |

- Log it in the ledger as `"lead_score": "7 (evidence 3, value 2, cost 2)"`.
- Several hints for the same fact raise the evidence score only when they rest on different records. Ten member trees copying one tree count once.
- Order "Next options" in the research log by score, highest first (cost is part of the score, so this keeps "cheapest first"). The user's Priorities always come before scores.
- Ask the user before chasing anything that scores 3 or less.

Archive volumes for downloads: `ancestry/<collection>-<browse path>` for record images (as above), and `ancestry/hint-photos` for photos, with one prefix per person, e.g. `rossim`.

## Search fields

`params` go into the search address as they are. The common ones:

| Field | Example |
|---|---|
| `name` | `'Mario_Rossi'` (given and surname joined by `_`) |
| `birth`, `death` | `'1880'` |
| `count` | results per page, 10 to 50 (other values give 20) |
| `pg` | page number, from 1 |

For anything else, run the search once on the site and copy the fields from the address bar. Useful categories: `cat:35` census and voter lists, `cat:34` birth, marriage and death, `cat:40` immigration and travel, `cat:39` military.

## Volumes and names

- To find a volume (a town's directory for a year, a county's census district), walk the browse list with `browse()` instead of asking the user to open it: list a level, pick the name, list the next. Image ids within a volume don't always run in sequence, so take a page's id from the last level, not by counting from the first.
- One volume per collection and browse path, e.g. `ancestry/1121-cumberland-1940-08` for county, year and month. Get the path from `image()`.
- Prefix: short letters and digits, no hyphens, e.g. `nc1940aug`.
- For a single record's image, `tasks(prefix, collection, imageId)` downloads just that one.
- Add the volume to the register maps with `archive: "ancestry"` and `where` holding the collection id and the first image id (`registers.md`).

## Ledger links

- Record: `https://www.ancestry.com/search/collections/<collection>/records/<record>`
- Image: `https://www.ancestry.com/imageviewer/collections/<collection>/images/<imageId>`
- Copy the `citation` from `record()` into the ledger entry's source.

## Known site behavior

- **Index, not proof.** Search hits and record fields are someone's transcription. Read the image before confirming anything, as with any index.
- **Signed out:** helpers return `signed out: …` when a page redirects to the sign-in page. Ask the user to sign in again in the same tab (on a Mac, their own Safari).
- **No download:** some collections don't allow saving images, or the subscription doesn't cover them. `image()` says so.
- **Member trees and photos** show up in all-records search. They are other people's claims: treat them as leads only, never as sources.
- **Keep the tab active,** and fetch in small batches with a pause. A 429 (too many requests) stops the batch: wait before trying again, and log it.
