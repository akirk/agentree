# NYC Vital Records Adapter Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Search NYC historical vital record indexes from the command line and save certificate PDFs, with Safari supplying the signed link.

**Architecture:** `lib/nycvital.mjs` builds Socrata queries and parses rows; `bin/nycvital.mjs` runs `search` and `get` through `lib/polite.mjs`. `browser/nycvital.js` reads one certificate's page in the user's tab and returns its details and signed PDF link.

**Tech Stack:** Node ESM, `node:test`, existing `lib/polite.mjs`, `test/fixtures/fakesite.mjs`.

**Spec:** `docs/superpowers/specs/2026-11-20-nyc-vital-records-design.md`

## Global Constraints
- No real family data in code, docs, tests: use Rossi, Town X style names.
- Tests run without the network. `npm test` must pass.
- Stop on a 429 and refuse the site for the block time.
- Skills docs: short, plain sentences.
- CHANGELOG line under "Unreleased".

## Review Focus
- A borough or type the user spells differently (`Brooklyn`, `kings`, `Staten Island`): accept both names, refuse unknown ones with the list.
- A certificate id typed without zero padding or in lower case (`b-k-1905-30708`): accept it.
- `get` with an expired or foreign link: refuse non-dorisarchive hosts; an HTTP 403 from an expired link says to get a fresh link.
- `get` when the file is already saved: say so, don't fetch.
- A surname with an apostrophe (`O'Brien`) in SoQL: quote it safely.

---

### Task 1: lib + CLI search and get

**Files:** Create `lib/nycvital.mjs`, `bin/nycvital.mjs`, `test/nycvital.test.mjs`. Modify `lib/config.mjs` (add `nycvital: { enabled: false }`).

**Interfaces (Produces):**
- `SETS = { birth: '5gq7-rgmv', death: '797j-9xvg', marriage: 'j62e-7maa' }`
- `borough(name) -> { code: 'KINGS', letter: 'K' }` (throws on unknown)
- `searchUrl(type, { surname, first, borough, years, soundex, count, page }) -> string`
- `hits(type, rows) -> [{ id, date, type, name, borough, age }]`
- `certId(s) -> { type, letter, year, number, id }` (id = padded form)
- `pdfPath(archiveRoot, certId) -> string`
- `checkLink(url) -> string` (throws if not dorisarchive https)

- [ ] Tests: searchUrl `$where` contains `upper(last_name)='ROSSI'`, `upper(county)='KINGS'`, `year between '1900' and '1905'`, apostrophe doubled; `$limit`, `$offset`, `$order=year,number`. Soundex mode uses `soundex=` with code computed by the site's rule (R200 for Rossi). hits builds `B-K-1905-0030708`. certId accepts `b-k-1905-30708`. CLI search prints lines and `N shown`; CLI get saves the PDF from the fake server, skips if present, refuses a foreign host, exits 3 on 429.
- [ ] Implement; `npm test` passes.
- [ ] Commit.

### Task 2: browser record()

**Files:** Create `browser/nycvital.js`; extend `test/nycvital.test.mjs`. Modify `lib/safari.mjs` (SITES, SITE_HOSTS `nycvital: 'a860-historicalvitalrecords.nyc.gov'`), `bin/safari.mjs` comment, `test/safari.test.mjs` list.

**Interfaces (Produces):** `agentree.nyc.record(certId) -> { id, name, soundex, age, type, borough, date, number, view, pdf }` or a string on HTTP error / no match.

- [ ] Tests (fake fetch + DOMParser, as `test/nara.test.mjs`): the request URL; parsed fields; a results page (no redirect) returns `no certificate ...`; 429 returns a stop string.
- [ ] Implement; tests pass; commit.

### Task 3: docs
- [ ] `skills/research-method/nycvital.md`, SKILL.md search-adapters row, browser.md pieces row, CHANGELOG. Commit.
- [ ] Live test: one search, one record() in Safari, one get. Merge to main.
