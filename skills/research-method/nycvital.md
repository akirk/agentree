# NYC historical vital records

The NYC Municipal Archives has put New York City birth, death and marriage certificates online, free, with an image of each certificate. Births run about 1866-1909, deaths about 1862-1948, marriages about 1866-1937, for all five boroughs. Not every year is scanned yet. No account is needed.

Two parts:
- `nycvital.mjs search` searches the indexes on NYC Open Data from the command line. It works in unattended runs.
- `browser/nycvital.js` opens one certificate on the site in the user's Safari and returns a signed link to its PDF. `nycvital.mjs get` saves that PDF.

Turn it on in `agentree.json`: `"archives": { "nycvital": { "enabled": true } }`.

## Certificate ids

`B-K-1905-0001234`: type, borough, year, certificate number.
- Type: `B` birth, `D` death, `M` marriage.
- Borough: `M` Manhattan, `K` Kings (Brooklyn), `B` Bronx, `Q` Queens, `R` Richmond (Staten Island).
- Numbers restart each year in each borough. Manhattan ran one series from 1881 to 1887.

## Steps

1. Search: `node <plugin>/bin/nycvital.mjs search Rossi --borough brooklyn --years 1900-1905`. Add `--first Maria`, `--type birth|death|marriage` (default all three), `--soundex` for spellings that sound alike, `--count`, `--page`.
2. Open a tab on the site: `node <plugin>/bin/safari.mjs open https://a860-historicalvitalrecords.nyc.gov/`. Then get the link: `node <plugin>/bin/safari.mjs run nycvital 'return await agentree.nyc.record("B-K-1905-0001234")'`. It returns the name, date, borough, age, the view page and `pdf`, the signed link.
3. Save it right away (the link expires in about a day): `node <plugin>/bin/nycvital.mjs get B-K-1905-0001234 'LINK'`. The PDF goes to `<archive>/nycvital/B-K-1905/B-K-1905-1234.pdf`.
4. Read the PDF. It is one page per certificate, a scan of the original.

| Command or helper | Does |
|---|---|
| `nycvital.mjs search SURNAME [...]` | One line per index entry: certificate id, date, type, name, borough, age at death |
| `agentree.nyc.record(certId)` | One certificate's details, its view page, and the signed PDF link |
| `nycvital.mjs get CERTID LINK` | Saves the PDF. Skips it if already saved |

## Search tips

- The year is the year the certificate was filed, which can be after the event.
- Marriages are indexed under the bride's maiden name and the groom's name. Search each. Bride and groom share one certificate id, so the id links the couple.
- `--soundex` finds grooms only in the marriage index: a bride's line carries her groom's code. For a bride, search each spelling without `--soundex`.
- A date like `1910-12 (day 26'09)` is the index's own note: here, married 26 December 1909, filed in 1910.
- Use the mother's maiden name to narrow a birth search.
- About a quarter of births before 1909 were never reported. A missing birth is not proof of anything.
- The index was typed by volunteers. Try other spellings, `--soundex`, and the first name alone with `--first`.
- If `record()` says "no certificate", that year may not be scanned yet. The user can order it with the Municipal Archives form.

## Rules

- An index line is a lead. Read the certificate before confirming anything.
- On a 429 the command line stops and refuses the site for 30 minutes. In the browser, `record()` returns `HTTP 429 ...`: stop and wait. Log every 429.
- One `record()` call at a time, with a couple of seconds between calls.
- Terms: NYC.gov's terms say material on the site belongs to the City, all rights reserved, and to ask the agency before reusing it. Before publishing a certificate image outside the project, tell the user.
- In the ledger, the source is the certificate id, "NYC Municipal Archives, Historical Vital Records", and the view link.
- In the register maps, use `nycvital` as the archive and the volume (`B-K-1905`) in `where`.
