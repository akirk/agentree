# Enslaved.org

Enslaved.org (Enslaved: Peoples of the Historical Slave Trade) links records from many slavery databases, such as the Louisiana Slave Database, the Free Blacks Database, Voyages (the trans-Atlantic slave trade) and Legacies of British Slave-ownership: sales, inventories, manumissions, registers of free people of color, voyages. Each person, event, place and source is its own record, linked to the others. A person record can name the enslaver, the events of their life with their age at each, and the source it came from. `enslaved.mjs` searches it from the command line. No sign-in. It also works in unattended runs.

The site has no documented API. The adapter uses the same addresses the site's own pages call. If the site changes, the adapter may break; say so to the user instead of working around it.

Turn it on in `agentree.json`: `"archives": { "enslaved": { "enabled": true } }`.

## Commands

`node <plugin>/bin/enslaved.mjs`:

| Command | Does |
|---|---|
| `search WORDS [--type people\|events\|places\|sources] [--years YYYY[-YYYY]] [--sex male\|female] [--status S] [--count N] [--page N]` | One line per record: id, name, and the site's short fields (sex, status, place, date). People unless `--type` says otherwise. 20 at a time, up to 50 |
| `show ID` | One record in full: every field, linked records with their ids, the source, the database it came from, the page link and a citation. Takes the id `search` printed (`person/Q123`, `event/Q123`) or the record's link |

Search tips:
- `WORDS` searches every field: a name, an enslaver's name, a place.
- Search the enslaver's surname too. Enslaved people were often listed by first name only, under the enslaver.
- `--status` takes the site's status as search prints it, such as `Enslaved Person`, `Freed Person`, `Free Person`.
- `--years` matches the record's dates. Many records have none; try without it if nothing comes back.
- `show` on an event lists everyone in it with their role. `show` on a source lists the first people in it; search with words from the source's name to find more.

## Rules

- A record here is a lead, not proof. It is a database entry, often transcribed from another database. Find the original record (the source, and any Project References link) before adding a fact.
- Two records with the same name are not the same person until other records agree. "Close matches" are the site's guesses.
- One request for `search`. `show` makes two to four, a second apart. On a 429 it stops and refuses the site for 30 minutes. Log every 429.
- Credit Enslaved.org when you quote a record (CC BY 4.0). `show` ends with a citation.

## Tips

- In the ledger, the source is the original record. Put the Enslaved.org citation in the notes as where you found it.
- Log each search in the coverage file: the words, filters and how many hits.
