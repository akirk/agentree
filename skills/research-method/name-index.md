# Name index

The name index (`paths.nameIndex`, default `research/name-index/`) holds every entry readers have read, hit or not, so no page has to be read twice for a name. It is a folder of `.jsonl` files, one per reader (e.g. `rd7-baptisms-1750s.jsonl`), one JSON object per line. Search it before any new search.

## Line format

```json
{"src": "FS film 1234567 Parish X baptisms", "img": "485", "side": "L", "page_type": "register", "entry": "f.129", "type": "baptism", "date": "1651-11-20", "people": [["Anna", "child"], ["Petrus Rossi", "father"], ["Maria Bianchi", "mother"]], "note": "parents of another parish"}
```

| Field | Value |
|---|---|
| `src` | Required. Archive and register, e.g. `FS film 1234567 …`, `Antenati an_ua12345 …` |
| `img` | Required. Image number or id |
| `people` | Required. List of `["name exactly as written", "role"]`. Roles: child, groom, bride, deceased, head, wife, son, daughter, father, mother, spouse, godfather, godmother, witness, declarant, priest, other |
| `side` | `L` or `R` on a spread |
| `page_type` | `index` or `register` |
| `entry` | Entry or act number, or folio |
| `type` | baptism, marriage, burial, birth, death, census, promise, other |
| `date` | As precise as shown, `YYYY-MM-DD`, `YYYY-MM` or `YYYY` |
| `note` | Places, ages, trades, "the late" |

Rules for readers (also in `briefs/reader.txt`):
- Names exactly as written; `[?]` for unclear letters; no translations.
- **Every named person goes in `people`**, including priests, witnesses, and names written in a margin or by a later hand. A name only in `note` is easy to miss.
- Don't write "no <surname>" in `note`; leave it empty when there's no hit.

## Spelling variants

List each family surname and every spelling seen (and plausible ones) in `agentree.json`:

```json
"surnames": [
  { "name": "Rossi", "variants": ["Russo", "de Rossi", "Rubeus"], "note": "Latin forms change endings: Rubei, Rubeo" }
]
```

`note` is optional: anything readers or searches should know about the name. Reader briefs get the whole list.

Given names can take other forms too: another language after emigrating, a Latin form in church records, a nickname. When you meet one in this family, add a group to `givenNames` (example only; list the forms this family's records actually use):

```json
"givenNames": [
  ["Giuseppe", "Joseph", "Joe"]
]
```

## Search

`node <plugin>/bin/names.mjs` (folder from the nearest `agentree.json`, or `--dir PATH` / `--config FILE`):

| Command | Does |
|---|---|
| `search SURNAME` | Every entry where someone's name holds any listed spelling of the surname, one line each. Then who is already on the tree (`tree.mjs find`): listed with `--given`, otherwise only counted |
| `variants SURNAME` | The spellings a search will use, and the surname's `note`: paste both into reader briefs |
| `check` | Checks every line; one summary line per file with problems |

Search options: `--given NAME` (first name, prefix match; a whole name in a `givenNames` group also finds the group's other forms), `--role ROLE`, `--type TYPE`, `--years 1700-1750` (or `1700-`, `-1750`, `1720`), `--exact` (only the spelling typed), `--notes` (also list entries that name it only in `note`), `--limit N` (default 100).

Matching ignores case, accents, `j`/`y`/`i`, doubled letters, apostrophes and `[?]`, and works on whole words: `Bajardo` finds `BAIARDO` and `Bayardo`, but `Rossi` does not find `Rossini`. Spellings that differ in other ways (Latin endings, `gg`, a dropped letter) must be in `variants`. Hits are leads: check each against the tree's names and dates.
