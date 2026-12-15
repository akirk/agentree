# Arkivalieronline (Denmark)

Arkivalieronline is the Danish National Archives' (Rigsarkivet) free image site: parish registers (kirkebøger) for all of Denmark, censuses (folketællinger), South Jutland registers and more. `arkivalieronline.mjs` finds a parish's registers, lists a volume's images and downloads them. No sign-in. It also works in unattended runs.

Turn it on in `agentree.json`:

```json
"archives": { "arkivalieronline": { "enabled": true, "batchSize": 3, "pauseSeconds": 2 } }
```

## Find a register

The site has three levels: a parish has registers (each with an `epid`), and a register has volumes (each with a `bsid`). Images belong to a volume.

1. `parishes NAME` finds the parish id. `aa` and `å` match each other (`Aarslev` finds `Årslev`).
2. `registers PARISH_ID` lists its registers with their years. Danish register names: *Enesteministerialbog* is the only copy of the church book (before 1814); from 1814 the priest kept the *Ministerialbog* and the parish clerk a second copy, the *Kontraministerialbog*. *Jævnførelsesregister* is a cross-index.
3. `volumes REGISTER` lists the volumes, with their years and contents: F births, K confirmations, V marriages, D deaths, A/T moves out and in, J the cross-index.
4. `list VOLUME`, then `get VOLUME FROM TO`.

Censuses and other collections: open the record in the site's viewer and give its link to `volumes` (a link with `epid=`) or `list` (a link with `bsid=`).

## Commands

`node <plugin>/bin/arkivalieronline.mjs` (archive and settings from the nearest `agentree.json`, or `--config FILE`):

| Command | Does |
|---|---|
| `parishes NAME [--collection C]` | Parish ids. C is 5 (all Denmark, the default), 47 (South Jutland parish registers), 3 (South Jutland person registers) or 12 (civil marriages) |
| `registers PARISH_ID [--collection C]` | The parish's registers: register id, name, years, and notes such as "Ny scanning i farver" (new colour scan) |
| `volumes REGISTER` | The register's volumes: volume id and contents. Takes a register id or a viewer link |
| `list VOLUME` | Saves the image list to `<archive>/arkivalieronline/<volume>/images.txt` (line n = image n) |
| `get VOLUME FROM TO [--prefix P]` | Downloads images FROM..TO that aren't archived yet, at full size |
| `link VOLUME N` | The viewer link for image N, for the ledger or the tree |

`VOLUME` is a volume id, `arkivalieronline/<id>`, or a viewer link with `bsid=`.

## Rules

- **One download at a time** on this machine. **On a 429 it stops** and refuses the site for 30 minutes. After that, fetch one image before any batch. Log every 429.
- **Colour scans of 1814-1892 registers were made by Ancestry.** The site says you need Ancestry's written permission to download more than a few of these images. Before downloading many images from a register marked "Ny scanning i farver" in that period, tell the user and let them decide; the black-and-white scan of the same register has no such note.
- From 1892, parts of birth entries are blurred for privacy; the site explains how to ask for access.

## Tips

- Images are often two-page spreads. Split them first (`pages.py`, "Working cheaply").
- In the register maps, use `arkivalieronline` as the archive and the volume id in `where` (`registers.md`).
- Record link for the tree or ledger: `link VOLUME N`.
