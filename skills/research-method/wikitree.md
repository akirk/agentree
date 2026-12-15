# WikiTree

WikiTree is a free, shared family tree of the world, built by volunteers, where each profile should cite its sources. `wikitree.mjs` searches it and reads profiles from the command line. No sign-in: it sees only open profiles, so living people and private profiles don't show. It also works in unattended runs.

Turn it on in `agentree.json`: `"archives": { "wikitree": { "enabled": true } }`.

## Commands

`node <plugin>/bin/wikitree.mjs`:

| Command | Does |
|---|---|
| `search LAST [FIRST] [--born YEAR] [--died YEAR] [--place P] [--count N] [--page N]` | One line per profile: WikiTree id, name, birth and death. `--place` is the birth place. Spelling variants are included |
| `person ID [--full]` | Facts, parents, spouses (with the marriage), children, siblings, the biography (first 4000 characters) and its sources, numbered |
| `ancestors ID [--depth N]` | Ancestors in Ahnentafel order (1 the person, 2 father, 3 mother, 2n father of n). Default 4 generations, at most 10 |

`ID` is the WikiTree id (`Rossi-123`) or the profile link.

## Rules

- **A WikiTree profile is a lead, not proof.** Anyone can edit it, and links between people are often guesses. Use it to find where to look: the sources section often names the register, page and an archive link (Antenati, FamilySearch, an archive's own viewer).
- Confirm every fact on the record image, as for any lead ("Workflow for every find"). Never copy a WikiTree relationship onto the tree without the record.
- When a profile disagrees with a record you have read, trust the record and note the difference in the ledger's `skeptic`.
- The adapter pauses a second between its two requests for `person`. On a 429 it stops and refuses WikiTree for 30 minutes. Log every 429.

## Tips

- Search after the tree has a confirmed person with a name, dates and a place: WikiTree is most useful for finding the next register to read.
- In the ledger, record WikiTree as where the lead came from (the profile link), and the record itself as the source.
- Check a profile's `ancestors` against the tree with `tree.mjs find`, to see what the tree is missing.
