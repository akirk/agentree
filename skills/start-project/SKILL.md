---
name: start-project
description: Set up a new genealogy research project with agentree in the current folder - config, research log, coverage, ledger, folders - and optionally import an existing family tree. Use when the user wants to start family history or genealogy research and the folder has no agentree.json yet.
---

# Start a research project

The plugin folder is `${CLAUDE_PLUGIN_ROOT}`. If that wasn't replaced with a real path, it's two levels above this file.

1. **Check the folder.** If `agentree.json` or `.claude/agentree.json` already exists here or in a parent folder, say so and stop: the project is set up. Suggest a git repository if there isn't one (`git init`): the commit check and the research log work best with one.
2. **Create the files:** `node "${CLAUDE_PLUGIN_ROOT}/bin/init.mjs"`. It never overwrites anything.
3. **Ask the user, briefly:**
   - Which family surnames are they researching, and what spellings have they seen? Add each to `surnames` in `agentree.json`, with variants (format: `research-method` skill, `name-index.md`).
   - Where are their people from (countries, regions)? This decides the archives and reader language blocks.
   - Which archives do they use? Turn on `familysearch`, `antenati`, `ancestry` (needs their own subscription), `newspapers` (Newspapers.com; needs their own subscription), `findmypast` (England, Wales, Scotland and Ireland; needs their own subscription), `fold3` (US military records, draft cards, service and pension files; images need their own subscription), `matricula` (Catholic parish registers, mostly Germany, Austria, Poland), `nara` (US National Archives: Freedmen's Bureau, USCT and other federal records; a browser tab, no account), `iiif` (open archives that publish IIIF manifests, such as Riksarkivet in Sweden and Digitalarkivet in Norway) and/or `arkivalieronline` (Danish parish registers and censuses) in `archives` if they fit. Free search sites need no account; turn on those that fit: `chroniclingamerica` (US newspapers), `internetarchive` (city directories, county histories; also turn on `iiif` for its pages), `openarch` (Netherlands and Belgium), `freebmd` (England and Wales births, marriages and deaths index), `wikitree` (shared world tree), `lastseen` (African American families separated by slavery), `enslaved` (people in slavery databases: enslaved people, enslavers, sales, manumissions), `slavevoyages` (people shipped on US coastwise slave manifests and Africans' own names; needs a browser tab), `findagrave` (grave memorials, headstone photos and family links; needs a browser tab), `ellisisland` (US arrival records and passenger lists, Ellis Island and other ports). For others, they can download images themselves (`research-method` skill, `browser.md`, "Images you download yourself").
   - If any turned-on archive needs a browser tab (Ancestry, Newspapers.com, Findmypast, Fold3, Antenati, Matricula, National Archives, SlaveVoyages, Find a Grave; FamilySearch on a Mac): which browser should agentree work in? Say that agentree opens its own window in that browser, uses their sign-ins there, and marks its tabs with 🌳. Set `browser` in `agentree.json`:
     - `safari` (the default on a Mac): once, they turn on Safari's Develop > "Allow JavaScript from Apple Events" (Develop shows after Safari > Settings > Advanced > "Show features for web developers"). Check with `node "${CLAUDE_PLUGIN_ROOT}/bin/safari.mjs" open https://example.com/`.
     - `chrome`: once, they turn on Chrome's View > Developer > "Allow JavaScript from Apple Events". Check with `node "${CLAUDE_PLUGIN_ROOT}/bin/chrome.mjs" open https://example.com/`. Off a Mac, Chrome needs Claude in Chrome instead (`browser.md`, "Setting up a browser").
     - `none`: they download images themselves (`browser.md`, "Images you download yourself").
   - How fast should downloads go? Offer the three paces below and write the numbers into each turned-on archive's `batchSize` / `pauseSeconds`. Every pace still stops on a 429 (too many requests).

     | Pace | FamilySearch | Antenati | Ancestry | Matricula | IIIF | Arkivalieronline | Chronicling America |
     |---|---|---|---|---|---|---|---|
     | **Default:** gentle, rarely blocked | 3 / 10 | 10 / 1 | 10 / 5 | 10 / 2 | 3 / 2 | 3 / 2 | 1 / 3 |
     | **Faster:** about twice as fast, more 429s | 3 / 5 | 20 / 0.5 | 20 / 2 | 20 / 1 | 6 / 1 | 6 / 1 | 2 / 2 |
     | **Danger zone:** many 429s; the site may block the account or close it | 6 / 2 | 50 / 0.2 | 50 / 1 | 50 / 0.5 | 10 / 0.5 | 10 / 0.5 | 4 / 1 |
   - Where should downloaded record images go? Every image is kept for good (readers, crops and later re-checks use them), and a register can be hundreds of images. Offer: in the project (`research/archive/`, the default), or another folder, such as an external drive or a folder shared by several projects. For another folder, set `paths.archive` in `agentree.json` (`~` works), create it, and remove the empty `research/archive/`. Tell them git doesn't keep the images, so they should back up that folder.
   - Do they already have a tree (Ancestry, FamilySearch, MyHeritage, a desktop program)? If so, import it: `node "${CLAUDE_PLUGIN_ROOT}/bin/tree.mjs" import FILE research/imported-tree.json` (a `.ged` file, or the `.zip` Ancestry exports). Explain that the import is a list of leads to check, not the tree (`tree.md`).
     - **Ancestry:** offer to export it for them. In a signed-in tab (`ancestry.md`), `agentree.anc.trees()` lists their trees; only trees they own (`owner: true`) can be exported. Run `agentree.start(agentree.anc.exportTasks(TREE, 'ancestry-tree'))`, then `agentree.wait()` until `DONE`. The file lands in the downloads folder as `ancestry-tree.zip`. Import it, then delete the download.
     - **Anywhere else:** ask them to export it as GEDCOM and give you the file.
4. **Ignore images in git:** if the archive is inside the project, add its folder to `.gitignore`.
5. **Set the first priorities** with the user (usually: one direct line, back as far as records allow) and write them in the research log's Status block.
6. **Commit**, then follow the `research-method` skill for the first research round.
