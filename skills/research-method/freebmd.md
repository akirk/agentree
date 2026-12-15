# FreeBMD

FreeBMD (freebmd.org.uk) is a free transcription of the General Register Office (GRO) index of births, marriages and deaths in England and Wales, from 1837. Volunteers are still adding later years; the site's coverage page says which. `freebmd.mjs` searches it from the command line. No sign-in. It also works in unattended runs.

It finds index entries, not records. An entry gives the name, the quarter and year the event was registered, the district, and the GRO volume and page. Use those to order the certificate from the GRO, or to find the record in another archive.

Turn it on in `agentree.json`: `"archives": { "freebmd": { "enabled": true } }`.

## Commands

`node <plugin>/bin/freebmd.mjs`:

| Command | Does |
|---|---|
| `search SURNAME [--given G] [--type births\|deaths\|marriages] [--years FROM-TO] [--quarter Q] [--spouse SURNAME] [--spouse-given G] [--age A] [--district D] [--county C] [--exact] [--soundex] [--links] [--count N] [--page N]` | One line per entry: B, D or M; quarter and year; name; the extra column; district; volume and page; `scan` if FreeBMD has the GRO index page scanned. 50 lines at a time |
| `page TYPE YEAR QUARTER VOL PAGE [SURNAME]` | Everyone indexed on one GRO page. For a marriage, the other party is one of these |

The extra column depends on the type and the date:

| Type | Extra column |
|---|---|
| Births from Sep 1911 | `Mother`: the mother's maiden surname |
| Marriages from 1912 | `Spouse`: the spouse's surname |
| Deaths from 1866 | `Age` at death; from Jun 1969, the date of birth |

## Search tips

- `--years 1880-1885` or `--years 1880`. `--quarter Jun` (or 2) searches only that quarter of each year. From 1984 the index is yearly, with no quarter.
- The quarter is when the event was registered, not when it happened. A birth in late March can be in the June quarter.
- `--district` and `--county` take the names on the site's form (`--district Holborn`). Districts changed over time; a name matches all its periods. A wrong name prints the close ones.
- `--soundex` also finds sound-alike surnames. Search each spelling in `surnames` too.
- `--spouse SURNAME` finds a marriage with both names. Before 1912 the index doesn't name the spouse: run `page marriages YEAR QUARTER VOL PAGE` on the entry. One of the others on that page is the spouse.
- Too many matches (over 3,000) and the site refuses. Narrow by type, years, given name or district.

## Rules

- An index entry is a lead. The certificate or the register entry is the record. Don't confirm a birth, marriage or death from the index alone.
- The GRO index has its own errors, and so does the transcription. If an entry looks wrong, say so and check another index (the GRO's own online index, or FamilySearch).
- Each command makes two requests (the search form, then the search) with a pause between them. On a 429 it stops and refuses the site for 30 minutes. Log every 429.
- FreeBMD's terms allow searches only by hand on the search page and forbid programs that fill it in. agentree is used at your own risk: keep searches few and targeted.
- An entry's own page and the scan of the GRO index page sit behind a "verifying your browser" check. Don't fetch them. `--links` prints each entry's page link for the user to open in their browser.
- Credit FreeBMD when you quote an entry.

## Tips

- In the ledger, the source is the index reference: `FreeBMD, GRO index, Deaths Jun 1900, Town X, 2b 399`.
- Log each search in the coverage file: the surname, type, years, district, and how many hits.
