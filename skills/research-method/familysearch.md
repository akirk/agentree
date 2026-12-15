# FamilySearch adapter

FamilySearch is a treasure for family history, and agentree is built to use it gently. Its terms ask for written permission before bulk downloading and forbid commercial use. The adapter's defaults keep the load small; use it at your own risk, for your own research.

Turn it on in `agentree.json`:

```json
"archives": { "familysearch": { "enabled": true, "batchSize": 3, "pauseSeconds": 10 } }
```

`batchSize` images are fetched at once, with `pauseSeconds` between batches. The user picks the pace at setup (`start-project`); don't raise it on your own: two parallel downloads have drawn 429s (too many requests) before.

## Sign-in

The adapter uses your own signed-in session. Ask the user to sign in at familysearch.org; never ask for or handle the password. Then give the adapter the session token one of two ways:

- **Safari (macOS), the default on a Mac:** first run `familysearch.mjs token`; the user is often signed in already. If it finds no tab, open one: `safari.mjs open https://www.familysearch.org/` (`browser.md`). If that lands on a sign-in page, ask the user to sign in there. Never use the Safari MCP server for this: its tabs are a separate Safari the adapter can't read. Then run `token` again. Once per Mac, the user turns on Safari's Develop > "Allow JavaScript from Apple Events". The token file is shared, so parallel sessions and sessions after /clear need no new sign-in, and the adapter copies a fresh token from the user's tab by itself when the old one expires.
- **Any browser (Chrome, Edge, Firefox; any OS):** in the signed-in tab, paste `browser/page.js` and `browser/familysearch.js` (`browser.md`) and run `agentree.fs.saveToken()`. It saves the token as a download. Then run `familysearch.mjs token download`, which files it and deletes the download. The token never shows in the conversation. Repeat when the session expires.

The token is stored in `~/.agentree/familysearch-token` (only you can read it), or `archives.familysearch.tokenFile`. Sessions expire every few hours: when the adapter says signed out, run `token` once on a Mac; if that fails, ask the user to sign in again and repeat the step above.

## Commands

`node <plugin>/bin/familysearch.mjs` (archive and settings from the nearest `agentree.json`, or `--config FILE`):

| Command | Does |
|---|---|
| `film FILM` | Saves the film's image list to `<archive>/familysearch/FILM/images.txt` (line n = image n) |
| `waypoint ID COLLECTION [VOLUME]` | Civil-registration sets: lists sub-waypoints; with `VOLUME`, saves that set's image list (lists over 1000 images are paged) |
| `get VOLUME FROM TO [--prefix P]` | Downloads images FROM..TO that aren't archived yet, into `<archive>/familysearch/VOLUME/` |
| `ark ARK [OUT]` | One image by its ARK (`3:1:…`), by default into `familysearch/by-id/` (or `archives.familysearch.singleFolder`) |
| `info ARK` | The film and image-index fields FamilySearch gives for one image |
| `access ARK [ARK...]` | Who may see each image, without downloading it. One call per image, with `pauseSeconds` between |
| `access FILM [N...]` | The same for images N of a film or saved image list (default: image 10) |
| `search 'q.surname=X&q.givenName=Y' [--collection C] [--place P]` | Name-index search; `--place` keeps records whose facts mention that place |
| `catalog PLACE` | Catalog titles for a town: `id` and title. Names with spaces work with or without quotes |
| `item ID` | Films of a catalog title (`koha:…`): film number and what's on it. Then `film FILM` |
| `token` | Copy the session token from Safari now |
| `token download` | File the token saved by `agentree.fs.saveToken()` from the downloads folder |
| `token -` | Read the token from stdin (the bare value or a `fssessionid=…` cookie string) |

Rules it enforces:
- **One download at a time** on this machine (a lock file).
- **On a 429 it stops** and refuses to run for 30 minutes. After that, fetch one image (`ark`) before any batch. Log every 429.
- It identifies itself as agentree, not as a browser.

## Tips

- Map a film before reading it (`registers.md`), and fetch only the images the map points to.
- The name index often has the wrong child or parents: always read the image.
- Index dates are sometimes wrong; the image wins.
- When an image is refused (HTTP 403), `ark`, `get` and `info` say who may see it. Levels: `Open online`, `Affiliate library OK` (FamilySearch affiliate libraries, often public libraries), `FamilySearch Center or member` (a Center, or a Church member's own account), `FamilySearch Center only`, `Church member only`, `Staff only` (no public access anywhere). `view only` means it can be seen but not saved: photograph the screen. `blocked by FamilySearch's firewall` or `signed-out answer` is not a level: don't write it in coverage; get a fresh token and check again later.
- Access is per image, not per record or film. The same record can be open in one collection and restricted in another. Check each image you need with `access`.
- Note every refused image in the coverage file's "Not online" list, with its level and the date checked.
- Find a town's films with `catalog` and `item`; no browser tab needed. `browser/familysearch.js` (`browser.md`) does the same in a tab, and can download there when the command line is blocked.
- Record link for the tree or ledger: `https://www.familysearch.org/ark:/61903/<ARK>`.
