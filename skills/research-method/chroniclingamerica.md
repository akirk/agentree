# Chronicling America

Chronicling America, at the Library of Congress, holds millions of digitized US newspaper pages from 1736 to 1963, with searchable text. It includes Black newspapers and foreign-language papers. Newspapers carry obituaries, marriage and birth notices, probate and land notices, letters, local news and "information wanted" ads. `chroniclingamerica.mjs` searches the text, shows where words are on a page, and downloads page images. No sign-in. It also works in unattended runs.

Turn it on in `agentree.json`:

```json
"archives": { "chroniclingamerica": { "enabled": true, "batchSize": 1, "pauseSeconds": 3 } }
```

## Commands

`node <plugin>/bin/chroniclingamerica.mjs`:

| Command | Does |
|---|---|
| `search WORDS [--state S] [--from YEAR] [--to YEAR] [--paper LCCN] [--count N] [--page N] [--no-snippets]` | One line per page: page id, date, paper, image number. Under each, the text around the match (`[[ ]]`) and its boxes. 10 pages at a time |
| `text PAGE WORDS` | Where the words are on one page: the text around them and every box |
| `get PAGE [TO]` | Downloads image PAGE (to TO) of one issue into `<archive>/chroniclingamerica/<LCCN>_<date>_ed-<n>/` |

`PAGE` is the id `search` printed (`LCCN/DATE/ed-N/IMAGE`, such as `sn99999999/1890-01-02/ed-1/3`), or a page link from loc.gov or chroniclingamerica.loc.gov. `--state` takes a full state name (`--state "north carolina"`); `--from`/`--to` take a year or a date (`1890-06-30`). Boxes are `x0,y0,x1,y1` fractions of the page, ready for `tools/box.py`.

## Rules

- The text is machine-read (OCR). A match is a lead: download the page and read the notice on the image before using it.
- Search each spelling of the name, and the name with a place or a word like `died`, `married` or `funeral`. OCR breaks names apart: try the surname alone with `--paper` and a short date range.
- loc.gov answers slowly (up to half a minute a search). The adapter pauses between requests and downloads one page at a time. On a 429 it stops and refuses the site for 60 minutes. Log every 429.
- If a request answers with a "Just a moment" bot check, stop and tell the user. Don't try to get around it.
- The Library of Congress believes these newspapers are public domain or have no known copyright restrictions.

## Tips

- Death notices often run a few days to two weeks after the death, sometimes in a weekly paper of a nearby town.
- In the ledger, the source is the paper, date, page and the loc.gov page link.
- In the register maps, use `chroniclingamerica` as the archive and the issue (`LCCN/DATE/ed-N`) in `where`.
