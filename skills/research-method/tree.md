# Tree file

The tree file (`paths.tree`, default `research/tree.json`) is the family tree as plain JSON: people, families, and the records that prove them. Any program or web page can read it, and `bin/tree.mjs` writes it as GEDCOM, the standard file Ancestry, FamilySearch, MyHeritage and most family-tree programs import.

Only confirmed people and facts go in it (standard of proof in `SKILL.md`).

**Editing it.** Change only the people, families and sources you mean to change, with small edits, and leave the rest of the file as it is. Don't load the whole file in a script and save it again: that rewrites its layout, and the commit check blocks a tree whose lines mostly changed. After a change, `git diff --stat` should show only a few lines.

## Commands

`node <plugin>/bin/tree.mjs`, with the file from the nearest `agentree.json` (or `--file PATH`):

| Command | Does |
|---|---|
| `check` | Checks the file; says how many people are treated as living. For the project's tree, also checks it against the ledger (below) |
| `gedcom [OUT]` | Writes GEDCOM 5.5.1 to OUT (default: prints it). Leaves OUT as it is when only the header date would change, so a committed file changes only when the tree does |
| `view [OUT] [--from ID]` | Writes the tree viewer: one HTML file (default `tree.html` next to the tree) that opens in any browser. It draws the tree from one person (`--from`, else the one with the deepest line of ancestors), with buttons to switch sides and show brothers, sisters and children; click a person for their facts and the ledger lines behind them. Its Fan view shows one person's ancestors in rings, with empty wedges for parents not yet found and a count per generation. "How are they related?" charts the line between any two people. Links: `#<id>` opens a person, `#centered/<id>` centers the tree on them, `#related/<id>/<id>` opens the chart for two people, `#fan/<id>` the fan. It holds living people's details: keep it on the user's computer |
| `find SURNAME` | Who is already on the tree: one line per person with id, birth, death, parents and spouses. Covers every spelling in `agentree.json` and people married to someone of that surname. Options: `--given NAME` (prefix of a given name or nickname; a whole name in a `givenNames` group also finds the group's other forms: `name-index.md`), `--years 1700-1750` (the person's likely life overlaps them, estimated from marriages when there are no dates; people with no dates come last), `--exact`, `--limit N` (default 20) |
| `relate A B` | How B is related to A ("Anna's second cousin once removed", in-laws and step-relatives too), the nearest shared ancestors, and the line joining them. A and B are ids or names in quotes (`"Anna Rossi"`); when a name matches several people it lists them with ids. Use it whenever you need how two people are related; don't work it out by hand |
| `import GED OUT` | Reads a GEDCOM file (or a `.zip` holding one, as Ancestry exports it) from another program or website into a new file in this format. Never overwrites |
| `keep [GED]` | Saves an export (default: the newest `.ged` or `.zip` in `paths.downloads`) as `<archive>/gedcom/<date>-<n>.ged` and prints what changed since the last one (also saved in `gedcom/diffs/`). Skips an export identical to the last |
| `diff OLD NEW` | What changed between two GEDCOM files: new people, changed birth, death, parents or spouses (matched by name and birth year), removed people, new attached-image titles |
| `sources GED "NAME"` | Each citation and attached-image title for everyone whose name holds those words |

## Importing a tree made elsewhere

Most people start with a tree in Ancestry, FamilySearch, MyHeritage or a desktop program. Export it as GEDCOM, then:

```
node <plugin>/bin/tree.mjs import export.ged research/imported-tree.json
```

It reads people (name, sex, birth or baptism, death or burial, notes, and other life events such as residences, censuses, occupations, immigration and military service), families (partners, children, marriage) and the sources cited on those. It lists dates it couldn't read exactly (kept as `gedcom` on the event) and what it skipped (media, family events other than marriage).

Residences, censuses and immigration events are the best leads: they say where to search and in which years.

**The imported file is leads, not the tree.** Nothing in it has passed the standard of proof. Use it to plan: who to look for, which places and years. Copy a person or link into `tree.json` only when records confirm it, like any other find. Tell the user this when they import.

**Later exports.** When the user keeps working on their tree elsewhere, run `tree.mjs keep` on each new export. Its list of new and changed people, and new attached images, is a list of leads to check. The saved versions hold living people: they stay in the archive, out of git. In an Ancestry export, `tree.mjs sources` shows what a person's facts rest on (`ancestry.md`, "GEDCOM citations").

**On a website:** don't put this code in the page. When publishing, run `tree.mjs check`, then `tree.mjs gedcom <site>/tree.ged`, and link to `tree.ged`. The file then always comes from the current agentree, and a bad tree stops the publish.

## Format

```json
{
  "title": "Rossi family",
  "places": { "Town X": "Town X, Province Y, Region Z, Italy", "City W": "City W, County V, State U, USA" },
  "people": [
    { "id": "giovanni-1815", "name": "Giovanni Rossi", "sex": "m",
      "birth": { "date": "1815-12-13", "place": "Town X" }, "death": { "date": "1881-09-18" } },
    { "id": "anna-di-stefano", "name": "Anna di Stefano", "sex": "f", "birth": { "date": "~1820" } },
    { "id": "pietro-1850", "name": "Pietro “Pete” Rossi", "sex": "m", "birth": { "date": "1850-03", "place": "Town X" },
      "events": [ { "type": "immigration", "date": "1880-04", "text": "ship Example" },
                  { "type": "census", "date": "1900", "place": "City W" }, { "type": "occupation", "date": "1900", "text": "shoemaker" } ],
      "note": "Went by Pete in the US." }
  ],
  "families": [
    { "id": "rossi-di-stefano", "partners": ["giovanni-1815", "anna-di-stefano"], "children": ["pietro-1850"],
      "marriage": { "date": "1845-02-10", "place": "Town X" } }
  ],
  "sources": [
    { "id": "townx-births-1850-12", "title": "Town X births 1850, act 12", "url": "https://…", "ledger": ["L012"],
      "cites": [ { "person": "pietro-1850", "event": "birth" }, { "person": "giovanni-1815" } ] },
    { "id": "cityw-census-1900", "title": "City W census 1900, sheet 4", "ledger": ["L020"], "cites": [ { "person": "pietro-1850", "event": "census", "date": "1900" } ] }
  ]
}
```

| Field | Value |
|---|---|
| `title` | The tree's name (GEDCOM submitter) |
| `places` | Optional. Short place → full name ("Town, Province, Region, Country"). When present, every place used must be in it |
| person `id` | Required, unique across the file. Keep it fixed once set: links point to it, and GEDCOM writes it as `REFN` so a program re-importing the file can match the same person |
| person `name` | Required. Given names then surname; a nickname in “curly quotes”, a numeral in (brackets). The surname is a surname from `agentree.json` the name ends with, else the last word, plus a particle before it (di, de, lo, la, van, von…). When the surname is more than one word and not in `agentree.json` (a spouse's "Dalla Torre", "García López"), set `surname` |
| person `sex` | `m`, `f` or `u` (unknown, the default) |
| person `birth`, `death`, `burial` | `{ date, place }`, either one. `burial` place is the cemetery |
| person `living` | Optional `true`/`false`, overriding the living rule below |
| person `events` | Optional list of other life events: `{ type, date, place, text }`. `type` is `residence`, `census`, `occupation`, `immigration`, `emigration`, `naturalization`, `military` or `other`. `text` is the job for `occupation`, what happened for `other` (both need it), and a short detail for the rest (an address, a ship) |
| person `note` | Optional text: anything worth keeping that has no field |
| family `partners` | 1 or 2 person ids. GEDCOM puts the man as husband whatever the order |
| family `children` | Person ids, in birth order. A person is a child in one family only |
| family `marriage` | `{ date, place }` |
| family `unmarried` | `true` for a couple who never married |
| source `ledger` | The ids of the ledger lines for this record, e.g. `["L012"]`. Each must be `confirmed` with `on_tree: true` |
| source `date`, `page`, `text` | Optional. The record's date; where in the source it is (an act or page number); its text or a transcription. In GEDCOM, `page` and `date` go on every citation (`PAGE`, `DATA`/`DATE`) and `text` on the source (`TEXT`), left out when the record names someone living. `url` is written as `WWW` and as a `NOTE` |
| source `cites` | `{ person, event }`: `event` is `birth` (a birth or baptism record), `death` (a death or burial record) or `burial` (a grave) for the person the record is about, or the `type` of one of their `events`; leave it out for anyone else it names. When the person has several events of that type, add the event's `date`. `{ family }` cites a marriage record on the couple's marriage |

Dates: `1815-12-13`, `1815-12`, `1815`; `~1815` about; `<1820` before; `>1820` after; `1916/1917` one or the other; `192?` a digit unreadable (1920-1929).

## Tree and ledger

The ledger holds the evidence; the tree holds the conclusions. Each tree source lists its ledger ids in `ledger`. `tree.mjs check` and the commit check then require:
- every id a source lists is a `confirmed` ledger line with `on_tree: true`;
- every ledger line with `on_tree: true` is listed by a source.

Until some source lists ledger ids, this check is skipped, and `check` says so. Once it's on, `check` names the sources still without ledger ids; add them.

## Living people

Anyone with no death who was born in the last 100 years is treated as living. Someone with no birth date takes an estimate from a partner, a child (minus 25 years) or a parent (plus 25); anyone still without one counts as living, to be safe. In GEDCOM a living person has only a name, sex and family links: no dates, places, events, notes or records, and their marriage has no date. Set `"living": false` on someone known to be dead whose death date is unknown.
