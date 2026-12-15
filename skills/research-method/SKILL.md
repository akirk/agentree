---
name: research-method
description: The method for record-based genealogy research - standard of proof, workflow for every find, judgement calls, research order, and logging. Use at the start of any genealogy research session, before searching records, before logging a find, and before adding anyone or anything to the family tree.
---

# Genealogy research method

Accuracy matters more than speed. The tree holds only what records prove; everything else is a lead and stays in the research notes.

In these docs, `<plugin>` means the agentree plugin folder, two levels above this file.

## Files

The project's `agentree.json` sets where these live (paths are relative to that file; defaults in brackets):

| File | Path key | Holds |
|---|---|---|
| Research log | `paths.log` [`research/RESEARCH-LOG.md`] | Status, frontier, open questions, dated entries |
| Coverage | `paths.coverage` [`research/COVERAGE.md`] | Every register searched, what was and wasn't read; records not online |
| Ledger | `paths.ledger` [`research/ledger.jsonl`] | One line per find, with its reading, status and skeptic notes |
| Register maps | `paths.registers` [`research/register-maps.json`] | Where each register is online, image counts, calibration points (image → date, page, record). Format and commands: `registers.md` next to this file |
| Name index | `paths.nameIndex` [`research/name-index/`] | Every entry readers have read, hit or not. Format and search: `name-index.md` next to this file |
| Crops | `paths.crops` [`research/crops/`] | Tight crops of checked entries (the ledger's `crop`); also the reader test set |
| Tree | `paths.tree` [`research/tree.json`] | The family tree as neutral JSON: confirmed people, families, sources. Format, checker and GEDCOM export: `tree.md` next to this file |
| Record archive | `paths.archive` [`research/archive/`] | Every downloaded record image; never deleted. Layout and commands: `archive.md` next to this file. Fetching through a browser tab: `browser.md`. FamilySearch: `familysearch.md`. Antenati: `antenati.md`. Ancestry: `ancestry.md`. Matricula (Catholic parish registers, mostly Germany, Austria, Poland): `matricula.md`. Archives with IIIF manifests (such as Riksarkivet, Sweden, and Digitalarkivet, Norway): `iiif.md`. Arkivalieronline (Danish parish registers and censuses): `arkivalieronline.md`. National Archives (US federal records: Freedmen's Bureau, USCT, Southern Claims, slave manifests): `nara.md`. Newspapers.com (newspaper pages and indexed obituaries, marriages and births; the user's own subscription): `newspapers.md`. Findmypast (England, Wales, Scotland and Ireland: censuses, 1939 Register, parish registers; the user's own subscription): `findmypast.md`. Fold3 (US military records: draft cards, service and pension files, muster rolls; the user's own subscription): `fold3.md` |
| Search adapters | — | Free sites searched from the command line; they find leads, and the record image is still read before anything is confirmed. Open Archives (Dutch and Belgian record index): `openarch.md`. FreeBMD (England and Wales birth, marriage and death index, from 1837): `freebmd.md`. Chronicling America (US newspapers, page images too): `chroniclingamerica.md`. Internet Archive (city directories, county histories; pages through IIIF): `internetarchive.md`. WikiTree (shared world tree): `wikitree.md`. Last Seen (ads after slavery looking for lost family): `lastseen.md`. Enslaved.org (people, events and sources from slavery databases): `enslaved.md`. SlaveVoyages (US coastwise slave manifests and African Origins names; searched in a browser tab): `slavevoyages.md`. NYC historical vital records (New York City births, deaths and marriages, about 1862-1949; certificate PDFs through a browser tab): `nycvital.md`. Find a Grave (grave memorials, headstone photos, family links; a browser tab): `findagrave.md`. Ellis Island (US arrival records and passenger list pages, from FamilySearch through the Foundation's site): `ellisisland.md` |

If the project has no `agentree.json` yet, follow the `start-project` skill first. If only the log or coverage file is missing, copy it from `templates/` next to this file.

## Archives with no adapter

When the records you need are on a site with no adapter above:

1. If the site has IIIF manifests, try the IIIF adapter first (`iiif.md`).
2. Otherwise, offer the user two ways: they save the images by hand and you file them (`browser.md`, "Images you download yourself"), or you build an adapter for the site. Building one is worth it when there are many registers or images to fetch.
3. If the user wants an adapter, read the site's terms with them, then build it in the plugin folder following `<plugin>/docs/adding-an-archive.md`, tests included.
4. When it works, suggest the user contribute it back, so others can use it and a plugin update doesn't replace it. Point them to `<plugin>/CONTRIBUTING.md` ("New archives"). Check that it holds no real family data first: no names, places or record ids from this research in code, docs or tests.

In an unattended run, don't build an adapter. Log the site and what it holds as an open question for the user.

## Start of a session

1. Read the research log from the top down to the first dated entry (Status, frontier, open questions).
2. Then read only the last dated entry.
   If the user's message names a line, branch or next step (a pasted resume line), start there. If it names a git branch that isn't the current one, say so and stop.
3. Read the coverage file only when planning a search.
4. Run `node <plugin>/bin/ledger.mjs queue`. If anything waits on the user (reviews from an unattended run, judgement calls, readings), say how many in one line and offer the `review-queue` skill. Skip this in an unattended run.
5. Say the work setting in one line, without asking anything: "Starting research, prioritizing standard tasks, 3 readers at a time. Say 'prioritize bulk tasks' to switch." Take both from `work` in `agentree.json` (`priority`: `standard` or `bulk`; `readers`); if `work` is missing, use standard and 3. The user can change either for this session; the change lasts until context is cleared. Skip this line in an unattended run, which uses the project's setting.

## Standard of proof

The tree shows only **confirmed** people and facts. A link (parent, child, spouse, sibling) is confirmed one of two ways:

1. **Direct:** a record, checked on the image, names the person as parent, child or spouse of someone already confirmed, and the details fit.
2. **Indirect:** no record states the link, but all of these hold:
   1. the record names **both parents as a couple**, not just a surname or one parent;
   2. the **timeline fits**: born after the parents' marriage and within the mother's childbearing years; ages, places and trades agree;
   3. **nothing contradicts it**: a conflicting age, trade, parent's name or date means not confirmed;
   4. a **reasonably exhaustive search** found no other couple with the same names in that parish and period, and that search is in the coverage file;
   5. ideally, supporting clues: children named after grandparents, shared godparents, the same street.

Rules:
- A matching name alone is never proof. Common names need the exhaustive search before anything is added.
- Leads, theories and "probably the same person" go in the log and ledger, never on the tree.
- One exception: a **hard-to-read name** in an otherwise confirmed record may go on the tree marked as probable (an asterisk), only after trying to confirm it has hit a dead end. The mark comes off when a second record confirms the reading.

## Workflow for every find

1. **Read.** First check the page type: index line or full register entry. Index lines are pointers; read the full entry whenever it exists.
   Before treating anyone in it as new, check the tree: `node <plugin>/bin/tree.mjs find SURNAME --given NAME --years FROM-TO`. If they are there, the find adds to that person; don't research what the tree already has. To say how two people on the tree are related, run `tree.mjs relate A B`; don't trace it by hand.
2. **Ledger.** Add a line: source, image, page type, the words exactly as written (`[?]` for unclear), who read it, status (`lead`, `confirmed`, `rejected`). Fields and checker: `ledger.md` next to this file.
3. **Skeptic pass, on the image, before any tree change.** Try to disprove it:
   - recompute the birth year from every age in every record of that person;
   - compare trades, places, parents' names, and whether parents are called "the late";
   - check the coverage file for a second person with the same name in that parish and period.
   - **second reading, before it goes on the tree:** give the entry's crop to a fresh reader, without the names, dates or family you expect. Ask it to transcribe the entry. Compare its names, parents and date with yours. If they differ, read the crop again yourself; if it still can't be settled, it's a reading for the user. Write "second reader agreed" or what differed in `reading_by`. Skip this for leads and rejected lines.

   Write the result in the ledger line. Be skeptical but reasonable: ages off by a year or two and ordinary spelling variants are normal, not conflicts. A short and full form of the same name ("Anna" / "Anna Maria") is not a conflict; note it and move on.
4. **Decide.**
   - Passes the standard → mark `confirmed` and add it to the tree without asking. List the ledger id in the tree source's `ledger` and set `on_tree: true` (`tree.md`).
   - Clearly fails → `lead` or `rejected`, with the reason.
   - Genuinely mixed → a **judgement call** for the user (below). Don't decide it either way yourself. Ask it as "Asking the user about a record" says.
5. **Name index.** Readers append every entry they read, not just hits. Search it for the surname before any new search: `node <plugin>/bin/names.mjs search SURNAME` covers every spelling listed in `agentree.json`.
6. **Coverage.** Add or update the row for every register and year range searched, including what was **not** read. Records that exist but aren't online (archive-only, library-only, restricted) go in its "Not online" list, with what to look for. In the Access column, write where it can be read in these exact words, so the list can be searched: "Affiliate library OK", "FamilySearch Center or member", "FamilySearch Center only", "Church member only", "Staff only", plus ", view only" if it can't be saved, and "(checked YYYY-MM-DD)". For FamilySearch, the adapter prints this text.
7. **Status, last, in the same commit.** Update the Status block at the top of the log and the open-question row. A plugin hook blocks `git commit` when the ledger has bad lines or the Status is stale: "Latest" older than the newest dated entry or ledger line, an answered question still in "Next options", a confirmed ledger id not cited in the open-questions table, or a phrase listed in the config's `checks.statusForbidden`. Run it yourself with `node <plugin>/bin/checklog.mjs`.

## Judgement calls

Lay each one out against the standard, in plain words:

1. Whose record says what, briefly.
2. A small table: test → pass / fail → evidence.
3. A one-line verdict.
4. Then the question.

Before offering a new reading of a name that's already on the tree, check the log for how it was read. Old scribes often break a name across two lines, so check the start of the next line for the rest of the word. Offer re-readings as tentative.

## Asking the user about a record

The Document Reviewer is only for questions the user must see the handwriting to answer: an unclear reading, or a judgement call that turns on a word or digit you can't read for sure. Then use it, even for a single question.

1. Park it on its ledger line: set `needs_user` (`reading` or `judgement`), write the case in `skeptic` (the format above for a judgement call), and add a complete `ask` with `review.mjs ask` (`ledger.md`, "Writing a question"). Commit.
2. If you haven't started the Document Reviewer in this session, start it as the `review-queue` skill says (step 3) and give the user the link. If it's already running, say in one line that a new item is waiting; it appears when the user switches back to the page.
3. Go on with other work. When the user presses Submit, `review.mjs wait` ends; apply the answers as the `review-queue` skill says.

Everything else goes in chat, in the "Judgement calls" format: a judgement call whose readings are settled (is this the same man, do these dates fit), or what to search next. You tell the user what the record says; they don't need to see it. Don't write an `ask` for it.

## Research order

- **Direct ancestors first,** then every other confirmed relative. Relatives' records (a sibling's marriage, an uncle's burial) can name or date a direct ancestor, so follow them too.
- **Cheapest first,** measured as cost per confirmed person: name-index search → web and secondary search (below) → archive search indexes → the handwritten index at the front of each volume → page-by-page reading only when no index exists and it can add someone.
- **Web and secondary search, for every person you research,** not only when the archives run dry. It is cheap and often says where the records are.
  - Search the name with place, years, spouse or trade, and each spelling variant from `agentree.json`. Look for local histories, published genealogies, society journals, message boards, other people's trees, transcribed cemetery and church lists, and obituaries.
  - A secondary source is a lead, never proof. Log it in the ledger as a `lead`: title, author, year and URL in `source`, the passage about the person in `verbatim`. Then use it to aim the next record search: which parish, which years, which spouse, which parents. When a record on the image confirms it, the record goes on the tree, not the secondary source.
  - Read what you find. Follow its citations, footnotes and named sources to the records.
  - Add a coverage row for each person searched this way: "Web / secondary" in Record type, the search terms and sites in the archive column, what turned up.
- **Check the register maps before probing a register,** and add every calibration point you learn. Map a film before reading it page by page (`registers.md`).
- **Read only where the target is.** When an earlier record already places the target in a register (a census district, a street, a folio range, a date window), map the section headings first and add them to the register maps, then read only that section, transcribing hits only. Reading the register's other sections in full is a bulk task.
- A line is finished only when no record left online can add anyone and the web and secondary search for its people is in the coverage file. Say so in the frontier table, with what's left offline.
- Re-checking past work comes last.
- **Priority** (`work.priority`, see "Start of a session"). A **bulk task** uses many tokens: reading page by page with no index or register map to narrow it, indexing every entry of sections the target isn't in, or reviewing more than about 100 images.
  - `standard` (the default): follow this research order. Bulk tasks come after every cheaper search. List the ones left in the frontier table, marked `bulk`, with the number of images.
  - `bulk`: do bulk tasks first, cheapest per confirmed person among them. Everything else here still applies.
- **Use every page you read.** Flag any entry where the person, a spouse or a parent has one of the project's surnames (`surnames` in `agentree.json`, with every spelling variant). A bare surname match isn't a find; check each flag against the tree's names and dates.

## Logging

- Log every step as it happens: searches, finds, dead ends, access problems (errors, restricted records, sites down), and how to pick it up later. Log a long search as "started" when you launch it. Don't save it up for the end of the round.
- Commit after each step.
- Keep every downloaded record image in the archive. Never delete it; better models can re-read it later.
- Before you list images or a film as still to download or read, run `archive.mjs have SITE/VOLUME` (`archive.md`) and list only what it doesn't have. The user may have downloaded more since the log was written.
- Write one-off scripts (batch renames, a fix across many lines) in a folder only this session uses: your scratchpad, or a new folder from `mktemp -d`. Never `/tmp` itself or the project. Other sessions may use the same file name.

## End of a task

In replies, say what was found in plain words. Don't give ledger ids or line counts, and don't say that ids were renumbered or that another session landed lines (`ledger.md`, "Parallel sessions").

End every reply that finishes a task with this footer, and nothing after it:

````
Next: <the exact next step from the Status block, or 2–3 options for the user to pick>
Notes: saved (commit abc1234)
/clear, then paste:
```
resume research: Rossi line (git branch rossi) - read Town X baptisms 1820-1830, images 40-90
```
````

- **Notes.** Run `node <plugin>/bin/research-state.mjs` first. If it says not saved, follow `save-research` (skip its step 8) before you write the footer. Write "saved" with the commit it names. If you can't save (work still running), write "not saved:" and what's left, and leave out the resume line.
- **Resume line.** One line in its own code block, so the user can copy it. It names the family line being worked, the git branch when it isn't `main` (`git branch --show-current`), and the next step in a few words. If the user has to pick the next step, leave the step out.
- **Waiting on you: N.** Add this line before the resume line only when `node <plugin>/bin/ledger.mjs queue` lists items for the user, and say "say 'review queue'" after the number.
- Skip the footer in an unattended run.

## Unattended runs

`bin/autorun.mjs` runs rounds back to back with nobody there (`run-unattended` skill). Its prompt says when a round is unattended, and it sets `AGENTREE_UNATTENDED=1`. In such a round:

- **Never ask the user anything.** Nobody can answer. Park it and move to other work.
- **Same standard of proof.** Confirm and add to the tree exactly as in "Decide". Set `review: "pending"` on every ledger line you put on the tree, with an `ask` (`ledger.md`) that states the find as a yes-or-no question for the user. You may build on a pending link (search that person's parents, and so on).
- **Judgement call:** keep the line `lead`, set `needs_user: "judgement"`, and write the evidence and the question in `skeptic`, in the "Judgement calls" format. Add an `ask` (`ledger.md`) only if the user must see the handwriting to decide ("Asking the user about a record"); without one, it's asked in chat. Then work on another line.
- **Unclear letter or digit:** keep `[?]` in `verbatim`, set `needs_user: "reading"`, and note the image and position in `skeptic`. Add an `ask` (`ledger.md`).
- **Never take anything off the tree.** If a tree fact no longer meets the standard, set `needs_user: "judgement"` on its line, keep it `confirmed` and on the tree, and write why in `skeptic`. Add an `ask` only as for a judgement call above.
- **Signed out:** log it, and say so in the round result. Work on what doesn't need that archive: other archives, pages already downloaded, the name index, planning. For FamilySearch on a Mac, `familysearch.mjs token` may refresh it from Safari by itself; try that once.
- **Skip browser archives** (Antenati, Ancestry, anything that needs a browser tab) and **the batch reader**. Run readers as subagents in the session.
- **Other skills' questions take their default:** `plan-next-search` takes its first pick; `check-tree` uses its default range; `review-ancestry-hints` is skipped (it needs a browser).
- A command that's refused (not on the run's allow-list) is not an error to work around. Log it and do something else.
- **End of the round:** follow `save-research`, but don't tell the user to /clear. Then give the round result the prompt asks for. Say `can_continue: false` when nothing is left that you can do without the user.

## Working cheaply

- One research round per session. Save the notes and clear context at the end of a round or around 150k tokens of context, whichever comes first.
- Page reading goes to reader subagents, who report back in text. The main session views only a tight crop of each hit, never full pages or contact sheets.
- Before readers start, split spreads into single pages once: `python3 <plugin>/tools/pages.py OUTDIR FILES…`. Readers open each page once. Check one output by eye per film.
- Crop a hit with `tools/box.py IN OUT x0 y0 x1 y1` (fractions; the same numbers go in the ledger's `box`), or `tools/half.py IN OUT L|R y0 y1` for one page's band of a spread. All need Pillow.
- To show the user one scribe's letterforms across pages, add `examples` to the question's `ask` (`ledger.md`), only when comparing letterforms would settle it. To show how records differ on one person, the Document Reviewer compares the person's records side by side. Don't open the examples in the main session.
- Build reader briefs from `briefs/` next to this file (base brief plus a record-type and a language block; how to run readers is in `briefs/README.md`). They say: stop as soon as you find the targets; one note line per page (date range + hit or none); a short final answer; save one tight crop of each hit.
- Readers run on Sonnet. Ask the user before using Opus, for readers or the batch reader, and say why (for example, 1500s Latin that Sonnet misreads, or a low reader-test score). In an unattended run, use Sonnet and log where Opus might help.
- Test a cheaper model on known pages before trusting it for reading or dating: `bin/readertest.mjs` builds the test from the ledger's checked readings (`reader-test.md` next to this file).
- For big reading jobs (hundreds of pages), `bin/batchread.mjs` sends the images to the Claude Batch API at half price, billed to an API key instead of session usage (`batch-reader.md` next to this file).
- When a digit or letter is still ambiguous after you have read the whole entry yourself on a well-framed crop, ask the user in the Document Reviewer ("Asking the user about a record"). Never pass on a reader's reading unchecked.
