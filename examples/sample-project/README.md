# Sample project

A small research project with a made-up family (Corvino, from the made-up town of Valdoro), to show what agentree's files look like a few sessions in. Every name, place, film number and archive id here is invented.

| File | Shows |
|---|---|
| `agentree.json` | Surnames with spelling variants, both archives on |
| `research/RESEARCH-LOG.md` | Status block, frontier, open questions, two dated entries |
| `research/ledger.jsonl` | Two confirmed finds, a lead waiting on a same-name search, and a rejected look-alike |
| `research/COVERAGE.md` | What was read and not read, and a record that isn't online |
| `research/register-maps.json` | A FamilySearch film and an Antenati register with calibration points |
| `research/name-index/` | One reader's entries, hits and non-hits |
| `research/tree.json` | The three people the records prove |

Try the tools on it, from this folder:

```
node ../../bin/checklog.mjs
node ../../bin/names.mjs search Corvino
node ../../bin/registers.mjs show sanmichele-bapt-1830-60
node ../../bin/tree.mjs gedcom
```
