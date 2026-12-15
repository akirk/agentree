# Adding an archive

An archive adapter lets the agent use one website: find a register's images and save them into the local archive, or search the site's index and print what it finds. Use the existing ones as models.

If the archive publishes IIIF manifests and needs no sign-in, it may need no new adapter: try `bin/iiif.mjs list` on one manifest. If it works, add a short name for its host to `SITES` in `lib/iiif.mjs`, add any viewer-link shortcut to `manifestUrl()`, and note the archive and its terms in `skills/research-method/iiif.md`.

## Pick a kind

| Kind | Use when | Model |
|---|---|---|
| **Browser** (`browser/<site>.js`) | Images load only in a tab on the site: sign-in cookies, Cloudflare, or 403s from the command line | `browser/antenati.js` |
| **Command line, images** (`lib/<site>.mjs` + `bin/<site>.mjs`) | The site serves a register's image list and images to the command line, open or with the user's own session token | `bin/arkivalieronline.mjs`, `bin/familysearch.mjs` |
| **Command line, search** (`lib/<site>.mjs` + `bin/<site>.mjs`) | The site has a public search API: an index, a shared tree, or full text. It finds leads; the images, if any, are fetched another way | `bin/openarch.mjs`, `bin/wikitree.mjs` |

For images, try the command line first when the site allows it: it also works in unattended runs. Use the browser kind when the command line is blocked.

Command-line adapters build on `lib/polite.mjs`: the user agent, the 429 block, the one-download lock, batches with pauses, and a JSON reader that says so when a bot check answers.

## A search adapter

A search adapter is smaller. It doesn't save anything; it prints, and the agent logs what matters.

1. **`search`** takes the site's own filters (name, years, place, role) and prints one line per hit: an id the other commands accept, the date, the event or title, the name, the place. End with the total and how to see more (`--count`, `--page`).
2. **`show`** (or `person`, `text`) prints one hit in full: every field, the source reference, and the link to the scan if there is one.
3. **One request per command,** with a pause of about a second when a command needs two. Stop on a 429 and refuse the site for the block time (`refuseIfBlocked`).
4. **Say what the hits are.** An index line, a tree profile or OCR text is a lead, not proof. The skill doc tells the agent to open the record image before confirming anything.
5. If the site has images, print how to get them: the IIIF adapter (`bin/internetarchive.mjs`), the adapter's own `get` (`bin/chroniclingamerica.mjs`), or the scan link for the user.

## What every image adapter must do

1. **Find a register's images.** Turn a register id from the site into an ordered list of image URLs or ids, so that item n is image n in the site's own viewer.
2. **Save images as `<prefix>-<n>.jpg`,** where `<n>` is the viewer's image number (1-based). Then `downloads.mjs land` and `archive.mjs` can file and find them (`skills/research-method/archive.md`).
3. **Be gentle.** Fetch one image at a time, or a small batch, with a pause in between. Stop the whole batch on a 429 (too many requests). For a command-line adapter, send an honest user agent (`agentree/<version> (...)`) and allow only one download at a time on the machine. See `download()` and `lock()` in `lib/polite.mjs`.
4. **Never handle passwords.** If the site needs an account, the user signs in in their own browser. A command-line adapter may read the session token from that browser, as `tokenFromSafari()` does, and store it under `~/.agentree/`, never in the project.
5. **Follow the site's terms.** Read them before writing the adapter. If they forbid automated access or bulk downloads, say so plainly in the adapter's doc, as the README does for FamilySearch.

## Files to add

| File | Holds |
|---|---|
| `browser/<site>.js` or `lib/<site>.mjs` + `bin/<site>.mjs` | The adapter. A browser adapter adds itself to `window.agentree.<short name>` and throws if `page.js` isn't loaded first |
| `skills/research-method/<site>.md` | For the agent: what the site holds, how to search it, how to download, known traps (cookie limits, width limits, session expiry) |
| `test/<site>.test.mjs` | Tests against a fake site: no network. For a command-line adapter, `test/fixtures/fakesite.mjs` runs a local server and the CLI against it (`AGENTREE_TEST_BASE` sends every request there); see `test/openarch.test.mjs`. `test/antenati.test.mjs` runs `page.js` and a browser adapter as function bodies with a fake `fetch`, `document` and `DOMParser`. For an adapter that reads the site's HTML pages, `test/fixtures/minidom.mjs` gives a `DOMParser` that parses real markup (see `test/findagrave.test.mjs`) |
| A row in the table in `skills/research-method/SKILL.md` (Record archive row) and in `browser.md` (Pieces) | So the agent knows the adapter exists |

## Config

Settings go under `archives.<site>` in `agentree.json`. The loader keeps unknown archive names, so a new adapter needs no change to `lib/config.mjs` unless it has defaults. `enabled`, `batchSize` and `pauseSeconds` are already checked there.

## Register maps

Use the site's name as the `archive` value in register maps, and put the ids needed to reopen a register in `where` (`skills/research-method/registers.md`).

## Before opening a PR

- `npm test` passes.
- A short live test: list one register's images and download three images you can check by eye. For a search adapter, run one search and open one hit. Say in the PR what you tested and when.
- No real family data: no names, places or record ids from your own research in code, docs or tests.

## Share it

Please contribute your adapter back, so other researchers can use it. Open an issue with the "New archive" template, then a PR (`CONTRIBUTING.md`).
