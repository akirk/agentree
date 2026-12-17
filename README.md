# agentree

agentree is an AI genealogist for coding harnesses. Tell it what you know about your family (a grandparent's name, a town and a rough date; or upload a family tree export from Ancestry), and it goes to work. agentree searches popular online archives across the Internet, in different countries, to read baptism, marriage, death, census, military, probate, and other records. It confirms and compiles that research into a family tree where every person links directly to the documents that prove their relationships.

For example: you know your great-grandfather was born in a small town in southern Italy around 1890. agentree locates the town's birth records for those years, reads the handwritten pages until it finds his named entry, and then writes down every detail—his parents' and godparents' names, the priest, the church, the day of the week. Everything gets logged because any detail can lead to another connection. Then the research continues in search of the parents' records, and then their parents', and so on.

It was built to work to a genealogist's standard of proof. Before agentree adds anyone to your tree, it does an adversarial review and attempts to disprove the research and conclusions. It logs every search performed, and every name or record found, so it never repeats itself and you can always follow the trail to see how a new fact was confirmed. Anything agentree can't prove yet gets logged as a lead and queued for further research.

agentree is designed to be used as a partner, working with a human in the loop to direct, review, and confirm research together in realtime. However there is an (unfinished and untested) `unattended mode` that will run on its own, queueing any open questions to be reviewed later.

## Reasonable Use

Many of the sites agentree connects to limit automated access or bulk downloading in their terms of service. Using an adapter can put your account at risk, so use them at your own risk.

We're extremely appreciative of these services for opening their archives and these adapters were built with good intentions and reasonable limits: they go slowly, pause between batches, and respect any warnings or rate limits. Please use them the same way: responsibly, respectfully, and for your own research.

## What's in it

| Piece | What it does |
|---|---|
| **Research method** (skill) | Agent rules: what we consider confirmed and why, the steps we follow for every new finding, a self-review where it attempts to disprove itself, which decisions it should consult you on, research priorities, and how to document its findings |
| **Research files** | Ongoing research log, including a table of every place and record searched, and a list of everything found to date, one line each |
| **Commit check** (hook) | Ensures the research logs are always kept clean and up-to-date (especially helpful when running multiple agentree sessions in parallel) |
| **Archive adapters** | Search popular genealogy archives and family trees across the Internet for information about your own family, capture documents for analysis and archiving. See [Archive adapters](#archive-adapters) |
| **Reader Agents** | Helper agents that read old documents with optimizations for different record types, and languages. Includes an index of every name read by the reader agents logged for future reference, tests to assess the readers' accuracy of transcription vs. token usage and which models to use when. Also a batch reader for large jobs, such as census records with no index. |
| **Image tools** | Old record books are often scanned two pages at a time, small and faded. These tools split the scans into single pages and cut out single entries, resized and in grayscale, so the reader agents can read them more accurately and with fewer tokens. Each finding saves the exact spot of its entry, so you can always go back to the line it came from. A compare tool sets entries side by side, such as the same name in three different records, or one priest's handwriting across pages, so you can check a match with your own eyes. |
| **Document Reviewer** | Old handwriting can be hard to read, and some decisions need a human in the loop. When the agent gets stuck confirming a name or family connection, it can present the document in an interface optimized for document review, featuring: a resizeable scan of the document, transcribed and translated, with the word in question highlighted, and tools for reading faded ink (brightness/contrast, magnifying loupe) and comparing letterforms across words. Your agent sees what you're looking at and can point things out on your screen, so you can work through it together. |
| **Family Tree Visualizations** | Render your family tree in a classic vertical hierarchy, a fan chart, or plain text. Import and export GEDCOM, the standard family tree file format used by sites like Ancestry or MyHeritage. |
| **Unattended runs** (unfinished, off by default) | `run-unattended` keeps the agent researching, round after round, until it reaches a limit on time or tokens, set by you (Claude Code only). It doesn't get blocked on dead-ends; it will save any questions to review with you later, and move on to the next priority in the queue. `review-queue` walks you through the open questions and findings afterward. |
| **Task skills** | `start-project`, `save-research`, `plan-next-search`, `review-ancestry-hints`, `check-tree`, `recheck-finds`. Start a common job by name, e.g. `/agentree:plan-next-search` |

To see what a project looks like a few sessions in, open `examples/sample-project/`.

## The tree viewer

`tree.mjs view` writes your tree as one HTML file that opens in any browser. Click anyone for their facts and the records behind them, and center the tree on them:

![The tree centered on Franklin Roosevelt, with his details open](docs/images/centered.png)

Pick any two people to see how they're related, through shared ancestors or through marriages:

![How Franklin and Eleanor Roosevelt are related: fifth cousins once removed](docs/images/related.png)

The fan chart shows one person's ancestors in rings, with empty wedges for parents not yet found:

![A fan chart of Anna Roosevelt's ancestors](docs/images/fan.png)

**[Try the demo](https://pmaiorana.github.io/agentree/examples/demo-tree/tree.html)**: the Roosevelts, 143 people from Wikidata. Or jump to [how Franklin and Eleanor are related](https://pmaiorana.github.io/agentree/examples/demo-tree/tree.html#related/franklin-delano-roosevelt-1882/eleanor-roosevelt-1884) or the [fan chart](https://pmaiorana.github.io/agentree/examples/demo-tree/tree.html#fan/anna-roosevelt-halsted-1906).

## Archive adapters

Adapters search archive sites and save copies of the record images to your computer. Each one is off until you turn it on in `agentree.json`, where you also set how fast it goes.

**These are just examples. If you don't see an adapter that you need, you can still use agentree—your coding harness will create its own adapter.** Point your agent to `docs/adding-an-archive.md`.

| Archive | What it holds | What you need |
|---|---|---|
| **FamilySearch** | Records and images from around the world | A free account |
| **Antenati** | Birth, marriage and death records from the Italian state archives | A browser tab on the site |
| **Ancestry** | US census, birth, marriage, death, immigration and military records, and much more | Your own subscription and a signed-in browser tab |
| **Matricula** | Catholic church records, mostly from Germany, Austria and Poland | A browser tab on the site |
| **National Archives (US)** | Federal records with scans: Freedmen's Bureau, US Colored Troops and other service records, Southern Claims, slave manifests | A browser tab on the catalog |
| **Newspapers.com** | Scanned newspaper pages searched by their text, plus obituaries, marriage and birth notices indexed by name | Your own subscription and a signed-in browser tab |
| **Findmypast** | Records from England, Wales, Scotland and Ireland: censuses, the 1939 Register, parish registers | Your own subscription and a signed-in browser tab |
| **Fold3** | US military records: draft cards, service and pension files, muster rolls, morning reports, plus the 1930 census | Your own subscription (or Ancestry All Access) and a signed-in browser tab |
| **IIIF archives** | Any archive that shares its scans using IIIF, an open standard. Tested with Riksarkivet (Sweden), Digitalarkivet (Norway) and the Internet Archive | Nothing; runs from the command line |
| **Arkivalieronline** | Danish parish registers and censuses from the Danish National Archives | Nothing; runs from the command line |
| **Chronicling America** | US newspapers 1736–1963 from the Library of Congress, searched by their text: obituaries, marriage notices, local news | Nothing; runs from the command line |
| **Internet Archive** | Scanned city directories, county histories and family histories, searched inside each book | Nothing; runs from the command line |
| **Open Archives** | An index of 300 million Dutch and Belgian records (civil, church, notary), with links to the scans | Nothing; runs from the command line |
| **FreeBMD** | The index of births, marriages and deaths in England and Wales from 1837: name, quarter, district, GRO volume and page, mother's maiden name and spouse's surname from 1911–12 | Nothing; runs from the command line |
| **WikiTree** | A free shared family tree with cited sources, used for leads | Nothing; runs from the command line |
| **Last Seen** | About 5,000 newspaper ads placed after slavery by people looking for lost family, with transcriptions | Nothing; runs from the command line |
| **Ellis Island** | US arrival records: Ellis Island passenger lists 1892–1925 and other ports' lists, with the manifest pages at full size (from FamilySearch, through the Statue of Liberty & Ellis Island Foundation) | Nothing; runs from the command line (or a browser tab) |
| **Find a Grave** | Grave memorials: dates, burial place and plot, headstone photos, bios and links to family memorials | A browser tab on the site |
| **SlaveVoyages** | About 94,000 people named on US coastwise slave manifests (1807–1860) and 75,000 Africans' own names, with ships, captains and sources | A browser tab on the site |
| **Enslaved.org** | People, events, places and sources from many slavery databases, linked together: enslaved people, their enslavers, sales, manumissions, registers | Nothing; runs from the command line |

Details for each: `skills/research-method/<archive>.md`.

### Sharing your browser

agentree can operate "headless" and browse some websites behind the scenes, but in many cases it uses your own web browser, signed in as you, to do your research (agentree's tabs are labeled and highlighted to tell them apart from your own). Safari and Chrome are both supported, so if you use one every day, agentree can use the other to avoid sharing a workspace.

## Requirements

- Claude Code, or Codex 0.166+ (experimental, see below)
- Node 22+
- Python 3.9+ with Pillow, for the image tools: `python3 -m pip install pillow` (on Windows: `py -m pip install pillow`)
- For archives that only show images when you're signed in: on a Mac, your own Safari (sign in once; every session uses it; the agent opens pages in its own window there), or your own Chrome the same way, or Chrome with Claude in Chrome. Setup: `skills/research-method/browser.md`. Without one, you can download the images yourself.
- Tested on macOS and Linux. Windows passes the tests but hasn't run a real session yet.

## Install

Claude Code:

```
/plugin marketplace add pmaiorana/agentree
/plugin install agentree@agentree
```

Codex (experimental: tested on 0.166 with a stand-in model, not yet with a real one):

```
codex plugin marketplace add pmaiorana/agentree
codex plugin add agentree@agentree
```

Then, in Codex, run `/hooks` and trust agentree's hooks. Until you do, Codex skips the commit check and the saved-state line.

## Start a project

In an empty folder (ideally a git repository), run `/agentree:start-project`, or ask the agent to start a genealogy project. It sets up the files, asks about your family names, places and archives, and can bring in a tree you already have from a GEDCOM file.

For a walkthrough of a first session, see `docs/getting-started.md`.

## Ending a session

agentree keeps its memory in files in your project (a ledger of every find, a research log and a status note), not in the chat. So instead of letting a long chat get compacted, it starts fresh often.

At the end of a task, or when a session gets long, it saves its notes and ends its reply with a footer like this:

```
Next: read Town X baptisms 1820-1830
Notes: saved (commit abc1234)
/clear, then paste:
resume research: Rossi line - read Town X baptisms 1820-1830, images 40-90
```

Type `/clear`, paste the last line, and a new session picks up where the last one stopped. This helps keep token usage efficient and parallel sessions from inheriting each others' state.

## Docs

- Method: `skills/research-method/SKILL.md`, with one file per tool next to it
- Adding an archive: `docs/adding-an-archive.md`
- Contributing: `CONTRIBUTING.md`
- What agentree stores, and privacy: `SECURITY.md`

## License

O'Saasy (MIT, except you can't offer agentree to others as a competing hosted service). See `LICENSE`.
