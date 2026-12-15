# Newspapers.com adapter

Newspapers.com holds scanned pages of US, UK and other newspapers, with searchable text. It also indexes obituaries, marriage and birth notices by name. Pages need the user's own subscription; some papers need the "Publisher Extra" plan. The adapter runs in a signed-in browser tab and calls the site's own addresses (`browser.md`).

Newspapers.com is owned by Ancestry and uses Ancestry's terms, which forbid automated access. The user accepts that risk, including losing the account. Keep requests few and slow.

Turn it on in `agentree.json`: `"archives": { "newspapers": { "enabled": true, "batchSize": 5, "pauseSeconds": 5 } }`.

## Steps

1. On a Mac, run every step in the user's own Safari: `node <plugin>/bin/safari.mjs run newspapers 'CODE'` (`browser.md`). If it finds no tab, open one: `safari.mjs open https://www.newspapers.com/`. If that lands on a sign-in page, ask the user to sign in there.
2. Elsewhere: open a tab on www.newspapers.com, ask the user to sign in, and paste `browser/page.js`, then `browser/newspapers.js`, each as one evaluate call.
3. Search: `return await agentree.news.search('Rossi', { from: 1900, to: 1910, region: 'us-mo' })`. For indexed notices: `kinds: ['obituary', 'marriage', 'birth']`.
4. On a hit page: `hits(page, words)` for where the words are, `articles(page)` for the notices the site indexed there, `text(page, article)` for one notice's text.
5. Download: a notice at full resolution with `clipTasks`, or whole pages with `tasks`, through `agentree.start(TASKS, pauseSeconds * 1000)`, then `return await agentree.wait()` until `DONE`.
6. `node <plugin>/bin/downloads.mjs land newspapers/VOLUME PREFIX`.

| Helper | Does |
|---|---|
| `search(words, opts)` | `{ total, next, hits }`. Each hit: `kind`, `page` (page id), `date`, `paper`, `paperId`, `place`, `pageNumber`, `article` (indexed notices), `fields`, `link`. `opts`: `from`, `to` (a year or `YYYY-MM-DD`), `region` (`'us-mo'`, `'gb-eng'`, or a list), `papers` (paper ids), `kinds` (`'page'` by default, or `obituary`, `marriage`, `birth`), `count` (default 20), `next` (the last call's `next`, for more) |
| `facets(words, opts)` | Where the matches are: the top papers (with ids for `papers`), regions (codes for `region`) and kinds, with counts |
| `page(id)` | One page: paper, date, edition, page number, place, size; `canView` (the subscription covers it) and `download` |
| `issue(paperId, date)` | An issue's pages in order: `editions[0].pages` is `[{ n, id, page }]` |
| `hits(id, words)` | Boxes where the words are on the page, best first, as `x0,y0,x1,y1` fractions (for `clipTasks` and `tools/box.py`) |
| `articles(id)` | The obituaries, marriages, births and enslavement notices the site indexed on a page: `{ kind, article, box, fields }` |
| `text(id, article)` | The machine-read text of one indexed notice |
| `tasks(prefix, pages)` | Download whole pages `[{ id, n }]` as `<prefix>-<n>.jpg`, at the size the site's "Save as JPG" gives |
| `clipTasks(prefix, clips)` | Download boxes `[{ id, box, n }]` at full resolution as `<prefix>-<n>.jpg` |

`id` is a page id or a page link. `paperId` from a search hit or `facets` works in `papers` and `issue`.

## Rules

- **Text and index are leads, not proof.** The page text and the indexed `fields` are machine-read and often wrong (names run together, wrong people in `self`). Download the notice and read the image before using anything.
- **Crop, don't fetch the whole page, to read a notice.** Big pages come down at about half size, which is too small for fine print. Get the box from `articles()` or `hits()`, widen it a little (notices are often cut at the edges), and download it with `clipTasks`.
- Each helper makes one or two requests. Pause a few seconds between calls. A 429 (too many requests) stops a batch: wait 30 minutes and log it. Asking for a page larger than the site's own size also answered 429 in testing: don't.
- `not in the subscription`: the paper needs a higher plan. Tell the user; don't try another way.
- Signed out comes back as `HTTP 401` or a "web page, not data" message: ask the user to sign in again in the same tab.

## Volumes and names

- One volume per issue: `newspapers/<paperId>-<date>`, e.g. `newspapers/7-1901-03-04`. For a whole page, `n` is its place in `issue()`. For a crop, use the page's `n` times 100 plus a counter (`501`, `502` for crops of page 5), so crops and pages don't share a name.
- Prefix: short letters and digits, no hyphens, e.g. `herald19010304`.
- In register maps, use `newspapers` as the archive and the paper id and date in `where`.

## Ledger links

- Page: `https://www.newspapers.com/image/<page>/`; an indexed notice: `.../image/<page>/?article=<article>`.
- Source: paper, place, date, page number and the link.
