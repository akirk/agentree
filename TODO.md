# To do

## Archives
- **Next adapters: African American research first,** before more European archives. Probed 2026-11-12 from the command line:
  - Smithsonian: skip for now. Checked 2026-11-12: the Open Access API (works with `DEMO_KEY`, 10 requests an hour) holds museum objects, about 40 Freedmen's Bureau items, not the transcribed records. The Transcription Center, which holds those, answers 403 from the command line.
  - National Archives catalog: built 2026-11-12 as a browser adapter (`browser/nara.js`), using the catalog's own `/proxy/` addresses. The official v2 API needs a key; not asked for. The proxy allows only some page sizes (10, 20, 50, 100) and answers an error page for others or when busy.
  - Enslaved.org: built 2026-11-12 (`bin/enslaved.mjs`). Uses the site's own page addresses; its linked-data service (lod.enslaved.org) was down.
  - SlaveVoyages: built 2026-11-12 as a browser adapter (`browser/slavevoyages.js`). The site's API takes the token its own page loads (`runtime-config.js`), so a command-line version could work in unattended runs too; not built.
  - Already covered: Freedmen's Bureau and Freedman's Bank records are on FamilySearch; Chronicling America includes Black newspapers.
- Checked 2026-11-07, not usable with `bin/iiif.mjs`:
  - Behind bot checks from the command line: Szukajwarchiwach (Poland, Incapsula), Irish NLI parish registers (403), Val-d'Oise (France, Anubis). The other French regional archives that use IIIF (Aisne, Deux-Sèvres/Vienne, Haute-Garonne, Vosges) are untested.
  - No IIIF seen: Arkivalieronline (Denmark). Built its own adapter (`bin/arkivalieronline.mjs`).
- NYC vital records (`browser/nycvital.js`), found 2026-12-03: the site now puts an Akamai bot check in front of `/browse-all`. `record()` fetches it from script, gets the check page, and wrongly says "no certificate". Workaround: `safari.mjs open` the `/browse-all?...` address itself, wait a little, then read `#blob-url` from the page. Fix: detect the check page (`sec-if-cpt-container`) and say so, or navigate the tab instead of fetching.
- Digitalarkivet (Norway): terms for reusing scans not found yet. `skills/research-method/iiif.md`.

## Unattended runs
- **Browser archives in unattended runs.** Check whether a `claude -p` session can drive a browser tab (try `claude -p --chrome` on a test page; Safari stalls downloads in a background tab). If it can, Antenati and Ancestry could join unattended runs. Design: `docs/superpowers/specs/2026-11-05-unattended-runs-design.md`, "Spike before building".
- A round that crashes counts as $0 (no JSON output), though it may have spent up to its `--max-budget-usd`. Worst case about two rounds over budget. `bin/autorun.mjs`.
- A failed round also counts toward "no progress in two rounds", so the stop reason can mislead. `bin/autorun.mjs`.
- A later commit in the same run can drop `review: "pending"` from a line already on the tree; the commit check only looks at lines newly on the tree. `lib/ledger.mjs`, `unattendedProblems`.
- Claude Code often writes commit messages with `$(cat <<'EOF' …)`; `cat` isn't on the round's allow-list. Real runs committed fine; check a round's transcript if commits start failing. `lib/autorun.mjs`, `allowedTools`.

## Readers
- **Adjusted crops for readers** (after the review page). Test whether adjusted crops (auto-levels, one color channel, contrast) raise reader scores, and whether Haiku on adjusted crops matches Sonnet on originals. Add an option to `readertest.mjs brief` that writes adjusted copies, score both. Catch: today's test set leans to easy entries; readings settled on the review page, with their settings, would add the hard ones.
