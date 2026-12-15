# Reader briefs

Page reading goes to reader subagents. Each gets a brief built from these files:

| File | Use |
|---|---|
| `map.txt` | Mapping a film or volume before reading it: type, year, folio per sampled image |
| `reader.txt` | Reading pages for targets. Paste in one block of each kind below |
| `examples.txt` | Finding handwriting examples the user asked for in the Document Reviewer |
| `type-parish-baptisms.txt`, `type-parish-marriages.txt`, `type-parish-burials.txt` | Church registers |
| `type-civil.txt` | Civil births, marriages, deaths, with yearly tables |
| `type-census.txt` | Household censuses |
| `type-index.txt` | A volume's own index |
| `lang-latin.txt`, `lang-italian.txt`, `lang-spanish.txt`, `lang-portuguese.txt`, `lang-french.txt`, `lang-german.txt`, `lang-polish.txt` | Abbreviations, name forms, dates |

Only the Latin and Italian blocks have been tested on real pages so far (`../batch-reader.md`). Treat the others as a starting point: when readers miss something on a new language, add it to the block.

No block for your record type or language yet? Write one in the same shape (what an entry holds, where to look first, what the abbreviations mean) and add it here.

## Building a brief

1. Copy `reader.txt` to the session's scratch folder as one shared brief file per batch of readers.
2. Paste the record-type and language blocks in.
3. Fill the placeholders: known points from the register maps (`registers.mjs show ID`), the family and targets, every spelling variant (`surnames` in `agentree.json`; `names.mjs variants SURNAME` prints them), the "not ours" list, and the name index folder (`paths.nameIndex`).
4. Give each reader its own images, notes file, and reader name.

## Running readers

- About 35 images per reader when looking for targets; about 5 when indexing every entry of a dense page (a full census index). Run `work.readers` at once (default 3; the user may change it for the session). More than about 6 tend to hit image-view limits.
- Readers run on Sonnet. Ask the user before using Opus, and say why (`../SKILL.md`, "Working cheaply").
- Split spreads into single pages first (`tools/pages.py`) and check one output by eye per film. Images with no fold found are kept whole as `<stem>.jpg`; let readers crop those by eye.
- Re-run any range a reader reports as failed, skimmed or cut off at the edge.
- **Check every hit yourself** on its tight crop before it goes in the ledger. Readers misread days, months, "the late", male/female endings (-o / -a), and surnames.
- Test a cheaper model on pages you already know before trusting it for reading or dating (`../reader-test.md`).
