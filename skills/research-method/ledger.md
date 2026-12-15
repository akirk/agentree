# Ledger format

The ledger (`paths.ledger`, default `research/ledger.jsonl`) has one JSON object per line, one line per find. Every find gets a line, whether it ends up confirmed, a lead or rejected. Edit a line in place when its status changes; don't add a second line for the same find.

`node <plugin>/bin/ledger.mjs hints [file]` prints the Ancestry hint ids already logged (from `Ancestry hint N` in `source`), as a list to pass to the Ancestry adapter (`ancestry.md`).

Check it with `node <plugin>/bin/checkledger.mjs [file]`. With no file, it uses `paths.ledger` from the nearest `agentree.json`. The plugin's commit hook runs the same check and blocks a commit while any line has a problem.

**Parallel sessions.** Another session may take the same new ids before you land. When a merge or rebase conflicts in the ledger, keep both sides' lines and remove the conflict marks. Then run `node <plugin>/bin/ledger.mjs renumber --base BRANCH`, where BRANCH is what you merged (default: the upstream, else `origin/main`, else `main`). It gives your clashing lines the next free ids and changes those ids only on your lines in the ledger, tree, log and coverage. Add `--dry-run` to see the changes first. Don't renumber by hand or with your own script. If it stops, do what it says. Don't tell the user about renumbering. Tell them only if something went wrong, such as a file emptied or lines lost.

## Fields

**Required**

| Field | Value |
|---|---|
| `id` | Unique, never reused: `L001`, `L002`, … |
| `date_logged` | `YYYY-MM-DD` |
| `person` | Who the find is about, as on the tree |
| `source` | Archive, place, parish or office, record type, year, folio or act number |
| `verbatim` | The words exactly as written; `[?]` for anything unclear |
| `status` | `lead`, `confirmed` or `rejected`. A note may follow: `lead (needs a second record)` |
| `on_tree` | `true` or `false`. Only `confirmed` finds can be `true`. When `true`, a tree source lists this id in its `ledger` (`tree.md`) |

**Recommended**

| Field | Value |
|---|---|
| `question` | Open-question number from the research log, e.g. `Q4` |
| `image` | Where the image is online (FamilySearch ARK, archive URL) and the local archive file |
| `page_type` | `index`, `register`, `certificate` or `other`. Index lines are pointers; read the full entry when it exists |
| `box` | The entry's position on the image, as fractions: `"x0,y0,x1,y1"` or `[x0, y0, x1, y1]` |
| `crop` | File name of the tight crop of the entry |
| `spelling_seen` | The surname spelling as written |
| `reading_by` | Who read it: `me`, `reader`, `user`, or e.g. `reader, checked by me on the crop` |
| `proof` | `direct`, `indirect` or `—` (not proven). A note may follow: `indirect: both parents named as a couple` |
| `skeptic` | Result of the skeptic pass: implied birth years, conflicts checked, same-name search, and any user decision with its date |

**Unattended runs** (`SKILL.md`, "Unattended runs")

| Field | Value |
|---|---|
| `needs_user` | `judgement` (a judgement call; status stays `lead` or `rejected`, or stays `confirmed` with `on_tree: true` when a tree fact is in doubt) or `reading` (an unclear letter or digit). Parked for the user. Remove it once the user decides |
| `review` | `pending`: added to the tree during an unattended run, not yet checked by the user (needs `on_tree: true`). `done YYYY-MM-DD` once they have; a note may follow |

**The question for the user** (`ask`). Write it on every line that waits on the user in the Document Reviewer: `needs_user: "reading"`, `review: "pending"`, and a `needs_user: "judgement"` only when the user must see the handwriting to decide (`SKILL.md`, "Asking the user about a record"). A judgement call with no `ask` is asked in chat. The Document Reviewer shows only lines with an `ask`. Write it for the user, who may not read the language or the handwriting: plain words, no ledger ids or research shorthand. `ask` is an object:

| Field | Value |
|---|---|
| `question` | Required. One plain question. Reading: `What is the groom's mother's name?` Judgement call: `Is this Benedetto the same man as Vito's brother?` Review: `Does this record show Anna as the daughter of Pietro and Maria?` |
| `choices` | Required. The likely answers, most likely first: `["Angela", "Agata"]`. For a review, `["Yes, it holds", "No, it's wrong"]`. May be `[]`. The user can always type something else |
| `why` | One or two sentences on why the answer matters: `This name decides whether Vito's mother was Iannela or Bartolomea; two earlier readings disagree.` |
| `where` | Required. Where to look, in words: `Line 3, the line that begins "Die", after "Petri et"` |
| `lines` | Required. The entry line by line, in the order written, each with its box: `{"text": "Die 12 Maij 1712", "en": "On 12 May 1712", "box": "x0,y0,x1,y1"}`. `text` as written, with `[?]`; `en` a short English translation; `box` the whole handwritten line. Look at the image to place each box |
| `box` | Required for a reading; give it for the others when the question is about one word. The word or digits in question, as fractions of the image, like the line's `box` but tight |

| `examples` | Optional. Only when comparing letterforms would settle the question: other words by the same hand, from pages already read, each `{"image": "…", "box": "x0,y0,x1,y1", "label": "Agata, f.12"}`. `image` names the file as the `image` field does; `box` is tight on the word; `label` says what it shows, e.g. `his g in "figlia"`. The page shows them beside the word in question. Without them, the user can ask for them on the page (`review-queue`, "Handwriting examples") |

The Document Reviewer shows a question only when it has all of the required parts. `node <plugin>/bin/review.mjs missing` lists waiting lines whose `ask` is missing or incomplete, and what each needs.

**Writing a question.** Don't edit the ledger line by hand; use `node <plugin>/bin/review.mjs ask ID` with `--question`, `--why`, `--where`, `--choices "A|B"`, `--box` and `--lines FILE` (and `--examples FILE` when needed). It checks the question and says what it still needs. Spend as few image views as you can:
- **Lines:** if a reader found this entry, its hit file (`<crop folder>/<reader>-<img><side>.json`) already has them: pass it as `--lines`. Otherwise run `python3 <plugin>/tools/lines.py IMAGE x0 y0 x1 y1` on the entry's box: it prints one box per handwritten line from where the ink is. Match the entry's text to them in order; check by eye only if the count doesn't match your lines.
- **Word box:** give a rough box around the word, then `python3 <plugin>/tools/lines.py IMAGE x0 y0 x1 y1 --tight` shrinks it to the ink. If the box crosses the book's fold or a ruled line, it may take that in too: keep the rough box.

The commit check reports a bad `ask`. Example:

```json
"ask": {"question": "Is this name Angela or Agata?", "why": "It decides which of two Rossi couples this child belongs to.", "where": "Line 3, after \"Petri et\"", "choices": ["Angela", "Agata"], "box": "0.41,0.52,0.48,0.55",
  "lines": [{"text": "Die 12 Maij 1712", "en": "On 12 May 1712", "box": "0.10,0.40,0.90,0.44"}, {"text": "Ego baptizavi infantem", "en": "I baptised the infant", "box": "0.10,0.44,0.90,0.48"}]}
```

`node <plugin>/bin/ledger.mjs queue` lists what waits on the user: reviews, judgement calls and readings, oldest first. `ledger.mjs queue --after ID` lists the later lines that rest on line ID: finds about the ancestors that line reached on the tree.

During an unattended run the commit check also blocks a commit when a line newly on the tree isn't `review: "pending"`, or when a line comes off the tree.

Other fields are allowed.

## Example

```json
{"id":"L042","date_logged":"2026-03-14","question":"Q3","person":"Anna Rossi","source":"Parish of St. Mary, baptisms 1750, f.12v","image":"https://www.familysearch.org/ark:/61903/3:1:XXXX; archive/familysearch/1234567/1234567-0123.jpg","page_type":"register","box":"0.12,0.40,0.55,0.52","crop":"review-1750-anna-rossi.jpg","verbatim":"Anna filia Petri Rossi et Mariae [?]oni coniugum","spelling_seen":"Rossi","reading_by":"reader, checked by me on the crop","status":"confirmed","proof":"direct","skeptic":"Born 1750; her 1772 marriage gives age 22, fits. Only Pietro Rossi × Maria in the parish 1740–60 (coverage row 14).","on_tree":true}
```
