# Antenati adapter

Portale Antenati (antenati.cultura.gov.it) holds the Italian state archives' civil registers. No account is needed, but images load only from a browser tab on the site: the command line gets 403, and opening the image host directly hits a Cloudflare block. So the whole adapter runs in the tab (`browser.md`).

Turn it on in `agentree.json`: `"archives": { "antenati": { "enabled": true, "batchSize": 10, "pauseSeconds": 1 } }`.

## Steps

1. Open a tab on antenati.cultura.gov.it (any page, e.g. a register's ark page). On a Mac: `safari.mjs open URL`.
2. Paste `browser/page.js`, then `browser/antenati.js`, each as one evaluate call. On a Mac, `safari.mjs run antenati 'CODE'` loads them itself (`browser.md`).
3. Find the register: `agentree.an.registers('Town', 1856)` lists `{ title, ark }` for that town and year. Save its `ark` and `container` in the register maps (`where`), one part per yearly volume (`registers.md`).
4. Image list: `const s = await agentree.an.images('an_ua12345')` (image n = `s[n-1]`). Keep it in a page global while you work, e.g. `window.s56 = s`.
5. Check what's archived (`archive.mjs missing antenati/VOLUME FROM TO`), then download the rest: `agentree.start(agentree.an.tasks('PREFIX', s, 66, 75), PAUSE_MS)`, with up to `batchSize` images per batch and `pauseSeconds * 1000` as `PAUSE_MS`, and call `return await agentree.wait()` until `DONE`.
6. `node <plugin>/bin/downloads.mjs land antenati/VOLUME PREFIX` (or `'pre*'` for a register with one prefix per year).

| Helper | Does |
|---|---|
| `registers(town, year)` | Registers of a town and year: `[{ title, ark }]` |
| `container(ark)` | The register's container id, read from its ark page |
| `manifest(container)` | Image service URLs, in image order |
| `images(ark)` | `container` then `manifest` |
| `tasks(prefix, svcs, a, b, width)` | Download tasks for images a..b, saved as `<prefix>-<n>.jpg`, for `agentree.start` |
| `clear()` | Deletes the site's `…token-bookmark-…` cookies |

## Known site behavior

- **Often down, or 403 for everyone,** a long-known problem on the site's side, not a block of your network. Fetch gently and try again later. VPNs are rejected.
- **Width:** images come at 1600 px wide by default. `full/full` fails, and a width larger than the image's own returns 403 (it looks like a block but isn't). The image's own width is in `<service URL>/info.json`.
- **Cookies:** each ark page sets two `…token-bookmark-…` cookies; after about 40 pages every request fails with 400 "request header field exceeds server limit". `container()` deletes them after each page; call `clear()` if you open ark pages yourself.
- **Keep the tab active.** Safari stalls a batch in a background tab. Calling `wait()` again and again keeps it moving: a batch of 10–20 images then takes seconds.

## Tips

- Restoration-era (1820–1865) volumes are usually one per year, with a yearly table of names at the end; some years have a table mid-book too. Read the table first.
- Some registers exist twice (the town's copy and the court's second copy). If one is torn or missing a year, try the other.
- Duplicate images and spreads shot under glass ("LAVORAZIONE CON VETRO") are normal. `tools/pages.py` cuts at the fold even when the book is small or tilted in the frame; check one output by eye.
- Record link for the tree or ledger: `https://antenati.cultura.gov.it/ark:/12657/an_ua<N>`, plus the image number.
