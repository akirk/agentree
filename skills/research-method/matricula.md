# Matricula adapter

Matricula (data.matricula-online.eu) holds Catholic parish registers, mostly from Germany, Austria and Poland. No account is needed. The image server serves an image only at the address the site's viewer loads for it, so downloads page through the viewer in a browser tab (`browser.md`), one image at a time, and save each image it shows.

Terms: the images are under CC BY-NC-ND 2.0: no commercial use. Anyone who publishes images must tell the archive or diocese that holds the register (for online publication, a link is enough).

Turn it on in `agentree.json`: `"archives": { "matricula": { "enabled": true, "batchSize": 10, "pauseSeconds": 2 } }`.

## Steps

1. Open a tab on data.matricula-online.eu (any page, e.g. the parish's page). On a Mac: `safari.mjs open URL`.
2. Paste `browser/page.js`, then `browser/matricula.js`, each as one evaluate call. On a Mac, `safari.mjs run matricula 'CODE'` loads them itself (`browser.md`).
3. Find the register: `agentree.mat.registers('/de/LAND/BISTUM/PARISH/')` lists `{ book, type, dates, path }` for page 1 of the parish's registers, and `pages`, the number of pages. Pass the page number as the second argument for the rest. `path: null` means the register isn't online. Save the register's `path` in the register maps (`where`, `registers.md`).
4. Image list: `const r = await agentree.mat.images(PATH)`. Image n is `r.urls[n-1]`, the viewer's `?pg=n`. `r.labels[n-1]` is the site's name for that image, e.g. `03-Taufe_0012`: the section (baptisms) and its image number. Keep the list in a page global while you work, e.g. `window.r1 = r`.
5. Open the register itself in the tab (its `path`), and re-paste both files after the page loads. Downloads work only there: elsewhere each task says "open this register in the tab first". Keep the tab active.
6. Check what's archived (`archive.mjs missing matricula/VOLUME FROM TO`), then download the rest: `agentree.start(agentree.mat.tasks('PREFIX', r.urls, 1, 10), PAUSE_MS)`, with up to `batchSize` images per batch and `pauseSeconds * 1000` as `PAUSE_MS`. Call `return await agentree.wait()` until `DONE`.
7. `node <plugin>/bin/downloads.mjs land matricula/VOLUME PREFIX`.

| Helper | Does |
|---|---|
| `registers(parish, page)` | One page of a parish's register list: `{ rows: [{ book, type, dates, path }], pages }` |
| `images(register)` | `{ urls, labels }` in viewer order; takes a path or a full link (a `?pg=` is ignored) |
| `tasks(prefix, urls, a, b)` | Download tasks for images a..b, saved as `<prefix>-<n>.jpg`, for `agentree.start`. The tab must show this register |
| `shown(urls, n)` | Shows image n in the viewer and returns the address it loaded |

## Tips

- Images come at the size the viewer loads (about 2200 × 2600 px in the register tested 2026-11-06, in Safari).

- Use the labels to jump to a section: a register often holds baptisms, marriages and burials in turn, and many have an index section. Find the first image of a section with `r.labels.findIndex(l => /Trau/.test(l)) + 1`.
- Register types are in the site's language (German: Taufen = baptisms, Trauungen = marriages, Sterbefälle = deaths). Use the matching language brief for readers.
- Record link for the tree or ledger: `https://data.matricula-online.eu<path>?pg=<n>`.
