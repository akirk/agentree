# NYC historical vital records adapter

## Why
New York City births (about 1866-1909), deaths (about 1862-1948) and marriages (about 1866-1937) are free online at the NYC Municipal Archives, with the certificate image. Many immigrant lines pass through NYC. FamilySearch has indexes to most of these, but the Municipal Archives site gives the original certificate directly, free.

## Goals
- Search the index by name, type, borough and years, from the command line (works in unattended runs).
- Save a certificate's image (a PDF) into the project, with the user's Safari supplying the link.

## Non-goals
- Marriage licenses (the Open Data set has no names, only borough, year and number).
- Reading the certificate. The agent reads the saved PDF the usual way.
- Scraping the site's own "beta" name search.
- Converting PDFs to JPG for the archive tools (`archive.mjs`, readers count only images). A follow-up if needed.

## Approaches
- **A. Command line search + browser images (picked).** Search on NYC Open Data; the certificate link through `browser/nycvital.js` in Safari. Search works anywhere; the same split as NARA and Chronicling America.
- B. Browser only: scrape the site's search page. One file, but every search needs Safari.
- C. Command line only: prints the view link; no images saved, so finds can't be confirmed without the user.

## Design
Certificate ids: `<T>-<B>-<YEAR>-<7-digit number>`, as the site prints them. T: B birth, D death, M marriage. B: M Manhattan, K Kings (Brooklyn), B Bronx, Q Queens, R Richmond (Staten Island). All seen on the site 2026-11-20.

**`lib/nycvital.mjs` + `bin/nycvital.mjs`** (built on `lib/polite.mjs`):
- `nycvital.mjs search SURNAME [--first F] [--type birth|death|marriage|all] [--borough manhattan|brooklyn|bronx|queens|staten-island] [--years FROM-TO] [--soundex] [--count N] [--page N]`
- Queries the Socrata API (NYC Open Data's query API) at `data.cityofnewyork.us/resource/<set>.json` with a SoQL `$where`. Sets: births `5gq7-rgmv`, deaths `797j-9xvg`, marriages `j62e-7maa`. Case differs between sets (`KINGS` vs `kings`), so compare with `upper()`.
- `--soundex` matches on the Soundex code (a sound-alike code for surnames) instead of the exact surname.
- One line per hit: certificate id, date, type, name, borough, age (deaths). Then the count and how to see more.
- `--type all` (the default) runs one request per set, with a pause of about a second between them.
- `nycvital.mjs get CERTID LINK` saves the PDF to `<archive>/nycvital/<T-B-YEAR>/<T-B-YEAR>-<number>.pdf` (number unpadded). LINK is the signed link from `record()` in the browser. It works from the command line (tested) but expires in about a day. Only `https://dorisarchive.blob.core.windows.net/` links are accepted.
- Stop on a 429 (`refuseIfBlocked`). Say the hits are index lines (leads, not proof).

**`browser/nycvital.js`** (`window.agentree.nyc`), in a tab on `a860-historicalvitalrecords.nyc.gov`:
- `record(certId)`: the site's certificate-number search (`/browse-all?certificate_type=…&number=…&county=…&year=…`) redirects to the certificate's view page. Return its details (name, soundex, age, type, borough, date, number), the view link and the signed PDF link (`#blob-url`).
- The page can't fetch the PDF itself (the storage server refuses scripts from the site; tested), so no downloads in the tab.
- Add `nycvital` to `SITES`/`SITE_HOSTS` in `lib/safari.mjs` so `safari.mjs run nycvital …` works.

**Docs and tests:** `skills/research-method/nycvital.md`; rows in the `SKILL.md` table and `browser.md`; `test/nycvital.test.mjs` with a fake Socrata server and a fake page (no network); a CHANGELOG line; config default `nycvital: { enabled: false }`.

## Left to the builder
- Exact output wording and the doc text.
- Site terms: check the NYC terms of use and note any limit in the skill doc.
