# IIIF adapter

Many archives publish their scans with IIIF, an open standard: each register has a manifest, a JSON file that lists its images in order. `iiif.mjs` reads a manifest and downloads its images. It needs no sign-in, so use it only for archives whose images are open to everyone. It runs from the command line, so it also works in unattended runs.

Tested:

| Archive | Holds | Terms |
|---|---|---|
| Riksarkivet (Sweden) | Church books and other records | Scans marked public domain |
| Digitalarkivet (Norway) | Church books | Not found yet; check digitalarkivet.no before publishing images |
| Internet Archive | Scanned books: city directories, county histories. Find them and the right page with `internetarchive.md` | Varies by item; the item page says |

Other archives should work if they publish IIIF manifests; test one register before relying on a new one. Sites behind a bot check (a "making sure you're not a bot" page, or a 403 for every request) don't work from the command line; don't try to get around the check.

Turn it on in `agentree.json`:

```json
"archives": { "iiif": { "enabled": true, "batchSize": 3, "pauseSeconds": 2 } }
```

## Find the manifest

- **Riksarkivet:** paste the viewer link (`https://sok.riksarkivet.se/bildvisning/C0012345_00042`). The adapter turns it into the volume's manifest.
- **Digitalarkivet:** paste the church book's viewer link (`https://nye.digitalarkivet.no/source/1234/...`, or the older `media.digitalarkivet.no/view/1234/5`). The site name is `digitalarkivet` and the volume is the book's number.
- **Internet Archive:** paste the item link (`https://archive.org/details/ID`). The site name is `internetarchive` and the volume is the item id.
- **Other archives:** look on the viewer page for a IIIF logo or a "IIIF manifest" link, and use that URL. A link to the viewer page itself won't work: the adapter says "not JSON".
- A URL that lists other manifests (a IIIF collection) prints their URLs and labels. Pick one and run `list` on it.

## Commands

`node <plugin>/bin/iiif.mjs` (archive and settings from the nearest `agentree.json`, or `--config FILE`):

| Command | Does |
|---|---|
| `list MANIFEST [VOLUME] [--site S]` | Prints the label and metadata, and saves the image list to `<archive>/<site>/<volume>/images.txt` (line n = image n), with a copy of the manifest. The site name is `riksarkivet` for Riksarkivet, otherwise the host name; the volume name comes from the URL. Set either if you like |
| `get SITE/VOLUME FROM TO [--prefix P]` | Downloads images FROM..TO that aren't archived yet, at full size |

Image n is the nth image in the manifest. On Riksarkivet that is "Bild n" in the viewer.

Rules it enforces:
- **One download per site at a time** on this machine (a lock file).
- **On a 429 (too many requests) it stops** and refuses that site for 30 minutes. After that, fetch one image before any batch. Log every 429.
- It identifies itself as agentree, not as a browser.

## Tips

- In the register maps, use the site name as `archive` and put the manifest URL in `where` (`registers.md`).
- Read the manifest's metadata before reading pages: it often gives the parish, record type and years, which saves a probe.
- The archive's terms still apply. Riksarkivet marks its scans public domain; check each new archive's terms, and note them here when an archive is tested.
- Record link for the tree or ledger: the archive's viewer link for that image (Riksarkivet: `https://sok.riksarkivet.se/bildvisning/<volume>_<n, 5 digits>`; Digitalarkivet: `https://media.digitalarkivet.no/view/<volume>/<n>`; Internet Archive: `https://archive.org/details/<volume>/page/n<n-1>`).
