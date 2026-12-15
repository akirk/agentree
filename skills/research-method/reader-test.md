# Reader accuracy test

Before trusting a model (or a new brief) for reading, test it on pages you already know. The test set is your own ledger: every line with a **checked reading** (status `confirmed`, or `reading_by` naming `me`, `user` or `checked`) and a **crop** on disk (the ledger's `crop` field, a file in `paths.crops`, default `research/crops`). The set grows as you work.

## Commands

`node <plugin>/bin/readertest.mjs` (ledger and crops from the nearest `agentree.json`, or `--config FILE`):

| Command | Does |
|---|---|
| `list` | The test items: ledger id, number of key words, crop file |
| `brief OUTDIR [--n N]` | Writes `OUTDIR/brief.txt`: transcribe each crop into `OUTDIR/<id>.txt`. The brief holds only image paths, never the answers |
| `score OUTDIR` | Scores each `<id>.txt` against the ledger, with the key words it missed, and a total |

## How it scores

Ledger readings are often abridged ("…"), so readings aren't compared line by line. Instead each item has **key words**: the words with a capital letter (names, mostly) and 4-digit years in its `verbatim`, skipping words marked `[?]`. A reading scores the share of key words it contains. Matching ignores case, accents, j/y/i, doubled letters and punctuation, as name-index search does. To test other words for an item, give its ledger line a `test_keys` list, e.g. `"test_keys": ["Petri Rossi", "1750", "quondam"]`.

Read the misses, not just the total: a missed surname or parent's name matters more than a missed "Die".

## Running a test

1. `readertest.mjs brief <scratch>/rt1 --n 10`.
2. Give `brief.txt` to one reader on the model you're testing. Use a fresh reader with no other context.
3. `readertest.mjs score <scratch>/rt1`.
4. Note the model, brief and score in the research log. Compare against the model you trust now before switching.

To run step 2 through the Claude API instead of a session reader, see [batch-reader.md](batch-reader.md).
