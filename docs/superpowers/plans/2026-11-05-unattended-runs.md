# Unattended Runs Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Let agentree run research rounds back to back with no one present, park every question for the person, and queue everything it adds to the tree for review.

**Architecture:** Pure helpers in `lib/` (ledger fields, review queue, runner logic), thin CLIs in `bin/`. The runner `bin/autorun.mjs` starts one `claude -p` session per round and owns all limits. Skills carry the research rules.

**Tech Stack:** Node 22 ES modules, `node:test`, no new dependencies.

**Spec:** `docs/superpowers/specs/2026-11-05-unattended-runs-design.md`

## Global Constraints

- No real family data in code, docs or tests: made-up names (Rossi, Town X).
- Tests run without the network; fake the CLI the runner calls. `npm test` must pass.
- Skills: short, plain sentences that say exactly what to do.
- One `CHANGELOG.md` line under "Unreleased" per user-facing change.
- Claude only. No `--agent` option; docs say Codex isn't supported for unattended runs yet. (Decided: Codex waits.)
- No batch reader during runs. No browser archives except the FamilySearch Safari token refresh.
- Round command: `claude -p <prompt> --output-format json --json-schema <schema> --permission-mode dontAsk --permission-prompts none --allowedTools <list>` plus `--max-budget-usd <left>` when a budget is set. Never `--bare`.
- Env for each round: `AGENTREE_UNATTENDED=1`.

## Review Focus

1. `--until` given as a time already past today (e.g. `07:00` at 23:00) → means tomorrow 07:00, not "stop now". Test in Task 3.
2. A round prints non-JSON or JSON without `structured_output` (crash, refusal) → counts as a failed round; the run goes on until two in a row. Test in Task 3.
3. Weekly reset after the end time (`resets Mon 12:00am`, run ends Sunday) → stop with reason "usage limit", don't sleep past `--until`. Test in Task 3.
4. Budget nearly spent (left < $0.05) → don't start a round. Test in Task 3.
5. The ledger file doesn't exist at HEAD yet (first commit) → hook's unattended check treats every on-tree line as new. Test in Task 1.

---

### Task 1: Ledger fields and the unattended commit check

**Files:**
- Modify: `lib/ledger.mjs`, `bin/commit-hook.mjs`, `skills/research-method/ledger.md`
- Test: `test/ledger.test.mjs`, `test/checklog.test.mjs` (hook test)

**Interfaces:**
- Produces: `checkLedger` also validates `needs_user` (`judgement` | `reading`) and `review` (`pending` | `done YYYY-MM-DD…`); `review: "pending"` requires `on_tree: true`; `needs_user: "judgement"` requires status not `confirmed`.
- Produces: `unattendedProblems(before: object[], after: object[]) -> string[]`: for each id in `after` with `on_tree: true` that wasn't `on_tree: true` in `before`, require `review === 'pending'`; for each id `on_tree: true` in `before` and not in `after` (or `on_tree` false), report "taken off the tree during an unattended run".
- Hook: when `process.env.AGENTREE_UNATTENDED === '1'`, reads the ledger at HEAD with `git -C <root> show HEAD:<ledger path relative to repo top>` (empty when it fails) and adds `unattendedProblems` output to the block message.

- [ ] Tests: `needs_user and review are checked` (bad values give 3 errors: `needs_user: "maybe"`, `review: "later"`, `review: "pending"` with `on_tree: false`); `unattendedProblems` cases: new on-tree line without review → 1 problem; with `review: "pending"` → none; line taken off → 1 problem; empty `before` → every on-tree line without pending reported. Hook test: temp git repo, commit ledger with one lead, change it to confirmed+on_tree without review, run hook with env `AGENTREE_UNATTENDED=1` → status 2 and stderr matches `/review/`; without env → status 0 (tree check skipped as no tree).
- [ ] Run, see them fail. Implement. Run `npm test`, pass.
- [ ] Document both fields in `ledger.md`. Commit.

### Task 2: Review queue

**Files:**
- Create: `lib/queue.mjs`; Modify: `bin/ledger.mjs`, `skills/research-method/ledger.md`
- Test: `test/queue.test.mjs`

**Interfaces:**
- Produces: `reviewQueue(entries) -> { reviews: object[], judgements: object[], readings: object[] }`. `reviews`: `review === 'pending'`, oldest first by `date_logged` then id. `judgements` / `readings`: by `needs_user`, same order.
- Produces: `builtOn(tree, entries, id) -> string[]`: persons cited by sources whose `ledger` includes `id`; all their ancestors in the tree (child → family partners, recursively); ledger ids cited by sources that cite any of those ancestors, excluding `id`, logged on or after the date of `id`. Sorted, unique.
- CLI: `ledger.mjs queue` prints the three groups (`id  person  — first 80 chars of skeptic`) with counts; `ledger.mjs queue --after ID` prints `builtOn` ids, one per line. Tree from config `paths.tree`.

- [ ] Tests: order and grouping with 5 lines; `builtOn` on a 3-generation made-up tree (Rossi) returns the grandparent's ledger id but not a sibling's or an older line.
- [ ] Fail, implement, pass, commit.

### Task 3: Runner logic (pure)

**Files:**
- Create: `lib/autorun.mjs`; Test: `test/autorun.test.mjs`

**Interfaces (all exported):**
- `parseArgs(argv: string[], now: Date) -> { until: Date|null, budget: number|null, billing: 'plan'|'api', cli: string }` — `--until` accepts `HH:MM` (next occurrence), `8h` / `90m` (from now), or ISO date-time; `--billing` required; `api` needs `--budget`, `plan` needs `--until`; `--cli` (hidden, for tests) default `claude`. Throws `Error` with a usage message.
- `parseReset(text: string, now: Date) -> Date|null` — finds `You've hit your … limit · resets <when>`; `<when>` is `3:45pm`, `3pm`, or `Mon 12:00am`; next occurrence after `now`, plus 1 minute.
- `parseRound(stdout: string) -> { ok: boolean, cost: number, result: object|null, text: string }` — `ok` false when not JSON, `is_error` true, or no `structured_output`. `cost` from `total_cost_usd` (0 if missing).
- `ROUND_SCHEMA` — `{progress: boolean, can_continue: boolean, signed_out: string[], summary: string}`, all required.
- `allowedTools(pluginRoot: string) -> string[]` — `Read`, `Edit`, `Write`, `Glob`, `Grep`, `Agent`, `Skill`, `TodoWrite`, `Bash(node <root>/bin/*)`, `Bash(node "<root>/bin/*)`, `Bash(python3 <root>/tools/*)`, `Bash(python3 "<root>/tools/*)`, `Bash(git add *)`, `Bash(git commit *)`, `Bash(git status*)`, `Bash(git diff*)`, `Bash(git log*)`, `Bash(git push*)`, `Bash(grep *)`, `Bash(ls*)`, `Bash(mkdir *)`.
- `roundArgs({ prompt, budgetLeft, pluginRoot }) -> string[]` — the Global Constraints command, without the program name.
- `nextStep(state, now) -> { stop: string } | { wait: Date } | { run: true }`. `state`: `{ until, budget, spent, failsInRow, idleInRow, lastResult, resetAt }`. Order: until passed → `time limit`; budget set and `budget - spent < 0.05` → `budget`; `resetAt` set → if `until` and `resetAt <= until` then `{wait: resetAt}` else `usage limit`; `failsInRow >= 2` → `two failed rounds`; `idleInRow >= 2` → `no progress in two rounds`; `lastResult?.can_continue === false` → `nothing left to do alone`; else run.
- `formatReport(run) -> string` — markdown: limits, table of rounds (start, minutes, cost, summary), stop reason, total cost with "estimate from Claude Code, not your bill".
- `PROMPT(round: number) -> string` — the round prompt (Task 5 wording: unattended, follow research-method incl. "Unattended runs", one round, then save-research, never ask, end with the round result).

- [ ] Tests: each function, including Review Focus 1–4.
- [ ] Fail, implement, pass, commit.

### Task 4: Runner CLI

**Files:**
- Create: `bin/autorun.mjs`; Test: `test/autorun-cli.test.mjs` with a stub CLI `test/fixtures/fake-claude.mjs`

**Interfaces:**
- Consumes: everything in Task 3; `loadConfig`.
- Behavior: refuse to start (exit 1) outside a git repo, without `agentree.json`, or with uncommitted changes to ledger, log, coverage or tree. Writes `<dir of paths.log>/runs/<YYYY-MM-DD-HHMM>.md` after each round and `git add` + `git commit -m "Unattended run: round N"` for it (skip commit if nothing changed). Progress check: `git diff --quiet <HEAD before round> -- <ledger> <coverage>` exit 1 → progress. Usage limit: `parseReset` on stdout+stderr. Sleep with an injectable timer (env `AGENTREE_AUTORUN_FAST=1` makes waits 0 ms, for tests). On macOS spawn `caffeinate -i -w <pid>` (skip when `--cli` given). SIGINT: finish report with reason `stopped by you`, exit 0. Prints one line per round.
- Fake CLI reads canned replies from a JSON array file named by env `FAKE_REPLIES` (one per call, `{stdout, exit, touch}`; `touch` appends a line to the ledger to simulate progress).

- [ ] Tests (temp git repo with sample-like project): stops after `can_continue: false`; stops after two idle rounds; budget stop after spending; report file committed and lists rounds; refuses with dirty ledger.
- [ ] Fail, implement, pass, commit.

### Task 5: Skills and docs

**Files:**
- Modify: `skills/research-method/SKILL.md` (new "Unattended runs" section; "Start of a session" step 4: if `ledger.mjs queue` shows items, say how many and offer `review-queue`), `skills/plan-next-search/SKILL.md` step 5, `skills/check-tree/SKILL.md` step 3, `skills/recheck-finds/SKILL.md` steps 1 and 4–5, `skills/review-ancestry-hints/SKILL.md` step 2, `skills/save-research/SKILL.md` step 8 — one sentence each: what to do in an unattended run.
- Create: `skills/run-unattended/SKILL.md`, `skills/review-queue/SKILL.md` per spec.
- Modify: `README.md` (row + Cost line), `docs/getting-started.md` ("Running unattended"), `CHANGELOG.md`.

- [ ] Write. Run `npm test` (example/skill tests). Commit.

### Task 6: Live check

- [ ] Copy `examples/sample-project/` to the scratchpad, `git init`, commit. Run `node bin/autorun.mjs --billing api --budget 0.75 --until 20m` there (uses the user's normal Claude login, costs under a dollar, no archives turned on). Confirm: JSON shape (`total_cost_usd`, `structured_output`), the round obeys the allow-list, the hook sees `AGENTREE_UNATTENDED`, report written. Fix what breaks.
