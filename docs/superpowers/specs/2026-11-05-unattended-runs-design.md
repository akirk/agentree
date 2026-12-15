# Unattended runs: design

Date: 2026-11-05

## Why

agentree works with a person in the loop: the agent asks for judgement calls, unclear readings and sign-ins as it goes. That suits most people, since the hunt is part of the fun. Some people have large budgets and would rather set it loose overnight and come back to results and a list of decisions. The goal is a robust toolkit that supports both.

## What the person sees

**Before:** in a normal session they run the `run-unattended` skill. It asks for the limits, checks sign-ins, warns which archives will drop out when a sign-in expires, and gives them one command to start the run in a terminal.

**After** (e.g. Monday morning), in a normal session:
1. A report of what landed: people and facts added to the tree, each with its record, and why the run stopped (finished, signed out, budget, time, usage limit, stuck) and what's left offline.
2. A summary of the open items: how many, one line each.
3. A choice: leave them parked, or go through them now.
4. If they go through them: one item at a time, most important first, in the existing judgement-call format (who says what; test → pass/fail → evidence table; the crop; a one-line verdict; the question). Each answer is logged, and the tree updated when it confirms someone.

After the review, nothing starts again on its own. They start a new run when they want.

## Goals

- Run research rounds back to back with no one present, until a limit is hit or nothing is left that can be done.
- Same method and same standard of proof as an attended session. Unattended doesn't lower the bar.
- Never ask the person anything during the run. Park it instead.
- Everything the run adds to the tree is queued for review.
- Hard limits live in code, not in the model's instructions.

## Non-goals (first version)

- Browser archives (Antenati, Ancestry) during the run. They need a live browser tab; unattended rounds skip them. See "Spike" below.
- Showing "not yet reviewed" in the tree viewer.
- Starting a new run automatically after review.
- Stopping at a share of a subscription's usage (e.g. "stop at 80%"). Claude Code shows usage to a custom status line (`rate_limits`), so it may be readable later; not checked for `-p` runs.
- The batch reader (`bin/batchread.mjs`) during the run. It bills an API key, even for subscription users. Readers run in-session instead. (Decided.)
- Codex, unless `codex exec` can take a per-command allow-list like Claude's. No coarser sandbox. (Decided.)

## Anti-goals

- Lowering the standard of proof, or deciding judgement calls itself.
- Raising archive pace, or retrying after a 429 sooner than the adapter allows.
- Bypassing all permission checks.
- Spending past the person's limit by more than one round's worth.

## How it works

### Two layers

- **Code owns the limits:** time, dollars, usage limit, stuck check, permissions, archive pace and 429 stops, the commit hook.
- **Skills own the research:** what to search, how to read, whether a record passes the standard. These stay as they are.

### The runner: `bin/autorun.mjs`

Runs rounds in a loop. Each round is a fresh non-interactive session (`claude -p`, or `codex exec`) started in the project folder with a fixed prompt: resume research, unattended, one round, then save.

Options:

| Option | Meaning |
|---|---|
| `--until TIME` | Stop starting rounds after this time. Optional |
| `--budget USD` | Stop when total spend reaches this. API-key users. Optional |
| `--agent claude\|codex` | Which CLI to run. Default `claude` |
| `--billing plan\|api` | How the sessions are paid for. The `run-unattended` skill asks and fills it in |

`--billing api` requires `--budget`. `--billing plan` requires `--until` (the budget is optional and counts the estimated cost the CLI reports). (My call: the person says which, rather than the runner guessing from environment variables.)

Before each round it checks the limits. After each round it records time, cost and outcome.

**Stops when any of these happen:**
- `--until` time passed;
- total spend ≥ `--budget` (each round also gets `--max-budget-usd` set to what's left, on Claude);
- the round reports nothing left it can do without the person (structured output, below);
- two rounds in a row change nothing in the ledger or coverage file (checked by the runner with git, not taken from the model's word);
- two rounds in a row fail (non-zero exit, crash);
- Ctrl-C.

**Usage limit (subscription users):** Claude Code's message names the reset time, e.g. `You've hit your session limit · resets 3:45pm` or `You've hit your weekly limit · resets Mon 12:00am`. The runner reads that time. If it's before `--until`, it waits until then and goes on; otherwise it stops. If it can't read a time, it retries every 30 minutes until `--until`. (Claude Code's `CLAUDE_CODE_RETRY_WATCHDOG` can also make a request wait for the reset, but the runner waiting itself is simpler to test and report.)

**How each round is started (Claude):** `claude -p "<prompt>" --output-format json --json-schema <file> --max-budget-usd <left> --permission-mode dontAsk --permission-prompts none --allowedTools <list>`. Not `--bare`: bare mode skips plugin hooks, so the commit check wouldn't run. `-p` waits for background reader subagents to finish before it exits.

**Cost:**
- Claude: add up `total_cost_usd` from each round's JSON. It's Claude Code's own estimate, not the bill; the docs and report say so.
- Codex (if it ships): it reports tokens. Turn them into dollars with a small price table, like the one in `lib/batchread.mjs`.

**Round result:** each round ends with a small structured answer (`--json-schema` on Claude, `--output-schema` on Codex): whether it made progress, whether anything is left it can do alone, archives now signed out, and a one-line summary. On Claude it's in the JSON's `structured_output` field. A round with no `structured_output` counts as a failed round. The runner uses this for the stop check and the report.

**Run report:** the runner writes `research/runs/<start time>.md`: limits, one line per round (time, cost, summary), the stop reason and totals. The last round's save commits it.

**Keeping the computer awake:** on macOS the runner wraps itself in `caffeinate -i`. The skill tells the person to leave the terminal open and the lid open or plugged in.

### Permissions

No prompts and no "skip all checks". This is the setup Claude Code's docs recommend for locked-down scripts: `dontAsk` mode, which refuses anything not on the list, plus `--permission-prompts none`. Not `auto` mode: its classifier can quietly block actions mid-run, and the docs say it's no safety guarantee. The runner passes a fixed allow-list: agentree's own `bin/` and `tools/` commands, `git add`, `git commit`, `git status`, `git diff`, `git push`, file reads and edits in the project, and reader subagents. Everything else is refused. A refused command is logged and the round carries on.

### Unattended rules (in the `research-method` skill)

A short new section: during an unattended run, never ask the person anything.
- **Judgement call:** keep the ledger line as `lead`, set `needs_user: "judgement"` and write the question and evidence in the ledger line. Move to another line.
- **Unclear letter or digit:** keep `[?]`, set `needs_user: "reading"`, with the image link and position. Move on.
- **Signed out:** log it, and work on what doesn't need that archive. When nothing is left, say so in the round result.
- **Batch reader:** don't use it. Run readers in the session.
- **Browser archives:** skip them. Exception: the FamilySearch token refresh from Safari (`familysearch.mjs token`) is allowed, since it only reads the token from an open tab. With it, FamilySearch keeps working as long as Safari stays signed in. (My call.)
- **Confirmed finds:** add them to the tree as usual, and set `review: "pending"` on the ledger line.
- It may keep building on a pending link (search that person's parents, and so on). Every such link is queued for review.
- Other skills' "ask the user" steps take their default: `plan-next-search` takes its first pick; `check-tree` uses its default range; `review-ancestry-hints` logs low scores as leads; anything that would take someone off the tree is parked.

### New ledger fields

| Field | Value |
|---|---|
| `needs_user` | `judgement` or `reading`: parked for the person |
| `review` | `pending` (added to the tree during an unattended run) or `done YYYY-MM-DD` |

`checkledger` validates them. The question text and evidence go in `skeptic`, as today.

**Code check:** during an unattended run (the runner sets `AGENTREE_UNATTENDED=1`), the commit hook compares the ledger to the last commit. Any line newly `on_tree: true` must have `review: "pending"`. If not, the commit is blocked.

### Review: the `review-queue` skill

Runs in a normal session.
1. Show the last run report and counts: pending reviews, judgement calls, readings.
2. Ask: go through them now, or leave them parked.
3. Order:
   1. pending reviews, oldest first, since later finds build on earlier ones;
   2. judgement calls on direct ancestors;
   3. calls that would open up the most further searching;
   4. the rest, with readings last (quick).
4. For each: the judgement-call format from `research-method`, with the crop.
5. Log the answer:
   - review OK → `review: "done YYYY-MM-DD"`;
   - review wrong → take it off the tree, mark the line `rejected` with the reason. Then find what built on it: the people reached on the tree only through that link (its person's ancestors, and their other relatives), whose ledger lines were logged later. Move those to the front of the queue. `ledger.mjs queue --after ID` lists them from the tree. (My call: worked out from the tree, no new ledger field.)
   - judgement or reading decided → clear `needs_user` and apply it.
6. They can stop at any time. What's left stays parked.

A small command lists the queue: `node <plugin>/bin/ledger.mjs queue`.

`research-method`'s "Start of a session" adds one step: if the ledger has parked or pending items, say how many and offer `review-queue`.

### `run-unattended` skill

1. Check the project is a git repository with no uncommitted research files.
2. Ask for the limits: an end time, and a dollar budget for API keys.
3. Refresh every sign-in the run will need, right before it starts, even ones that still work. Then each one lasts as long as possible. For each turned-on archive: ask the person to sign in again, save the new token, and test one request. Say roughly when each will expire. Browser archives will be skipped. For FamilySearch on a Mac, suggest the Safari token setup so it can refresh by itself overnight.
4. Print the command to paste into a terminal, and how to stop it (Ctrl-C).

## Spike before building

**Can a non-interactive session drive a browser tab?** Try `claude -p --chrome` against a test page. If it works reliably, browser archives can come in a later version. The first version doesn't depend on the answer.

## Builder's to check

- Where the usage-limit message appears in `-p` JSON output (`result` text or an error field), and the exit code.
- Whether hooks see the runner's environment variables (needed for `AGENTREE_UNATTENDED`).
- Codex: whether `codex exec` can take a per-command allow-list. If yes, include it (network access, token counts in `codex exec --json`). If no, leave `--agent codex` out and say so in the docs.

## Tests

As for the rest of agentree: no network. Fake the CLI the runner calls (a stub script that prints canned JSON), and test the stop rules, cost totals, usage-limit wait, stuck check and report. Test the new ledger fields, the queue command and the hook's unattended check.

## Docs

- README: one row in "What's in it", a line in "Cost".
- `docs/getting-started.md`: a short "Running unattended" section.
- CHANGELOG under "Unreleased".
