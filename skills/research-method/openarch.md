# Open Archives

Open Archives (openarchieven.nl) is a free index of over 300 million records from Dutch and Belgian archives, with some from France and Suriname: civil births, marriages and deaths, church records, notary records, population registers, militia rolls. `openarch.mjs` searches it from the command line. No sign-in. It also works in unattended runs.

It finds index entries, not images. The scans stay at each archive's own site; a record's `show` gives the link.

Turn it on in `agentree.json`: `"archives": { "openarch": { "enabled": true } }`.

## Commands

`node <plugin>/bin/openarch.mjs`:

| Command | Does |
|---|---|
| `search NAME [--years FROM-TO] [--place P] [--role R] [--source S] [--archive CODE] [--country CC] [--sort date] [--count N] [--page N]` | One line per person in a record: record id, date, event, role, name, place, source type. 20 at a time, up to 100 |
| `show ARCHIVE:ID` | One record: everyone in it with their role, age, residence and trade; the source reference (archive, inventory and deed number); and links to the scan and the archive's own page. Takes the id `search` printed, or the record's link |

Search tips:
- `NAME` can be a full name or a surname. Two people in one record: `"Pietro Rossi & Maria Verdi"`.
- `--years 1820-1830` or `--years 1825`. `--place` is the event place. `--role` takes the site's English role names: `Bride`, `Groom`, `Father`, `Mother`, `Child`, `Deceased`.
- `--sort date` sorts oldest first; `-date` newest first.
- Spelling varies a lot in Dutch records (`Jansen`, `Janssen`, `Janszen`). Search each spelling in `surnames`.

## Rules

- An index entry is a lead. Open the scan (the `Scan:` link) and read the record before confirming anything. If the scan needs a browser, use `browser.md` or ask the user to save it ("Images you download yourself").
- The API allows 4 requests a second. The adapter makes one request per command; on a 429 it stops and refuses the site for 30 minutes. Log every 429.
- Credit "Open Archives" and the source archive when you quote a record. `show` ends with the credit line.

## Tips

- In the ledger, the source is the record's link (`https://www.openarchieven.nl/ARCHIVE:ID`) plus the source reference from `show`.
- Log each search in the coverage file: the name, years and place searched, and how many hits.
