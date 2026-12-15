# Register maps

The register maps file (`paths.registers`, default `research/register-maps.json`) records every register you have worked in: where it lives online, how many images it has, and **calibration points** (image number → what is on that image: date, page or folio, record number, index, title page). Use the points to jump straight to a record instead of probing. Check the file before probing a register; add every new point as you learn it.

Image numbers are 1-based, as the archive's viewer counts them.

## Commands

`node <plugin>/bin/registers.mjs`, with the file from the nearest `agentree.json` (or `--file PATH`):

| Command | Does |
|---|---|
| `check` | Checks the file |
| `list` | One line per register: id, archive, images, title |
| `show ID` or `show ID/PART` | One register or part, with its points sorted by image |

Use `show` rather than reading the whole file. The plugin's commit hook runs `check` and blocks a commit while the file has a problem.

## Format

One JSON object. Each key is a register id you choose (short, e.g. `townx-deaths-1888-1910`). Keys starting with `_` are comments and are skipped.

| Field | Value |
|---|---|
| `archive` | Required. Which archive, e.g. `familysearch`, `antenati` |
| `title` | Required. Place, record type, years |
| `where` | Object of the ids needed to open it: e.g. `film`, `collection`, `waypoint`, `ark`, `container`, `url` |
| `images` | Number of images |
| `prefix` | File-name prefix for downloaded images. Unique across the file |
| `points` | Calibration points: `"N"` or `"N-M"` (image or image range) → short text |
| `note` | Anything that changes how to read it: what index numbers mean (page, folio or act), books out of order, duplicates, a rule like "image = folio + 2274" |
| `parts` | For a register held as separate volumes online (e.g. one per year): name → object with `where`, `images`, `prefix`, `points`, `note` |

Other fields are allowed.

Points text: say what the image shows, e.g. `"1891 Aug, p.23"`, `"index, A-C"`, `"book 2 f.1 (right page), 20 Oct 1684"`, `"1896 act 53"`. Mark left and right pages of a spread with L and R.

## Example

```json
{
  "_about": "Register maps for this project.",
  "townx-deaths-1888-1910": {
    "archive": "familysearch",
    "title": "Town X, civil deaths 1888-1910",
    "where": { "collection": "1234567", "waypoint": "ABCD-123:111,222" },
    "images": 1185,
    "prefix": "txd",
    "points": { "233": "1891 Aug, p.23", "261-262": "1891 index", "483": "1896 Part I start" },
    "note": "About one image per register page. Yearly-index numbers are page numbers."
  },
  "townx-marriages-1820-59": {
    "archive": "antenati",
    "title": "Town X, Restoration-era marriages 1820-1859",
    "note": "One volume per year. Each image is a two-page spread; the yearly table is on the last images.",
    "parts": {
      "1820": { "where": { "ark": "an_ua100", "container": "abc123" }, "images": 40, "prefix": "txm1820", "points": { "38-40": "yearly table" } },
      "1821": { "where": { "ark": "an_ua101", "container": "def456" }, "images": 39, "prefix": "txm1821" }
    }
  }
}
```

## Mapping a film

Films and online volumes often mix books out of catalog order. Before reading one page by page, map it: download every 10th to 50th image and have one reader record type, year, folio and book start/end for each (brief: `briefs/map.txt`). Two tools help first:
- `python3 <plugin>/tools/tables.py FOLDER` counts the ruled columns on each image. Indexes and printed tables have many; pages of written acts have few. A jump in the count often marks where a book or its index starts.
- `python3 <plugin>/tools/heads.py OUT IMAGES…` stacks the top strip of each page (month or year heading, first date) into one image, so one look dates a run of pages.

 Put the result in the file as points and a note. Then use the books' own indexes: find the index, scan it for the surname, and convert folio to image with two or three nearby points.
