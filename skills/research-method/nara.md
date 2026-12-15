# National Archives adapter

The National Archives Catalog (catalog.archives.gov) describes US federal records and holds scans of millions of them. For African American research: Freedmen's Bureau field office records, US Colored Troops service records, Southern Claims Commission files, provost marshal files on civilians, and slave manifests (Record Group 36). Many scans come from microfilm (an `M` or `T` number) or from partners such as Fold3 and FamilySearch. No account is needed.

The adapter runs in a browser tab on the catalog and calls the same addresses the catalog's own pages call (`browser.md`). The catalog's official API needs a key; this doesn't. If the catalog changes, the adapter may break; say so to the user instead of working around it.

Terms: federal records are generally in the public domain. `record()` shows `use`; if it isn't `Unrestricted`, tell the user before publishing an image.

Turn it on in `agentree.json`: `"archives": { "nara": { "enabled": true, "batchSize": 5, "pauseSeconds": 3 } }`.

## Steps

1. Open a tab on catalog.archives.gov (any page). On a Mac: `safari.mjs open https://catalog.archives.gov/`.
2. Paste `browser/page.js`, then `browser/nara.js`, each as one evaluate call. Re-paste after the tab navigates or reloads. On a Mac, `safari.mjs run nara 'CODE'` loads them itself (`browser.md`).
3. Search: `return await agentree.nara.search('Rossi', { level: 'fileUnit', years: [1865, 1869] })`. Pause a couple of seconds between calls.
4. Open a hit: `agentree.nara.record(NAID)`. Save the `naId`, title and microfilm number in the register maps (`registers.md`, `archive` = `nara`, `where` = the naId).
5. Image list: `window.r1 = await agentree.nara.images(NAID)`. Image n is `r1[n-1]`, the viewer's `?objectPage=n`.
6. Check what's archived (`archive.mjs missing nara/VOLUME FROM TO`), then download: `agentree.start(agentree.nara.tasks('PREFIX', r1, 1, 5), PAUSE_MS)`, with up to `batchSize` images per batch and `pauseSeconds * 1000` as `PAUSE_MS`. Call `return await agentree.wait()` until `DONE`.
7. `node <plugin>/bin/downloads.mjs land nara/VOLUME PREFIX`.

| Helper | Does |
|---|---|
| `search(words, opts)` | `{ total, page, hits }`. Each hit: naId, level, title, image count, series, record group, microfilm, link. `opts`: `online` (default true: only records with scans), `level` (`'series'`, `'fileUnit'` or `'item'`), `within` (an naId: only records inside that series or file unit), `recordGroup` (a number), `years` (`[from, to]`), `page`, `size` (10, 20, 50 or 100 only; default 20) |
| `record(naId)` | Title, dates, scope note, where it sits (record group, series), microfilm and roll, restrictions, where the paper is held, partner copies, image count, link and a citation. Takes an naId or a catalog link |
| `images(naId)` | Image URLs in viewer order |
| `tasks(prefix, urls, a, b)` | Download tasks for images a..b, saved as `<prefix>-<n>.jpg` (or `.pdf` for a PDF), for `agentree.start` |

## Search tips

- Individual files are often titled by name, "Surname, Given - State: X - Year: 1866" (provost marshal files, some service records). Search the surname with `level: 'fileUnit'`.
- Most records aren't described by name. Find the series (a field office, a regiment, a port's manifests), then search inside it with `within` and a place or year, or open its file units in order.
- A file unit can hold hundreds of images (a whole microfilm roll). Read the scope note and microfilm note first; download only the images you need.

## Rules

- The catalog answers an error page instead of data when it is busy or a page size isn't allowed. The adapter returns that as a string: wait a minute, then try once. Don't retry in a loop.
- A 429 comes back as `HTTP 429 ...`: stop and wait 30 minutes. Log every 429.
- Images are large (2–12 MB each). Keep batches small.
- In the ledger, the source is the citation from `record()` plus the image number.
