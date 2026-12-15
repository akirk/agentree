---
name: save-research
description: Bring the genealogy research notes up to date before a context reset - ledger, dated log entry, Status block, open questions, frontier, coverage - then commit and tell the user to /clear and resume. Use when the user says "save research", "prep for clear", "wrap up", or wants to clear and restart research, and on your own at the end of a research round or once context passes ~150k tokens.
---

# Save research before a context reset

Goal: a fresh session can pick up exactly where this one stopped, from the research log alone. File locations come from the project's `agentree.json`; the method is in the `research-method` skill.

0. **Check first.** Run `node <plugin>/bin/research-state.mjs`. Saved means documented and committed: no research work (readers, images, downloads, browser steps) since the notes were last committed, no uncommitted research files, and the checks pass. If it says saved, tell the user "Already saved" with the commit it names, then go to step 8. Otherwise it lists what's left: do the steps below, but skip parts that are already current. Any research work ends in a commit, even one that only logs a dead end or a register read in coverage.
1. **Let running work finish.** If reader agents or downloads are still running, wait for them, or tell the user which are still out and note them in the log.
2. **Ledger.** Every find from this session has a ledger line (status, skeptic note, `on_tree`). User decisions go in `proof` or `skeptic`, with the date. Name-index files written by readers are in the project's name-index folder.
3. **Dated entry** at the end of the research log: what was searched (archive, register, images, years), what was found (ledger ids), dead ends, what is pending.
4. **Status block** at the top:
   - `**Latest (YYYY-MM-DD), START HERE:**` one paragraph, current state only: where the current priority stands, the exact next step (register, image range, what to look for), judgement calls waiting on the user, known traps. Replace the old text; don't keep a chain of earlier states (history lives in the dated entries). Keep it under ~2,500 characters.
   - **Tree** line: number of people, and anything not yet saved.
   - **Priorities** and **Next options**: mark done items; keep the user's order.
5. **Tables:** open-questions rows (status, next step, ledger ids), the direct-line frontier (lines moved forward), and the coverage file (every register read this session, with gaps).
6. **Checks:** `node <plugin>/bin/checkledger.mjs` and `node <plugin>/bin/checklog.mjs`. Fix anything they report.
7. **Commit** the changed research files in one commit, and push if the project has a remote. `git status --short` must show no research files left uncommitted.
8. **Tell the user** with the footer from `research-method` ("End of a task"), ending with its resume line. (You can't run /clear yourself.) Skip this in an unattended run; the next round starts fresh by itself.
