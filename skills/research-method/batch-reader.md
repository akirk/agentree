# Batch reader

For big reading jobs (hundreds of pages), send the images straight to the Claude Message Batches API instead of running readers in a session. Batches cost half the normal API price and finish within 24 hours (usually within an hour). They're billed to an API key, separate from a Claude subscription.

Run a [reader test](reader-test.md) on the model first. A batch reader only transcribes; its readings are leads until checked like any other reader's.

## Setup

`npm install` in the plugin folder (adds the official `@anthropic-ai/sdk`), and an API key saved alone in `~/.anthropic-key` (`chmod 600`; another path in `ANTHROPIC_API_KEY_FILE`). `ANTHROPIC_API_KEY` also works, but don't export it in your shell profile: Claude Code then offers to bill its own sessions to that key.

## Commands

`node <plugin>/bin/batchread.mjs`:

| Command | Does |
|---|---|
| `submit LIST OUTDIR` | Sends every image in LIST. LIST has one `ID: image path` per line (the shape `readertest.mjs brief` writes). Saves the batch ids in `OUTDIR/batch.json` |
| `status OUTDIR` | Shows progress |
| `fetch OUTDIR` | Writes `OUTDIR/<ID>.txt` per image and `OUTDIR/usage.json`; prints the tokens and the estimated cost, also per 1,000 images |

Options for `submit`:

| Option | Default | Notes |
|---|---|---|
| `--model` | `sonnet` | `sonnet`, `haiku`, `opus`, or a full model id |
| `--effort` | the model's own | `low` costs less thinking; test it before using it on a real job |
| `--prompt FILE` | plain transcription | e.g. a reader brief, so the reader also lists names or flags surnames |
| `--lang` | none | language notes from `briefs/lang-*.txt`, comma-separated: `latin,italian`. Use it: it helped in testing |
| `--n N` | all | only the first N images |
| `--chunk N` | 100 | images per batch (keeps each batch under the API's size limit) |

## Reader test through the API

```
readertest.mjs brief <scratch>/rt-sonnet
batchread.mjs submit <scratch>/rt-sonnet/brief.txt <scratch>/rt-sonnet --model sonnet --lang latin,italian
batchread.mjs status <scratch>/rt-sonnet        # until ended
batchread.mjs fetch <scratch>/rt-sonnet
readertest.mjs score <scratch>/rt-sonnet
```

Use a fresh OUTDIR for each model or setting, then compare the scores and the cost per 1,000 images.

## What testing showed (2026-11-01, 30 checked crops of 1700s–1800s Latin and Italian church and civil records)

| Reader | Key words found | US$ per 1,000 crops |
|---|---|---|
| Session reader, Sonnet (could zoom) | 67% | subscription |
| Batch, Opus 5.5, `--lang latin,italian` | 65% | 14.31 |
| Batch, Sonnet 5.5, `--lang latin,italian` | 61% | 6.87 |
| Batch, Sonnet 5.5, plain transcription prompt, no language notes | 58% | 6.15 |
| Batch, Sonnet 5.5, prompt saying "don't expand abbreviations" | 57% | 6.77 |
| Batch, Sonnet 5.5, `--effort low` (old prompt) | 55% | 3.87 |
| Batch, Sonnet 5.5, crops enlarged to 2576 px (old prompt) | 55% | 9.04 |
| Session reader, Haiku | 41% | subscription |

- Telling the reader to keep abbreviations as written made it copy letter shapes instead of reading words. Ask for the words as the scribe meant them.
- Enlarging small crops cost more and didn't help.
- Opus gained most on 1700s Latin entries; on the hardest crops and 1800s Italian acts it matched Sonnet. Sonnet is the default. Opus may help where Latin is dense and every name matters; ask the user first, since it costs about twice as much.
- Batch readers still trail a session reader that can zoom in. Use them for first passes over big jobs; check every hit as usual.

## Keeping cost down
- Full pages up to 2576 pixels on the long edge are read at full detail; bigger ones are shrunk by the API. Crop to the part you need (`tools/half.py`, `box.py`) rather than sending a huge scan. Don't enlarge small crops.
- The prompt is sent as a cached block, so a long brief costs less on later pages when the cache is hit (batch caching is best-effort).
- Thinking is billed as output. Try `--effort low` in the reader test; keep it only if the score holds.
