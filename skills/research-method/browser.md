# Browser layer

Some archives only serve images to a signed-in browser tab. agentree drives that tab with page helpers and lands the downloads in the archive.

## Pieces

| File | Does |
|---|---|
| `browser/page.js` | Generic page helpers (`window.agentree`): `get(name, url)` fetches and saves a download, `start(tasks)` runs a batch in the background, `wait()` reports progress. Site adapters build on it |
| `browser/<site>.js` | One per archive: how to list a register's images and fetch one. `familysearch.js` (catalog, film lists, downloads in the tab), `ellisisland.js` (Ellis Island: arrival search, passenger details, everyone on a manifest page, manifest downloads; `ellisisland.md`), `findagrave.js` (Find a Grave: memorial search, memorial details and family links, photo downloads; `findagrave.md`), `findmypast.js` (Findmypast: record search, transcripts and households, image lists, full-size downloads; `findmypast.md`), `fold3.js` (Fold3: index search, hit details, image lists by roll, district or file, full-size downloads; `fold3.md`), `antenati.js` (register search, image lists, downloads; `antenati.md`), `ancestry.js` (record search, record pages, image downloads, hints; `ancestry.md`), `matricula.js` (parish register lists, image lists, downloads; `matricula.md`), `nara.js` (US National Archives catalog: search, record descriptions, image lists, downloads; `nara.md`), `newspapers.js` (Newspapers.com: page and obituary search, word boxes, indexed notices, page and crop downloads; `newspapers.md`), `nycvital.js` (NYC vital records: one certificate's details and its signed PDF link, saved with `nycvital.mjs get`; `nycvital.md`), `slavevoyages.js` (search only: enslaved people, enslavers, voyages; `slavevoyages.md`) |
| `bin/downloads.mjs` | Moves `<prefix>-<n>.jpg` downloads from `paths.downloads` (default `~/Downloads`) into `<archive>/<site>/<volume>/` |

## On a Mac: `safari.mjs` or `chrome.mjs`, in the user's own browser

On a Mac, use the browser set in `agentree.json` (`browser`, picked at setup) for every site: `safari.mjs` for `safari` (the default), `chrome.mjs` for `chrome`. They take the same commands. Below, `safari.mjs` stands for either. `review.mjs` opens the Document Reviewer in the same browser unless `reviewBrowser` names another (`safari`, `chrome` or `none`). Never use the Safari MCP server (`mcp__safari…` tools): it drives a separate Safari that can't see the user's tabs or sign-ins, and `safari.mjs` can't see its tabs.

- `node <plugin>/bin/safari.mjs open URL` opens `URL` in your own window in the user's Safari. The first call makes the window; later calls reuse it, one tab per site (a site's tab moves to the new page; `www.`, sign-in and other subdomains of an archive count as the same site). Each session has its own window, so sessions that run at the same time never touch each other's tabs; a new session takes over the window of one that has ended. It waits for the page to load. Open pages yourself; don't ask the user to.
- The window shares the user's Safari sign-ins. If `open` says it landed on another site, or the page is a sign-in page, ask the user to sign in in that tab. Never handle their password.
- `node <plugin>/bin/safari.mjs run SITE 'CODE'` runs `CODE` in the tab for `SITE` (`ancestry`, `familysearch`, and the other site files) and prints the result. It looks in your window first, then the user's tabs. It loads `page.js` and the site file first when the tab doesn't have them, so never paste them. `CODE` is a function body: `await` and `return` work, e.g. `'return await agentree.anc.trees()'`. For longer code, write it to a file and pass `--file F`. To read a page, `run SITE 'return document.body.innerText'`.
- It waits up to 60 seconds (`--timeout S`). A job still running then keeps running; the command prints a `safari.mjs wait SITE ID` line to check on it.
- If it says there's no tab, `open` the site. Once per Mac, the user turns on Safari's Develop > "Allow JavaScript from Apple Events" (Chrome: View > Developer > "Allow JavaScript from Apple Events").
- Don't `open` another page on a site while a job runs in its tab: the job is lost. Ask the user not to browse in your window.
- `safari.mjs tabs` lists Safari's tabs by site, your window marked.
- `open`, `run` and `wait` mark the tab for the user: a badge in the top-right corner ("🌳 agentree · project · in use", or "last used 3 h ago" once idle), a green frame round the page, and 🌳 before the title. Clicks pass through both. The frame tints the page edges in screenshots. It isn't in `document.body.innerText`.
- When the session ends (the user quits Claude Code, not `/clear`), a hook closes your window's agentree tabs; tabs the user opened there stay. When the user says they're done with the browser, run `safari.mjs close` yourself.
- `safari.mjs cleanup` closes the windows of sessions that have ended. `cleanup --idle 6` also closes those of running sessions that haven't used theirs for 6 hours. Run it when the user asks to tidy up agentree's windows.

## Running it

1. Open a tab on the archive's own site (on a Mac, `safari.mjs open`, above). If it needs an account, ask the user to sign in; never handle their password. Sessions expire every few hours: when fetches return 401 or a sign-in page, ask again.
2. Paste `browser/page.js`, then the site file, each as **one** evaluate-JavaScript call. Re-paste after the tab navigates or reloads. (`safari.mjs` and `chrome.mjs` do this step themselves.)
3. Check what's already archived (`archive.mjs missing SITE/VOLUME FROM TO`) and fetch only the rest.
4. Start a batch of up to `batchSize` tasks with `agentree.start(tasks, pauseSeconds * 1000)`, using the site's settings under `archives` in `agentree.json` (the user picked the pace at setup); it returns at once. Then call `return await agentree.wait()` repeatedly (each waits up to 20 s) until it says `DONE`. Keep calls short: about 25 s each.
5. `node <plugin>/bin/downloads.mjs land SITE/VOLUME [PREFIX]`. `PREFIX` may hold `*` for a register saved with one prefix per year, e.g. `'pm*'`. It never overwrites a different file of the same name, and it removes a download only when the same file is already archived.

Rules:
- **Chrome holds every download after a site's first** until the user clicks Allow on its "download multiple files" prompt, shown once per site. The prompt is outside the page, and `wait()` still says `ok` for held files. Before the first batch on a site, ask the user to watch for it. Trust `downloads.mjs list PREFIX`, not `ok`, for what arrived.
- **Keep the tab active** while a batch runs. Safari stalls loops in a background tab or when the screen locks; downloads queue up and land late. For long batches in Safari, ask the user to leave your window visible. Chrome keeps going in a covered or minimized window: short pauses stretch (ten 1-second pauses took 17 s), but 5-second pauses ran at about 6 s for 8 minutes minimized (2026-11-28).
- One batch at a time per site, with a pause between requests. A 429 (too many requests) stops the batch: wait before trying again, and log it.
- Name downloads `<prefix>-<n>.jpg`, with the volume's prefix and the image number, so `downloads.mjs` can find and file them.

## Browsers

Any tool that runs JavaScript in the page can do this. These are the ones tested, both from Claude Code:

| Browser | Tool | State |
|---|---|---|
| Safari (the user's own) | `bin/safari.mjs` (above) | Tested 2026-11-15: helpers load in a background tab, async calls and downloads work. `open` tested 2026-11-28: own window, sign-ins shared |
| Chrome (the user's own) | `bin/chrome.mjs` (above) | Tested 2026-11-28: own window, Ancestry signed in, search and record pages, a session in Safari at the same time |
| Chrome | Claude in Chrome's `javascript_tool` (`await` and `return` work) | Tested 2026-11-01 on Antenati and FamilySearch, 2026-11-28 on Antenati. Needs Allow on the multiple-downloads prompt (above). Off a Mac, or when `chrome.mjs` can't be used |

## Setting up a browser

On a Mac, `safari.mjs` and `chrome.mjs` need no setup beyond the menu setting above. Elsewhere, if no browser tool is available in the session, tell the user how to add one, then stop until they have:

- **Chrome (Claude Code):** install the Claude extension from the Chrome Web Store, sign in to Claude Code with `/login` (an API key won't work), then start Claude Code with `claude --chrome`, or run `/chrome` and pick "Enabled by default". Needs a direct Anthropic plan (Pro, Max, Team or Enterprise). Details: https://code.claude.com/docs/en/chrome
- **Codex:** no tested browser tool yet. Use images downloaded by hand (below).

## Images you download yourself

Any archive works this way, with no adapter: the user (or any download tool) saves images into the downloads folder, named `<prefix>-<n>.jpg` with the image number from the archive's viewer, and `downloads.mjs land SITE/VOLUME PREFIX` files them into the archive. If the files have other names, rename them to that pattern first, keeping the viewer's image numbers. Add the register to the register maps with `archive` set to the site's name.
