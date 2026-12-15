# Internet Archive

The Internet Archive (archive.org) holds millions of scanned books with searchable text: city directories, county and town histories, family histories, church anniversary books, school yearbooks, and some microfilmed records. `internetarchive.mjs` finds books and finds words inside one book. Pages download through the IIIF adapter. No sign-in. It also works in unattended runs.

Turn it on in `agentree.json`: `"archives": { "internetarchive": { "enabled": true } }`. Downloads use the `iiif` settings (`iiif.md`).

## Commands

`node <plugin>/bin/internetarchive.mjs`:

| Command | Does |
|---|---|
| `search WORDS [--from YEAR] [--to YEAR] [--collection C] [--count N] [--page N]` | Finds books by title, subject and description, not by their text. One line per book: item id, year, title and volume, number of images |
| `inside ID WORDS [--count N]` | Finds the words inside one book's text. One line per match: image number, box, and the text around it with the match in `[[ ]]` |

`ID` is the item id or its `archive.org/details/...` link.

Then download the pages you need with the IIIF adapter:

```
node <plugin>/bin/iiif.mjs list https://archive.org/details/ID
node <plugin>/bin/iiif.mjs get internetarchive/ID N N
```

Image n is the n-th image of the book, and `inside` prints the same numbers. The box is `x0,y0,x1,y1` as fractions of the page, ready for `tools/box.py`. The viewer link for image n is `https://archive.org/details/ID/page/n<n-1>` (the viewer counts from 0).

## Rules

- The text is machine-read (OCR) and full of errors. A match is a lead: download the page and read it on the image. Search spelling variants, and parts of names: OCR often splits or merges words.
- `search` only sees titles and descriptions. To find a name, first find the books (a town's directory for the right years, the county history), then use `inside` on each.
- The adapter makes one or two requests per command. On a 429 it stops and refuses the site for 30 minutes. Log every 429.
- Rights vary by item; the item page says. Most old directories and histories are public domain.

## Tips

- City directories, one per year, can trace a household year by year: a street address, a trade, a widow's listing ("Rossi Maria wid Pietro") that dates a death.
- Some directories mark people by race (often "(c)" or "col"). Note it in the ledger as written.
- In the register maps, use `internetarchive` as the archive and the item id in `where` (`registers.md`).
